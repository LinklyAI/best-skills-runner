import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCALES } from "../src/design/locales.js";
import { anchor, compact, renderBlock } from "../src/design/readme.js";
import type { DesignData } from "../src/design/types.js";

test("compact formats counts", () => {
  assert.equal(compact(undefined), undefined);
  assert.equal(compact(0), undefined);
  assert.equal(compact(369), "369");
  assert.equal(compact(95_935), "95.9k");
  assert.equal(compact(124_848), "125k");
  assert.equal(compact(1_234_512), "1.2M");
});

test("anchor matches GitHub heading ids", () => {
  assert.equal(anchor("Websites & Frontend UI"), "websites--frontend-ui");
  assert.equal(anchor("图片、海报与 Logo"), "图片海报与-logo");
});

const data: DesignData = {
  updated: "2026-12-10",
  lists: ["frontend", "slides"],
  skills: [
    { id: "a/b/low", name: "low", url: "https://github.com/a/b", repo: null, install: null, description: { en: "Low one." }, lists: ["frontend"], primary: "frontend", stars: 10, installs: {}, updated: null, license: null, official: false, images: [], demo: null, score: 10 },
    { id: "a/b/high", name: "high", url: "https://github.com/a/b", repo: null, install: null, description: { en: "High one.", zh: "高的。" }, lists: ["frontend"], primary: "frontend", stars: 2000, installs: { skills_sh: 5000 }, updated: null, license: null, official: false, images: [], demo: null, score: 90 },
    { id: "x", name: "nourl", url: null, repo: null, install: null, description: { en: "Hidden." }, lists: ["slides"], primary: "slides", stars: null, installs: {}, updated: null, license: null, official: false, images: [], demo: null, score: 50 },
  ],
};

test("renderBlock orders by score, skips empty lists and entries without a link", () => {
  const en = renderBlock(data, LOCALES[0]!);
  assert.ok(en.indexOf("[high]") < en.indexOf("[low]"));
  assert.ok(en.includes("| Skill | What it does | Stars | Installs | Popularity | Preview |"));
  assert.ok(en.includes("| [high](https://github.com/a/b) | High one. | 2k | 5k | 90 |"));
  assert.ok(!en.includes("nourl"));
  assert.ok(!en.includes("## Slides"));
});

test("renderBlock falls back to English when a translation is missing", () => {
  const zh = renderBlock(data, LOCALES.find((l) => l.code === "zh")!);
  assert.ok(zh.includes("| [high](https://github.com/a/b) | 高的。 | 2k | 5k | 90 |"));
  assert.ok(zh.includes("| [low](https://github.com/a/b) | Low one. | 10 |  | 10 |"));
});

test("renderBlock notes skills that need a hosted service", () => {
  const withService: DesignData = { ...data, skills: data.skills.map((s) => (s.name === "low" ? { ...s, service: true } : s)) };
  const en = renderBlock(withService, LOCALES[0]!);
  assert.ok(en.includes("| [low](https://github.com/a/b) | Low one. Needs an account with a hosted service. | 10 |  | 10 |"));
  assert.ok(en.includes("| [high](https://github.com/a/b) | High one. | 2k | 5k | 90 |"));
});

test("renderBlock escapes pipes and names the registry of non-skills.sh counts", () => {
  const odd: DesignData = {
    ...data,
    skills: [{ ...data.skills[0]!, description: { en: "A | B." }, installs: { clawhub: 12_000 } }],
  };
  const en = renderBlock(odd, LOCALES[0]!);
  assert.ok(en.includes("| A \\| B. | 10 | 12k (ClawHub) | 10 |"));
});

test("each locale links to its translated preview and leaves unpublished entries blank", () => {
  const preview = "https://ai-design-skills.linklyai.page/apple/ui-ux-pro-max";
  const skills = [
    { ...data.skills[0]!, demo: "https://example.com/demo" },
    { ...data.skills[1]!, name: "ui-ux-pro-max", preview },
  ];
  for (const locale of LOCALES) {
    const rows = renderBlock({ ...data, skills }, locale).split("\n").filter((line) => line.startsWith("|"));
    assert.ok(rows[0]?.endsWith(`| ${locale.columns.preview} |`));
    assert.equal(rows[1], "| --- | --- | ---: | ---: | ---: | --- |");
    const prefixes: Record<string, string> = { en: "", zh: "zh-cn/", ja: "ja/", es: "es/", fr: "fr/", ru: "ru/" };
    const url = `https://ai-design-skills.linklyai.page/${prefixes[locale.code]}apple/ui-ux-pro-max`;
    assert.ok(rows[2]?.endsWith(`| [${locale.viewPreview}](${url}) |`));
    assert.ok(rows[3]?.endsWith("| 10 |  |"));
  }
});
