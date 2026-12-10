/**
 * Weekly update of LinklyAI/awesome-ai-design-skills.
 *
 *   search   skills.sh and ClawHub search, one query per design topic (collect.ts)
 *   refresh  installs, stars, license and last change of every listed skill
 *   judge    new skills found by the search: SKILL.md → jev (judge.ts)
 *   promote  design skills with clear traction join the list; the rest stay candidates
 *   text     one-line descriptions in every README language (text.ts)
 *   validate nothing is written unless the result passes every check
 *   write    data/skills.json, data/candidates.json, README blocks (readme.ts)
 *
 * Committing and pushing are left to the workflow, so a local run never publishes.
 *
 * Usage: tsx src/design/main.ts [--repo <path>] [--no-llm] [--dry-run] [--summary <file>]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { GitHubReader, readClawHub, type SkillSource } from "../detail/source.js";
import { jevClient, mapLimit, JEV_CONCURRENCY } from "../judge/jev.js";
import { env, REPO_ROOT } from "../lib/env.js";
import { githubToken } from "../lib/github-auth.js";
import { log } from "../lib/log.js";
import { collectHits, RepoInfo, type ClawHubHit, type SkillsShHit } from "./collect.js";
import { judgeSkill } from "./judge.js";
import type { ListSlug } from "./locales.js";
import { renderReadmes } from "./readme.js";
import { textClient } from "./text.js";
import { LANGS, type Candidate, type CandidateData, type DesignData, type DesignSkill } from "./types.js";

// Only skills above this get a SKILL.md read and a jev request.
const MIN_SKILLS_SH_TO_JUDGE = 1_000;
const MIN_CLAWHUB_TO_JUDGE = 3_000;
// Promotion to the list.
const DESIGN_MIN = 0.8;
const WRAPPER_MAX = 0.5;
const CANDIDATE_DESIGN_MIN = 0.6;
const MIN_SKILLS_SH = 5_000;
const MIN_STARS = 3_000;
const MIN_CLAWHUB = 5_000;
const MAX_PER_REPO = 4;
// Install counts this high with this few stars are treated as unverified.
const SUSPECT_INSTALLS = 100_000;
const SUSPECT_STARS = 300;
// Budget per run.
const MAX_JUDGED = 150;
const MAX_TEXTS = 150;
const WEEK_MIN_DAYS = 6;

const today = new Date().toISOString().slice(0, 10);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(name);

function readJson<T>(file: string, fallback: T): T {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : fallback;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/** "owner/repo" from a GitHub URL. */
function repoOf(url: string | null): string | undefined {
  const m = url?.match(/^https:\/\/github\.com\/([^/]+\/[^/#?]+)/);
  return m?.[1]?.replace(/\.git$/, "");
}

/** SKILL.md path from a skill URL like .../tree/HEAD/skills/x. */
function pathOf(s: DesignSkill): string | undefined {
  if (s.path) return s.path;
  const m = s.url?.match(/\/tree\/[^/]+\/(.+)$/);
  if (m?.[1]) return `${m[1]}/SKILL.md`;
  return s.url && repoOf(s.url) && /github\.com\/[^/]+\/[^/]+\/?$/.test(s.url) ? "SKILL.md" : undefined;
}

/** owner/slug of a ClawHub skill URL. */
function clawhubOf(url: string | null): string | undefined {
  const m = url?.match(/^https:\/\/clawhub\.ai\/([^/]+)\/(?:skills\/)?([^/?#]+)/);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : undefined;
}

function skillsShKey(s: DesignSkill): string | undefined {
  return s.id.includes(":") ? undefined : s.id.toLowerCase();
}

function updateSkillsSh(s: DesignSkill, installs: number): void {
  const i = s.installs;
  i.skills_sh = installs;
  if (i.skills_sh_prev == null || !i.skills_sh_prev_at) {
    i.skills_sh_prev = installs;
    i.skills_sh_prev_at = today;
  } else if (daysBetween(i.skills_sh_prev_at, today) >= WEEK_MIN_DAYS) {
    i.skills_sh_week = Math.max(0, installs - i.skills_sh_prev);
    i.skills_sh_prev = installs;
    i.skills_sh_prev_at = today;
  }
}

/** Percentile of x among values (0..1); missing values score 0. */
function pct(values: number[], x: number | null | undefined): number {
  if (x == null || x <= 0 || values.length === 0) return 0;
  return values.filter((v) => v <= x).length / values.length;
}

function freshness(updated: string | null): number {
  if (!updated) return 0;
  const d = daysBetween(updated, today);
  return d <= 30 ? 1 : d <= 90 ? 0.6 : d <= 180 ? 0.3 : 0;
}

/** Within-list composite; numbers from different registries are never added together. */
function score(skills: DesignSkill[]): void {
  const vals = (f: (s: DesignSkill) => number | null | undefined) =>
    skills.map(f).filter((v): v is number => v != null && v > 0).sort((a, b) => a - b);
  const sh = vals((s) => s.installs.skills_sh);
  const ch = vals((s) => s.installs.clawhub);
  const shub = vals((s) => s.installs.skillhub);
  const wk = vals((s) => s.installs.skills_sh_week);
  const st = vals((s) => s.stars);
  for (const s of skills) {
    const installs = Math.max(pct(sh, s.installs.skills_sh), pct(ch, s.installs.clawhub), pct(shub, s.installs.skillhub));
    const v = 0.45 * installs + 0.2 * pct(wk, s.installs.skills_sh_week) + 0.25 * pct(st, s.stars) + 0.1 * freshness(s.updated);
    s.score = Math.round(v * 1000) / 10;
  }
}

interface Found {
  kind: "skills.sh" | "clawhub";
  key: string;
  sh?: SkillsShHit;
  ch?: ClawHubHit;
}

async function main(): Promise<void> {
  const repoDir = resolve(arg("--repo") ?? env("AWESOME_DESIGN_REPO_PATH") ?? join(REPO_ROOT, "../awesome-ai-design-skills"));
  const dry = flag("--dry-run");
  const useLlm = !flag("--no-llm");
  const dataFile = join(repoDir, "data/skills.json");
  const candFile = join(repoDir, "data/candidates.json");
  const data = readJson<DesignData>(dataFile, { updated: today, lists: [], skills: [] });
  const cands = readJson<CandidateData>(candFile, { updated: today, candidates: [] });
  const before = data.skills.length;
  log.info("design", `repo ${repoDir}: ${before} listed, ${cands.candidates.length} candidates`);

  const token = githubToken();
  const gh = new GitHubReader(token);
  const repos = new RepoInfo(token);
  const jev = useLlm ? jevClient() : null;
  const text = useLlm ? textClient() : null;
  if (useLlm && (!jev || !text)) log.warn("design", "LLM_API_BASE / LLM_API_KEY unset: no judging, no new text");

  // 1. search
  const hits = await collectHits();

  // 2. refresh listed skills
  const listedSh = new Set<string>();
  const listedCh = new Set<string>();
  const listedNames = new Set<string>();
  for (const s of data.skills) {
    listedNames.add(s.name.toLowerCase());
    const shKey = skillsShKey(s);
    if (shKey) {
      listedSh.add(shKey);
      const h = hits.skillsSh.get(shKey);
      if (h) updateSkillsSh(s, h.installs);
    }
    const chKey = clawhubOf(s.url);
    if (chKey) {
      listedCh.add(chKey);
      const h = hits.clawhub.get(chKey);
      if (h) s.installs.clawhub = h.downloads;
    }
  }
  await mapLimit(data.skills, 6, async (s) => {
    const repo = s.repo ? repoOf(s.repo) : undefined;
    if (!repo) return;
    const facts = await repos.get(repo);
    if (facts) {
      s.stars = facts.stars;
      s.license = facts.license ?? s.license;
    }
    const path = pathOf(s);
    if (path) s.updated = (await gh.lastChanged(repo, path)) ?? s.updated;
  });
  const shMatched = data.skills.filter((s) => skillsShKey(s) && hits.skillsSh.has(skillsShKey(s) as string)).length;
  log.info("design", `refreshed ${data.skills.length} listed skills: ${shMatched} matched on skills.sh, ${gh.requests} GitHub requests`);

  // 3. new skills from the search
  const candById = new Map(cands.candidates.map((c) => [c.id.toLowerCase(), c]));
  const found: Found[] = [];
  for (const [key, h] of hits.skillsSh) {
    if (listedSh.has(key) || h.installs < MIN_SKILLS_SH_TO_JUDGE) continue;
    found.push({ kind: "skills.sh", key, sh: h });
  }
  for (const [key, h] of hits.clawhub) {
    if (listedCh.has(key) || listedNames.has(h.slug.toLowerCase()) || h.downloads < MIN_CLAWHUB_TO_JUDGE) continue;
    found.push({ kind: "clawhub", key: `clawhub:${key}`, ch: h });
  }
  // Biggest first, so the per-run budget goes to the skills that matter most.
  found.sort((a, b) => (b.sh?.installs ?? b.ch?.downloads ?? 0) - (a.sh?.installs ?? a.ch?.downloads ?? 0));

  let judged = 0;
  const added: DesignSkill[] = [];
  const perRepo = new Map<string, number>();
  for (const s of data.skills) if (s.repo) perRepo.set(s.repo.toLowerCase(), (perRepo.get(s.repo.toLowerCase()) ?? 0) + 1);

  for (const f of found) {
    let c = candById.get(f.key);
    // Without jev nothing can be judged; do not fill the candidate file with unjudged rows.
    if (!c && !jev) continue;
    const repo = f.sh?.repo;
    if (!c) {
      c = {
        id: f.sh ? f.sh.id : f.key,
        name: f.sh ? f.sh.skill : (f.ch as ClawHubHit).slug,
        url: f.sh ? `https://github.com/${repo}` : `https://clawhub.ai/${(f.ch as ClawHubHit).owner}/skills/${(f.ch as ClawHubHit).slug}`,
        repo: repo ? `https://github.com/${repo}` : null,
        install: f.sh ? `npx skills add https://github.com/${repo} --skill ${f.sh.skill}` : null,
        description: {},
        lists: [],
        primary: "frontend",
        stars: null,
        installs: {},
        updated: null,
        license: null,
        official: false,
        images: [],
        demo: null,
        score: null,
        status: "candidate",
        reason: "not judged yet",
        first_seen: today,
      };
      cands.candidates.push(c);
      candById.set(f.key, c);
    }
    if (f.sh) updateSkillsSh(c, f.sh.installs);
    if (f.ch) c.installs.clawhub = f.ch.downloads;

    if (!jev || judged >= MAX_JUDGED) continue;
    let src: SkillSource | undefined;
    if (f.sh && repo) src = await gh.read(repo, f.sh.skill);
    else if (f.ch) src = await readClawHub(f.ch.slug, f.ch.owner);
    if (!src) {
      c.status = "rejected";
      c.reason = "SKILL.md not readable";
      continue;
    }
    if (src.ref.kind === "github") {
      c.path = src.ref.path;
      const dir = src.ref.path.replace(/\/?SKILL\.md$/, "");
      c.url = dir ? `https://github.com/${repo}/tree/HEAD/${dir}` : `https://github.com/${repo}`;
    }
    if (c.judged?.hash !== src.hash) {
      try {
        c.judged = await judgeSkill(jev, { name: c.name, listing: f.ch?.summary, markdown: src.markdown, hash: src.hash });
        judged++;
      } catch (err) {
        log.warn("design", `judge ${c.id}: ${String(err)}`);
        continue;
      }
    }
    const j = c.judged;
    if (!j) continue;
    if (repo) {
      const facts = await repos.get(repo);
      if (facts) {
        c.stars = facts.stars;
        c.license = facts.license;
      }
    }
    c.primary = j.list;
    c.lists = [j.list];

    const traction =
      (c.installs.skills_sh ?? 0) >= MIN_SKILLS_SH || (c.stars ?? 0) >= MIN_STARS || (c.installs.clawhub ?? 0) >= MIN_CLAWHUB;
    const suspect = (c.installs.skills_sh ?? 0) >= SUSPECT_INSTALLS && (c.stars ?? 0) < SUSPECT_STARS;
    const repoKey = c.repo?.toLowerCase();
    const repoFull = repoKey ? (perRepo.get(repoKey) ?? 0) >= MAX_PER_REPO : false;

    if (j.design < CANDIDATE_DESIGN_MIN) [c.status, c.reason] = ["rejected", "not mainly a design skill"];
    else if (j.wrapper >= WRAPPER_MAX) [c.status, c.reason] = ["rejected", "wrapper around a generation API"];
    else if (j.design < DESIGN_MIN) [c.status, c.reason] = ["candidate", "design focus unclear"];
    else if (!traction) [c.status, c.reason] = ["candidate", "below the traction bar"];
    else if (suspect) [c.status, c.reason] = ["candidate", "install count unverified"];
    else if (repoFull) [c.status, c.reason] = ["candidate", `already ${MAX_PER_REPO} skills from this repo`];
    else {
      // Promote only with an English description in hand.
      if (!c.description.en && text) {
        try {
          Object.assign(c.description, await text.write({ name: c.name, markdown: src.markdown, listing: f.ch?.summary, existing: c.description }));
        } catch (err) {
          log.warn("design", `text ${c.id}: ${String(err)}`);
        }
      }
      if (!c.description.en) {
        [c.status, c.reason] = ["candidate", "no description yet"];
        continue;
      }
      if (c.path && repo) c.updated = (await gh.lastChanged(repo, c.path)) ?? null;
      const { status: _s, reason: _r, first_seen: _f, ...skill } = c;
      added.push(skill);
      if (repoKey) perRepo.set(repoKey, (perRepo.get(repoKey) ?? 0) + 1);
    }
  }
  const addedIds = new Set(added.map((s) => s.id.toLowerCase()));
  cands.candidates = cands.candidates.filter((c) => !addedIds.has(c.id.toLowerCase()));
  data.skills.push(...added);
  log.info("design", `judged ${judged}, added ${added.length}: ${added.map((s) => s.id).join(", ") || "-"}`);

  // 4. translations for listed skills
  let texts = 0;
  if (text) {
    const missing = data.skills.filter((s) => s.description.en && LANGS.some((l) => !s.description[l])).slice(0, MAX_TEXTS);
    await mapLimit(missing, 4, async (s) => {
      try {
        Object.assign(s.description, await text.write({ name: s.name, existing: s.description }));
        texts++;
      } catch (err) {
        log.warn("design", `translate ${s.id}: ${String(err)}`);
      }
    });
    log.info("design", `translated ${texts} descriptions`);
  }

  // 5. order and validate
  score(data.skills);
  data.skills.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  data.updated = today;
  cands.updated = today;
  cands.candidates.sort((a, b) => (b.installs.skills_sh ?? b.installs.clawhub ?? 0) - (a.installs.skills_sh ?? a.installs.clawhub ?? 0));

  const problems: string[] = [];
  if (data.skills.length < before) problems.push(`list shrank from ${before} to ${data.skills.length}`);
  const ids = new Set<string>();
  for (const s of data.skills) {
    if (ids.has(s.id.toLowerCase())) problems.push(`duplicate ${s.id}`);
    ids.add(s.id.toLowerCase());
    if (!s.url) problems.push(`${s.id}: no url`);
    if (!s.description.en) problems.push(`${s.id}: no English description`);
    if (!data.lists.includes(s.primary as ListSlug)) problems.push(`${s.id}: unknown list ${s.primary}`);
  }
  const refreshed = data.skills.filter((s) => s.stars != null).length;
  if (refreshed < data.skills.length * 0.6) problems.push(`only ${refreshed} skills have star counts`);
  if (problems.length) {
    for (const p of problems) log.error("design", p);
    throw new Error(`validation failed (${problems.length} problems); nothing written`);
  }

  const summary = [
    `Weekly update ${today}`,
    "",
    `- Listed: ${data.skills.length} (${added.length} added)`,
    `- Candidates: ${cands.candidates.filter((c) => c.status === "candidate").length}`,
    `- Judged this run: ${judged}; descriptions translated: ${texts}`,
    ...added.map((s) => `- Added ${s.name} (${s.primary})`),
  ].join("\n");
  log.info("design", summary.replace(/\n/g, " | "));
  if (dry) {
    log.info("design", "dry run: nothing written");
    return;
  }
  writeFileSync(dataFile, `${JSON.stringify(data, null, 2)}\n`);
  writeFileSync(candFile, `${JSON.stringify(cands, null, 2)}\n`);
  renderReadmes(repoDir);
  const summaryFile = arg("--summary");
  if (summaryFile) writeFileSync(summaryFile, `${summary}\n`);
  log.info("design", "written");
}

main().catch((err) => {
  log.error("design", String(err instanceof Error ? (err.stack ?? err.message) : err));
  process.exit(1);
});
