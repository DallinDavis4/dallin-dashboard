import "server-only";
import { upsertCardInput } from "@/lib/agents/schemas";
import { getStore } from "@/lib/store";
import { gh, GitHubError } from "@/lib/github";

/**
 * The build crew: code changes requested by voice.
 *
 * 1. sendBuildRequest opens a GitHub issue labeled "change-request".
 * 2. .github/workflows/build-crew.yml runs Claude Code on it, pushes branch
 *    build/issue-<n>, and Vercel builds a preview of that branch.
 * 3. The workflow reports back to the dashboard (card + feed item).
 * 4. shipBuild merges the branch into main; Vercel deploys it.
 *
 * Each request is tracked by a card with key build-<n> in the "Build crew" section.
 */
export const LABEL = "change-request";
export const SECTION = "Build crew";
const ACTOR = "jarvis";

export const branchFor = (issue: number) => `build/issue-${issue}`;
export const previewUrlFor = (issue: number) =>
  `https://dallin-dashboard-git-build-issue-${issue}-dallin-personal.vercel.app`;

async function ensureLabel() {
  try {
    await gh("/labels", { method: "POST", body: { name: LABEL, color: "3cf2ff", description: "Dashboard change requested by voice" } });
  } catch (e) {
    if (!(e instanceof GitHubError && e.status === 422)) throw e; // 422 = already exists
  }
}

export async function sendBuildRequest(title: string, details: string) {
  await ensureLabel();
  const issue = await gh<{ number: number; html_url: string }>("/issues", {
    method: "POST",
    body: {
      title: title.slice(0, 120),
      body: `${details}\n\n---\nRequested by voice through Jarvis on the dashboard. The build crew workflow builds this on its own branch for preview; nothing goes live until Dallin says to ship it.`,
      labels: [LABEL],
    },
  });
  const store = getStore();
  await store.upsertCard(
    {
      key: `build-${issue.number}`,
      title: title.slice(0, 120),
      section: SECTION,
      status: "active",
      body: "Sent to the build crew. Building now; a preview usually takes 5 to 15 minutes.",
      data: { items: ["Requested", "Building", "Preview", "Shipped"], progress: 0.25 },
    },
    ACTOR,
  );
  await store.postActivity(
    { source: ACTOR, kind: "update", title: `Sent to build crew: ${title}`, body: details.slice(0, 500), link: issue.html_url, card_key: `build-${issue.number}` },
    ACTOR,
  );
  return { issue: issue.number, url: issue.html_url };
}

export async function shipBuild(issue: number) {
  const branch = branchFor(issue);
  try {
    await gh(`/branches/${encodeURIComponent(branch)}`);
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) {
      return { shipped: false, reason: `Build #${issue} has no finished preview yet (branch ${branch} doesn't exist).` };
    }
    throw e;
  }
  const seeded = await seedCards(branch);
  let pr = (await gh<{ number: number }[]>(`/pulls?state=open&head=${GITHUB_OWNER()}:${encodeURIComponent(branch)}`))[0];
  if (!pr) {
    const issueData = await gh<{ title: string }>(`/issues/${issue}`);
    pr = await gh<{ number: number }>("/pulls", {
      method: "POST",
      body: { title: issueData.title, head: branch, base: "main", body: `Closes #${issue}\n\nShipped by voice through Jarvis.` },
    });
  }
  try {
    await gh(`/pulls/${pr.number}/merge`, { method: "PUT", body: { merge_method: "squash" } });
  } catch (e) {
    if (e instanceof GitHubError && (e.status === 405 || e.status === 409)) {
      return { shipped: false, reason: `GitHub couldn't merge build #${issue} (it conflicts with newer changes). Ask the build crew to redo it.` };
    }
    throw e;
  }
  await gh(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: "DELETE" }).catch(() => {});
  await gh(`/issues/${issue}`, { method: "PATCH", body: { state: "closed" } }).catch(() => {});

  const store = getStore();
  await store.upsertCard(
    { key: `build-${issue}`, status: "done", body: "Shipped. It will be live in about a minute.", data: { progress: 1 } },
    ACTOR,
  );
  await store.postActivity(
    { source: ACTOR, kind: "done", title: `Shipped build #${issue}`, body: "Merged to main. Vercel is deploying it now.", card_key: `build-${issue}` },
    ACTOR,
  );
  return { shipped: true, seeded };
}

/**
 * Cards a build adds are listed in .build-crew/cards.json on its branch and
 * written when the build ships, so new sections need no database step.
 */
async function seedCards(branch: string): Promise<number> {
  let file: { content?: string };
  try {
    file = await gh<{ content?: string }>(`/contents/.build-crew/cards.json?ref=${encodeURIComponent(branch)}`);
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return 0;
    throw e;
  }
  let list: unknown;
  try {
    list = JSON.parse(Buffer.from(file.content ?? "", "base64").toString("utf8"));
  } catch {
    return 0;
  }
  if (!Array.isArray(list)) return 0;
  const store = getStore();
  const existing = new Set((await store.getSnapshot({ activityLimit: 0, metricsLimit: 0 })).cards.map((c) => c.key));
  let n = 0;
  for (const raw of list.slice(0, 30)) {
    const card = upsertCardInput.safeParse(raw);
    // Only add cards that don't exist yet: never overwrite live data on ship.
    if (!card.success || existing.has(card.data.key)) continue;
    await store.upsertCard(card.data, "build-crew");
    n++;
  }
  return n;
}

function GITHUB_OWNER() {
  return (process.env.GITHUB_REPO ?? "DallinDavis4/dallin-dashboard").split("/")[0];
}
