import type { JevClient, JevQuestion } from "../judge/jev.js";
import { noulOf } from "../judge/jev.js";
import type { ListSlug } from "./locales.js";
import type { Judgement } from "./types.js";

/**
 * jev questions for a candidate design skill. One request per skill, four questions:
 * does it make or improve something visual, does it work through a hosted service (a
 * note on the list, not a reason to leave it out), does it only operate an office app's
 * documents, which list does it belong to. The wording and the thresholds in main.ts were
 * calibrated together against a hand-labelled sample; change them together.
 */

export const LIST_CRITERIA: Record<ListSlug, string> = {
  frontend: "Websites, landing pages, web app UI and frontend components: layout, typography, visual style of HTML/CSS/React output.",
  review: "Reviewing, critiquing, auditing or polishing an existing UI: design QA, accessibility checks, removing the generic AI look.",
  "design-system": "Design systems, design tokens, DESIGN.md files, themes, brand identity and brand guidelines, color and type systems.",
  animation: "Animation and motion in interfaces: transitions, micro-interactions, GSAP, CSS or JS motion, animated GIFs.",
  slides: "Slide decks and presentations (PPTX, HTML slides, Keynote-style), and designed documents or reports.",
  diagrams: "Diagrams: flowcharts, architecture diagrams, Mermaid, Excalidraw, draw.io, canvases, technical illustrations.",
  images: "Static images: posters, infographics, illustrations, covers, thumbnails, logos, icons, SVG, generative art.",
  video: "Video: making, editing or rendering videos and motion graphics (Remotion, HyperFrames and similar).",
  apple: "Apple-style and mobile app UI: iOS/macOS design, Human Interface Guidelines, SwiftUI, React Native or Flutter app screens.",
  dataviz: "Charts, dashboards and data visualization.",
  "3d": "3D: three.js/WebGL scenes, Blender, CAD, 3D models.",
};

// Bump when the questions change, so earlier verdicts are judged again.
export const JUDGE_PROMPT = 4;

const QUESTIONS: Record<string, JevQuestion> = {
  fit: {
    type: "noul",
    instructions:
      "Read the skill. Is its main job to help an AI agent make or improve something people look at: web or app UI, slides, diagrams, charts, images, illustrations, logos, animation, video, 3D scenes or CAD models, or a design system? Skills built around a tool, library or file format for making these (for example a video framework, an animation library, a slide format, a diagram tool or a 3D tool) count when the output is the visual itself.",
    criteria: {
      true: "Yes: the skill's output is a visual artifact, or it reviews, styles or improves one.",
      false:
        "No: it is mainly about backend code, data, infrastructure, monitoring, writing, research, filling existing templates with data, documents where the look does not matter, file conversion, general productivity, or developer tooling around UI code (component previews, API deprecation checks, pull-request summaries), even if it mentions UI.",
    },
  },
  wrapper: {
    type: "noul",
    instructions:
      "Is this skill mainly a client for one vendor's hosted service or app (an image, video, avatar, design or website generator, or an office app such as an online slides or docs editor, reached through that vendor's API, CLI or MCP server, usually with an API key or sign-in), so that most of its text covers setup, commands and parameters rather than how to make the result look good?",
    criteria: {
      true: "Yes: the vendor's service produces the result; take away the service and the skill cannot make anything, however much design vocabulary it uses in prompts.",
      false:
        "No: the agent makes the artifact itself, or the skill carries substantial design rules, styles, layouts or review steps of its own even if it calls a generator.",
    },
  },
  office: {
    type: "noul",
    instructions:
      "Is this skill mainly about operating an office or productivity app's documents through its API, CLI or MCP server (creating, reading, editing, sharing or deleting slides, docs, sheets or pages in an online editor), with no guidance of its own on how they should look?",
    criteria: {
      true: "Yes: it covers commands, permissions and file operations in that app; how the result looks is left to defaults.",
      false:
        "No: it makes or styles the visual itself, or carries layout, style or review guidance, even if it publishes or stores the result in an app or service.",
    },
  },
  list: {
    type: "choice",
    instructions: "Which list fits this skill best, by what it mainly helps make?",
    criteria: LIST_CRITERIA,
  },
};

const MAX_MARKDOWN = 12_000;

export async function judgeSkill(
  jev: JevClient,
  input: { name: string; listing?: string; markdown: string; hash: string },
): Promise<Judgement> {
  const state = { skill: input.name, listing: input.listing ?? "", skill_md: input.markdown.slice(0, MAX_MARKDOWN) };
  const r = await jev.ask(state, QUESTIONS);
  const list = r.answers.list;
  const slug = list?.type === "choice" && list.choice in LIST_CRITERIA ? (list.choice as ListSlug) : "frontend";
  return {
    model: r.model,
    hash: input.hash,
    prompt: JUDGE_PROMPT,
    fit: noulOf(r.answers.fit) ?? 0,
    wrapper: noulOf(r.answers.wrapper) ?? 0,
    office: noulOf(r.answers.office) ?? 0,
    list: slug,
    at: new Date().toISOString().slice(0, 10),
  };
}
