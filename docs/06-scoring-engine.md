# 06 · Scoring engine

## What it is

The product doc's hardest ask: "explore options to validate crowd-sourced opinions and distill that analysis to a large audience intuitively." The scoring engine is the validation half. It turns raw reviews into four smoothed dimension scores, combines them with the Security Trust Index into one **Signal** (0–100), and labels the result with a **sentiment badge**. The UI pieces in [02](02-discovery-and-search.md) and [03](03-project-page.md) are the distillation half.

All formulas are pure functions in `src/lib/scoring/` with unit tests in `tests/unit/scoring.test.ts`. They run only in the worker.

## The defenses, in one table

| Threat | Defense | Where |
| --- | --- | --- |
| Throwaway accounts | Tier multiplier (email 0.4×) and a 180-day account-age ramp starting at half weight | `weights.ts` |
| Maintainer self-promotion | Maintainer's reviews on their own project weigh 0 | `userTrustWeight` |
| Vote stacking | One review per release per user | DB unique constraint |
| A few loud early reviews | Bayesian prior pulls every score toward 3.2 until enough weight accumulates | `bayesian.ts` |
| Stale complaints about fixed bugs | Reviews of older releases decay by \(e^{-0.35}\) per newer release | `versionDecay` |
| Clones and wrappers outranking originals | Signal × 0.65 when Originality is below 2.5 | `slopDampener` |
| Well-reviewed malware | Signal × 0.5 or × 0.1 when the trust index is low | `securityGate` |
| Brigading waves | Staff can raise the minimum review tier, remove reviews, ban users and IP ranges | [11](11-moderation-and-admin.md) |

## Formulas

### 1. Review weight

$$W_i = W_{user} \times W_{version}$$

$$W_{user} = \begin{cases} 0 & \text{if the reviewer maintains the project} \\ T \times A + H & \text{otherwise} \end{cases}$$

| Symbol | Meaning | Value |
| --- | --- | --- |
| \(T\) | Tier multiplier | Unverified 0.4, Community 1.0, Developer/Maintainer 1.6. Boosted table for Originality and security reports: Developer/Maintainer 2.0 |
| \(A\) | Account age factor | \(\min(1,\ 0.5 + 0.5 \times \text{ageDays} / 180)\) |
| \(H\) | Helpfulness bonus | \(\min(0.25,\ 0.05 \times \ln(1 + \text{helpfulUpvotes}))\) |
| \(W_{version}\) | Version decay | \(e^{-0.35 \times \Delta r}\), where \(\Delta r\) is how many releases were published after the reviewed one |

Version decay in practice: the latest release counts 100%, one behind 70%, two behind 50%, six behind about 12%.

### 2. Dimension scores (Bayesian average)

Computed separately for Performance, Originality, Completeness and Setup ease, with prior mean \(\mu_0 = 3.2\) and confidence weight \(C = 5\). Originality uses the boosted weights.

$$S = \frac{C \cdot \mu_0 + \sum W_i r_i}{C + \sum W_i}$$

Example: one Community reviewer with a 180-day-old account rates Performance 5.0. Their weight is 1.0, so \(S = (5 \times 3.2 + 1 \times 5) / (5 + 1) = 3.5\). It takes roughly five full-weight reviews before the reviewers' opinion outweighs the prior.

### 3. Security Trust Index

$$STI = \text{clamp}(\text{SourceBaseline} + \text{VtModifier} - \text{FlagPenalty},\ 0,\ 100)$$

Baseline 40, plus 20 for open source, 10 for CI builds, 5 for asset-free; +25 for a clean VirusTotal scan of the latest release, down to −30 for many detections; minus \(50 \times \text{reporter weight}\) per verified threat. Full details, inputs and gaps: [SECURITY-README.md](../SECURITY-README.md).

### 4. Composite Signal

$$\text{Signal} = (0.35 S_{perf} + 0.30 S_{orig} + 0.25 S_{comp} + 0.10 S_{setup}) \times 20 \times M_{security} \times M_{slop}$$

| Multiplier | Rule |
| --- | --- |
| \(M_{security}\) | 1.0 if STI ≥ 60 · 0.5 if 30 ≤ STI < 60 · 0.1 if STI < 30 |
| \(M_{slop}\) | 0.65 if \(S_{orig}\) < 2.5, else 1.0 |

A brand-new project with no reviews and no source signals sits at 3.2 on every axis and STI 40, so its Signal is \(64 \times 0.5 = 32\), labeled "Unrated".

### 5. Sentiment badge

| Signal | Badge |
| --- | --- |
| No weighted reviews | Unrated |
| 85+ | Overwhelmingly Positive |
| 72–84 | Very Positive |
| 60–71 | Positive |
| 45–59 | Mixed |
| 30–44 | Negative |
| Below 30 | Overwhelmingly Negative |

### 6. Other summary fields

| Field | How |
| --- | --- |
| `total_reviews` | Visible reviews with weight above 0, which in practice means every visible review except maintainer notes |
| `os_breakdown` | Per OS: weighted mean of each review's four-score average, and the raw review count |
| `top_tags` | The three tags with the highest summed review weight |

## User flow: understanding a score

The site explains its math in four escalating levels, so casual visitors get a badge and curious ones can see every point.

```mermaid
flowchart TD
  Glance([Glance at a card]) --> L1["Level 1: sentiment badge, shield color, Signal number"]
  L1 --> Hover["Hover or focus the card"]
  Hover --> L2["Level 2: points per dimension, hatched points lost to the gate or slop penalty, 30-day trend"]
  L2 --> Open["Open the project page"]
  Open --> L3["Level 3: four weighted bars, source-signal pills, score history with gate lines"]
  L3 --> Help["Click a '?' help link"]
  Help --> L4["Level 4: FAQ entry with the exact rule; the hub's 'How the signal works' plots the real curves"]
```

## Technical flow: recalculation pipeline

```mermaid
flowchart TD
  M1[createProject] --> E
  M2[submitReview] --> E
  M3[submitSecurityReport] --> E
  M4[publishProjectRelease] --> E
  M5[linkForkParent] --> E
  M6["Staff: moderate report, remove / restore / purge reviews, ban with review removal"] --> E
  M7["Telemetry sync, only when an STI input changed"] --> E
  E["enqueueRecalculate(projectId): delay 1.5 s, dedup id recalc:projectId, extend + replace"] --> Q[("BullMQ queue 'scores'")]
  Q --> W["Worker: concurrency 4, 3 attempts, exponential backoff from 2 s"]
  W --> Load["Load project flags, all releases, visible reviews ⋈ users (current tier, account anchor date), all security reports"]
  Load --> Agg["aggregateProject(): pure function"]
  Agg --> Tx["One transaction"]
  Tx --> U1["UPSERT project_score_summaries"]
  Tx --> U2["UPSERT project_score_history for today's UTC date (last run of the day wins)"]
```

Why the debounce matters: a staff member removing 50 reviews from one project, or a burst of reviews, collapses into a single recalculation. Each new mutation pushes the delay back (`extend`) and replaces the pending job, and a job that's already running is kept (`keepLastIfActive`).

## Technical flow: score history

```mermaid
flowchart TD
  Recalc([Any recalculation]) --> Snap["project_score_history (project_id, day): Signal, STI, total reviews"]
  Snap --> Card["Cards: last 30 days"]
  Snap --> Detail["Project page: last 365 days, shown 30 / 90 / 365"]
  Card --> Fill["fillDailySeries: one point per UTC day; days without a recalculation carry the previous value; days before the first snapshot are empty"]
  Detail --> Fill
  Fill --> Enough{"Enough points?"}
  Enough -->|no| Collect["'Collecting history'"]
  Enough -->|yes| Plot["Sparkline with change over the window"]
```

A project only gets a snapshot on days something triggers a recalculation. The window query also fetches the last snapshot before the window starts, so a flat line at the left edge reflects the real earlier value rather than a gap.

## Key files

| File | Contents |
| --- | --- |
| `src/lib/scoring/weights.ts` | Tier tables, age factor, helpfulness bonus, version decay, stored-weight rounding |
| `src/lib/scoring/bayesian.ts` | Bayesian average, security gate, slop dampener, Signal, signal breakdown for the card, sentiment |
| `src/lib/scoring/securityIndex.ts` | STI formula |
| `src/lib/scoring/aggregate.ts` | `aggregateProject`: the whole summary from raw inputs |
| `src/lib/scoring/history.ts` | Daily series filling and deltas |
| `src/worker/jobs/recalculateScores.ts` | Loads inputs, writes summary and history |
| `src/lib/queue/client.ts` | Queues, debounce, telemetry dedup |
