'use client';

import { useState, useEffect, useRef } from 'react';

type Step = {
  tool: string;
  args: any;
  result: any;
};

type Phase = 'idle' | 'investigating' | 'grading' | 'done' | 'error';

const TOOL_META: Record<string, { label: string; short: string }> = {
  getFileContent: { label: 'Reading files', short: 'FILE' },
  listDirectory: { label: 'Mapping structure', short: 'DIR' },
  searchCode: { label: 'Searching code', short: 'GREP' },
};

function describeStep(step: Step): string {
  if (step.tool === 'getFileContent') {
    return step.result?.error
      ? `${step.args.path} — not found, adjusting course`
      : `Read ${step.args.path}`;
  }
  if (step.tool === 'listDirectory') {
    return step.result?.error
      ? `Could not list ${step.args.path || '/'}`
      : `Mapped contents of ${step.args.path || '/'}`;
  }
  if (step.tool === 'searchCode') {
    return step.result?.error
      ? `Search "${step.args.query}" failed`
      : `Searched for "${step.args.query}"`;
  }
  return `Ran ${step.tool}`;
}

// Letter grade -> numeric score for the gauge
function gradeToScore(grade: string): number {
  const table: Record<string, number> = {
    'A+': 98, A: 93, 'A-': 90,
    'B+': 87, B: 83, 'B-': 80,
    'C+': 77, C: 73, 'C-': 70,
    'D+': 67, D: 63, 'D-': 60,
    F: 40,
  };
  return table[grade?.trim()] ?? 75;
}

const FIELD_NOTES = [
  'A repo without a tests/ folder usually means regressions ship silently.',
  'The agent adjusts its plan if a file it expects isn\u2019t where it thought.',
  'Config files reveal more about a project\u2019s discipline than its README does.',
  'Missing CI config is one of the most common gaps in personal projects.',
  'The agent reads real files here — it isn\u2019t grading from star count alone.',
];

export default function Home() {
  const [url, setUrl] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [repoMetadata, setRepoMetadata] = useState<any>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [auditResult, setAuditResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [noteIndex, setNoteIndex] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isWorking = phase === 'investigating' || phase === 'grading';

  useEffect(() => {
    if (isWorking) {
      timerRef.current = setInterval(() => setElapsed((e) => e + 1), 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isWorking]);

  useEffect(() => {
    if (!isWorking) return;
    const t = setInterval(() => setNoteIndex((i) => (i + 1) % FIELD_NOTES.length), 3800);
    return () => clearInterval(t);
  }, [isWorking]);

  const handleAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhase('investigating');
    setError('');
    setRepoMetadata(null);
    setSteps([]);
    setAuditResult(null);
    setElapsed(0);
    setNoteIndex(0);

    try {
      const res = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl: url }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Something went wrong');
      }
      if (!res.body) throw new Error('No response stream from server.');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          const msg = JSON.parse(line);

          if (msg.type === 'metadata') setRepoMetadata(msg.repoMetadata);
          else if (msg.type === 'step') setSteps((prev) => [...prev, msg.step]);
          else if (msg.type === 'grading') setPhase('grading');
          else if (msg.type === 'result') {
            setAuditResult(msg.auditResult);
            setPhase('done');
          } else if (msg.type === 'error') {
            setError(msg.error);
            setPhase('error');
          }
        }
      }
    } catch (err: any) {
      setError(err.message || 'Failed to audit repository.');
      setPhase('error');
    }
  };

  const activeTool = steps.length > 0 && isWorking ? steps[steps.length - 1].tool : null;
  const visitedTools = new Set(steps.map((s) => s.tool));
  const score = auditResult ? gradeToScore(auditResult.architectureRating) : 0;

  // Semi-circle gauge geometry
  const gaugeRadius = 70;
  const gaugeCircumference = Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCircumference - (score / 100) * gaugeCircumference;

  return (
    <main className="min-h-screen bg-[#0A1D30] text-[#EAF2FA] p-6 md:p-12 flex flex-col items-center relative overflow-hidden">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link
        href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        rel="stylesheet"
      />
      <style>{`
        .font-display { font-family: 'Plus Jakarta Sans', sans-serif; }
        .font-mono { font-family: 'IBM Plex Mono', monospace; }
        .blueprint-grid {
          background-image:
            linear-gradient(rgba(94,203,255,0.06) 1px, transparent 1px),
            linear-gradient(90deg, rgba(94,203,255,0.06) 1px, transparent 1px);
          background-size: 28px 28px;
        }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
        .animate-fade-in { animation: fadeIn 0.35s ease-out; }
        @keyframes dashFlow { to { stroke-dashoffset: -40; } }
        .wire-active { stroke-dasharray: 5 5; animation: dashFlow 0.8s linear infinite; }
        @keyframes nodePulse {
          0%, 100% { filter: drop-shadow(0 0 0px rgba(94,203,255,0.0)); }
          50% { filter: drop-shadow(0 0 8px rgba(94,203,255,0.9)); }
        }
        .node-active { animation: nodePulse 1.4s ease-in-out infinite; }
        @keyframes gaugeDraw { from { stroke-dashoffset: ${gaugeCircumference}; } }
        .gauge-fill { animation: gaugeDraw 1.1s ease-out forwards; }
        @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.2; } }
        .rec-dot { animation: blink 1.2s ease-in-out infinite; }
      `}</style>

      {/* Ambient blueprint grid background */}
      <div className="absolute inset-0 blueprint-grid pointer-events-none" />

      <div className="w-full max-w-4xl relative">
        {/* Header */}
        <header className="text-center mb-10">
          <div className="inline-block px-3 py-1 bg-[#0F2A47] border border-[#1E4066] rounded-full text-[#5CC8FF] text-xs font-mono uppercase tracking-widest mb-4">
            CodeX RUET // Architecture Agent
          </div>
          <h1 className="text-4xl md:text-5xl font-display font-extrabold tracking-tight text-white mb-3">
            GitSpect
          </h1>
          <p className="text-[#7C96B3] max-w-xl mx-auto text-sm md:text-base font-display">
            Paste a public GitHub repo. An AI architect reads the actual files —
            not just star counts — then tells you what&rsquo;s wrong and how to fix it.
          </p>
        </header>

        {/* Search Bar */}
        <form
          onSubmit={handleAudit}
          className="flex flex-col sm:flex-row gap-3 mb-10 bg-[#0F2A47] p-2 rounded-xl border border-[#1E4066] shadow-xl"
        >
          <input
            type="text"
            placeholder="https://github.com/facebook/react"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="flex-1 px-4 py-3 bg-transparent rounded-lg focus:outline-none text-sm md:text-base text-[#EAF2FA] placeholder-[#4A6483] font-mono"
            required
            disabled={isWorking}
          />
          <button
            type="submit"
            disabled={isWorking}
            className="px-6 py-3 bg-[#5CC8FF] hover:bg-[#7DD5FF] disabled:bg-[#1E4066] disabled:text-[#7C96B3] text-[#06121F] rounded-lg font-display font-bold transition text-sm md:text-base cursor-pointer flex items-center justify-center gap-2"
          >
            {isWorking ? (
              <>
                <span className="w-4 h-4 border-2 border-[#7C96B3]/40 border-t-[#7C96B3] rounded-full animate-spin" />
                <span>{phase === 'grading' ? 'Writing report...' : 'Investigating...'}</span>
              </>
            ) : (
              'Run AI Audit'
            )}
          </button>
        </form>

        {/* Error */}
        {error && (
          <div className="p-4 bg-rose-950/50 border border-rose-800 rounded-xl text-rose-300 text-sm mb-8 text-center font-display">
            ⚠️ {error}
          </div>
        )}

        {/* LIVE INVESTIGATION VIEW — visible for the entire real ~1 minute of work */}
        {isWorking && (
          <div className="mb-8 p-6 bg-[#0F2A47]/80 rounded-2xl border border-[#1E4066] shadow-xl animate-fade-in">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2 text-[#5CC8FF] text-xs font-mono uppercase tracking-widest">
                <span className="w-2 h-2 rounded-full bg-[#5CC8FF] rec-dot" />
                {phase === 'grading' ? 'Drafting the audit' : 'Live investigation'}
              </div>
              <span className="text-[#7C96B3] text-xs font-mono">
                {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')} elapsed
              </span>
            </div>

            {/* Node graph: Repo -> Agent -> Tools -> Report */}
            <svg viewBox="0 0 480 140" className="w-full h-auto mb-5">
              {/* wires */}
              <line x1="55" y1="70" x2="140" y2="70" stroke="#1E4066" strokeWidth="2" className={steps.length > 0 || phase === 'grading' ? 'wire-active' : ''} />
              {['getFileContent', 'listDirectory', 'searchCode'].map((tool, i) => (
                <line
                  key={tool}
                  x1="160" y1="70" x2="300" y2={30 + i * 40}
                  stroke="#1E4066" strokeWidth="2"
                  className={activeTool === tool ? 'wire-active' : ''}
                />
              ))}
              <line x1="320" y1="70" x2="425" y2="70" stroke="#1E4066" strokeWidth="2" className={phase === 'grading' ? 'wire-active' : ''} />

              {/* repo node */}
              <circle cx="35" cy="70" r="20" fill="#0A1D30" stroke="#5CC8FF" strokeWidth="2" />
              <text x="35" y="74" textAnchor="middle" fontSize="8" fill="#5CC8FF" className="font-mono">REPO</text>

              {/* agent node */}
              <circle cx="150" cy="70" r="22" fill="#0A1D30" stroke="#5CC8FF" strokeWidth="2" className={isWorking ? 'node-active' : ''} />
              <text x="150" y="74" textAnchor="middle" fontSize="8" fill="#5CC8FF" className="font-mono">AGENT</text>

              {/* tool nodes */}
              {['getFileContent', 'listDirectory', 'searchCode'].map((tool, i) => {
                const y = 30 + i * 40;
                const visited = visitedTools.has(tool);
                const active = activeTool === tool;
                return (
                  <g key={tool} className={active ? 'node-active' : ''}>
                    <circle
                      cx="310" cy={y} r="16"
                      fill={visited ? '#0F3A2E' : '#0A1D30'}
                      stroke={visited ? '#4ADE80' : '#3A5A7A'}
                      strokeWidth="2"
                    />
                    <text x="310" y={y + 3} textAnchor="middle" fontSize="7" fill={visited ? '#4ADE80' : '#7C96B3'} className="font-mono">
                      {TOOL_META[tool].short}
                    </text>
                  </g>
                );
              })}

              {/* report node */}
              <circle cx="440" cy="70" r="20" fill="#0A1D30" stroke={phase === 'grading' ? '#F5A623' : '#3A5A7A'} strokeWidth="2" className={phase === 'grading' ? 'node-active' : ''} />
              <text x="440" y="74" textAnchor="middle" fontSize="7" fill={phase === 'grading' ? '#F5A623' : '#7C96B3'} className="font-mono">REPORT</text>
            </svg>

            {/* Live text log */}
            <div className="font-mono text-xs md:text-sm bg-black/30 rounded-lg p-4 mb-4 max-h-40 overflow-y-auto">
              {steps.length === 0 && (
                <div className="text-[#4A6483]">Connecting to repository...</div>
              )}
              {steps.map((step, idx) => (
                <div key={idx} className="text-[#B9CBE0] flex gap-2 animate-fade-in">
                  <span className="text-[#5CC8FF]">→</span>
                  <span className={step.result?.error ? 'text-[#F5A623]' : ''}>{describeStep(step)}</span>
                </div>
              ))}
              {phase === 'grading' && (
                <div className="text-[#F5A623] flex gap-2 mt-1">
                  <span>→</span>
                  <span>Synthesizing findings into a final grade...</span>
                </div>
              )}
            </div>

            {/* Rotating field note to keep the wait engaging */}
            <div className="text-[#7C96B3] text-xs font-display italic border-l-2 border-[#1E4066] pl-3">
              {FIELD_NOTES[noteIndex]}
            </div>
          </div>
        )}

        {/* RESULTS */}
        {phase === 'done' && auditResult && repoMetadata && (
          <div className="space-y-6 animate-fade-in">

            {/* Repo + Score banner */}
            <div className="p-6 bg-[#0F2A47]/80 rounded-2xl border border-[#1E4066] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 shadow-xl">
              <div>
                <span className="text-xs font-mono text-[#5CC8FF] font-semibold uppercase tracking-wider">Target Codebase</span>
                <h2 className="text-2xl font-display font-bold text-white mt-1">{repoMetadata.name}</h2>
                <p className="text-sm text-[#7C96B3] mt-1 max-w-xl font-display">{repoMetadata.description}</p>
                <div className="flex flex-wrap gap-3 mt-4 text-xs font-mono text-[#B9CBE0]">
                  <span className="px-2.5 py-1 bg-[#0A1D30] rounded-md border border-[#1E4066]">⭐ {repoMetadata.stars.toLocaleString()}</span>
                  <span className="px-2.5 py-1 bg-[#0A1D30] rounded-md border border-[#1E4066]">🍴 {repoMetadata.forks.toLocaleString()}</span>
                  <span className="px-2.5 py-1 bg-[#0A1D30] rounded-md border border-[#1E4066]">⚠️ {repoMetadata.openIssues} issues</span>
                </div>
              </div>

              {/* Health gauge */}
              <div className="flex flex-col items-center">
                <svg viewBox="0 0 170 95" className="w-40">
                  <path d="M 15 85 A 70 70 0 0 1 155 85" fill="none" stroke="#1E4066" strokeWidth="12" strokeLinecap="round" />
                  <path
                    d="M 15 85 A 70 70 0 0 1 155 85"
                    fill="none"
                    stroke={score >= 80 ? '#4ADE80' : score >= 60 ? '#F5A623' : '#F5605F'}
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={gaugeCircumference}
                    className="gauge-fill"
                  />
                  <text x="85" y="75" textAnchor="middle" fontSize="26" fontWeight="800" fill="white" className="font-display">
                    {auditResult.architectureRating}
                  </text>
                </svg>
                <span className="text-[10px] text-[#7C96B3] font-mono uppercase tracking-widest -mt-2">Architecture Health</span>
              </div>
            </div>

            {/* Code Quality + Tech Stack ratings */}
            {(auditResult.codeQuality || auditResult.techStack) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {auditResult.codeQuality && (
                  <div className="p-5 bg-[#0F2A47]/60 rounded-2xl border border-[#1E4066] flex gap-4 items-start">
                    <div className="shrink-0 w-12 h-12 rounded-lg bg-[#0A1D30] border border-[#1E4066] flex items-center justify-center text-lg font-display font-extrabold text-[#5CC8FF]">
                      {auditResult.codeQuality.rating}
                    </div>
                    <div>
                      <h4 className="text-xs font-mono font-bold uppercase tracking-widest text-[#5CC8FF] mb-1">Code Quality</h4>
                      <p className="text-sm text-[#B9CBE0] font-display leading-snug">{auditResult.codeQuality.notes}</p>
                    </div>
                  </div>
                )}
                {auditResult.techStack && (
                  <div className="p-5 bg-[#0F2A47]/60 rounded-2xl border border-[#1E4066] flex gap-4 items-start">
                    <div className="shrink-0 w-12 h-12 rounded-lg bg-[#0A1D30] border border-[#1E4066] flex items-center justify-center text-lg font-display font-extrabold text-[#5CC8FF]">
                      {auditResult.techStack.rating}
                    </div>
                    <div>
                      <h4 className="text-xs font-mono font-bold uppercase tracking-widest text-[#5CC8FF] mb-1">Tech Stack Fit</h4>
                      <p className="text-sm text-[#B9CBE0] font-display leading-snug">{auditResult.techStack.notes}</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Executive Summary */}
            <div className="p-6 bg-[#0F2A47]/40 rounded-2xl border border-[#1E4066]">
              <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#5CC8FF] mb-2">Assessment</h3>
              <p className="text-[#EAF2FA] text-sm md:text-base leading-relaxed font-display">{auditResult.summary}</p>
            </div>

            {/* What's Wrong / How To Fix It */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-6 bg-[#0F2A47]/80 rounded-2xl border border-[#1E4066] shadow-xl">
                <div className="flex items-center gap-2 mb-4">
                  <span className="w-2 h-2 rounded-full bg-[#F5605F]" />
                  <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#F5605F]">What&rsquo;s Wrong</h3>
                </div>
                <ul className="space-y-3">
                  {auditResult.criticalIssues.map((issue: string, idx: number) => (
                    <li key={idx} className="flex gap-3 text-sm text-[#EAF2FA] bg-[#0A1D30]/60 p-3 rounded-lg border border-[#1E4066]/50 font-display">
                      <span className="text-[#F5605F] font-mono font-bold shrink-0">{String(idx + 1).padStart(2, '0')}</span>
                      <span>{issue}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-6 bg-[#0F2A47]/80 rounded-2xl border border-[#1E4066] shadow-xl">
                <div className="flex items-center gap-2 mb-4">
                  <span className="w-2 h-2 rounded-full bg-[#4ADE80]" />
                  <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#4ADE80]">How To Fix It</h3>
                </div>
                <ul className="space-y-3">
                  {auditResult.optimizationRoadmap.map((step: string, idx: number) => (
                    <li key={idx} className="flex gap-3 text-sm text-[#EAF2FA] bg-[#0A1D30]/60 p-3 rounded-lg border border-[#1E4066]/50 font-display">
                      <span className="text-[#4ADE80] font-mono font-bold shrink-0">{String(idx + 1).padStart(2, '0')}</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Suggested Enhancements */}
            {auditResult.suggestedEnhancements && auditResult.suggestedEnhancements.length > 0 && (
              <div className="p-6 bg-[#0F2A47]/80 rounded-2xl border border-[#1E4066] shadow-xl">
                <div className="flex items-center gap-2 mb-4">
                  <span className="w-2 h-2 rounded-full bg-[#B980F0]" />
                  <h3 className="text-xs font-mono font-bold uppercase tracking-widest text-[#B980F0]">Ways To Make It More Impressive</h3>
                </div>
                <ul className="space-y-3">
                  {auditResult.suggestedEnhancements.map((idea: string, idx: number) => (
                    <li key={idx} className="flex gap-3 text-sm text-[#EAF2FA] bg-[#0A1D30]/60 p-3 rounded-lg border border-[#1E4066]/50 font-display">
                      <span className="text-[#B980F0] font-mono font-bold shrink-0">{String(idx + 1).padStart(2, '0')}</span>
                      <span>{idea}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* What the agent inspected */}
            {steps.length > 0 && (
              <details className="p-6 bg-[#0F2A47]/80 rounded-2xl border border-[#1E4066] shadow-xl">
                <summary className="cursor-pointer text-xs font-mono font-bold uppercase tracking-widest text-[#7C96B3] hover:text-[#EAF2FA] transition">
                  View what the agent inspected ({steps.length} {steps.length === 1 ? 'action' : 'actions'})
                </summary>
                <ul className="mt-4 space-y-3">
                  {steps.map((step, idx) => (
                    <li key={idx} className="text-xs bg-[#0A1D30]/60 p-3 rounded-lg border border-[#1E4066]/50 font-mono">
                      <div className="text-[#5CC8FF] mb-1">{step.tool}({JSON.stringify(step.args)})</div>
                      <div className="text-[#7C96B3] truncate">
                        {step.result?.error ? `⚠️ ${step.result.error}` : JSON.stringify(step.result).slice(0, 150) + '...'}
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </main>
  );
}