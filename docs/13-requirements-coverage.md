# 13 · Requirements coverage and open items

This page traces each line of the original product doc, *FGC Projects Rating Site Requirements*, to the features that answer it, then lists what's still open: gaps found while writing these docs, and the pending change requests in `.plan/Change Request Notes.md`.

## From goal to features

```mermaid
flowchart TD
  Goal(["Goal: let users rate re-comps, de-comps, ports, mods and plugins"]) --> Perf["Performance quality"]
  Goal --> Slop["Slop"]
  Goal --> Sec["Security"]
  Goal --> Int["Intention"]
  Goal --> Bias["'All ratings are user-input and user-biased'"]
  Perf --> PerfF["Performance axis · OS, arch, hardware notes · tags like 60 FPS, Zero Input Lag · per-OS breakdown"]
  Slop --> SlopF["Originality axis, developer-boosted · anti-slop dampener · fork lineage · Hide Low-Originality filter · AI-Assisted tag"]
  Sec --> SecF["Security Trust Index · VirusTotal on hashes · evidence-gated, moderator-verified reports · version-pinned clearing"]
  Int --> IntF["Completeness axis · fork lineage and originality as context"]
  Bias --> BiasF["Trust tiers · account-age ramp · Bayesian prior · version decay · self-review zero · one review per release · rate limits · moderation"]
  PerfF --> Distill
  SlopF --> Distill
  SecF --> Distill
  IntF --> Distill
  BiasF --> Distill
  Distill["'Distill to a large audience intuitively': Signal, sentiment badge, shield, hover breakdown, charts, FAQ help links"]
```

## Line by line

| Product doc says | Status | How it's answered | See |
| --- | --- | --- | --- |
| Rate decomps, recomps, ports, mods, plugins | Done | `project_type` enum; type pills; type filters | [02](02-discovery-and-search.md), [07](07-project-submission.md) |
| **Performance quality**: frame-rate, parity, input delay, glitches | Done | Performance axis (35% of Signal), OS/arch/hardware context per review, performance tags, per-OS averages | [05](05-reviews.md) |
| **Slop**: needless duplicate without significant value? | Done | Originality axis with 2.0× developer weight; 0.65× Signal below 2.5; fork lineage tree; hide-low-originality filter | [10](10-fork-lineage.md) |
| **Security**: anyone can lie and say "VIRUS", or be on an old version | Done | Reports need sandbox evidence from allowlisted hosts and moderator verification; reporter weight; reports pinned to releases and cleared by a newer clean scan; automated VirusTotal and source signals | [09](09-security-reports.md), [SECURITY-README](../SECURITY-README.md) |
| **Intention**: thrown out for clout? Relies on slop | Partly | Completeness axis ("Is it finished, or was it thrown out for clout?") plus Originality. No dedicated intent signal such as maintenance activity in the score; last commit is shown but not scored | [05](05-reviews.md) |
| All ratings are user-input and user-biased | Done | Weighted, smoothed, decayed aggregation with self-review and stacking defenses | [06](06-scoring-engine.md) |
| Explore options to validate crowd-sourced opinions | Done | Tier weighting, age ramp, Bayesian prior, version decay, moderation, brigading controls (minimum review tier, bans, IP bans) | [06](06-scoring-engine.md), [11](11-moderation-and-admin.md) |
| Distill that analysis to a large audience intuitively | Done | Sentiment badge, shield, single Signal number, hover breakdown with "points lost", sparklines, score history, scoring explainer with real curves, FAQ help links on every label | [02](02-discovery-and-search.md), [03](03-project-page.md) |
| Explore more rating metrics with synergy | Done | Setup ease axis; OS compatibility; CI builds, open source, asset-free; score history; Ecosystem Pulse | [03](03-project-page.md) |
| Verified vs unverified users via connected accounts (OAuth or lighter) | Done | Four trust tiers from GitHub, GitLab, Discord, Steam, email; linked accounts page; tiers only rise | [04](04-accounts-and-trust.md) |
| Verification adds trust and weight | Done | 0.4× / 1.0× / 1.6× (2.0×) multipliers; maintainer ownership via linked forge login | [04](04-accounts-and-trust.md) |
| UI: chill color scheme | Done | Lavender, ink, mint and mauve palette with a contrast rule for mint | [01](01-architecture.md#design-system) |
| UI: pleasant for information delivery | Done | Bento tiles, progressive disclosure, accessible charts | [02](02-discovery-and-search.md) |
| UI: dashboard look and feel | Done | Bento grid hub, Ecosystem Pulse tiles, project dashboard | [02](02-discovery-and-search.md), [03](03-project-page.md) |
| UI: robust search focus, interface, filters, performance | Done | `Ctrl/⌘ K` command search, type/OS/originality facets, typo-tolerant trigram search, debounced and cached | [02](02-discovery-and-search.md) |

## Gaps found while documenting

Behavior that is missing, inconsistent with what the UI says, or only half wired. Ordered roughly by user impact.

| Gap | Effect | Where |
| --- | --- | --- |
| No way to claim a project after it's listed | The submit form says "the owner can claim it later", but a maintainer can only be set at creation, and the duplicate check blocks the owner from resubmitting. The real owner can't publish releases or attach hashes. | `createProject`, `RepoPreviewCard` |
| Helpful votes have no UI | `helpful_upvotes` raises reviewer weight (up to +0.25) and sorts the wall, but only the seed script sets it | `TestimonialWall`, `weights.ts` |
| Reviews can't be edited or withdrawn | Authors are stuck with a review until a newer release exists | `submitReview` |
| Hub heading says "Top signal this week" | The default grid is all-time top Signal, not weekly | `DiscoveryGrid` |
| "Hide Low-Originality Forks" hides non-forks too | Filters on Originality < 2.5 for every project, fork or not | `searchProjects` |
| Search state isn't in the URL | Filtered results can't be bookmarked or shared, unlike admin lists | `DiscoveryGrid` |
| AI-Assisted is self-declared only | The tooltip mentions "community-verified" but no verification exists | `AiTag` |
| Fork parent on unclaimed projects can't be corrected in the UI | Only a maintainer can change an existing parent | `linkForkParent` |
| `users.reputation_score` is unused | Column exists from the original plan; nothing reads or writes it | `drizzle/schema.ts` |
| `reviews.base_weight` is stored but not used | Worker recomputes weights live; the stored value can mislead anyone reading the table | `submitReview`, `aggregate.ts` |
| Trust-index gaps | Forge-tagged releases never scanned; Codeberg projects capped at 75; `is_asset_free` unverified | [SECURITY-README](../SECURITY-README.md#known-gaps) |
| Audit log shows banned CIDRs to moderators | Moderators can see ranges they can't see on the IP bans page | [SECURITY-README](../SECURITY-README.md#what-the-audit-log-covers) |

## Pending change requests

From `.plan/Change Request Notes.md`. None of these is implemented yet.

| Request | Current state | Notes for whoever picks it up |
| --- | --- | --- |
| Indirect support contact that resists scripted bots and AI scraping | Not started. The only public pages are About and FAQ. | The write gate, rate limiter and IP bans can be reused. A signed-in-only form (Community tier and up) would inherit most anti-bot protection for free. |
| Suggestion box for features and rules, with a volunteer call to action | Not started | Could reuse the staff flag queue pattern for triage, and the audit log for decisions |
| Pre-populate production with real projects | Not started. `npm run db:seed` truncates every table and is development-only. | Needs a non-destructive import path that goes through `createProject` (so canonical URLs, games and telemetry work), plus a decision on who is recorded as submitter |
| Accept evidence links from any host, marked unverified? | Not adopted: non-allowlisted hosts are rejected at validation | Accepting arbitrary links would let bad actors send trusting users to fake "security" sites. If it's ever added, links should go only to staff, never be rendered publicly, and still never be fetched by the server. |
| Feature-set documentation | Done | This folder |
