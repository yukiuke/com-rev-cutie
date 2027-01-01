import { describe, expect, it } from "vitest";
import { orList } from "@/lib/auth/providers";
import { digestToSha256 } from "@/lib/forge/types";
import { maintainerStatus } from "@/lib/submission/preview";
import type { RepoPreview } from "@/lib/forge/types";
import { cleanQuery, rankPlatforms, shortPlatform, slugifyTitle } from "@/lib/games/types";
import { canonicalizeRepoUrl, repoUrlKey } from "@/lib/repoUrl";
import {
  findVersionHints,
  guessType,
  humanizeRepoName,
  ownerSlug,
  suggest,
  suggestGameQuery,
  suggestSlug,
  suggestSummary,
} from "@/lib/submission/suggest";
import {
  createGameSchema,
  gameChoiceSchema,
  gameVersionSchema,
  mergeGamesSchema,
  submitProjectSchema,
} from "@/lib/validation/schemas";

const preview = (over: Partial<RepoPreview> = {}): RepoPreview => ({
  host: "github.com",
  owner: "doldecomp",
  repo: "melee",
  canonicalUrl: "https://github.com/doldecomp/melee",
  name: "melee",
  description: null,
  topics: [],
  license: null,
  isOpenSource: false,
  isFork: false,
  parentUrl: null,
  archived: false,
  defaultBranch: "master",
  releases: [],
  readme: null,
  ...over,
});

describe("maintainer status", () => {
  const url = "https://github.com/Owner/repo";
  it("asks to link the repo's forge only when its sign-in is configured", () => {
    expect(maintainerStatus({ forgeLogins: {} }, url, ["github"])).toBe("link_account");
    expect(maintainerStatus({ forgeLogins: {} }, url, ["gitlab"])).toBe("signin_unavailable");
    expect(maintainerStatus({ forgeLogins: {} }, url, [])).toBe("signin_unavailable");
  });

  it("checks ownership against the linked login", () => {
    expect(maintainerStatus({ forgeLogins: { github: "owner" } }, url, [])).toBe("owner");
    expect(maintainerStatus({ forgeLogins: { github: "someone" } }, url, ["github"])).toBe("not_owner");
    expect(maintainerStatus({ forgeLogins: {} }, "https://codeberg.org/owner/repo", ["github"])).toBe("unverifiable");
  });

  it("joins provider names", () => {
    expect(orList([])).toBe("");
    expect(orList(["Steam"])).toBe("Steam");
    expect(orList(["GitHub", "GitLab", "Discord", "Steam"])).toBe("GitHub, GitLab, Discord or Steam");
  });
});

describe("canonical repo URLs", () => {
  it.each([
    ["https://github.com/doldecomp/melee", "https://github.com/doldecomp/melee"],
    ["https://github.com/doldecomp/melee.git", "https://github.com/doldecomp/melee"],
    ["https://github.com/doldecomp/melee/tree/master/src?x=1#readme", "https://github.com/doldecomp/melee"],
    ["https://gitlab.com/group/sub/project/-/tree/main", "https://gitlab.com/group/sub/project"],
    ["https://codeberg.org/owner/repo/", "https://codeberg.org/owner/repo"],
  ])("%s -> %s", (input, expected) => {
    expect(canonicalizeRepoUrl(input)).toBe(expected);
  });

  it("rejects non-allowlisted URLs", () => {
    expect(canonicalizeRepoUrl("https://evil.io/owner/repo")).toBeNull();
    expect(canonicalizeRepoUrl("http://github.com/owner/repo")).toBeNull();
  });

  it("compares case-insensitively", () => {
    expect(repoUrlKey(canonicalizeRepoUrl("https://GitHub.com/DolDecomp/Melee.git")!)).toBe(
      repoUrlKey("https://github.com/doldecomp/melee"),
    );
  });
});

describe("name, slug and summary suggestions", () => {
  it("humanizes repo names", () => {
    expect(humanizeRepoName("sm64-pc_port")).toBe("SM64 PC Port");
    expect(humanizeRepoName("zeldaRet")).toBe("Zelda Ret");
  });

  it("builds slugs, with an owner-prefixed fallback", () => {
    expect(suggestSlug({ owner: "doldecomp", repo: "Melee" })).toBe("melee");
    expect(suggestSlug({ owner: "x", repo: "_" })).toBe("x");
    expect(ownerSlug({ owner: "group/sub", repo: "SF3-Rev" })).toBe("sub-sf3-rev");
  });

  it("uses the description as summary, trimmed at a word boundary", () => {
    expect(suggestSummary(null)).toBeNull();
    expect(suggestSummary("too short")).toBeNull();
    expect(suggestSummary("  A   decomp of Melee.  ")).toBe("A decomp of Melee.");
    const long = suggestSummary("word ".repeat(100))!;
    expect(long.length).toBeLessThanOrEqual(280);
    expect(long.endsWith("word…")).toBe(true);
  });
});

describe("guessType", () => {
  it("weights topics over name over description", () => {
    expect(guessType({ topics: ["decompilation"], repo: "sm64-port", description: null })).toBe("decomp");
    expect(guessType({ topics: [], repo: "sm64-port", description: "A decompilation-based PC port" })).toBe("port");
    expect(guessType({ topics: [], repo: "zelda64recomp", description: "Static recompilation of Majora's Mask" })).toBe("recomp");
  });

  it("returns null when nothing matches or on a tie", () => {
    expect(guessType({ topics: [], repo: "stuff", description: "Some code" })).toBeNull();
    expect(guessType({ topics: [], repo: "x", description: "A mod and a port" })).toBeNull();
  });
});

describe("suggestGameQuery", () => {
  it("reads 'X of <game>' from the description", () => {
    expect(
      suggestGameQuery({ description: "A decompilation of Super Smash Bros. Melee", topics: [], repo: "melee" }),
    ).toBe("Super Smash Bros");
    expect(
      suggestGameQuery({ description: "Native port of Street Fighter III 3rd Strike for Linux", topics: [], repo: "x" }),
    ).toBe("Street Fighter III 3rd Strike");
    expect(
      suggestGameQuery({ description: "Decompilation of The Legend of Zelda: Ocarina of Time", topics: [], repo: "oot" }),
    ).toBe("Legend of Zelda: Ocarina of Time");
  });

  it("falls back to a specific topic, then the stripped repo name", () => {
    expect(suggestGameQuery({ description: null, topics: ["decomp", "ocarina-of-time"], repo: "oot" })).toBe("ocarina of time");
    expect(suggestGameQuery({ description: null, topics: [], repo: "perfect-dark-port" })).toBe("perfect dark");
    expect(suggestGameQuery({ description: null, topics: [], repo: "pc-port" })).toBeNull();
  });
});

describe("findVersionHints", () => {
  it("finds revisions, regions, ROM dates and serials in order of appearance", () => {
    expect(
      findVersionHints([
        "Matches SF3 3rd Strike Rev A (990608) and the Japanese set.",
        "Targets SLUS-01234 / NTSC-U and GALE01 (v1.02).",
      ]),
    ).toEqual(["Rev A", "990608", "Japan", "SLUS-01234", "NTSC-U", "GALE01"]);
  });

  it("deduplicates, normalizes serials and caps at six", () => {
    expect(findVersionHints(["rev a, Rev A, revision A"])).toEqual(["Rev A"]);
    expect(findVersionHints(["SLUS01234"])).toEqual(["SLUS-01234"]);
    expect(findVersionHints(["USA EUR JPN PAL Asia rev 1 v1.1 NTSC-J"]).length).toBe(6);
  });

  it("ignores bare six-digit numbers and empty input", () => {
    expect(findVersionHints(["Issue 990608 was fixed", null, undefined])).toEqual([]);
  });
});

describe("suggest", () => {
  it("combines everything from a preview", () => {
    const s = suggest(
      preview({
        repo: "sf3-3rd-strike",
        description: "Decompilation of Street Fighter III: 3rd Strike (CPS3), rev B.",
        topics: ["decompilation", "cps3"],
        readme: "Built against the 990512 set.",
      }),
    );
    expect(s).toMatchObject({ name: "SF3 3rd Strike", slug: "sf3-3rd-strike", type: "decomp", versionHints: ["Rev B"] });
    expect(s.gameQuery).toBe("Street Fighter III: 3rd Strike");
  });
});

describe("catalog helpers", () => {
  it("maps platform labels to short names", () => {
    expect(shortPlatform("Nintendo GameCube")).toBe("GameCube");
    expect(shortPlatform("CP System III")).toBe("Arcade");
    expect(shortPlatform("Commodore 64")).toBe("Commodore 64");
  });

  it("ranks the platform named in the description first", () => {
    expect(rankPlatforms(["PlayStation 2", "Dreamcast", "arcade video game machine"], "1999 arcade fighting game")).toEqual([
      "Arcade",
      "PS2",
      "Dreamcast",
    ]);
    expect(rankPlatforms(["Wii", "Nintendo GameCube", "GameCube"], null)).toEqual(["Wii", "GameCube"]);
  });

  it("strips search operators from queries", () => {
    expect(cleanQuery('haswbstatement:P31=Q5 "x"; drop')).toBe("haswbstatement P31 Q5 x drop");
    expect(cleanQuery("  Street   Fighter III: 3rd Strike ")).toBe("Street Fighter III 3rd Strike");
    expect(cleanQuery("Ratchet & Clank")).toBe("Ratchet & Clank");
  });

  it("slugifies titles", () => {
    expect(slugifyTitle("Street Fighter III: 3rd Strike")).toBe("street-fighter-iii-3rd-strike");
    expect(slugifyTitle("Pokémon Red & Blue")).toBe("pokemon-red-and-blue");
    expect(slugifyTitle("???")).toBe("game");
  });

  it("parses GitHub asset digests", () => {
    const hex = "a".repeat(64);
    expect(digestToSha256(`sha256:${hex.toUpperCase()}`)).toBe(hex);
    expect(digestToSha256("sha512:abc")).toBeNull();
    expect(digestToSha256(null)).toBeNull();
  });
});

describe("submission schemas", () => {
  const base = {
    game: { kind: "wikidata", qid: "Q5230754", platform: "Arcade" },
    slug: "sf3-decomp",
    name: "SF3 Decomp",
    summary: "Decompilation of 3rd Strike.",
    type: "decomp",
    repoUrl: "https://github.com/owner/sf3",
    isAssetFree: true,
    aiAssistedTag: false,
  };

  it("accepts a submission and collapses game version whitespace", () => {
    const parsed = submitProjectSchema.parse({ ...base, gameVersion: "  Rev A   (990608) " });
    expect(parsed.gameVersion).toBe("Rev A (990608)");
    expect(submitProjectSchema.parse({ ...base, gameVersion: "   " }).gameVersion).toBeUndefined();
  });

  it("requires explicit asset and AI answers and ignores client isOpenSource", () => {
    expect(submitProjectSchema.safeParse({ ...base, isAssetFree: undefined }).success).toBe(false);
    expect(submitProjectSchema.safeParse({ ...base, isOpenSource: true }).success).toBe(false);
  });

  it("rejects markup and overlong game versions", () => {
    expect(gameVersionSchema.safeParse("<script>").success).toBe(false);
    expect(gameVersionSchema.safeParse("x".repeat(81)).success).toBe(false);
    expect(gameVersionSchema.safeParse("Japan / USA, SLUS-01234 #2").success).toBe(true);
  });

  it("validates game choices", () => {
    expect(gameChoiceSchema.safeParse({ kind: "wikidata", qid: "Q0" }).success).toBe(false);
    expect(gameChoiceSchema.safeParse({ kind: "igdb", id: -1 }).success).toBe(false);
    expect(gameChoiceSchema.safeParse({ kind: "local", id: "not-a-uuid" }).success).toBe(false);
    expect(gameChoiceSchema.safeParse({ kind: "igdb", id: 1234 }).success).toBe(true);
  });

  it("normalizes admin game fields", () => {
    const g = createGameSchema.parse({ title: " SF3 ", originalPlatform: "Arcade", releaseYear: "", wikidataId: "q5230754", igdbId: "" });
    expect(g).toMatchObject({ title: "SF3", releaseYear: null, wikidataId: "Q5230754", igdbId: null });
    expect(createGameSchema.safeParse({ ...g, releaseYear: "1999", wikidataId: "P31", igdbId: "" }).success).toBe(false);
    const id = "5b0c9a8e-0f6e-4f8e-9a8e-0f6e4f8e9a8e";
    expect(mergeGamesSchema.safeParse({ sourceId: id, targetId: id }).success).toBe(false);
  });
});
