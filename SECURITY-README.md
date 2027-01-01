# Security Trust Index

The Security Trust Index (STI) is a 0–100 score stored per project in `project_score_summaries.security_trust_index`. It drives the shield on Bento cards and project pages, and it gates the composite Signal score.

This document covers what feeds the index, how it's calculated, what triggers a recalculation, how security reports are moderated, and the known gaps. The user-facing summary lives in the FAQ (`src/content/faq.tsx`, entries `security-shield`, `security-report`, and `unsigned-heuristic`).

## Where the code lives

| Concern | File |
| --- | --- |
| Formula (`securityTrustIndex`, `vtModifier`, `flagPenalty`) | `src/lib/scoring/securityIndex.ts` |
| Picks the latest release and calls the formula | `src/lib/scoring/aggregate.ts` |
| Loads inputs from Postgres and writes the summary and daily history | `src/worker/jobs/recalculateScores.ts` |
| Forge clients (telemetry and the submit-form repo preview) | `src/lib/forge/` |
| VirusTotal lookup and the telemetry job | `src/worker/jobs/syncRepoTelemetry.ts` |
| Game catalog lookups (Wikidata, IGDB) and game resolution | `src/lib/games/` |
| Project submission (preview, suggestions, server actions) | `src/lib/submission/`, `src/app/submit/actions.ts` |
| Queues, debounce, and the 6-hour scheduler | `src/lib/queue/client.ts`, `src/worker/index.ts` |
| Mutations that enqueue recalculation | `src/lib/services/mutations.ts` |
| Staff actions (`moderateSecurityReport`, review removal, flags, bans, roles, settings) and the audit log | `src/lib/services/moderation.ts` |
| Role permissions | `src/lib/auth/permissions.ts` |
| IP bans, IP capture and retention | `src/lib/services/access.ts`, `src/lib/clientIp.ts`, `src/lib/requestIp.ts` |
| Release publishing and clean-scan resolution (`resolveThreatsAfterCleanScan`) | `src/lib/services/releases.ts` |
| Admin panel pages, actions and queries | `src/app/admin/`, `src/components/admin/`, `src/lib/adminQueries.ts` |
| Reporter weight | `src/lib/scoring/weights.ts` |
| Signal gate and display thresholds | `src/lib/scoring/bayesian.ts` (`securityGate`), `src/lib/format.ts` |

## Calculation

```
STI = clamp(SourceBaseline + VtModifier − FlagPenalty, 0, 100)
```

### Source baseline (40 to 75)

| Signal | Points | Column |
| --- | --- | --- |
| Every project | 40 | — |
| Open source | +20 | `projects.is_open_source` |
| CI builds | +10 | `projects.has_ci_builds` |
| Asset-free (doesn't ship game assets) | +5 | `projects.is_asset_free` |

### VirusTotal modifier (−30 to +25)

The modifier only looks at the release marked `is_latest`, using `project_releases.vt_malicious_count`. `vt_total_engines` is stored but isn't used in the formula.

| `vt_malicious_count` | Verdict | Points |
| --- | --- | --- |
| `NULL` | unscanned | 0 |
| 0 | clean | +25 |
| 1–3 | heuristic ("Unsigned Binary Heuristic") | 0 |
| 4 or more | detected | −10 for each detection above 3, capped at −30 |

### Flag penalty (0 and up)

```
FlagPenalty = Σ 50 × reviewer_weight
```

The sum covers every `security_reports` row for the project with `status = 'verified_threat'`, whichever release it was filed against. Reports in any other status add nothing. A verified threat keeps counting until a moderator resolves it or a newer release scans clean (see [Moderation](#moderation)), so publishing a new release doesn't remove the penalty by itself.

`reviewer_weight` is fixed when the report is filed. It uses the "boosted" tier table in `userTrustWeight` with no helpfulness bonus, rounded to `NUMERIC(4,3)` and capped at 9.999:

```
reviewer_weight = BoostedTier × min(1, 0.5 + 0.5 × accountAgeDays / 180)
```

| Reporter tier | Boosted multiplier | Penalty per verified report (new account → 180+ days) |
| --- | --- | --- |
| Unverified | — | can't file reports |
| Community | 1.0 | 25 → 50 |
| Developer / Maintainer | 2.0 | 50 → 100 |

The project's own maintainer can't file a report against their project (403), so self-flagging never contributes.

### What the result controls

| STI | Shield label | Signal multiplier (`securityGate`) |
| --- | --- | --- |
| 60–100 | Trusted | ×1.0 |
| 30–59 | Caution | ×0.5 |
| 0–29 | Unsafe | ×0.1 |

A project with no signals and no scan sits at 40 (Caution), which halves its Signal. To reach Trusted without a clean VirusTotal scan, a project needs at least open source (60). The maximum is 100: 75 baseline plus 25 for a clean scan.

## Inputs and where they come from

| Input | Set by | Verified? |
| --- | --- | --- |
| `is_open_source` | Submitter at project creation. Overwritten by telemetry for GitHub and GitLab repos, based on whether the forge reports a license. | Yes on GitHub and GitLab. Codeberg telemetry returns `null`, so the submitter's claim stands. |
| `has_ci_builds` | Telemetry only; defaults to `false`. GitHub: any Actions workflow exists. GitLab: `.gitlab-ci.yml` on the default branch. Codeberg: `.woodpecker.yml` or `.forgejo/workflows/`. | Yes |
| `is_asset_free` | Submitter at project creation; defaults to `true`. | No. It's self-asserted and nothing updates it later. |
| Latest release (`is_latest`) | `publishRelease`, called when the maintainer publishes a release or when telemetry finds a new forge release tag. | — |
| `sha256_hash` | Only the maintainer's publish-release form. Releases auto-created from forge tags have no hash (see [Known gaps](#known-gaps)). | — |
| `vt_malicious_count` | Telemetry, via VirusTotal `GET /api/v3/files/{sha256}`, for the latest release that has a hash. Requires `VIRUSTOTAL_API_KEY`. | Yes |
| `security_reports.status` | Defaults to `pending_verification`. Moderators move it through the states in [Moderation](#moderation), and a clean scan of a newer release resolves verified threats. | Yes, by a moderator |
| `security_reports.reviewer_weight` | Computed from the reporter's tier and account age when the report is filed. | — |

## Triggers

Every STI change goes through the `recalculate-project` job on the `scores` BullMQ queue. GET requests never compute the index; pages read `project_score_summaries`.

`recalculateProject` always recomputes the whole project summary: the four review dimensions, Signal, sentiment, and STI. It upserts `project_score_summaries` and the day's row in `project_score_history` in one transaction.

### Event-driven (immediate, debounced)

`enqueueRecalculate` adds a job with a 1.5-second delay, deduplicated per project, so a burst of mutations collapses into one run. The worker runs 4 of these jobs at a time, with 3 attempts and exponential backoff. These mutations enqueue it:

- `createProject`
- `publishProjectRelease` (maintainer only)
- `submitReview`
- `submitSecurityReport`
- `moderateSecurityReport`
- `removeReviews`, `restoreReviews`, `purgeReviews`, and `banUser` with "remove all their reviews" (removed reviews are excluded from scoring)
- `linkForkParent`

Reviews, fork links, and filing a report (which starts as pending) don't change the STI's inputs. They trigger it only because the job recomputes everything.

When `publishProjectRelease` receives a SHA-256, it also enqueues a `sync-repo-telemetry` job for the project right away, deduplicated per release rather than per project, so the VirusTotal lookup isn't swallowed by a sync that ran in the previous 60 seconds. If VirusTotal hasn't seen the file yet (404), the release stays unscanned until the next 6-hour sweep.

### Scheduled (every 6 hours)

When the worker boots it registers a `telemetry-sweep` job scheduler on the `telemetry` queue (`upsertJobScheduler`, every 6 hours). The sweep fans out one `sync-repo-telemetry` job per project that has a `repo_url`. `createProject` also enqueues one immediately for new projects with a repo. Telemetry jobs run one at a time, at most 4 per minute, deduplicated per project for 60 seconds.

Each sync:

1. Fetches forge metadata and updates `is_open_source`, `has_ci_builds`, and `last_commit_at`.
2. Calls `publishRelease` with the forge's latest release tag. If the tag is new, it becomes the latest release. Report statuses aren't touched.
3. Looks up VirusTotal for the latest release if it has a SHA-256, and stores the new count if it changed. If the scan is clean (0 detections), it calls `resolveThreatsAfterCleanScan`.
4. Enqueues `recalculate-project` only if the open-source flag, CI flag, latest release, VirusTotal count, or a report status changed. A change to `last_commit_at` alone doesn't trigger one.

### Manual

There's no admin endpoint, CLI command, or UI to force a recalculation, although removing or restoring a review from the admin panel enqueues one for that project. The only ways to run one by hand are:

- `npm run db:seed`, which truncates every table, reseeds, and recomputes all projects. It's for development only.
- Calling `recalculateProject(db, projectId)` directly from a script or test, as the integration tests do.

```mermaid
flowchart LR
  M[Mutations: project, release, review, report, moderation, fork link] -->|enqueueRecalculate, 1.5s debounce| Q[(scores queue)]
  S[telemetry-sweep, every 6h] --> T[(telemetry queue)]
  C[createProject with repo_url] --> T
  H[publishProjectRelease with sha256] --> T
  T --> J[syncRepoTelemetry: forge + VirusTotal + clean-scan resolution]
  J -->|only if an STI input changed| Q
  Q --> R[recalculateProject]
  R --> P[(project_score_summaries + project_score_history)]
```

## Moderation

Staff are users whose `users.role` is `moderator` or `admin` (see [Creating the first admin](docs/dev/README.md#creating-the-first-admin) for bootstrapping the first admin). Both get an **Admin** link in the header. Security reports are handled at `/admin/reports`, which shows every report in every status with filters; the old `/moderation` URL redirects there. Anyone else gets a 404 on `/admin`.

```mermaid
stateDiagram-v2
  [*] --> pending_verification: report filed
  pending_verification --> verified_threat: moderator verifies
  pending_verification --> false_positive: moderator dismisses
  verified_threat --> resolved_in_newer_release: moderator resolves
  verified_threat --> resolved_in_newer_release: newer latest release scans clean
  verified_threat --> false_positive: moderator corrects
  false_positive --> pending_verification: admin reopens
  resolved_in_newer_release --> pending_verification: admin reopens
```

`moderateSecurityReport` enforces:

- the actor is staff, and not banned (403 otherwise). Reopening needs the admin-only `report.reopen` permission;
- the actor doesn't maintain the project and didn't file the report (403);
- the transition is one of those above (409 otherwise, for example resolving a report that was never verified);
- the update is conditional on the status the moderator saw, so if two moderators act at once, the second gets a 409.

It records `moderated_by`, `moderated_at`, and an optional `moderator_note` (up to 500 characters), writes a `moderation_actions` audit row in the same transaction, then enqueues `recalculate-project`.

### Clean-scan resolution

When the latest release has a SHA-256 and VirusTotal reports 0 detections, `resolveThreatsAfterCleanScan` marks every verified threat on *other* releases as `resolved_in_newer_release`, with the note "Cleared by clean VirusTotal scan of a newer release". A threat verified on the release that just scanned clean stays in place, since a moderator confirmed something VirusTotal missed. This runs on every telemetry sync where the scan is clean, so a threat later verified against an older release is also cleared on the next sync.

Releases auto-created from forge tags have no hash and are never scanned, so tagging a release on GitHub, GitLab, or Codeberg can't clear a verified threat. Only the maintainer's publish-release form, with a hash, can.

## Staff tools, bans and the audit log

Permissions per role live in `src/lib/auth/permissions.ts`; services check them with `requirePermission`, which also rejects banned staff. Rules that apply to every staff action:

- Staff can't act on their own reviews, reports or account, or on reviews and reports for projects they maintain.
- Moderators can't ban or unban staff, or change roles. Nobody can change their own role, and the last admin can't be demoted (the check locks admin rows).
- Each action writes an append-only `moderation_actions` row (actor, action, target, note, before/after metadata, actor IP) in the same transaction as the change. Purging a review stores a full snapshot of it there.

For a walkthrough of the panel aimed at new staff, see [ADMIN-README.md](ADMIN-README.md).

### What the audit log covers

`audit(tx, actor, …)` records the acting user's ID, not their role, so moderator and admin actions are logged identically. Moderators have `audit.view`, and `listAuditLog` doesn't filter by role, so every staff member sees every entry, including admins' actions. These are the actions available to moderators:

| Moderator action | Audit entry |
| --- | --- |
| Remove or restore a review | `review.remove`, `review.restore` |
| Flag a review, user or security report | `flag.create` |
| Resolve or dismiss flags | `flag.resolve`, `flag.dismiss` |
| Moderate a security report | `report.<status>` |
| Ban or unban a regular user | `user.ban`, `user.unban` |
| Add or edit a game | `game.create`, `game.update` |

Admin-only actions are logged the same way: `review.purge`, `report.reopen`, `role.set`, `ip.ban`, `ip.unban`, `settings.update`, `game.merge`, and bans of staff accounts.

Not logged: changes made directly in the database (including bootstrapping the first admin), automatic clean-scan resolution, and score recalculation. The actor IP on each row is stored but never shown in the panel, and unlike `user_ip_events` it isn't removed by the `IP_RETENTION_DAYS` purge. Rows outlive deleted staff accounts (`actor_id` is set to null).

**Exposure gap:** `ip.view` is admin-only, but `AuditList` (`src/components/admin/AuditList.tsx`) renders `metadata.cidr` for `ip.ban` and `ip.unban` entries to every viewer, so moderators can see banned ranges they can't see on the IP bans page. Per-user IPs and the stored actor IP aren't exposed this way. Moderators can also see users' email addresses on the Users pages.

**Reviews** are soft-deleted (`removed_at`, `removed_by`, `removal_reason`). Removed reviews disappear from project pages, stats and `recalculateProject`, and the `(release_id, user_id)` unique constraint still applies, so a removed review can't be reposted on the same release.

**User bans** (`user_bans`) have a reason and an optional expiry; a ban is active while it isn't revoked or expired. Banning deletes all of the user's sessions. While active, the Auth.js `signIn` callback and the Steam callback refuse sign-in, and every write path (`requireActor`, server actions, and the service `guard`) returns 403 with the reason.

**IP bans** (`ip_bans.cidr`) are matched with Postgres `inet <<= cidr`. They're checked on sign-in (Auth.js `signIn` callback and both Steam routes) and on every write. Browsing stays open. Schema validation rejects ranges wider than /16 (IPv4) or /32 (IPv6), the service refuses ranges containing the acting admin's own IP, and the UI asks for typed confirmation on ranges wider than /24 or /48.

**Client IPs** come from `X-Forwarded-For`, read `TRUSTED_PROXY_HOPS` entries from the right, since everything to the left is client-controlled. With the default of `0` no IP is trusted: nothing is recorded and IP bans never match, and the IP bans page says so. Rate limiting falls back to the old best-effort header so it keeps working. Trusted IPs are recorded in `user_ip_events` on sign-in and on every project, release, review and security report submission, and the worker deletes them after `IP_RETENTION_DAYS` (default 90). Only admins (`ip.view`) can see IPs or search users by IP or CIDR.

**Site settings** (`site_settings`, typed by `siteSettingsSchema`) are cached for 30 seconds per process:

- `readOnlyMode` blocks every non-staff write.
- `registrationsOpen` blocks new accounts. Linking a provider while signed in still works.
- `minReviewTier` is enforced in `submitReview`.
- `announcementBanner` is plain text rendered under the header.

**Games** can be created and edited by moderators (`game.edit`) and merged by admins (`game.merge`). Wikidata and IGDB IDs entered by staff are checked against the catalog before they're stored. A merge moves the source game's projects onto the target and deletes the source, and refuses games that point at different Wikidata items. All three actions are audited (`game.create`, `game.update` with a field diff, `game.merge` with the merged game's title, slug and ID).

## Outbound requests

The server makes requests to a fixed set of hosts only: the three forge APIs (`api.github.com`, `gitlab.com`, `codeberg.org`), `www.wikidata.org`, `id.twitch.tv` and `api.igdb.com` (only when IGDB is configured), and `www.virustotal.com` from the worker. URLs are built from validated parts, never taken from user input as-is: repo URLs pass the `repo_url` allowlist and are reduced to `host/owner/repo` before any API path is built, and catalog lookups use validated QIDs and numeric IGDB IDs. The shared client (`src/lib/forge/client.ts`) refuses redirects, applies timeouts, caps README excerpts at 8 KB, and validates every response with Zod.

Everything that comes back (repo descriptions, topics, READMEs, release names, game titles and descriptions) is treated as untrusted text. It's length-capped, rendered only as React text, and used as form suggestions the user can change. Search text sent to Wikidata and IGDB is stripped of query syntax (`cleanQuery`). Two values are never taken from the client: `is_open_source` comes from the server's cached repo preview, and a picked external game is re-fetched on the server before it's stored.

Repo previews are rate-limited to 20 per user per 10 minutes and game searches to 60 per minute. Responses are cached in Redis (previews 10 minutes, catalog searches a day, game records a week), which also keeps Wikidata and IGDB traffic within their usage policies.

## Known gaps

- **Forge-tagged releases are never scanned.** When the sweep finds a new release tag on the code host, it creates the release from just the tag and date. It never downloads the release files or reads their hashes, and VirusTotal looks files up by SHA-256, so these releases are always "unscanned" (0 points). If one replaces a release with a bad VirusTotal result, the detection penalty disappears. The maintainer's publish-release form does prefill the hash from GitHub's per-file `digest`, but the sweep doesn't use it yet.
- **Codeberg projects can never have a maintainer.** Ownership is proven only through a linked GitHub or GitLab account, so a Codeberg project's `maintainer_user_id` is always null. Nobody can publish a release with a hash, so a Codeberg project never gets a VirusTotal result, and it can't clear a verified threat except through a moderator. Its maximum is 75.
- **Projects without a `repo_url` never get telemetry.** The sweep skips them, so they can never earn CI points or the VirusTotal bonus, even when a release has a hash.
- **`is_asset_free` is trusted blindly**, and so is `is_open_source` on Codeberg.
- **VirusTotal is optional.** Without `VIRUSTOTAL_API_KEY`, every release stays unscanned and the effective maximum is 75.
