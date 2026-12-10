import { fetchJson, sleep } from "../lib/http.js";
import { log } from "../lib/log.js";

/**
 * Finds design skills through the registries' own search, one query per design topic.
 *
 * skills.sh and ClawHub both expose a search endpoint that returns install counts, so a
 * targeted query reaches long-tail skills that never make a registry's top list.
 */

/** Search terms, broad enough to cover every list; extend rather than reword. */
export const QUERIES = [
  "design", "frontend design", "web design", "ui design", "ux design", "landing page", "website",
  "ui polish", "taste", "anti slop", "design review", "design critique", "accessibility audit", "web interface guidelines",
  "design system", "design tokens", "design md", "tailwind", "shadcn", "brand", "brand guidelines", "typography", "color palette",
  "animation", "motion", "gsap", "framer motion", "css transitions",
  "slides", "presentation", "ppt", "pptx", "keynote", "deck",
  "diagram", "flowchart", "excalidraw", "mermaid", "drawio", "architecture diagram",
  "poster", "infographic", "illustration", "image generation", "cover image", "logo", "icon", "svg",
  "chart", "dashboard", "data visualization",
  "video", "remotion", "hyperframes",
  "3d", "threejs", "blender", "webgl",
  "apple design", "ios design", "mobile app design", "swiftui",
  "figma",
] as const;

export interface SkillsShHit {
  /** owner/repo/skillId as skills.sh writes it. */
  id: string;
  repo: string;
  skill: string;
  installs: number;
  /** Best position across all queries (0 = first result); lower means more on topic. */
  rank: number;
}

export interface ClawHubHit {
  owner: string;
  slug: string;
  name: string;
  summary: string;
  downloads: number;
  rank: number;
}

interface SkillsShSearch {
  skills?: Array<{ id: string; source: string; skillId?: string; name: string; installs?: number }>;
}

interface ClawHubSearch {
  results?: Array<{ slug: string; ownerHandle?: string; displayName?: string; summary?: string; downloads?: number }>;
}

const RETRY = { retries: 3, retryDelayMs: 2_000, retryBackoffWithJitter: true } as const;

export async function searchSkillsSh(query: string): Promise<SkillsShHit[]> {
  const url = `https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=100`;
  const d = await fetchJson<SkillsShSearch>(url, RETRY);
  return (d.skills ?? []).map((s, rank) => ({
    id: s.id,
    repo: s.source,
    skill: s.skillId ?? s.name,
    installs: s.installs ?? 0,
    rank,
  }));
}

export async function searchClawHub(query: string): Promise<ClawHubHit[]> {
  const url = `https://clawhub.ai/api/v1/search?q=${encodeURIComponent(query)}&limit=50`;
  const d = await fetchJson<ClawHubSearch>(url, RETRY);
  return (d.results ?? [])
    .filter((r) => r.ownerHandle)
    .map((r, rank) => ({
      rank,
      owner: r.ownerHandle as string,
      slug: r.slug,
      name: r.displayName ?? r.slug,
      summary: r.summary ?? "",
      downloads: r.downloads ?? 0,
    }));
}

/** Runs every query against both registries; one failed query is logged, not fatal. */
export async function collectHits(queries: readonly string[] = QUERIES): Promise<{ skillsSh: Map<string, SkillsShHit>; clawhub: Map<string, ClawHubHit> }> {
  const skillsSh = new Map<string, SkillsShHit>();
  const clawhub = new Map<string, ClawHubHit>();
  let failed = 0;
  for (const q of queries) {
    try {
      for (const h of await searchSkillsSh(q)) {
        const key = h.id.toLowerCase();
        const prev = skillsSh.get(key);
        skillsSh.set(key, prev ? { ...h, installs: Math.max(h.installs, prev.installs), rank: Math.min(h.rank, prev.rank) } : h);
      }
    } catch (err) {
      failed++;
      log.warn("design", `skills.sh search "${q}": ${String(err)}`);
    }
    try {
      for (const h of await searchClawHub(q)) {
        const key = `${h.owner}/${h.slug}`.toLowerCase();
        const prev = clawhub.get(key);
        clawhub.set(key, prev ? { ...h, downloads: Math.max(h.downloads, prev.downloads), rank: Math.min(h.rank, prev.rank) } : h);
      }
    } catch (err) {
      failed++;
      log.warn("design", `ClawHub search "${q}": ${String(err)}`);
    }
    await sleep(300);
  }
  log.info("design", `search: ${skillsSh.size} skills.sh hits, ${clawhub.size} ClawHub hits, ${failed} failed queries`);
  if (failed > queries.length) throw new Error(`too many failed searches (${failed})`);
  return { skillsSh, clawhub };
}

export interface RepoFacts {
  stars: number;
  license: string | null;
  archived: boolean;
}

/** Stars and license per repo, one request each, cached for the run. */
export class RepoInfo {
  private cache = new Map<string, Promise<RepoFacts | undefined>>();
  constructor(private token: string) {}

  get(repo: string): Promise<RepoFacts | undefined> {
    const key = repo.toLowerCase();
    let p = this.cache.get(key);
    if (!p) {
      p = fetchJson<{ stargazers_count?: number; license?: { spdx_id?: string } | null; archived?: boolean }>(
        `https://api.github.com/repos/${repo}`,
        { headers: { Authorization: `Bearer ${this.token}`, Accept: "application/vnd.github+json" }, retries: 2 },
      )
        .then((d) => ({
          stars: d.stargazers_count ?? 0,
          license: d.license?.spdx_id && d.license.spdx_id !== "NOASSERTION" ? d.license.spdx_id : null,
          archived: Boolean(d.archived),
        }))
        .catch(() => undefined);
      this.cache.set(key, p);
    }
    return p;
  }
}
