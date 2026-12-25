# 08 · Releases and telemetry

## What it is

Releases make reviews and security reports version-specific, and they carry the SHA-256 that lets VirusTotal vouch for a binary. Telemetry is the automatic side: the worker regularly asks the code host and VirusTotal for facts that users can't fake, such as whether the repo has a license, whether CI builds exist, and how many antivirus engines flag the latest binary.

Both feed the Security Trust Index without anyone having to trust a submitter's word. The site never hosts files; it links to repositories and publishes hashes.

Releases enter the system in two ways:

| Path | Who | Hash? | Effect |
| --- | --- | --- | --- |
| Publish form on the project page | Verified maintainer only | Optional, prefilled from GitHub's asset digest when available | Becomes the latest release; a hash triggers an immediate VirusTotal lookup |
| Telemetry sweep | Worker, every 6 hours | Never | The forge's newest release tag becomes the latest release if it's new |

## User flow: publishing a release

```mermaid
flowchart TD
  Start([Maintainer opens their project page]) --> Form["'Publish a release' tile is visible only to them"]
  Form --> Load["Loading repo releases…"]
  Load --> Opts{"Forge releases not yet indexed?"}
  Opts -->|yes| Pick["Version tag dropdown lists them, newest first, with dates"]
  Opts -->|"no, or forge unreachable"| Other["'Other tag…' : type a tag by hand"]
  Pick --> Asset{"Release has files?"}
  Asset -->|yes| File["Pick a release file; SHA-256 fills from the forge digest when published"]
  Asset -->|no| Hash
  File --> Hash["SHA-256 field (optional, 64 hex chars); can be pasted by hand"]
  Other --> Hash
  Hash --> Publish["Press 'Publish release'"]
  Publish --> Res{Result}
  Res -->|ok| OK["'Published v1.5. The hash will be checked on VirusTotal shortly.' Tag removed from the dropdown"]
  Res -->|409| Exists["'That version tag already exists.'"]
  Res -->|403| NotMaint["'Only the verified maintainer can publish releases.'"]
  OK --> After["Release panel: new latest release; older ones marked Outdated; older reviews start to decay"]
```

## UI

```text
┌──────────────────────────────────────────────────────┐
│ PUBLISH A RELEASE                                     │
│ You maintain this project. The latest repo release    │
│ is imported automatically; use this to add one now,   │
│ or to attach a SHA-256 so the binary gets a           │
│ VirusTotal check.                                     │
│ Version tag   [v1.5 (2026-12-20) ▾]                   │
│ Release file  [game-win64.zip ▾]                      │
│ SHA-256 (optional) [ 9f86d081884c7d65…              ] │
│ Filled from the forge's published digest.             │
│ [ Publish release ]                                   │
└──────────────────────────────────────────────────────┘
```

The resulting release appears in the [release panel](03-project-page.md#release-panel) with its scan verdict.

## Technical flow: publishing

```mermaid
sequenceDiagram
  autonumber
  participant F as PublishReleaseForm
  participant O as releaseOptionsAction
  participant P as publishReleaseAction
  participant S as publishProjectRelease
  participant DB as Postgres
  participant Q as BullMQ
  F->>O: projectId (on mount)
  O->>O: gatedActor (read-only allowed), must be the maintainer, rate limit repoPreview
  O->>O: fetchRepoPreview (cached 10 min) → releases + asset digests
  O->>DB: tags already indexed
  O-->>F: unindexed, schema-valid tags with assets
  F->>P: {projectId, versionTag, sha256Hash?}
  P->>P: gatedActor, createReleaseSchema (tag charset A–Z a–z 0–9 . _ + -, hash 64 hex)
  P->>S: publishProjectRelease
  S->>DB: project.maintainer_user_id must equal you (403)
  S->>S: rate limit 20/day
  S->>DB: BEGIN, tag exists? → 409, demote current latest, INSERT new latest, COMMIT
  S->>DB: recordIpEvent("release")
  opt hash supplied
    S->>Q: sync-repo-telemetry, dedup id telemetry:project:release
  end
  S->>Q: recalculate-project
  P-->>F: "Published v1.5…"
```

`POST /api/projects/:id/releases` exposes the same operation as JSON.

Publishing never changes security report statuses. A verified threat keeps counting against the project until a moderator resolves it or the new release scans clean on VirusTotal.

## Technical flow: telemetry

```mermaid
flowchart TD
  Boot([Worker boots]) --> Sched["upsertJobScheduler 'telemetry-sweep' every 6 h; 'purge-ip-events' every 24 h"]
  Sched --> Sweep["Sweep job: one sync-repo-telemetry per project with a repo_url"]
  New["createProject with repo"] --> Sync
  Pub["publishProjectRelease with hash"] --> Sync
  Sweep --> Sync["sync-repo-telemetry: queue 'telemetry', concurrency 1, max 4 per minute, dedup per project for 60 s"]
  Sync --> Forge["Forge API (GITHUB_API_TOKEN / GITLAB_API_TOKEN when set)"]
  Forge --> Patch["Update last_commit_at; update is_open_source and has_ci_builds when the forge gives an answer"]
  Patch --> Tag{"Forge's newest release tag new?"}
  Tag -->|yes| PR["publishRelease(tag, published date): becomes latest, no hash"]
  Tag -->|no| Latest
  PR --> Latest["Latest release that has a SHA-256?"]
  Latest -->|no| Changed
  Latest -->|yes| VT["VirusTotal GET /api/v3/files/sha256 (needs VIRUSTOTAL_API_KEY)"]
  VT --> Store{"Detection count changed?"}
  Store -->|yes| Save["Save vt_malicious_count, vt_total_engines"]
  Store -->|no| Clean
  Save --> Clean{"0 detections?"}
  Clean -->|yes| Resolve["resolveThreatsAfterCleanScan: verified threats on other releases → resolved_in_newer_release"]
  Clean -->|no| Changed
  Resolve --> Changed{"Open-source flag, CI flag, latest release, VT count or a report status changed?"}
  Changed -->|yes| Recalc["enqueueRecalculate"]
  Changed -->|"no (a new commit date alone doesn't count)"| Done([Done])
```

What each forge reports:

| Signal | GitHub | GitLab | Codeberg |
| --- | --- | --- | --- |
| Open source | License present | License present | Not re-checked; the value set at submission (from the repo preview) stands |
| CI builds | Any Actions workflow | `.gitlab-ci.yml` on the default branch | `.woodpecker.yml` or `.forgejo/workflows/` |
| Latest release | Latest release tag | Latest release tag | Latest release tag |
| Last commit | Last push | Last activity | Last update |
| Auth | `GITHUB_API_TOKEN` (otherwise 60 requests per hour) | `GITLAB_API_TOKEN` | Always anonymous |

If VirusTotal hasn't seen a file yet (404), the release stays "Not scanned" until the next sweep.

## Known gaps

From [SECURITY-README.md](../SECURITY-README.md#known-gaps):

- Releases created by the sweep never get a hash, so they're never scanned, and a new forge tag can replace a release that had a bad scan result.
- Projects without a repo, or on Codeberg (no maintainer, so no publish form), can never earn the VirusTotal bonus.
- Without `VIRUSTOTAL_API_KEY`, every release stays unscanned and the best possible trust index is 75.
