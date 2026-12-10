import { env } from "../lib/env.js";
import { describeHttpError, sleep } from "../lib/http.js";
import { LANGS, type Lang } from "./types.js";

/**
 * Writes the one-sentence description of a skill in every README language.
 *
 * New skills get an English sentence written from SKILL.md; skills that already have
 * one get only the missing translations, so a sentence a person edited is never
 * rewritten.
 */

export const DEFAULT_TEXT_MODEL = "anthropic/claude-haiku-5.5";

// OpenRouter app attribution (team rule: X-Title starts with "Linkly AI").
const APP_HEADERS = {
  "HTTP-Referer": "https://github.com/LinklyAI/awesome-ai-design-skills",
  "X-Title": "Linkly AI awesome-ai-design-skills",
};

const SYSTEM = `You write one-line descriptions for an awesome list of AI agent design skills. Return JSON only.

Rules for every sentence:
- One sentence ending with a full stop. A new English sentence is at most 150 characters; when an English sentence is given, translate it as it is, whatever its length.
- Say what the skill makes or improves. Start with a verb or a noun phrase, not with the skill's name.
- Plain and neutral: no hype, no marketing words, no emoji, no install counts or stars.
- Keep product names, people's names, file names and code in their original Latin spelling; do not transliterate them.
- Translations are natural in each language, not word for word.

Return exactly: {"en":"","zh":"","ja":"","es":"","fr":"","ru":""}`;

export interface TextClient {
  model: string;
  write(input: { name: string; markdown?: string; listing?: string; existing: Partial<Record<Lang, string>> }): Promise<Partial<Record<Lang, string>>>;
}

function parse(text: string): Record<Lang, string> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in reply");
  const data = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  const out = {} as Record<Lang, string>;
  for (const lang of LANGS) {
    const v = data[lang];
    if (typeof v !== "string" || !v.trim()) throw new Error(`missing ${lang}`);
    out[lang] = v.trim();
  }
  return out;
}

export function textClient(): TextClient | null {
  const apiBase = env("LLM_API_BASE");
  const apiKey = env("LLM_API_KEY");
  if (!apiBase || !apiKey) return null;
  const model = env("DESIGN_TEXT_MODEL") ?? DEFAULT_TEXT_MODEL;
  const url = `${apiBase.replace(/\/+$/, "")}/chat/completions`;

  const write: TextClient["write"] = async ({ name, markdown, listing, existing }) => {
    const user = existing.en
      ? `Skill: ${name}\nEnglish description (keep it exactly as the "en" value and translate it):\n${existing.en}`
      : [`Skill: ${name}`, listing ? `Listing: ${listing}` : "", "SKILL.md:", (markdown ?? "").slice(0, 12_000)].filter(Boolean).join("\n\n");
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...APP_HEADERS },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 2000,
            messages: [
              { role: "system", content: SYSTEM },
              { role: "user", content: user },
            ],
          }),
          signal: AbortSignal.timeout(90_000),
        });
        if (!res.ok) throw new Error(await describeHttpError(res));
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const reply = data.choices?.[0]?.message?.content ?? "";
        let all: Record<Lang, string>;
        try {
          all = parse(reply);
        } catch (err) {
          throw new Error(`${String(err)}; reply starts: ${reply.slice(0, 160).replace(/\s+/g, " ")}`);
        }
        // Never overwrite a sentence that already exists.
        const out: Partial<Record<Lang, string>> = {};
        for (const lang of LANGS) if (!existing[lang]) out[lang] = all[lang];
        return out;
      } catch (err) {
        lastErr = err;
        await sleep(1_000 * 2 ** attempt);
      }
    }
    throw new Error(`text ${name}: ${String(lastErr)}`);
  };

  return { model, write };
}
