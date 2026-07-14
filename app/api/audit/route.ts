import { NextResponse } from 'next/server';
import OpenAI from 'openai';
import {
  fetchRepoMetadata,
  getFileContent,
  listDirectory,
  searchCode,
} from "../../utils/github";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'getFileContent',
      description: 'Read the contents of a specific file in the repository, e.g. package.json or src/index.ts.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to repo root, e.g. "package.json"' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'listDirectory',
      description: 'List files and folders inside a directory. Use path "" for the repo root.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path relative to repo root. Use "" for root.' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'searchCode',
      description: 'Search the repo for a code pattern, e.g. "TODO", "eslint-disable", "any".',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The search term or pattern to look for.' },
        },
        required: ['query'],
      },
    },
  },
];

const MAX_STEPS = 10;

export async function POST(request: Request) {
  const { repoUrl } = await request.json();
  if (!repoUrl) {
    return NextResponse.json({ error: 'Please provide a valid GitHub URL' }, { status: 400 });
  }

  const encoder = new TextEncoder();


  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: any) => {
        controller.enqueue(encoder.encode(JSON.stringify(payload) + '\n'));
      };

      try {
        const repoMetadata = await fetchRepoMetadata(repoUrl);
        send({ type: 'metadata', repoMetadata });

        const { owner, repo } = repoMetadata;

        const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
          {
            role: 'system',
            content: `You are a Senior Software Architect Agent investigating a GitHub repository.
            You have tools to read files, list directories, and search code. Use them to actually
            investigate the repo before forming an opinion — don't guess. If a file isn't where you
            expect, look around instead of giving up.

            Cover ALL of these angles, not just the easy structural ones — read at least 1-2 real
            source files (not just config files) so you can speak to code quality specifically:
            1. Structure & process: tests, CI config, dependency health.
            2. Code quality: open an actual source file (e.g. the main entry point or a core
               component) and assess naming, consistency, error handling, and readability —
               not just "are there tests," but "is the code itself clean."
            3. Tech stack fit: are the chosen frameworks/libraries modern and appropriate for
               what this project is trying to do, or outdated/mismatched/over-engineered for its scale?
            4. Impact & presentation: what 2-3 concrete features or additions (including realistic
               AI integrations where relevant) would make this project noticeably more impressive
               to show off, e.g. in a portfolio or demo?

            Call at most a handful of tools (limited budget), then stop once you have enough
            information across all four angles above.`,
          },
          {
            role: 'user',
            content: `Repository metadata: ${JSON.stringify(repoMetadata)}.
            Investigate this repository using your tools, then tell me you're ready to give a final audit.`,
          },
        ];

        let stepCount = 0;
        let done = false;

        while (stepCount < MAX_STEPS && !done) {
          const response = await openai.chat.completions.create({
            model: 'gpt-4o-mini',
            messages,
            tools,
            tool_choice: 'auto',
          });

          const choice = response.choices[0].message;
          messages.push(choice);

          if (!choice.tool_calls || choice.tool_calls.length === 0) {
            done = true;
            break;
          }

          for (const toolCall of choice.tool_calls) {
            if (toolCall.type !== "function") continue;
            const fnName = toolCall.function.name;
            const args = JSON.parse(toolCall.function.arguments || '{}');

            let result: any;
            if (fnName === 'getFileContent') {
              result = await getFileContent(owner, repo, args.path);
            } else if (fnName === 'listDirectory') {
              result = await listDirectory(owner, repo, args.path ?? '');
            } else if (fnName === 'searchCode') {
              result = await searchCode(owner, repo, args.query);
            } else {
              result = { error: `Unknown tool: ${fnName}` };
            }

            send({ type: 'step', step: { tool: fnName, args, result } });

            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: JSON.stringify(result),
            });
          }

          stepCount++;
        }

        send({ type: 'grading' }); 

        messages.push({
          role: 'user',
          content: `Based on everything you've investigated, respond ONLY with a valid JSON object
          matching this exact schema, and nothing else:
          {
            "architectureRating": "A letter grade string from A+ down to F for overall structure/process",
            "summary": "A sharp, 2-sentence executive summary grounded in what you actually found",
            "codeQuality": {
              "rating": "A letter grade string from A+ down to F",
              "notes": "2-3 sentences on naming, consistency, error handling, readability — reference an actual file you read"
            },
            "techStack": {
              "rating": "A letter grade string from A+ down to F for how well the stack fits the project's goals",
              "notes": "2-3 sentences on whether the chosen frameworks/libraries are modern and appropriate, or outdated/mismatched"
            },
            "criticalIssues": ["Array of 3 technical debt items, scalability risks, or architectural concerns"],
            "optimizationRoadmap": ["Array of 3 tactical, step-by-step action items to fix the issues above"],
            "suggestedEnhancements": ["Array of 3 concrete features or additions (including realistic AI integrations where relevant) that would make this project more impressive to show off"]
          }`,
        });

        const finalResponse = await openai.chat.completions.create({
          model: 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages,
        });

        const auditResult = JSON.parse(finalResponse.choices[0].message.content || '{}');
        send({ type: 'result', auditResult });
      } catch (error: any) {
        send({ type: 'error', error: error.message || 'An error occurred while auditing the repository.' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}