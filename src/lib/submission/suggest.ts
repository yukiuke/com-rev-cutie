import { PROJECT_TYPES } from "@/lib/constants";
import type { RepoPreview } from "@/lib/forge/types";

export type ProjectType = (typeof PROJECT_TYPES)[number];

export interface Suggestions {
  name: string;
  slug: string;
  /** Null when the repo has no usable description (the form then asks for one). */
  summary: string | null;
  type: ProjectType | null;
  gameQuery: string | null;
  versionHints: string[];
}

const SUMMARY_MAX = 280;
const SLUG_MAX = 140;

/** "sm64-pc_port" -> "SM64 PC Port". Short tokens with digits are treated as acronyms. */
export function humanizeRepoName(repo: string): string {
  const words = repo
    .replace(/\.git$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[\s._-]+/)
    .filter(Boolean);
  return words
    .map((w) => {
      if (/^\d+(?:st|nd|rd|th)$/i.test(w)) return w.toLowerCase();
      if (/\d/.test(w) && w.length <= 5) return w.toUpperCase();
      if (/^(pc|n64|gc|ps[1-5p]|gba|nds|snes|nes)$/i.test(w)) return w.toUpperCase();
      return w[0]!.toUpperCase() + w.slice(1);
    })
    .join(" ")
    .slice(0, 200);
}

export function slugFrom(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
}

export function suggestSlug(preview: Pick<RepoPreview, "owner" | "repo">): string {
  const slug = slugFrom(preview.repo);
  return slug.length >= 2 ? slug : slugFrom(`${preview.owner}-${preview.repo}`) || "project";
}

/** Alternative used when the plain slug is taken: prefix the repo owner. */
export function ownerSlug(preview: Pick<RepoPreview, "owner" | "repo">): string {
  return slugFrom(`${preview.owner.split("/").at(-1)}-${preview.repo}`);
}

export function suggestSummary(description: string | null): string | null {
  if (!description) return null;
  const text = description.replace(/\s+/g, " ").trim();
  if (text.length < 10) return null;
  if (text.length <= SUMMARY_MAX) return text;
  const cut = text.slice(0, SUMMARY_MAX - 1);
  const atWord = cut.slice(0, cut.lastIndexOf(" ")).trimEnd();
  return `${atWord.length > 200 ? atWord : cut}…`;
}

const TYPE_PATTERNS: Record<ProjectType, RegExp> = {
  decomp: /\b(?:decomp(?:ilation|iled|ile)?s?|disassembl(?:y|ies|ed))\b/gi,
  recomp: /\b(?:recomp(?:ilation|iled|ile)?s?|n64recomp|static[ -]recomp\w*)\b/gi,
  port: /\b(?:ports?|ported|source[ -]port|native[ -]port|pc[ -]port)\b/gi,
  mod: /\b(?:mods?|modding|modpack|rom ?hacks?|romhack|texture[ -]pack)\b/gi,
  plugin: /\b(?:plug-?ins?|add-?ons?|extensions?|overlays?)\b/gi,
};

const count = (re: RegExp, text: string) => (text.match(re) ?? []).length;

/**
 * Weighted keyword vote: topics count 3, repo name 2, description 1. Returns
 * null on a tie or when nothing matches, so the user picks.
 */
export function guessType(preview: Pick<RepoPreview, "topics" | "repo" | "description">): ProjectType | null {
  const topics = preview.topics.join(" ").replace(/-/g, " ");
  const name = preview.repo.replace(/[-_.]/g, " ");
  const desc = preview.description ?? "";
  const scores = PROJECT_TYPES.map((t) => {
    const re = TYPE_PATTERNS[t];
    return { t, score: 3 * count(re, topics) + 2 * count(re, name) + count(re, desc) };
  }).sort((a, b) => b.score - a.score);
  const [first, second] = scores;
  if (!first || first.score === 0 || first.score === second?.score) return null;
  return first.t;
}

const GENERIC_TOPICS = new Set([
  "decomp",
  "decompilation",
  "recomp",
  "recompilation",
  "reverse-engineering",
  "reverse-engineering-game",
  "port",
  "pc-port",
  "mod",
  "modding",
  "plugin",
  "game",
  "games",
  "video-game",
  "videogame",
  "emulation",
  "emulator",
  "matching",
  "c",
  "cpp",
  "c-plus-plus",
  "rust",
  "python",
  "assembly",
  "mips",
  "powerpc",
  "n64",
  "gamecube",
  "wii",
  "ps1",
  "ps2",
  "psx",
  "gba",
  "nds",
  "snes",
  "arcade",
  "cps3",
  "hacktoberfest",
]);

const OF_PATTERN =
  /\b(?:decompilation|decomp|disassembly|recompilation|recomp|port|mod|plugin|remake|hack|overlay)\s+(?:of|for)\s+(?:the\s+)?(.+?)(?=[.,;!?()[\]]|\s+(?:for|to|on|by|brought|with|that|which|using|into|from|in)\s|$)/i;

/** Best-effort game title to seed the catalog search. */
export function suggestGameQuery(preview: Pick<RepoPreview, "description" | "topics" | "repo">): string | null {
  const fromDesc = preview.description?.match(OF_PATTERN)?.[1]?.trim();
  if (fromDesc && fromDesc.length >= 3) return fromDesc.slice(0, 100);

  const topic = preview.topics.find((t) => !GENERIC_TOPICS.has(t) && t.includes("-") && t.length >= 6);
  if (topic) return topic.replace(/-/g, " ").slice(0, 100);

  const stripped = preview.repo
    .replace(/[-_.]+/g, " ")
    .replace(/\b(?:decomp\w*|recomp\w*|port|pc|mod|plugin|native|src|source)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length >= 3 ? stripped.slice(0, 100) : null;
}

const REGION_WORDS: Array<[RegExp, string]> = [
  [/\bNTSC-U(?:\/C)?\b/g, "NTSC-U"],
  [/\bNTSC-J\b/g, "NTSC-J"],
  [/\bNTSC-K\b/g, "NTSC-K"],
  [/\bPAL\b/g, "PAL"],
  [/\b(?:USA|US)\b/g, "USA"],
  [/\bNorth Americ(?:a|an)\b/gi, "USA"],
  [/\b(?:JPN|JP)\b/g, "Japan"],
  [/\bJapan(?:ese)?\b/gi, "Japan"],
  [/\b(?:EUR|EU)\b/g, "Europe"],
  [/\bEurope(?:an)?\b/gi, "Europe"],
  [/\bAsia(?:n)?\b/gi, "Asia"],
];

/**
 * Region / revision / ROM-set / serial mentions, as suggestion chips for the
 * game version field. Order of first appearance, deduplicated, at most 6.
 */
export function findVersionHints(texts: Array<string | null | undefined>): string[] {
  const text = texts.filter(Boolean).join("\n").slice(0, 12_000);
  const found: Array<{ at: number; label: string }> = [];
  const add = (at: number, label: string) => found.push({ at, label });

  for (const m of text.matchAll(/\brev(?:ision)?\.?\s?([A-Z]|[0-9]{1,2})\b/gi)) {
    add(m.index, `Rev ${m[1]!.toUpperCase()}`);
  }
  for (const [re, label] of REGION_WORDS) {
    for (const m of text.matchAll(re)) add(m.index, label);
  }
  for (const m of text.matchAll(/\b(?:version|ver\.?|v)\s?(\d\.\d{1,2}[a-z]?)\b/gi)) {
    add(m.index, `v${m[1]}`);
  }
  // Arcade ROM set dates (YYMMDD), only when parenthesised or labelled.
  for (const m of text.matchAll(
    /(?:\(|\b(?:rom|set|build|date|version|ver)\s?[:#]?\s?)((?:9\d|0\d)(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))\b/gi,
  )) {
    add(m.index, m[1]!);
  }
  for (const m of text.matchAll(
    /\b((?:SLUS|SCUS|SLES|SCES|SLPS|SLPM|SCPS|SLKA)-?\d{5}|(?:BLUS|BLES|BCUS|BCES|BLJM|BCJS)\d{5}|CUSA\d{5}|(?:NUS|DOL|RVL|AGB|NTR)-[A-Z0-9]{3,4}(?:-[A-Z]{3})?|G[A-Z0-9]{2}[EJP]\d{2})\b/g,
  )) {
    add(m.index, m[1]!.replace(/^(S[LC][UEPK][SMA])(\d)/, "$1-$2"));
  }

  const out: string[] = [];
  for (const { label } of found.sort((a, b) => a.at - b.at)) {
    if (!out.includes(label)) out.push(label);
    if (out.length >= 6) break;
  }
  return out;
}

export function suggest(preview: RepoPreview): Suggestions {
  return {
    name: humanizeRepoName(preview.repo),
    slug: suggestSlug(preview),
    summary: suggestSummary(preview.description),
    type: guessType(preview),
    gameQuery: suggestGameQuery(preview),
    versionHints: findVersionHints([preview.description, preview.topics.join(" "), preview.readme]),
  };
}
