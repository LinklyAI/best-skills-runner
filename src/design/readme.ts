/**
 * Renders the generated block of every awesome-ai-design-skills README from
 * data/skills.json. Only the text between the LIST markers is replaced, so the
 * hand-written prose around it is never touched.
 *
 * Usage: tsx src/design/readme.ts <path-to-awesome-repo>
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { LOCALES, type Locale } from "./locales.js";
import type { DesignData, DesignSkill, Lang } from "./types.js";

const START = "<!-- LIST:START -->";
const END = "<!-- LIST:END -->";

/** 1234 -> "1.2k", 1234567 -> "1.2M". */
export function compact(n: number | null | undefined): string | undefined {
  if (n == null || n <= 0) return undefined;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${trim(n / 1000)}k`;
  return `${trim(n / 1_000_000)}M`;
}

function trim(x: number): string {
  return x >= 100 ? String(Math.round(x)) : x.toFixed(1).replace(/\.0$/, "");
}

/** GitHub's heading anchor: lower-case, punctuation dropped, spaces to hyphens. */
export function anchor(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

/** Table cell text: pipes escaped, line breaks flattened. */
function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
}

/** skills.sh installs; otherwise ClawHub or SkillHub, named, since counts are never added across registries. */
function installsCell(skill: DesignSkill): string {
  const sh = compact(skill.installs.skills_sh);
  if (sh) return sh;
  const ch = compact(skill.installs.clawhub);
  if (ch) return `${ch} (ClawHub)`;
  const shub = compact(skill.installs.skillhub);
  return shub ? `${shub} (SkillHub)` : "";
}

/** The catalog stores canonical English links. Keep the published path, including aliases. */
function previewLink(url: string, locale: Locale): string {
  const root = "https://ai-design-skills.linklyai.page/";
  if (locale.code === "en" || !url.startsWith(root)) return url;
  const prefix = locale.code === "zh" ? "zh-cn" : locale.code;
  return root + prefix + "/" + url.slice(root.length);
}

export function renderBlock(data: DesignData, locale: Locale): string {
  const sections = data.lists
    .map((slug) => ({
      slug,
      title: locale.titles[slug],
      skills: data.skills
        .filter((s) => s.primary === slug && s.url)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
    }))
    .filter((s) => s.skills.length > 0);

  const out: string[] = [];
  out.push(`## ${locale.contents}`, "");
  for (const s of sections) out.push(`- [${s.title}](#${anchor(s.title)})`);
  out.push("");
  const c = locale.columns;
  for (const s of sections) {
    out.push(`## ${s.title}`, "");
    out.push(`| ${c.skill} | ${c.about} | ${c.stars} | ${c.installs} | ${c.popularity} | ${c.preview} |`, "| --- | --- | ---: | ---: | ---: | --- |");
    for (const skill of s.skills) {
      const desc = skill.description[locale.code as Lang] ?? skill.description.en ?? "";
      const service = skill.service ? locale.service : "";
      const preview = skill.preview ? `[${locale.viewPreview}](${previewLink(skill.preview, locale)})` : "";
      out.push(`| [${cell(skill.name)}](${skill.url}) | ${cell(desc + service)} | ${compact(skill.stars) ?? ""} | ${installsCell(skill)} | ${skill.score == null ? "" : Math.round(skill.score)} | ${preview} |`);
    }
    out.push("");
  }
  out.push(`<sub>${locale.lastUpdated(data.updated)}</sub>`);
  return `${START}\n${out.join("\n")}\n${END}`;
}

export function renderReadmes(repoDir: string): string[] {
  const data = JSON.parse(readFileSync(join(repoDir, "data/skills.json"), "utf8")) as DesignData;
  const written: string[] = [];
  for (const locale of LOCALES) {
    const file = join(repoDir, locale.file);
    if (!existsSync(file)) {
      console.warn(`[design] skip ${locale.code}: ${locale.file} not found`);
      continue;
    }
    const text = readFileSync(file, "utf8");
    const a = text.indexOf(START);
    const b = text.indexOf(END);
    if (a < 0 || b < a) throw new Error(`${locale.file}: LIST markers missing or out of order`);
    const next = text.slice(0, a) + renderBlock(data, locale) + text.slice(b + END.length);
    if (next !== text) writeFileSync(file, next);
    written.push(locale.file);
  }
  return written;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("usage: tsx src/design/readme.ts <path-to-awesome-repo>");
    process.exit(2);
  }
  console.log(`[design] rendered ${renderReadmes(dir).join(", ")}`);
}
