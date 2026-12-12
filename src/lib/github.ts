import "server-only";

/**
 * Minimal GitHub REST client for the build crew. Uses GITHUB_TOKEN, a
 * fine-grained token limited to this one repository (issues, pull requests,
 * contents). Server-only: never expose it to the browser.
 */
export const GITHUB_REPO = process.env.GITHUB_REPO ?? "DallinDavis4/dallin-dashboard";

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function hasGitHub(): boolean {
  return Boolean(process.env.GITHUB_TOKEN);
}

export async function gh<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new GitHubError("GITHUB_TOKEN is not set", 503);
  const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new GitHubError(`GitHub ${init.method ?? "GET"} ${path} failed: ${res.status} ${text.slice(0, 300)}`, res.status);
  }
  return (res.status === 204 ? null : await res.json()) as T;
}
