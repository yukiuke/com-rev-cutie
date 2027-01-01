# 01 · Architecture

## What it is

A Next.js 15 App Router site backed by Postgres and Redis, with a separate background worker. The web app serves pages and accepts writes; it never computes scores. Every write that could change a score queues a job, and the worker recomputes the project's summary row, which pages then read.

Stack: Next.js 15 · React 19 · Tailwind CSS v4 · Auth.js v5 · Drizzle ORM · Postgres 16 with `pg_trgm` · Redis 7 · BullMQ · Zod · Vitest.

## System overview

```mermaid
flowchart TD
  Browser([Browser])
  subgraph web ["web container: Next.js"]
    Pages["Server-rendered pages: /, /p/slug, /submit, /admin ..."]
    Actions["Server actions: reviews, reports, releases, forks, submit, admin"]
    API["REST routes: /api/projects, /api/reviews, /api/auth/*, /api/health"]
  end
  subgraph worker ["worker container: BullMQ consumer"]
    Recalc["recalculate-project"]
    Telemetry["sync-repo-telemetry, telemetry-sweep, purge-ip-events"]
  end
  PG[("Postgres 16")]
  Redis[("Redis 7")]
  Forges["GitHub / GitLab / Codeberg APIs"]
  Catalog["Wikidata / IGDB"]
  VT["VirusTotal"]
  Steam["Steam OpenID + Web API"]

  Browser --> Pages
  Browser --> Actions
  Browser --> API
  Pages -->|read summaries| PG
  Actions -->|write rows| PG
  Actions -->|enqueue jobs, rate limits, caches| Redis
  API --> PG
  API --> Redis
  Actions -->|repo preview| Forges
  Actions -->|game search| Catalog
  API -->|Steam sign-in| Steam
  Redis -->|jobs| Recalc
  Redis -->|jobs| Telemetry
  Recalc -->|upsert summary + daily history| PG
  Telemetry --> Forges
  Telemetry --> VT
  Telemetry -->|update project, releases| PG
  Telemetry -->|enqueue if changed| Redis
```

In production (`docker-compose.prod.yml`) only `web` joins the public Dokploy network. Postgres, Redis and the worker sit on `internal_net`. Development runs the same services, with Node inside a Toolbx container; see the [developer README](dev/README.md).

## Code layout

| Area | Path | Purpose |
| --- | --- | --- |
| Pages | `src/app/**/page.tsx` | Server components that read through `src/lib/queries.ts` |
| Server actions | `src/app/actions.ts`, `src/app/submit/actions.ts`, `src/app/admin/actions.ts` | Form-driven writes from the UI |
| REST routes | `src/app/api/**/route.ts` | JSON API for search and the same writes |
| Services | `src/lib/services/` | All business rules: mutations, moderation, releases, access, accounts, games |
| Scoring | `src/lib/scoring/` | Pure functions: weights, Bayesian averages, STI, history helpers |
| Validation | `src/lib/validation/schemas.ts` | Every Zod schema for external input |
| Forge and catalog clients | `src/lib/forge/`, `src/lib/games/` | Outbound requests with allowlisted hosts |
| Worker | `src/worker/` | BullMQ consumers and job implementations |
| Schema and migrations | `drizzle/` | Drizzle schema, SQL migrations, seed |
| UI components | `src/components/` | Bento tiles, charts, forms, admin primitives |

## The write path

Every user write goes through the same gate whether it arrives as a server action or a REST call. The services then apply feature-specific rules.

```mermaid
flowchart TD
  Start([User submits a form or API call]) --> Parse["Zod schema parses the input; REST routes also require Content-Type: application/json"]
  Parse --> IpBan{"Client IP inside an active IP ban?"}
  IpBan -->|yes| E403a[403 suspended]
  IpBan -->|no| Session{"Signed-in session?"}
  Session -->|no| E401[401 sign in required]
  Session -->|yes| Load["loadActor: tier, role, active ban, linked forge logins"]
  Load --> Ban{"Active user ban?"}
  Ban -->|yes| E403b["403 with the ban reason"]
  Ban -->|no| RO{"Read-only mode and not staff?"}
  RO -->|yes| E403c[403 read-only]
  RO -->|no| Service["Service: tier check, ownership check, rate limit, DB transaction"]
  Service --> IP["Record client IP event, when the proxy is trusted"]
  IP --> Enqueue["Enqueue recalculate-project, debounced 1.5 s"]
  Enqueue --> Done(["Response sent, page revalidated"])
```

`gatedActor` in `src/lib/api.ts` implements the gate. Errors are `MutationError(status, message)` and are returned to the UI as plain messages.

## The read path

Pages are rendered on the server (`dynamic = "force-dynamic"`) and read precomputed rows. No page or GET route runs the scoring math.

```mermaid
flowchart TD
  Req([GET a page]) --> Layout["Root layout: viewer session + site settings (cached 30 s)"]
  Layout --> Query["src/lib/queries.ts"]
  Query --> Summ[("project_score_summaries")]
  Query --> Hist[("project_score_history")]
  Query --> Rows[("projects, games, releases, reviews")]
  Summ --> Render[Server-render HTML]
  Hist --> Render
  Rows --> Render
  Render --> Hydrate["Client hydrates; UserContextProvider detects OS and CPU architecture"]
```

## Data model

The core tables. Auth.js tables (`accounts`, `sessions`, `verification_tokens`) and moderation tables are summarized after the diagram.

```mermaid
erDiagram
  users ||--o{ accounts : "links providers"
  users ||--o{ reviews : writes
  users ||--o{ security_reports : files
  users ||--o{ projects : maintains
  games ||--o{ projects : "is target of"
  projects ||--o{ projects : "forks (parent_project_id)"
  projects ||--o{ project_releases : has
  projects ||--|| project_score_summaries : "summarized by"
  projects ||--o{ project_score_history : "snapshotted daily"
  project_releases ||--o{ reviews : "reviewed in"
  project_releases ||--o{ security_reports : "reported in"

  users {
    uuid id
    varchar username
    enum tier
    enum role
    varchar oauth_provider "trust anchor"
    timestamptz oauth_account_created_at
    int public_repo_count
  }
  projects {
    uuid id
    varchar slug
    enum type "decomp recomp port mod plugin"
    text repo_url "unique, case-insensitive"
    varchar game_version
    bool is_open_source
    bool has_ci_builds
    bool is_asset_free
    bool ai_assisted_tag
    uuid maintainer_user_id
    uuid parent_project_id
  }
  project_releases {
    uuid id
    varchar version_tag
    bool is_latest
    char sha256_hash
    smallint vt_malicious_count
  }
  reviews {
    uuid id
    enum os
    enum arch
    numeric performance_score
    numeric originality_score
    numeric completeness_score
    numeric setup_ease_score
    text_array tags "max 3"
    timestamptz removed_at "soft delete"
  }
  security_reports {
    uuid id
    varchar behavior_category
    text evidence_url
    enum status
    numeric reviewer_weight
  }
  project_score_summaries {
    numeric weighted_performance
    numeric weighted_originality
    numeric weighted_completeness
    numeric weighted_setup_ease
    numeric security_trust_index
    numeric composite_signal_score
    varchar sentiment_badge
    jsonb os_breakdown
    text_array top_tags
  }
```

Other tables:

| Table | Purpose |
| --- | --- |
| `accounts` | Auth.js provider links. `login` stores the provider handle (GitHub login, GitLab username, Steam custom URL) and is the only basis for repo ownership. |
| `sessions`, `verification_tokens` | Auth.js database sessions and magic-link tokens. |
| `moderation_flags` | Staff-to-staff notes on reviews, users and security reports. |
| `user_bans`, `ip_bans` | Account suspensions and CIDR bans, each with optional expiry and revocation. |
| `user_ip_events` | Trusted client IPs on sign-in and submissions, purged after `IP_RETENTION_DAYS`. |
| `moderation_actions` | Append-only audit log of every staff action. |
| `site_settings` | Key-value settings: read-only mode, registrations, minimum review tier, banner. |

Key constraints enforced by the database: one review per `(release_id, user_id)`; one project per canonical repo URL (`lower(repo_url)` unique); one release per `(project_id, version_tag)`; ratings between 1.0 and 5.0; at most three tags.

## Architectural invariants

These come from `.cursorrules` and are enforced in code:

| Invariant | Where it's enforced |
| --- | --- |
| All external input is validated with Zod | `src/lib/validation/schemas.ts`; strict objects reject unknown keys |
| No `eval`, `new Function`, `child_process`, `dangerouslySetInnerHTML` | ESLint rules; all third-party text renders as React text |
| No hosted binaries; only repo URLs and SHA-256 hashes | No upload endpoints exist |
| `repo_url` only on github.com, gitlab.com, codeberg.org over HTTPS | `repoUrlSchema`, `isAllowlistedHttpsUrl` |
| `evidence_url` only on VirusTotal, Hybrid Analysis, Any.Run over HTTPS | `evidenceUrlSchema` |
| Maintainer reviews weigh zero; maintainers can't report their own project | `userTrustWeight`, `submitSecurityReport` |
| One review per release per user | Unique constraint plus `onConflictDoNothing` |
| Scores are never computed in a GET | Pages read `project_score_summaries`; mutations enqueue `recalculate-project` |

## Design system

Colors are Tailwind theme tokens in `src/app/globals.css`.

| Token | Hex | Used for |
| --- | --- | --- |
| `canvas` | `#E7E3F7` | Page background, form inputs |
| `card` | `#F3F0FC` | Light tiles (`.tile`) |
| `ink` | `#0E0920` | Text on light surfaces; dark tiles (`.tile-dark`) |
| `cta` | `#A899E2` | Buttons, active filter chips, focus rings, chart accents |
| `safe` | `#C7F5F2` | "Trusted" and clean-scan signals. Only as text inside dark tiles, or as a pill background behind ink text. Never as text on light surfaces. |
| `lineage` | `#C394C7` | Caution pills, fork lineage connectors, AI-Assisted tag, penalty hatching |

Building blocks:

- **`.tile` / `.tile-dark`**: rounded 1.25 rem Bento tiles. Pages use a 6-column grid on large screens (`lg:grid-cols-6`) with tiles spanning 2, 4 or 6 columns, collapsing to one column on mobile.
- **`.pill`**: small uppercase chip used for types, tiers, tags, verdicts and filters.
- **Progressive disclosure**: resting cards show only the essentials; detail appears on hover or keyboard focus (`group-hover`, `group-focus-visible`, `focus-within`).
- **Help links**: a small `?` button (`HelpLink`) beside most labels jumps to the matching FAQ entry, which opens automatically (`FaqHashOpener`).
- **Accessibility**: every chart has a text `label`; filter chips use `aria-pressed`; results use `aria-live`; `prefers-reduced-motion` disables transitions.

## Global shell

Every page shares the same frame (`src/app/layout.tsx`):

```text
┌───────────────────────────────────────────────────────────────┐
│ [CR] Community Review Cutie     Submit  Admin  @user [TIER] ? │  SiteHeader
│                                                    Sign out   │  (signed out: one "Sign in" button)
├───────────────────────────────────────────────────────────────┤
│ [READ-ONLY] Announcement banner text                          │  SiteNotice (only when set)
├───────────────────────────────────────────────────────────────┤
│                                                               │
│                         page content                          │
│                                                               │
├───────────────────────────────────────────────────────────────┤
│ About Us   FAQ                       Ctrl / ⌘ K searches hub  │  SiteFooter
└───────────────────────────────────────────────────────────────┘
```

- **Submit** and the `@username` link (to Linked accounts) appear only when signed in. **Admin** appears only for moderators and admins.
- The tier pill shows the viewer's current trust tier, with a `?` to the trust-tier FAQ.
- The notice bar shows the admin's announcement, and a "Read-only" pill while read-only mode is on.
