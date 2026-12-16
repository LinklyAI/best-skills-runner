import type { ListSlug } from "./locales.js";

export const LANGS = ["en", "zh", "ja", "es", "fr", "ru"] as const;
export type Lang = (typeof LANGS)[number];

export interface Installs {
  /** skills.sh all-time installs (bundle-level: installing a repo counts every skill in it). */
  skills_sh?: number | null;
  /** skills.sh installs since the previous weekly run. */
  skills_sh_week?: number | null;
  /** skills.sh installs at the previous run, to compute skills_sh_week. */
  skills_sh_prev?: number | null;
  /** Date of skills_sh_prev, YYYY-MM-DD. */
  skills_sh_prev_at?: string | null;
  clawhub?: number | null;
  skillhub?: number | null;
}

export interface Judgement {
  model: string;
  /** sha256 of the SKILL.md that was judged; a new hash means a new judgement. */
  hash: string;
  /** Version of the questions in judge.ts; a different version means a new judgement. */
  prompt?: number;
  /** P(the skill's main job is making or improving something people look at). */
  fit?: number;
  /** Older question (prompt 1): P(the skill is mainly about visual design quality). */
  design?: number;
  /** P(the skill mainly works through one vendor's hosted service). Shown as a note, never a reason to leave a skill out. */
  wrapper: number;
  /** P(the skill only operates an office app's documents through its API). */
  office?: number;
  list: ListSlug;
  at: string;
}

export interface DesignSkill {
  id: string;
  name: string;
  url: string | null;
  repo: string | null;
  /** SKILL.md path inside the repo. */
  path?: string | null;
  install: string | null;
  description: Partial<Record<Lang, string>>;
  lists: ListSlug[];
  primary: ListSlug;
  stars: number | null;
  installs: Installs;
  updated: string | null;
  license: string | null;
  official: boolean;
  images: string[];
  demo: string | null;
  /** Published gallery detail page, independent of the upstream demo. */
  preview?: string;
  score: number | null;
  judged?: Judgement;
  /** Needs an account with a hosted service; the READMEs say so next to the entry. */
  service?: boolean;
}

export interface DesignData {
  updated: string;
  lists: ListSlug[];
  skills: DesignSkill[];
}

/** A skill the weekly search found that is not (yet) on the list. */
export interface Candidate extends DesignSkill {
  /** "excluded" is set by hand after review: the pipeline never judges or lists the skill again. */
  status: "candidate" | "rejected" | "excluded";
  /** Why it is not listed, in a few words. */
  reason: string;
  first_seen: string;
}

export interface CandidateData {
  updated: string;
  candidates: Candidate[];
}
