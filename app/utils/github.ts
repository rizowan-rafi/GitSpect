
const GITHUB_HEADERS: Record<string, string> = process.env.GITHUB_TOKEN
  ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
  : {};


export async function fetchRepoMetadata(repoUrl: string) {
  try {
    const cleanUrl = repoUrl.trim().replace(/\/$/, "");
    const pathParts = cleanUrl.replace("https://github.com/", "").split("/");

    const owner = pathParts[0];
    const repo = pathParts[1];

    if (!owner || !repo) {
      throw new Error("Invalid GitHub repository URL format.");
    }

    const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: GITHUB_HEADERS,
    });
    if (!repoRes.ok) {
      throw new Error("Repository not found or private.");
    }
    const repoData = await repoRes.json();

    const langRes = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/languages`,
      { headers: GITHUB_HEADERS }
    );
    const langData = await langRes.json();

    return {
      owner,
      repo,
      name: repoData.name,
      description: repoData.description || "No description provided.",
      stars: repoData.stargazers_count,
      forks: repoData.forks_count,
      openIssues: repoData.open_issues_count,
      defaultBranch: repoData.default_branch || "main",
      languages: Object.keys(langData),
    };
  } catch (error: any) {
    throw new Error(error.message || "Failed to fetch GitHub data.");
  }
}


export async function getFileContent(owner: string, repo: string, path: string) {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/contents/${path}`,
      { headers: GITHUB_HEADERS }
    );

    if (!res.ok) {
      return { error: `Could not find file at path: ${path}` };
    }

    const data = await res.json();

    // Directories return an array, not a file object
    if (Array.isArray(data)) {
      return { error: `${path} is a directory, not a file. Use listDirectory instead.` };
    }

    if (!data.content) {
      return { error: `File at ${path} has no readable content (may be binary).` };
    }

    const decoded = Buffer.from(data.content, "base64").toString("utf-8");

    const MAX_CHARS = 3000;
    const truncated =
      decoded.length > MAX_CHARS
        ? decoded.slice(0, MAX_CHARS) + "\n\n...[truncated]"
        : decoded;

    return { path, content: truncated };
  } catch (error: any) {
    return { error: error.message || `Failed to read file at ${path}` };
  }
}


export async function listDirectory(owner: string, repo: string, path: string = "") {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/contents/${path}`,
      { headers: GITHUB_HEADERS }
    );

    if (!res.ok) {
      return { error: `Could not list directory at path: "${path}"` };
    }

    const data = await res.json();

    if (!Array.isArray(data)) {
      return { error: `${path || "/"} is a file, not a directory. Use getFileContent instead.` };
    }

    return {
      path: path || "/",
      entries: data.map((item: any) => ({
        name: item.name,
        type: item.type, // "file" or "dir"
        path: item.path,
      })),
    };
  } catch (error: any) {
    return { error: error.message || `Failed to list directory at ${path}` };
  }
}


export async function searchCode(owner: string, repo: string, query: string) {
  try {
    const url = `https://api.github.com/search/code?q=${encodeURIComponent(
      query
    )}+repo:${owner}/${repo}`;

    const res = await fetch(url, { headers: GITHUB_HEADERS });

    if (!res.ok) {
      return { error: `Code search failed (may be rate-limited without GITHUB_TOKEN).` };
    }

    const data = await res.json();

    return {
      query,
      totalMatches: data.total_count ?? 0,
      matches: (data.items || []).slice(0, 5).map((item: any) => ({
        path: item.path,
      })),
    };
  } catch (error: any) {
    return { error: error.message || `Failed to search code for "${query}"` };
  }
}