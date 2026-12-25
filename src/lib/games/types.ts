export type GameSource = "local" | "wikidata" | "igdb";

/** A game as returned by an external catalog (all strings untrusted). */
export interface ExternalGame {
  source: "wikidata" | "igdb";
  wikidataId: string | null;
  igdbId: number | null;
  /** IGDB slug; Wikidata's P5794 points at it. */
  igdbSlug: string | null;
  title: string;
  description: string | null;
  /** Short platform names, best guess for the original platform first. */
  platforms: string[];
  releaseYear: number | null;
}

/** A pickable row in the submission form's game search. */
export interface GameCandidate {
  source: GameSource;
  /** Local `games.id` when the game is already in our table. */
  localId: string | null;
  wikidataId: string | null;
  igdbId: number | null;
  title: string;
  description: string | null;
  platforms: string[];
  releaseYear: number | null;
}

export type CatalogStatus = "ok" | "empty" | "error" | "disabled" | "skipped";

export interface GameSearchResult {
  results: GameCandidate[];
  status: { wikidata: CatalogStatus; igdb: CatalogStatus };
}

export class CatalogUnavailableError extends Error {}

const PLATFORM_ALIASES: Record<string, string> = {
  "nintendo gamecube": "GameCube",
  gamecube: "GameCube",
  "nintendo 64": "N64",
  "super nintendo entertainment system": "SNES",
  "super famicom": "SNES",
  "nintendo entertainment system": "NES",
  "family computer": "NES",
  famicom: "NES",
  "game boy": "Game Boy",
  "game boy color": "GBC",
  "game boy advance": "GBA",
  "nintendo ds": "DS",
  "nintendo 3ds": "3DS",
  wii: "Wii",
  "wii u": "Wii U",
  "nintendo switch": "Switch",
  playstation: "PS1",
  "playstation (console)": "PS1",
  "playstation 2": "PS2",
  "playstation 3": "PS3",
  "playstation 4": "PS4",
  "playstation portable": "PSP",
  "playstation vita": "PS Vita",
  xbox: "Xbox",
  "xbox 360": "Xbox 360",
  "xbox one": "Xbox One",
  dreamcast: "Dreamcast",
  "sega dreamcast": "Dreamcast",
  "sega saturn": "Saturn",
  "mega drive": "Genesis",
  "sega genesis": "Genesis",
  "sega mega drive/genesis": "Genesis",
  "master system": "Master System",
  "sega master system": "Master System",
  "neo geo": "Neo Geo",
  "neo geo mvs": "Neo Geo",
  "arcade video game machine": "Arcade",
  "arcade game machine": "Arcade",
  "arcade cabinet": "Arcade",
  arcade: "Arcade",
  "cp system iii": "Arcade",
  "cp system ii": "Arcade",
  "cp system": "Arcade",
  "naomi": "Arcade",
  "sega naomi": "Arcade",
  "microsoft windows": "Windows",
  "pc (microsoft windows)": "Windows",
  "ms-dos": "DOS",
  dos: "DOS",
  linux: "Linux",
  macos: "macOS",
  "classic mac os": "Mac",
  android: "Android",
  ios: "iOS",
};

/** Maps a catalog platform label to the short names used in `games.original_platform` (max 40 chars). */
export function shortPlatform(label: string): string {
  const key = label.trim().toLowerCase();
  return PLATFORM_ALIASES[key] ?? label.trim().slice(0, 40);
}

/**
 * Orders platforms so the likely original comes first: a platform named in the
 * description ("1999 arcade video game") wins, otherwise catalog order.
 */
export function rankPlatforms(labels: string[], description: string | null): string[] {
  const shorts = [...new Set(labels.map(shortPlatform).filter(Boolean))];
  const desc = description?.toLowerCase() ?? "";
  const named = shorts.find((p) => desc.includes(p.toLowerCase()));
  return named ? [named, ...shorts.filter((p) => p !== named)] : shorts;
}

/** Strips search-syntax characters so user text can't inject catalog query operators. */
export function cleanQuery(q: string): string {
  return q
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s'&.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

export function slugifyTitle(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100)
      .replace(/-+$/, "") || "game"
  );
}
