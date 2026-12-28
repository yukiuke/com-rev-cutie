# 02 · Discovery hub and search

## What it is

The landing page (`/`) is a dashboard for finding projects. It answers the product doc's UI asks directly: a "dashboard look and feel", "pleasant for information delivery", and a "robust search focus, interface, filters and performance". It has five parts:

| Part | Component | Purpose |
| --- | --- | --- |
| Hero and command search | `DiscoveryGrid`, `CommandSearchBar` | Search by name, game or game version, with type, OS and anti-slop filters |
| Ecosystem Pulse | `EcosystemPulse` | Four live stats tiles about the whole site |
| Results grid | `DiscoveryGrid`, `ProjectBentoCard` | Top projects by Signal, or search results |
| Featured fork lineage | `ForkLineageTree` | The largest fork family, upstream first |
| How the signal works | `ScoringExplainer` in `src/app/page.tsx` | Plain-language scoring rules with small curve plots |

Nobody needs to sign in to browse or search.

## User flow: finding a project

```mermaid
flowchart TD
  Land([Open the hub]) --> Default["See 'Top signal' grid: 24 projects, highest Signal first"]
  Default --> Choice{What next?}
  Choice -->|"Press Ctrl/⌘ K or click the search pill"| Focus["Search pill expands and shows the filter drawer"]
  Choice -->|"Click a type segment in the 'Indexed projects' tile"| TypeFilter["Search resets to that one type and the page scrolls to results"]
  Choice -->|"Hover or Tab onto a card"| Peek
  Focus --> Type["Type a name, game, or version (max 100 chars)"]
  Focus --> Chips["Toggle Type chips, OS chips, 'Hide Low-Originality Forks'"]
  Type --> Results["Results update ~200 ms after the last change; heading shows 'N matching projects'"]
  Chips --> Results
  TypeFilter --> Results
  Results --> Empty{"Any matches?"}
  Empty -->|no| Hint["'No projects match. Try fewer facets or a different spelling.'"]
  Hint --> Focus
  Empty -->|yes| Peek["Card expands below itself: 30-day trend, score breakdown, OS ratings, top tags"]
  Peek --> Open["Click or press Enter on a card"]
  Open --> Detail(["Project page /p/slug"])
  Results -->|"'Clear all' or Esc"| Default
```

## UI

### Page layout (large screens)

```text
┌──────────────────────────────────────────┬────────────────────────┐
│ DRIVEN BY COMMUNITY                      │ Indexed    │ Weighted  │
│ Game project quality accuracy & security │ projects   │ reviews   │
│ Trust-weighted, version-pinned reviews…  │ 42  ▇▇▅▃▁  │ 318 ∿∿∿   │
│                                          │ 9 forks    │ +12 week  │
│ ┌──────────────────────────────────────┐ ├────────────┼───────────┤
│ │ 🔍 Search decomps, recomps…   Ctrl K │ │ Verified   │ Avg trust │
│ ├──────────────────────────────────────┤ │ devs       │ index ▮▮▮ │
│ │ TYPE  Decomp Recomp Port Mod Plugin  │ │ 17 ▇▇▅▁    │ 63 (dark) │
│ │ OS    Win SteamOS macOS Android      │ │            │           │
│ │ Hide Low-Originality Forks  Clear all│ │            │           │
│ └──────────────────────────────────────┘ │            │           │
│  hero tile, dark, 4 columns              │ Pulse, 2 columns       │
├──────────────────────────────────────────┴────────────────────────┤
│ TOP SIGNAL                                                        │
│ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐               │
│ │ card     │ │ card     │ │ card     │ │ card     │  4 per row    │
│ └──────────┘ └──────────┘ └──────────┘ └──────────┘               │
├──────────────────────────────────────────┬────────────────────────┤
│ ⑂ FEATURED FORK LINEAGE                  │ HOW THE SIGNAL WORKS   │
│ DECOMP  Upstream project ........ 81     │ Tiered trust    ╱‾‾    │
│  └─ PORT  Fork A ................ 74     │ Version decay   ╲__    │
│      └─ MOD  Fork B [Low orig] .. 31     │ Security gate   _┌‾    │
│                                          │ Anti-slop              │
└──────────────────────────────────────────┴────────────────────────┘
```

On tablets the results grid shows two cards per row; on phones everything stacks into one column.

### Command search bar

- **Resting**: one rounded input with a search icon and a `Ctrl K` (or `⌘ K` on macOS) hint.
- **Expanded**: when the input is focused, or whenever any filter is active, a drawer slides open beneath it with three rows: Type chips (Decomp, Recomp, Port, Mod, Plugin), OS chips (Win, SteamOS, macOS, Android), and the **Hide Low-Originality Forks** toggle. **Clear all** appears when anything is set.
- `Ctrl/⌘ K` focuses and selects the input from anywhere on the hub. `Esc` closes the drawer.
- Chips are multi-select. Within a row the choices are OR'd together; rows are AND'd.
- The hub reads and writes `q`, `type`, `os`, and `hideLowOriginality` on `/`. Changing filters updates the address bar with `history.replaceState`, so a refresh or shared link restores the same filters. Typing does not create a history entry per keystroke. An empty search uses `/` with no query.
- While a request is in flight the heading shows "Searching…"; a failed request shows "Search failed. Try again."

### Project card (three layers)

```text
 Resting                                  Hover / keyboard focus (overlays the row below)
┌─────────────────────────────┐          ┌─────────────────────────────┐
│ [RECOMP]           🛡 72    │          │ [RECOMP]           🛡 72    │
│ Project Name                │          │ Project Name                │
│ Game · Rev A · Arcade       │          │ Game · Rev A · Arcade       │
│ VERY POSITIVE ⑂FORK ✦AI WIN 4.3        │ VERY POSITIVE ⑂FORK ✦AI WIN 4.3
│                             │          │                             │
│ 14 weighted reviews     78  │          │ 14 weighted reviews     78  │
└─────────────────────────────┘          ├─────────────────────────────┤
                                         │ 30-day signal ∿∿∿∿∿●   +4   │
                                         │ ████▓▓▓▒▒░░╱╱╱  signal bar  │
                                         │ ● Perf 4.2   ● Orig 3.9     │
                                         │ ● Comp 4.0   ● Setup 3.1    │
                                         │ −8 pts from security gate   │
                                         │ ███▆▆▂ OS share bar         │
                                         │ Win 4.3 (9) SteamOS 4.1 (4) │
                                         │ 60 FPS · Rollback · Stable  │
                                         └─────────────────────────────┘
```

Resting layer, always visible:

| Element | Meaning |
| --- | --- |
| Type pill `[RECOMP]` | Project type |
| Shield with number | Security Trust Index. Mint = Trusted (60+), mauve = Caution (30–59), dark = Unsafe (under 30) |
| Name, game, version, platform | Game version only when the project targets a specific revision or region |
| Sentiment pill | "Overwhelmingly Positive" through "Overwhelmingly Negative", or "Unrated" |
| Fork pill | The project has a fork parent |
| AI-Assisted pill | The submitter disclosed meaningful AI assistance, or staff confirmed a community report. Hover for which. |
| Your-OS pill, e.g. `WIN 4.3` | Average rating from reviewers on the visitor's detected OS, only if any exist |
| "N weighted reviews" and the big number | Count of reviews that carry weight, and the Signal (0–100) |

Revealed layer, on hover or focus:

- **30-day signal sparkline** with the change over the window ("Collecting history" until there are enough points).
- **Signal composition bar**: how many of the Signal's points come from each dimension (Performance, Originality, Completeness, Setup ease), plus a hatched segment for points lost to the security gate or the low-originality penalty, with the reason spelled out underneath.
- **OS share bar**: how reviews split across operating systems, with each OS's average. The visitor's OS is listed first and in bold.
- **Top tags**: up to three of the most heavily weighted review tags.

The revealed panel sits outside the card's normal flow, so expanding one card never reshuffles the grid. Clicking anywhere on the card opens the project page.

### Ecosystem Pulse

| Tile | Big number | Chart | Interaction |
| --- | --- | --- | --- |
| Indexed projects | Total projects; hint shows tracked forks | Segmented bar by type, with an inner mauve sliver for the share that are forks | Clicking a type segment filters the grid to that type and scrolls to it |
| Weighted reviews | Visible reviews; hint shows "+N this week" | 30-day reviews-per-day sparkline | — |
| Verified devs | Users at Developer or Maintainer tier | Segmented bar of users per trust tier | — |
| Avg trust index (dark tile) | Mean STI across projects | 10-bucket histogram of STI, colored by gate band, with guide lines at 30 and 60 | — |

### Scoring explainer

A dark tile with four rules, three of them illustrated by small curve plots drawn from the real scoring functions (`accountAgeFactor`, `versionDecay`, `securityGate`), so the explainer can't drift from the math. It links to the full FAQ.

## Technical flow: search

```mermaid
sequenceDiagram
  autonumber
  participant U as Browser (DiscoveryGrid)
  participant R as GET /api/projects
  participant L as Redis rate limiter
  participant Q as searchProjects()
  participant DB as Postgres
  U->>U: State changes (query, chips); history.replaceState writes q, type, os, hideLowOriginality
  U->>U: Wait 200 ms, abort any older request
  alt search matches the server-rendered URL state
    U->>U: Show the server-rendered matching first page
  else
    U->>R: ?q=…&type=decomp,port&os=windows&hideLowOriginality=1
    R->>L: rateLimit("search", client IP) — 60 per minute
    alt over limit
      R-->>U: 429 "Too many searches"
    else allowed
      R->>R: projectSearchSchema.parse(params)
      R->>Q: q, type[], os[], hideLowOriginality, limit ≤ 50
      Q->>DB: SELECT projects ⋈ games ⟕ project_score_summaries + 30-day history
      DB-->>Q: rows
      Q-->>R: ProjectCard[] (history gaps filled per day)
      R-->>U: 200 JSON, Cache-Control: public, max-age=15, stale-while-revalidate=60
      U->>U: Animate cards in and out (motion layout)
    end
  end
```

How the query is built (`src/lib/queries.ts`):

| Filter | SQL |
| --- | --- |
| Text `q` | `name ILIKE %q%` or `games.title ILIKE %q%` or `game_version ILIKE %q%`, or trigram `word_similarity(q, name or title) >= 0.35`. The threshold is below `pg_trgm`'s default so short typos like "smsh" still match. `%`, `_` and `\` in the query are escaped. |
| Type chips | `projects.type IN (…)` |
| OS chips | `os_breakdown ?| ARRAY[…]`: the project has at least one weighted review on one of the chosen OSes |
| Hide Low-Originality Forks | Keep a project when `parent_project_id` is null, or `COALESCE(weighted_originality, 3.2) >= 2.5`. Hides only forks whose weighted originality is below 2.5. A missing summary counts as 3.2. Non-forks stay visible even if originality is low. |
| Order | With text: best trigram similarity first, then Signal. Without text: Signal descending. |

Trigram GIN indexes on `projects.name` and `games.title` keep fuzzy search fast without a separate search engine.

## Technical flow: page load

```mermaid
flowchart TD
  Req([GET /?q=&type=&os=&hideLowOriginality=]) --> Parse["projectSearchSchema.safeParse(searchParams); invalid query falls back to an empty search"]
  Parse --> Parallel["Promise.all"]
  Parallel --> S["searchProjects: parsed q, type, os, hideLowOriginality, limit 24"]
  Parallel --> P["getEcosystemPulse: counts, STI histogram, 30-day review series, tier and type counts"]
  Parallel --> L["getFeaturedLineage: the root project with the most direct forks, then its full tree"]
  S --> Render[Server-render the matching first page]
  P --> Render
  L --> Render
  Render --> Client["Client: initialize search from the URL; filter changes use history.replaceState; empty search is / with no query"]
```

OS detection runs only in the browser (`detectOs` reads the user agent and `navigator.userAgentData`). Nothing about the visitor's OS is sent to the server.
