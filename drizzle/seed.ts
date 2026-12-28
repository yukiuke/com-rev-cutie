/**
 * Sample data for local development. Projects, users, and reviews are
 * fictional. Forge logins and repository owners use a `sample-` prefix
 * (e.g. `github.com/sample-decomp-dolphin/...`), and unclaimed projects live
 * under a placeholder `sample-fgc` org.
 */
import { createHash } from "node:crypto";
import { sql as dsql } from "drizzle-orm";
import {
  accounts,
  games,
  projectReleases,
  projects,
  projectScoreHistory,
  reviews,
  securityReports,
  users,
  type CpuArch,
  type ProjectType,
  type TargetOs,
  type VerificationTier,
} from "./schema";
import { db, sql } from "../src/lib/db";
import { toStoredWeight, userTrustWeight, accountAgeDays } from "../src/lib/scoring/weights";
import { recalculateProject } from "../src/worker/jobs/recalculateScores";
import type { ProjectSummary } from "../src/lib/scoring/aggregate";
import { dailyWindow, todayUtc } from "../src/lib/scoring/history";
import type { REVIEW_TAGS } from "../src/lib/constants";

type Tag = (typeof REVIEW_TAGS)[number];

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(0xf6c);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)] as T;
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const clampRating = (v: number) => Math.min(5, Math.max(1, Math.round(v * 2) / 2));
const round2 = (v: number) => Math.round(v * 100) / 100;
const walk = (prev: number, target: number) =>
  Math.min(100, Math.max(0, prev + (target - prev) * 0.08 + (rand() - 0.5) * 4));

const HISTORY_DAYS = 90;
const THREAT_DAYS_AGO = 20;

const GAMES = [
  { slug: "super-smash-bros-melee", title: "Super Smash Bros. Melee", originalPlatform: "GameCube", releaseYear: 2001 },
  { slug: "super-smash-bros-64", title: "Super Smash Bros.", originalPlatform: "N64", releaseYear: 1999 },
  { slug: "street-fighter-iii-3rd-strike", title: "Street Fighter III: 3rd Strike", originalPlatform: "Arcade", releaseYear: 1999 },
];

const USERS: { username: string; tier: VerificationTier; provider: string | null; ageDays: number; repos: number }[] = [
  { username: "decomp_dolphin", tier: "tier_3_maintainer", provider: "github", ageDays: 2400, repos: 48 },
  { username: "n64_recomp_rin", tier: "tier_3_maintainer", provider: "github", ageDays: 1800, repos: 31 },
  { username: "frame_data_fae", tier: "tier_3_maintainer", provider: "gitlab", ageDays: 1300, repos: 12 },
  { username: "rollback_rae", tier: "tier_2_developer", provider: "github", ageDays: 1100, repos: 22 },
  { username: "shader_sora", tier: "tier_2_developer", provider: "gitlab", ageDays: 640, repos: 9 },
  { username: "wavedash_wren", tier: "tier_2_developer", provider: "github", ageDays: 90, repos: 4 },
  { username: "parry_pixel", tier: "tier_1_community", provider: "discord", ageDays: 900, repos: 0 },
  { username: "combo_kit", tier: "tier_1_community", provider: "discord", ageDays: 400, repos: 0 },
  { username: "steamdeck_sam", tier: "tier_1_community", provider: "discord", ageDays: 220, repos: 0 },
  { username: "netplay_nyx", tier: "tier_1_community", provider: "discord", ageDays: 60, repos: 0 },
  { username: "local_lucy", tier: "tier_1_community", provider: "discord", ageDays: 30, repos: 0 },
  { username: "new_challenger", tier: "tier_0_unverified", provider: null, ageDays: 5, repos: 0 },
  { username: "fresh_scrub", tier: "tier_0_unverified", provider: null, ageDays: 2, repos: 0 },
];

interface ProjectSeed {
  slug: string;
  game: string;
  parent?: string;
  maintainer?: string;
  name: string;
  summary: string;
  type: ProjectType;
  repo: string;
  isOpenSource: boolean;
  hasCiBuilds: boolean;
  isAssetFree: boolean;
  aiAssistedTag: boolean;
  lastCommitDays: number;
  releases: { tag: string; days: number; vt: number | null }[];
  profile: { perf: number; orig: number; comp: number; setup: number };
  tags: Tag[];
  reviewCount: number;
}

const PROJECTS: ProjectSeed[] = [
  {
    slug: "melee-decomp",
    game: "super-smash-bros-melee",
    maintainer: "decomp_dolphin",
    name: "Melee Decompilation",
    summary: "Matching C decompilation of Melee NTSC 1.02. Byte-identical builds verified in CI against the original DOL.",
    type: "decomp",
    repo: "https://github.com/sample-decomp-dolphin/melee-decomp",
    isOpenSource: true,
    hasCiBuilds: true,
    isAssetFree: true,
    aiAssistedTag: false,
    lastCommitDays: 1,
    releases: [
      { tag: "v0.8.0", days: 210, vt: 0 },
      { tag: "v0.9.0", days: 95, vt: 0 },
      { tag: "v1.0.0", days: 12, vt: 0 },
    ],
    profile: { perf: 4.4, orig: 4.9, comp: 4.1, setup: 3.2 },
    tags: ["frame_accurate", "stable", "60fps"],
    reviewCount: 11,
  },
  {
    slug: "melee-native",
    game: "super-smash-bros-melee",
    parent: "melee-decomp",
    maintainer: "rollback_rae",
    name: "Melee Native",
    summary: "Native PC/SteamOS port built on the decomp. Vulkan renderer, 1:1 frame timing, GameCube adapter support.",
    type: "port",
    repo: "https://github.com/sample-rollback-rae/melee-native",
    isOpenSource: true,
    hasCiBuilds: true,
    isAssetFree: true,
    aiAssistedTag: false,
    lastCommitDays: 3,
    releases: [
      { tag: "v0.3.1", days: 120, vt: 0 },
      { tag: "v0.4.0", days: 20, vt: 2 },
    ],
    profile: { perf: 4.6, orig: 4.2, comp: 3.8, setup: 3.9 },
    tags: ["zero_input_lag", "widescreen", "controller_support"],
    reviewCount: 12,
  },
  {
    slug: "melee-native-rollback",
    game: "super-smash-bros-melee",
    parent: "melee-native",
    maintainer: "frame_data_fae",
    name: "Melee Native Rollback",
    summary: "Fork of Melee Native adding GGPO-style rollback netcode, delay-based fallback, and a frame-advance training HUD.",
    type: "mod",
    repo: "https://gitlab.com/sample-frame-data-fae/melee-native-rollback",
    isOpenSource: true,
    hasCiBuilds: false,
    isAssetFree: true,
    aiAssistedTag: false,
    lastCommitDays: 9,
    releases: [{ tag: "r12", days: 15, vt: 0 }],
    profile: { perf: 4.3, orig: 3.9, comp: 3.6, setup: 3.4 },
    tags: ["rollback_netcode", "training_mode", "zero_input_lag"],
    reviewCount: 9,
  },
  {
    slug: "melee-native-ez",
    game: "super-smash-bros-melee",
    parent: "melee-native",
    name: "Melee Native EZ Pack",
    summary: "Prebuilt launcher wrapping Melee Native with bundled configs. Disclosed as AI-assisted; closed-source installer.",
    type: "port",
    repo: "https://github.com/sample-fgc/melee-native-ez",
    isOpenSource: false,
    hasCiBuilds: false,
    isAssetFree: false,
    aiAssistedTag: true,
    lastCommitDays: 60,
    releases: [
      { tag: "v2.0", days: 70, vt: 0 },
      { tag: "v2.1", days: 40, vt: 5 },
    ],
    profile: { perf: 3.4, orig: 1.6, comp: 3.0, setup: 4.3 },
    tags: ["easy_setup", "crashes", "audio_issues"],
    reviewCount: 8,
  },
  {
    slug: "ssb64-recomp",
    game: "super-smash-bros-64",
    maintainer: "n64_recomp_rin",
    name: "Smash 64 Recompiled",
    summary: "Static recompilation of Smash 64 to native code. Unlocked framerate, widescreen, and modern controller remapping.",
    type: "recomp",
    repo: "https://github.com/sample-n64-recomp-rin/ssb64-recomp",
    isOpenSource: true,
    hasCiBuilds: true,
    isAssetFree: true,
    aiAssistedTag: false,
    lastCommitDays: 5,
    releases: [
      { tag: "v1.1.0", days: 160, vt: 0 },
      { tag: "v1.2.0", days: 30, vt: 0 },
    ],
    profile: { perf: 4.7, orig: 4.5, comp: 4.4, setup: 4.2 },
    tags: ["60fps", "widescreen", "high_res"],
    reviewCount: 13,
  },
  {
    slug: "3s-training-overlay",
    game: "street-fighter-iii-3rd-strike",
    name: "3rd Strike Training Overlay",
    summary: "Lua plugin for arcade emulators adding hitbox display, parry timing trainer, and frame data readouts for 3S.",
    type: "plugin",
    repo: "https://codeberg.org/sample-fgc/3s-training-overlay",
    isOpenSource: true,
    hasCiBuilds: false,
    isAssetFree: true,
    aiAssistedTag: false,
    lastCommitDays: 45,
    releases: [{ tag: "v3.4", days: 45, vt: null }],
    profile: { perf: 4.0, orig: 4.3, comp: 3.9, setup: 3.0 },
    tags: ["training_mode", "frame_accurate", "stable"],
    reviewCount: 7,
  },
];

const OS_POOL: { os: TargetOs; arch: CpuArch; hw: string }[] = [
  { os: "windows", arch: "x86_64", hw: "RTX 3060, Win11 23H2" },
  { os: "windows", arch: "x86_64", hw: "RX 6700 XT, Win10" },
  { os: "linux_steamos", arch: "x86_64", hw: "Steam Deck OLED, Proton 9" },
  { os: "linux_steamos", arch: "x86_64", hw: "Arch, Mesa 24, RX 7800" },
  { os: "macos", arch: "arm64", hw: "M2 MacBook Air" },
  { os: "android", arch: "arm64", hw: "Retroid Pocket 5" },
];

const BODIES = [
  "Ran a full set of netplay matches with no desyncs. Input latency feels identical to console on CRT.",
  "Setup took a few minutes because of the ROM verification step, but the docs are clear.",
  "Frame timing matches console in every combo test I ran. Huge for practice.",
  "Some audio crackle in menus, gameplay is flawless though.",
  "Widescreen support works without stretching the HUD. Great job.",
  "Had to tweak controller mappings manually, otherwise smooth.",
  "Performance is solid but I hit one crash loading a stage.",
  "Hard to tell what this adds over upstream. Felt like a repack.",
];

async function main() {
  const database = db();

  console.log("Resetting tables...");
  await database.execute(
    dsql`TRUNCATE moderation_actions, moderation_flags, user_bans, ip_bans, user_ip_events, site_settings, ai_reports, security_reports, review_helpful_votes, reviews, project_score_history, project_score_summaries, project_releases, projects, games, sessions, accounts, verification_tokens, users RESTART IDENTITY CASCADE`,
  );

  const gameRows = await database.insert(games).values(GAMES).returning();
  const gameId = new Map(gameRows.map((g) => [g.slug, g.id]));

  const userRows = await database
    .insert(users)
    .values(
      USERS.map((u) => ({
        username: u.username,
        email: `${u.username}@example.test`,
        tier: u.tier,
        oauthProvider: u.provider,
        oauthProviderId: u.provider ? `seed-${u.username}` : null,
        oauthAccountCreatedAt: u.provider ? daysAgo(u.ageDays) : null,
        createdAt: daysAgo(Math.min(u.ageDays, 300)),
        publicRepoCount: u.repos,
        name: u.username,
      })),
    )
    .returning();
  const userBy = new Map(userRows.map((u) => [u.username, u]));

  // GitHub/GitLab logins can't contain underscores, so they differ from the display usernames.
  const loginFor = (u: (typeof USERS)[number]) =>
    u.provider === "github" || u.provider === "gitlab" ? `sample-${u.username.replace(/_/g, "-")}` : u.username;
  await database.insert(accounts).values(
    USERS.filter((u) => u.provider).map((u) => ({
      userId: userBy.get(u.username)!.id,
      type: "oauth" as const,
      provider: u.provider!,
      providerAccountId: `seed-${u.username}`,
      login: loginFor(u),
    })),
  );

  const projectId = new Map<string, string>();
  for (const p of PROJECTS) {
    const [row] = await database
      .insert(projects)
      .values({
        gameId: gameId.get(p.game)!,
        parentProjectId: p.parent ? projectId.get(p.parent) : undefined,
        maintainerUserId: p.maintainer ? userBy.get(p.maintainer)!.id : undefined,
        slug: p.slug,
        name: p.name,
        summary: p.summary,
        type: p.type,
        repoUrl: p.repo,
        isOpenSource: p.isOpenSource,
        hasCiBuilds: p.hasCiBuilds,
        isAssetFree: p.isAssetFree,
        aiAssistedTag: p.aiAssistedTag,
        aiAssistedSource: p.aiAssistedTag ? "disclosed" : null,
        lastCommitAt: daysAgo(p.lastCommitDays),
        createdAt: daysAgo(p.releases[0]!.days + 10),
      })
      .returning({ id: projects.id });
    projectId.set(p.slug, row!.id);

    const releaseRows = await database
      .insert(projectReleases)
      .values(
        p.releases.map((r, i) => ({
          projectId: row!.id,
          versionTag: r.tag,
          isLatest: i === p.releases.length - 1,
          sha256Hash: sha(`${p.slug}@${r.tag}`),
          vtMaliciousCount: r.vt,
          vtTotalEngines: r.vt === null ? null : 72,
          releasedAt: daysAgo(r.days),
        })),
      )
      .returning();

    const reviewers = USERS.filter((u) => u.username !== p.maintainer)
      .sort(() => rand() - 0.5)
      .slice(0, p.reviewCount);
    // Maintainer self-review: stored but zero-weighted.
    if (p.maintainer) reviewers.push(USERS.find((u) => u.username === p.maintainer)!);

    const reviewValues = reviewers.map((u) => {
      const user = userBy.get(u.username)!;
      const release = releaseRows[Math.floor(rand() * releaseRows.length * 0.999)]!;
      const env = pick(OS_POOL);
      const jitter = () => (rand() - 0.5) * 1.6;
      const isMaintainer = u.username === p.maintainer;
      const tags = [...p.tags].sort(() => rand() - 0.5).slice(0, 1 + Math.floor(rand() * 3));
      const ageDays = accountAgeDays(user.oauthAccountCreatedAt ?? user.createdAt);
      return {
        projectId: row!.id,
        releaseId: release.id,
        userId: user.id,
        os: env.os,
        arch: env.arch,
        hardwareNotes: env.hw,
        performanceScore: clampRating(isMaintainer ? 5 : p.profile.perf + jitter()),
        originalityScore: clampRating(isMaintainer ? 5 : p.profile.orig + jitter()),
        completenessScore: clampRating(isMaintainer ? 5 : p.profile.comp + jitter()),
        setupEaseScore: clampRating(isMaintainer ? 5 : p.profile.setup + jitter()),
        tags,
        body: isMaintainer
          ? "Maintainer note: verify the SHA-256 below before running. Setup guide is in the README."
          : pick(BODIES),
        baseWeight: toStoredWeight(
          userTrustWeight({ tier: user.tier, accountAgeDays: ageDays, isProjectMaintainer: isMaintainer }),
        ),
        helpfulUpvotes: 0,
        createdAt: daysAgo(Math.max(0, Math.floor(rand() * 10))),
      };
    });
    await database.insert(reviews).values(reviewValues);

    if (p.slug === "melee-native-ez") {
      const latest = releaseRows.at(-1)!;
      const reporter = userBy.get("rollback_rae")!;
      await database.insert(securityReports).values({
        projectId: row!.id,
        releaseId: latest.id,
        reporterId: reporter.id,
        behaviorCategory: "unauthorized_network",
        evidenceUrl: `https://www.virustotal.com/gui/file/${latest.sha256Hash}`,
        description: "Installer beacons to an undisclosed telemetry endpoint and drops a scheduled task.",
        status: "verified_threat",
        reviewerWeight: toStoredWeight(
          userTrustWeight({
            tier: reporter.tier,
            accountAgeDays: accountAgeDays(reporter.oauthAccountCreatedAt ?? reporter.createdAt),
            isProjectMaintainer: false,
            boosted: true,
          }),
        ),
      });
    }
  }

  console.log("Computing score summaries...");
  const current = new Map<string, ProjectSummary>();
  for (const [slug, id] of projectId) {
    const s = await recalculateProject(database, id);
    if (s) current.set(slug, s);
    console.log(
      `  ${slug.padEnd(24)} signal=${s?.compositeSignalScore} sti=${s?.securityTrustIndex} badge="${s?.sentimentBadge}"`,
    );
  }

  console.log("Generating synthetic score history...");
  const days = dailyWindow(HISTORY_DAYS, todayUtc()).reverse(); // days[d] = d days ago
  const historyRows: (typeof projectScoreHistory.$inferInsert)[] = [];
  for (const p of PROJECTS) {
    const s = current.get(p.slug);
    if (!s) continue;
    const ageDays = p.releases[0]!.days + 10;
    // Walk backwards from today's values, reverting toward a target so the line ends where scores are now.
    let signal = s.compositeSignalScore;
    let trust = s.securityTrustIndex;
    for (let d = 1; d < Math.min(HISTORY_DAYS, ageDays); d++) {
      // melee-native-ez was healthy until a threat was verified ~20 days ago.
      const preThreat = p.slug === "melee-native-ez" && d >= THREAT_DAYS_AGO;
      if (p.slug === "melee-native-ez" && d === THREAT_DAYS_AGO) {
        signal = 45;
        trust = 68;
      }
      signal = walk(signal, preThreat ? 45 : s.compositeSignalScore);
      trust = walk(trust, preThreat ? 68 : s.securityTrustIndex);
      if (rand() < 0.35) continue; // no recalculation that day
      historyRows.push({
        projectId: projectId.get(p.slug)!,
        day: days[d]!,
        compositeSignalScore: round2(signal),
        securityTrustIndex: round2(trust),
        totalReviews: Math.max(0, s.totalReviews - Math.floor(d / 12)),
      });
    }
  }
  await database.insert(projectScoreHistory).values(historyRows).onConflictDoNothing();
  console.log(`  ${historyRows.length} history rows`);

  await sql().end();
  console.log("Seed complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
