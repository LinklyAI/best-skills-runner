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
 * Usage: tsx src/design/main.ts [--repo <path>] [--no-llm] [--dry-run] [--judge-listed] [--summary <file>]
 *   --judge-listed  also judge every listed skill (a baseline for the thresholds)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { GitHubReader, readClawHub, type SkillSource } from "../detail/source.js";
import { jevClient, mapLimit, JEV_CONCURRENCY } from "../judge/jev.js";
import { env, REPO_ROOT } from "../lib/env.js";
import { githubToken } from "../lib/github-auth.js";
import { log } from "../lib/log.js";
import { collectHits, RepoInfo, type ClawHubHit, type SkillsShHit } from "./collect.js";
import { JUDGE_PROMPT, judgeSkill } from "./judge.js";
import type { ListSlug } from "./locales.js";
import { renderReadmes } from "./readme.js";
import { textClient } from "./text.js";
import { LANGS, type Candidate, type CandidateData, type DesignData, type DesignSkill } from "./types.js";

// Only skills above this get a SKILL.md read and a jev request.
const MIN_SKILLS_SH_TO_JUDGE = 1_000;
const MIN_CLAWHUB_TO_JUDGE = 3_000;
// Promotion to the list. Calibrated against a hand-labelled sample of 212 skills
// (fit ≥ 0.75 with wrapper < 0.6: precision 0.98, recall 0.98) and the star and install
// spread of about 450 fitting skills; see judge.ts before changing them.
const FIT_MIN = 0.75;
const CANDIDATE_FIT_MIN = 0.5;
// Working through a hosted service is noted on the list, not held against a skill.
const SERVICE_MIN = 0.6;
// Skills that only operate an office app's documents are left out.
const OFFICE_MAX = 0.5;
// A GitHub skill needs both: stars show the repo is real, installs show this skill is used.
const MIN_STARS = 500;
const MIN_SKILLS_SH = 2_000;
// A skill on ClawHub only, with no repo to check.
const MIN_CLAWHUB = 10_000;
// In a large collection the repo's stars say little about one skill: it also needs
// installs of at least this share of the stars.
const BIG_REPO_STARS = 20_000;
const MIN_INSTALLS_PER_STAR = 0.05;
const MAX_PER_REPO = 4;
// The list grows a little every week rather than all at once.
const MAX_ADDED = 30;
// A hit counts as on topic only if some query returned it this high (0 = first result).
const TOP_RANK = 30;
// Budget per run.
const MAX_JUDGED = 800;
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

/** Skill name for matching copies: lower case, without a trailing "-2". */
function baseName(name: string): string {
  return name.toLowerCase().replace(/-\d+$/, "");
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
  /** Same name as a skill already on the list, from another repo. */
  copyOfListed?: boolean;
}

async function main(): Promise<void> {
  const repoDir = resolve(arg("--repo") ?? env("AWESOME_DESIGN_REPO_PATH") ?? join(REPO_ROOT, "../awesome-ai-design-skills"));
  const dry = flag("--dry-run");
  const useLlm = !flag("--no-llm");
  const dataFile = join(repoDir, "data/skills.json");
  const candFile = join(repoDir, "data/candidates.json");
  const data = readJson<DesignData>(dataFile, { updated: today, lists: [], skills: [] });
  const cands = readJson<CandidateData>(candFile, { updated: today, candidates: [] });
  // Rows from older runs that never got a verdict carry no information.
  cands.candidates = cands.candidates.filter((c) => c.reason !== "not judged yet");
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

  // Baseline: the same verdicts for the skills already on the list.
  if (flag("--judge-listed") && jev) {
    let n = 0;
    await mapLimit(data.skills, JEV_CONCURRENCY, async (s) => {
      const repo = s.repo ? repoOf(s.repo) : undefined;
      const src = repo ? await gh.read(repo, s.name) : undefined;
      if (!src || (s.judged?.hash === src.hash && s.judged.prompt === JUDGE_PROMPT)) return;
      try {
        s.judged = await judgeSkill(jev, { name: s.name, markdown: src.markdown, hash: src.hash });
        n++;
      } catch (err) {
        log.warn("design", `judge listed ${s.id}: ${String(err)}`);
      }
    });
    log.info("design", `judged ${n} listed skills`);
  }

  // 3. new skills from the search
  const candById = new Map(cands.candidates.map((c) => [c.id.toLowerCase(), c]));
  const found: Found[] = [];
  const listedByName = new Map<string, string>();
  for (const s of data.skills) listedByName.set(baseName(s.name), (s.repo ?? s.url ?? "").toLowerCase());
  const shOwnerNames = new Set<string>();
  for (const [key, h] of hits.skillsSh) {
    if (listedSh.has(key) || h.installs < MIN_SKILLS_SH_TO_JUDGE || h.rank >= TOP_RANK) continue;
    const listedRepo = listedByName.get(baseName(h.skill));
    const copyOfListed = listedRepo !== undefined && !listedRepo.includes(`github.com/${h.repo.toLowerCase()}`);
    found.push({ kind: "skills.sh", key, sh: h, copyOfListed });
    shOwnerNames.add(`${h.repo.split("/")[0]?.toLowerCase()}/${baseName(h.skill)}`);
  }
  for (const [key, h] of hits.clawhub) {
    if (listedCh.has(key) || listedNames.has(h.slug.toLowerCase()) || h.downloads < MIN_CLAWHUB_TO_JUDGE || h.rank >= TOP_RANK) continue;
    // The same author's skill is also on GitHub: that copy is the one to list.
    if (shOwnerNames.has(`${h.owner.toLowerCase()}/${baseName(h.slug)}`)) continue;
    found.push({ kind: "clawhub", key: `clawhub:${key}`, ch: h, copyOfListed: listedByName.has(baseName(h.slug)) });
  }
  // The same skill republished under many accounts: keep the copy whose repo has the most stars.
  const byName = new Map<string, Found[]>();
  for (const f of found) {
    if (!f.sh) continue;
    const name = baseName(f.sh.skill);
    byName.set(name, [...(byName.get(name) ?? []), f]);
  }
  const clones = new Set<Found>();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const stars = await Promise.all(group.map(async (f) => (await repos.get(f.sh?.repo as string))?.stars ?? 0));
    const best = group.map((f, i) => ({ f, stars: stars[i] ?? 0 })).sort((a, b) => b.stars - a.stars || (b.f.sh?.installs ?? 0) - (a.f.sh?.installs ?? 0))[0]?.f;
    for (const f of group) if (f !== best) clones.add(f);
  }
  const onTopic = found.filter((f) => !clones.has(f));
  // Most on topic first, then biggest, so the per-run budget goes to the skills that matter most.
  const size = (f: Found) => f.sh?.installs ?? f.ch?.downloads ?? 0;
  const rank = (f: Found) => f.sh?.rank ?? f.ch?.rank ?? TOP_RANK;
  onTopic.sort((a, b) => rank(a) - rank(b) || size(b) - size(a));
  log.info("design", `${found.length} new hits on topic, ${clones.size} republished copies dropped, ${onTopic.length} to check`);

  interface Work {
    f: Found;
    c: Candidate;
    isNew: boolean;
    src?: SkillSource;
  }
  const work: Work[] = [];
  for (const f of onTopic) {
    let c = candById.get(f.key);
    if (c?.status === "excluded") continue;
    // Without jev nothing can be judged, so unknown skills are skipped.
    if (!c && !jev) continue;
    const isNew = !c;
    const repo = f.sh?.repo;
    c ??= {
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
      reason: "",
      first_seen: today,
    };
    if (f.sh) updateSkillsSh(c, f.sh.installs);
    if (f.ch) c.installs.clawhub = f.ch.downloads;
    if (jev && work.length < MAX_JUDGED) work.push({ f, c, isNew });
  }

  // Read and judge in parallel; decisions below run in order.
  let judged = 0;
  let unreadable = 0;
  await mapLimit(work, JEV_CONCURRENCY, async (w) => {
    const { f, c } = w;
    const repo = f.sh?.repo;
    w.src = f.sh && repo ? await gh.read(repo, f.sh.skill) : f.ch ? await readClawHub(f.ch.slug, f.ch.owner) : undefined;
    if (!w.src) {
      unreadable++;
      return;
    }
    if (w.src.ref.kind === "github") {
      c.path = w.src.ref.path;
      const dir = w.src.ref.path.replace(/\/?SKILL\.md$/, "");
      c.url = dir ? `https://github.com/${repo}/tree/HEAD/${dir}` : `https://github.com/${repo}`;
    }
    if ((c.judged?.hash === w.src.hash && c.judged.prompt === JUDGE_PROMPT) || !jev) return;
    try {
      c.judged = await judgeSkill(jev, { name: c.name, listing: f.ch?.summary, markdown: w.src.markdown, hash: w.src.hash });
      judged++;
    } catch (err) {
      log.warn("design", `judge ${c.id}: ${String(err)}`);
    }
  });
  log.info("design", `read ${work.length} new skills: ${judged} judged, ${unreadable} without a readable SKILL.md`);

  const added: DesignSkill[] = [];
  const perRepo = new Map<string, number>();
  for (const s of data.skills) if (s.repo) perRepo.set(s.repo.toLowerCase(), (perRepo.get(s.repo.toLowerCase()) ?? 0) + 1);

  // Decide the biggest first, so the cap per repo and per run keeps the most used skills.
  const workSize = (w: Work) => w.c.installs.skills_sh ?? w.c.installs.clawhub ?? 0;
  work.sort((a, b) => workSize(b) - workSize(a));
  for (const { f, c, isNew, src } of work) {
    const repo = f.sh?.repo;
    if (!src) [c.status, c.reason] = ["rejected", "SKILL.md not readable"];
    // Only skills with a verdict are worth keeping in the candidate file.
    if (isNew && (c.judged || !src)) {
      cands.candidates.push(c);
      candById.set(f.key, c);
    }
    const j = c.judged;
    if (!src || !j) continue;
    if (repo) {
      const facts = await repos.get(repo);
      if (facts) {
        c.stars = facts.stars;
        c.license = facts.license;
      }
    }
    c.primary = j.list;
    c.lists = [j.list];
    c.service = j.wrapper >= SERVICE_MIN;

    const fit = j.fit ?? 0;
    const installs = c.installs.skills_sh ?? 0;
    const stars = c.stars ?? 0;
    const traction = repo ? stars >= MIN_STARS && installs >= MIN_SKILLS_SH : (c.installs.clawhub ?? 0) >= MIN_CLAWHUB;
    const lostInBigRepo = repo !== undefined && stars >= BIG_REPO_STARS && installs < stars * MIN_INSTALLS_PER_STAR;
    const repoKey = c.repo?.toLowerCase();
    const repoFull = repoKey ? (perRepo.get(repoKey) ?? 0) >= MAX_PER_REPO : false;

    if (fit < CANDIDATE_FIT_MIN) [c.status, c.reason] = ["rejected", "not mainly a design skill"];
    else if ((j.office ?? 0) >= OFFICE_MAX) [c.status, c.reason] = ["rejected", "only operates an office app's documents"];
    else if (fit < FIT_MIN) [c.status, c.reason] = ["candidate", "design focus unclear"];
    else if (f.copyOfListed) [c.status, c.reason] = ["candidate", "same name as a listed skill"];
    else if (!traction) [c.status, c.reason] = ["candidate", "below the traction bar"];
    else if (lostInBigRepo) [c.status, c.reason] = ["candidate", "few installs for a large collection"];
    else if (repoFull) [c.status, c.reason] = ["candidate", `already ${MAX_PER_REPO} skills from this repo`];
    else if (added.length >= MAX_ADDED) [c.status, c.reason] = ["candidate", "weekly limit reached"];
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

  // Listed skills judged under the current questions get the same service note.
  for (const s of data.skills) if (s.judged?.prompt === JUDGE_PROMPT) s.service = s.judged.wrapper >= SERVICE_MIN;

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
