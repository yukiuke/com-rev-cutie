# 05 · Reviews

## What it is

Reviews are the core user input. The product doc asks for ratings of **performance quality**, **slop**, **intention** and **security**, while warning that all of them are "user-input and user-biased". Reviews cover the first three; security gets its own evidence-gated process ([09](09-security-reports.md)).

Each review is:

- **Version-pinned**: written against one specific release, so a fixed bug in v1.5 doesn't keep punishing the project for v1.4.
- **Hardware-contextualized**: tagged with OS, CPU architecture and optional hardware notes, so a Steam Deck player can find Steam Deck experiences.
- **Four-axis**: each axis maps to a question from the product doc.

| Axis | Product-doc question | Rated 1.0–5.0 in half steps |
| --- | --- | --- |
| Performance | "Frame-rate, parity with original release/hardware, input delay, glitches" | ✓ |
| Originality | "Slop: is this a needless duplicate of something without adding significant value?" | ✓ |
| Completeness | "Intention: is this just someone trying to throw something out there for clout?" | ✓ |
| Setup ease | A metric the doc invited ("explore more rating metrics"): how painful install and configuration are | ✓ |

Plus up to three **tags** from a fixed list (60 FPS, Zero Input Lag, Rollback, Widescreen, Frame Accurate, Training Mode, Controller, High-Res, Easy Setup, Stable, Audio Issues, Crashes), optional **hardware notes** (160 characters) and an optional **body** (4,000 characters).

## Rules

| Rule | Enforcement |
| --- | --- |
| Must be signed in | Write gate (401) |
| Minimum tier | `minReviewTier` site setting, default Unverified (403) |
| One review per release per user | Unique `(release_id, user_id)`; second attempt returns 409 "You have already reviewed this release." The author may edit the review in place. The release stays fixed. |
| Edit | Author only. Same fields as submission except `releaseId`. Staff-removed and withdrawn reviews return 409. Rate limit reuses `submitReview` (10/hour). An edit enqueues recalculation. |
| Withdraw | Author only. Sets `withdrawn_at`, hides the review from the wall and from scoring, and keeps the unique slot occupied so the author cannot post another review on that release. Distinct from staff `removed_at`. Rate limit: 10/hour. |
| Maintainer's own project | Allowed, but weight is 0 and it's displayed as a "Maintainer note" |
| Rate limit | 10 reviews per hour per user |
| Removed reviews | Staff can remove a review; it disappears from the page and from scoring, and still blocks a re-post on the same release |
| Withdrawn reviews | Hidden from the wall, pulse counts, scoring, and helpful votes. Public reads require `removed_at IS NULL AND withdrawn_at IS NULL`. |
| Helpful votes | Any signed-in user may mark someone else's visible review helpful, once, and may remove that vote. Authors cannot vote on their own review. Removed and withdrawn reviews cannot be voted on. Rate limit: 60 vote changes per hour. |

## User flow: writing a review

```mermaid
flowchart TD
  Start([Scroll to 'Write a review' on a project page]) --> Signed{"Signed in?"}
  Signed -->|no| Prompt["'Sign in to leave a version-pinned review'"] --> SignIn([/signin])
  Signed -->|yes| Rel{"Project has any releases?"}
  Rel -->|no| Hidden["Form isn't shown"]
  Rel -->|yes| Form["Form opens with 'Reviewing as' and your tier"]
  Form --> Pre["Version defaults to latest; OS and architecture prefilled from your browser"]
  Pre --> Rate["Pick 1.0–5.0 for each of the four axes (default 4.0)"]
  Rate --> Tags["Toggle up to 3 tags"]
  Tags --> Notes["Optional hardware notes and review text"]
  Notes --> Submit["Press 'Submit review'"]
  Submit --> Outcome{Server result}
  Outcome -->|ok| OK["'Review submitted. Scores will refresh in a few seconds.' Text and tags clear; review appears on the wall"]
  Outcome -->|409| Dup["'You have already reviewed this release.' Pick another version"]
  Outcome -->|429| RL["'Rate limit exceeded. Retry in Ns.'"]
  Outcome -->|403| Tier["Tier, ban, or read-only message"]
  OK --> Later["A few seconds later: Signal, sentiment, bars and OS breakdown update"]
```

## User flow: reading reviews

```mermaid
flowchart TD
  Wall([Testimonial wall]) --> Filters["Filter pills: All OS or one OS (your OS listed first); All versions or one version"]
  Filters --> Sections["Reviews grouped by who wrote them"]
  Sections --> M["Maintainer notes first: dark, wide tiles with the latest SHA-256"]
  Sections --> D["Developer and Maintainer-tier reviews: wide tiles with per-axis scores"]
  Sections --> C["Community and Unverified reviews: compact tiles"]
  D --> Info["Hover or focus the ⓘ button: OS, architecture, hardware notes, all four scores"]
  C --> Info
```

## UI

### Review form

```text
┌───────────────────────────────────────────────────────────────┐
│ WRITE A REVIEW ?                       [REVIEWING AS COMMUNITY]│
│ Version [v1.4 (latest) ▾]  OS [Windows ▾]  Architecture [x86_64▾]
│ Performance [4.0▾]  Originality [4.0▾]  Completeness [4.0▾]  Setup ease [4.0▾]
│ Tags (up to 3)                                                 │
│ (60 FPS) (Zero Input Lag) (Rollback) (Widescreen) …            │
│ Hardware notes  GPU, driver, Proton version (optional)         │
│ [ Steam Deck OLED, Proton 9                                  ] │
│ Review                                                         │
│ [ Input latency, netplay stability, setup gotchas…           ] │
│ [ Submit review ]   status message                             │
└───────────────────────────────────────────────────────────────┘
```

A fourth tag can't be selected until one is deselected. The status line uses `role="status"` so screen readers announce the result.

### Testimonial wall tiles

```text
┌──── Maintainer note (dark, 2 columns) ───────┐ ┌──── Developer review (2 columns, lavender left border) ─┐
│ ✓ Maintainer note · @alice       2 days ago  │ │ @bob [DEVELOPER]                           4.3  ⓘ      │
│ Setup notes in mint text…                    │ │ [WIN · x86_64] [v1.4] [60 FPS] [ROLLBACK]               │
│ ┌ Latest release v1.4 · SHA-256 ───────────┐ │ │ Review text…                                            │
│ │ a1b2c3…                                  │ │ │ ┌Perf 4.5┐┌Orig 4.0┐┌Comp 4.5┐┌Setup 4.0┐               │
│ └──────────────────────────────────────────┘ │ │ [Helpful · 3]                       1 week ago          │
│ Maintainer ratings carry zero weight.        │ └─────────────────────────────────────────────────────────┘
│ [Helpful]                                    │
└──────────────────────────────────────────────┘
┌─ Community review (1 column) ┐
│ @carol                4.0  ⓘ │
│ [UNVERIFIED · 0.4X]          │  ← only for Unverified tier
│ [STEAMOS · x86_64] [v1.3]    │
│ Review text, clamped to 4    │
│ lines…                       │
│ [Helpful]           3 weeks ago │
└──────────────────────────────┘
```

- The number at the top right of developer and community tiles is the plain average of the reviewer's four scores, not their weighted contribution.
- Tiles pack densely (`grid-flow-row-dense`) in a 4-column grid, so wide and narrow tiles interlock.
- Tag pills are mint on dark maintainer tiles and lavender on light tiles, following the palette rule that mint is never text on a light surface.
- "No reviews match these filters yet." shows when filters exclude everything.
- The page loads up to 200 visible reviews, sorted by helpful votes, then newest.
- Each tile shows **Helpful** or **Helpful · N**. Signed-in viewers who did not write the review get a toggle button; signed-out viewers and the author see the count only. A vote writes a `review_helpful_votes` row, sets `helpful_upvotes` to that count, and enqueues recalculation. Maintainer notes may receive votes; their weight stays 0.
- The author's tile shows **Edit** and **Withdraw**. Edit opens the review form prefilled, without a version picker. Withdraw asks for confirmation, then hides the review. The form copy says a withdrawn review cannot be replaced on that release.
- The wall's heading counts every visible review, including maintainer notes, so it can be higher than the "weighted reviews" count in the hero.

## Technical flow: submitting a review

```mermaid
sequenceDiagram
  autonumber
  participant F as ReviewForm (client)
  participant A as submitReviewAction
  participant G as gatedActor
  participant S as submitReview service
  participant DB as Postgres
  participant Q as BullMQ "scores"
  participant W as Worker
  F->>A: slug + {releaseId, os, arch, 4 scores, tags, hardwareNotes, body}
  A->>A: slug regex, createReviewSchema.parse (half steps, unique tags, strict keys)
  A->>G: IP ban, session, user ban, read-only
  G-->>A: Actor (tier, account age, forge logins)
  A->>S: submitReview(actor, input)
  S->>DB: site settings → minReviewTier check
  S->>DB: load release ⋈ project (404 if missing)
  S->>S: rate limit "submitReview" (10/hour)
  S->>S: baseWeight = userTrustWeight(tier, age, isMaintainer) — stored for reference
  S->>DB: INSERT … ON CONFLICT (release_id, user_id) DO NOTHING
  alt no row returned
    S-->>A: 409 already reviewed
  else inserted
    S->>DB: recordIpEvent("review")
    S->>Q: enqueueRecalculate(projectId) — 1.5 s debounce, deduplicated per project
    A->>A: revalidatePath(/p/slug)
    A-->>F: ok message
    Q->>W: recalculate-project
    W->>DB: recompute summary + today's history row
  end
```

The same operation is available as JSON at `POST /api/reviews` with body `{"kind": "review", "data": {...}}`.

`base_weight` is saved with the review, but the worker doesn't use it. Each recalculation recomputes every review's weight from the reviewer's **current** tier and account age, so a reviewer who later links GitHub immediately carries more weight on all their past reviews. See [06 · Scoring engine](06-scoring-engine.md).

## User flow: editing or withdrawing

The author can change scores, tags, hardware notes, and body on an existing review. The version stays the one they originally reviewed. Withdrawing hides the review; they cannot submit a replacement on that same release.
