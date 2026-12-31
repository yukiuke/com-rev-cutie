import { describe, expect, it } from "vitest";
import {
  createReviewSchema,
  updateReviewSchema,
  withdrawReviewSchema,
  createSecurityReportSchema,
  submitAiReportSchema,
  moderateAiReportSchema,
  evidenceUrlSchema,
  projectSearchSchema,
  repoUrlSchema,
} from "@/lib/validation/schemas";
import { parseRepoUrl } from "@/lib/repoUrl";

describe("repo_url allowlist", () => {
  it.each([
    "https://github.com/doldecomp/melee",
    "https://gitlab.com/group/sub/project",
    "https://codeberg.org/owner/repo",
    "https://GitHub.com/owner/repo",
  ])("accepts %s", (url) => {
    expect(repoUrlSchema.safeParse(url).success).toBe(true);
  });

  it.each([
    ["plain http", "http://github.com/owner/repo"],
    ["lookalike subdomain", "https://github.com.evil.io/owner/repo"],
    ["suffix host", "https://evilgithub.com/owner/repo"],
    ["subdomain of allowed host", "https://gist.github.com/owner/repo"],
    ["userinfo trick", "https://github.com@evil.io/owner/repo"],
    ["credentials", "https://user:pass@github.com/owner/repo"],
    ["non-default port", "https://github.com:8443/owner/repo"],
    ["trailing-dot host", "https://github.com./owner/repo"],
    ["javascript scheme", "javascript:alert(1)//github.com/a/b"],
    ["missing repo path", "https://github.com/owner"],
    ["not a url", "github.com/owner/repo"],
    ["internal ip", "https://127.0.0.1/owner/repo"],
  ])("rejects %s", (_label, url) => {
    expect(repoUrlSchema.safeParse(url).success).toBe(false);
  });
});

describe("evidence_url allowlist", () => {
  it.each([
    "https://www.virustotal.com/gui/file/abc",
    "https://virustotal.com/gui/file/abc",
    "https://www.hybrid-analysis.com/sample/abc",
    "https://any.run/report/abc",
  ])("accepts %s", (url) => {
    expect(evidenceUrlSchema.safeParse(url).success).toBe(true);
  });

  it.each([
    "https://hybrid-analysis.com/sample/abc",
    "https://app.any.run/tasks/abc",
    "https://virustotal.com.attacker.net/x",
    "https://github.com/owner/repo",
  ])("rejects %s", (url) => {
    expect(evidenceUrlSchema.safeParse(url).success).toBe(false);
  });
});

describe("review schema", () => {
  const valid = {
    releaseId: "8d3c1b5e-2f4a-4b7c-9d1e-0a2b3c4d5e6f",
    os: "linux_steamos",
    performanceScore: 4.5,
    originalityScore: 5,
    completenessScore: 3,
    setupEaseScore: 2.5,
    tags: ["60fps", "rollback_netcode"],
  };

  it("accepts a valid review and defaults arch", () => {
    const r = createReviewSchema.parse(valid);
    expect(r.arch).toBe("x86_64");
  });

  it("rejects out-of-range or non-half-step ratings", () => {
    expect(createReviewSchema.safeParse({ ...valid, performanceScore: 5.5 }).success).toBe(false);
    expect(createReviewSchema.safeParse({ ...valid, performanceScore: 0.5 }).success).toBe(false);
    expect(createReviewSchema.safeParse({ ...valid, performanceScore: 3.3 }).success).toBe(false);
  });

  it("caps tags at 3, requires known tags, and rejects duplicates", () => {
    expect(
      createReviewSchema.safeParse({ ...valid, tags: ["60fps", "stable", "high_res", "crashes"] }).success,
    ).toBe(false);
    expect(createReviewSchema.safeParse({ ...valid, tags: ["<script>"] }).success).toBe(false);
    expect(createReviewSchema.safeParse({ ...valid, tags: ["60fps", "60fps"] }).success).toBe(false);
  });

  it("rejects unknown keys such as a client-supplied weight", () => {
    expect(createReviewSchema.safeParse({ ...valid, baseWeight: 9.9 }).success).toBe(false);
  });
});

describe("update and withdraw review schemas", () => {
  const reviewId = "8d3c1b5e-2f4a-4b7c-9d1e-0a2b3c4d5e6f";
  const editable = {
    reviewId,
    os: "linux_steamos",
    performanceScore: 4.5,
    originalityScore: 5,
    completenessScore: 3,
    setupEaseScore: 2.5,
    tags: ["60fps"],
  };

  it("accepts editable fields plus reviewId and rejects releaseId", () => {
    expect(updateReviewSchema.parse(editable).arch).toBe("x86_64");
    expect(updateReviewSchema.safeParse({ ...editable, releaseId: reviewId }).success).toBe(false);
  });

  it("accepts only reviewId on withdraw", () => {
    expect(withdrawReviewSchema.parse({ reviewId }).reviewId).toBe(reviewId);
    expect(withdrawReviewSchema.safeParse({ reviewId, helpful: true }).success).toBe(false);
  });
});

describe("AI report schemas", () => {
  const projectId = "8d3c1b5e-2f4a-4b7c-9d1e-0a2b3c4d5e6f";
  const reportId = "4b0a1b52-7a3e-4f0e-9c2a-6f3d2a1b0c9d";

  it("requires a 20–500 character note", () => {
    expect(submitAiReportSchema.safeParse({ projectId, note: "too short" }).success).toBe(false);
    expect(
      submitAiReportSchema.parse({ projectId, note: "The README and commit history show generated code throughout." })
        .note.length,
    ).toBeGreaterThanOrEqual(20);
    expect(submitAiReportSchema.safeParse({ projectId, note: "x".repeat(501) }).success).toBe(false);
  });

  it("accepts confirm or reject and an optional note", () => {
    expect(moderateAiReportSchema.parse({ reportId, status: "confirmed" }).status).toBe("confirmed");
    expect(moderateAiReportSchema.safeParse({ reportId, status: "pending" }).success).toBe(false);
  });
});

describe("security report schema", () => {
  it("requires allowlisted evidence", () => {
    const base = {
      releaseId: "8d3c1b5e-2f4a-4b7c-9d1e-0a2b3c4d5e6f",
      behaviorCategory: "file_dropper",
      description: "Drops an unsigned DLL into the startup folder.",
    };
    expect(
      createSecurityReportSchema.safeParse({ ...base, evidenceUrl: "https://www.virustotal.com/gui/file/x" })
        .success,
    ).toBe(true);
    expect(
      createSecurityReportSchema.safeParse({ ...base, evidenceUrl: "https://pastebin.com/x" }).success,
    ).toBe(false);
  });
});

describe("search query schema", () => {
  it("parses comma-separated facets", () => {
    const q = projectSearchSchema.parse({ q: "melee", type: "decomp,port", os: "linux_steamos", hideLowOriginality: "1" });
    expect(q.type).toEqual(["decomp", "port"]);
    expect(q.hideLowOriginality).toBe(true);
    expect(q.limit).toBe(24);
  });

  it("rejects unknown facet values", () => {
    expect(projectSearchSchema.safeParse({ type: "decomp,malware" }).success).toBe(false);
  });
});

describe("parseRepoUrl", () => {
  it("extracts owner/repo for each host", () => {
    expect(parseRepoUrl("https://github.com/doldecomp/melee.git")).toEqual({
      host: "github.com",
      owner: "doldecomp",
      repo: "melee",
    });
    expect(parseRepoUrl("https://gitlab.com/a/b/c/-/tree/main")).toEqual({
      host: "gitlab.com",
      owner: "a/b",
      repo: "c",
    });
  });

  it("rejects traversal and non-allowlisted hosts", () => {
    expect(parseRepoUrl("https://github.com/../../etc")).toBeNull();
    expect(parseRepoUrl("https://example.com/a/b")).toBeNull();
  });
});
