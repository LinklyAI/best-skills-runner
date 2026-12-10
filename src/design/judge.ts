import type { JevClient, JevQuestion } from "../judge/jev.js";
import { noulOf } from "../judge/jev.js";
import type { ListSlug } from "./locales.js";
import type { Judgement } from "./types.js";

/**
 * jev questions for a candidate design skill. One request per skill, three questions:
 * is it a design skill, which list does it belong to, is it only a wrapper around a
 * paid generation API.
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

const QUESTIONS: Record<string, JevQuestion> = {
  design: {
    type: "noul",
    instructions:
      "Read the skill. Is its main job to make what an AI agent produces look better visually — web pages, UI, slides, diagrams, images, motion, video, 3D or a design system?",
    criteria: {
      true: "Yes: the skill is mainly about visual design quality, layout, style or visual output of a design artifact.",
      false: "No: it is mainly about code, data, writing, text tone, testing, deployment, or general productivity, even if it touches UI.",
    },
  },
  wrapper: {
    type: "noul",
    instructions:
      "Does this skill mainly forward prompts to a third-party paid image, video or website generation API or CLI, with little design guidance of its own?",
    criteria: {
      true: "Yes: it is mostly a client for one vendor's generation service.",
      false: "No: it carries its own design rules, references, workflow or checks.",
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
    design: noulOf(r.answers.design) ?? 0,
    wrapper: noulOf(r.answers.wrapper) ?? 0,
    list: slug,
    at: new Date().toISOString().slice(0, 10),
  };
}
