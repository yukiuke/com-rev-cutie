# 07 · Project submission

## What it is

`/submit` lets Community-tier users and above add a project to the index. The design goal is low effort with high accuracy: paste a repository link and the form fills itself in from the code host, then the submitter checks it, picks the game and answers two declarations.

Rules that keep the index clean:

- Repositories only on `github.com`, `gitlab.com` or `codeberg.org` over HTTPS. Projects without a repo are allowed but never get telemetry.
- Each repository can be listed once (canonical `https://host/owner/repo`, compared case-insensitively).
- Games come from Wikidata or IGDB, so titles and platforms aren't free text.
- Open-source status is read from the forge's license data on the server, never from the form.
- Asset-free and AI-assisted must be answered explicitly; there are no defaults to click past.
- A Yes on AI-assisted shows the tag immediately with source `disclosed`. If the submitter said No, a Community-tier user who is not the maintainer may file one pending AI report. Staff confirm or reject it.
- 5 submissions per user per day.

## User flow

```mermaid
flowchart TD
  Start([Click 'Submit' in the header]) --> Gate{"Signed in, Community tier or higher?"}
  Gate -->|signed out| SI["'Sign in to submit a project'"]
  Gate -->|Unverified| Up["Explains the tier needed; links to Linked accounts"]
  Gate -->|yes| Paste["Paste the repository link"]
  Paste --> Read["'Reading the repository…' (~0.5 s after a valid-looking URL)"]
  Read --> R{Result}
  R -->|"error (unreachable, not found, rate limited)"| Manual["Message shown; fill the form by hand"]
  R -->|already listed| Dup["Alert: already listed, with a link to the existing project. Submit disabled"]
  R -->|found| Found["'We found' tile: description, guessed type, license, fork status, releases, topics, maintainer status"]
  Found --> Prefill["Name, address (slug), summary, type, game search and version chips prefilled; untouched fields only"]
  Manual --> Edit
  Prefill --> Edit["Review and edit fields"]
  Edit --> Slug{"Typed a custom address?"}
  Slug -->|taken| Taken["'That address is taken.'"] --> Edit
  Slug -->|free| Game
  Edit --> Game["Game: confident match preselected, or search Wikidata / IGDB"]
  Game --> Ver["Optional game version: type it, or click chips such as 'Rev A', 'Japan'"]
  Ver --> Fork{"Upstream already listed?"}
  Fork -->|yes| ForkBox["'Link as a fork of …' checkbox naming the parent, on by default"]
  Fork -->|no| Decl
  ForkBox --> Decl["Answer: ships copyrighted assets? AI-assisted?"]
  Decl --> Ready{"Anything still needed?"}
  Ready -->|yes| Need["'Still needed: a game, a type, …' Submit disabled"] --> Edit
  Ready -->|no| Go["Press 'Submit project'"]
  Go --> Res{Server result}
  Res -->|error| Err["Inline error (slug race, duplicate, rate limit, catalog unavailable)"]
  Res -->|ok| Redirect(["Redirect to /p/slug; maintainers see 'You're its verified maintainer'"])
```

## UI

```text
← Back to the hub
┌────────────────────────────────────────────────────────────┐
│ Submit a project ?                                          │  dark
│ Paste the repository link and we'll fill in what we can…    │
└────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────┐
│ Repository link                                             │
│ [ https://github.com/owner/repo                           ] │
│ GitHub, GitLab or Codeberg. No repo? Fill the form by hand. │
└────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────┐
│ WE FOUND                              github.com/owner/repo │  dark, after preview
│ Repo description…                                           │
│ [RECOMP] [OPEN SOURCE · MIT] [FORK OF X] [3 RECENT RELEASES]│
│ [VERIFIED MAINTAINER] Your linked account owns this repo…   │
└────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────┐
│ Name [               ]   Address /p/[               ]       │
│ Summary [                                         ] 42/280  │
│ Type [Recomp ▾]  Guessed from the repo. Change it if wrong. │
│ ☑ Link as a fork of Upstream (its upstream is already listed)│
└────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────────────────────────┐
│ GAME                                                        │
│ [ Street Fighter III: 3rd Strike (1999)   [WIKIDATA] Change]│
│ Original platform [Arcade ▾]                                │
│ Game version (optional) [ Rev A                           ] │
│ (+ Japan) (+ USA) (+ Europe) (+ Rev B)                      │
└────────────────────────────────────────────────────────────┘
┌──────────────────────────────┬─────────────────────────────┐
│ Ships copyrighted assets?    │ Is it AI-assisted?          │
│ ○ No. Players supply a copy. │ ○ No, or only trivially.    │
│ ○ Yes, includes game assets. │ ○ Yes, meaningfully.        │
└──────────────────────────────┴─────────────────────────────┘
                  Still needed: a game.   [ Submit project ]
```

Details:

- **Maintainer status line** in the "We found" tile tells the submitter in advance what will happen:

| Status | Message |
| --- | --- |
| Owner | "Verified maintainer" pill: you'll be the maintainer and can publish releases |
| No forge account linked | Link the GitHub/GitLab account that owns it before submitting, to claim it |
| Forge sign-in not configured | The project starts without a maintainer |
| Linked, but not the owner | "You're submitting someone else's project. That's fine." |
| Codeberg | Ownership can't be verified yet |

- **Version chips**: hints detected in the repo description, topics and README (regions like NTSC-J or PAL, "Rev A", "v1.02", arcade ROM-set dates, disc serials like SLUS-01234) are highlighted; common presets fill the rest. Clicking appends to the field, comma-separated, up to 80 characters.
- **Game picker** is an accessible combobox: arrow keys move, Enter picks, Esc closes. Each result shows its source: **Listed** (already in our games table), **Wikidata** or **IGDB**. When nothing is found it explains that homebrew can be added by a moderator.
- All text from the repo renders as plain text. The README is used for pattern matching only and is never displayed.

## Technical flow: repo preview

```mermaid
sequenceDiagram
  autonumber
  participant F as SubmitProjectForm
  participant A as previewRepoAction
  participant C as Redis cache
  participant H as Forge API
  participant G as Game catalog
  participant DB as Postgres
  F->>A: {repoUrl} after 500 ms debounce
  A->>A: gatedActor (read-only mode allowed), repoPreviewSchema, rate limit 20 per 10 min
  A->>C: forge:preview:host:owner/repo (10 min TTL)
  alt cache miss
    C->>H: repo metadata, license, topics, fork parent, archived flag, up to 10 releases with asset digests, README (first 8 KB)
    H-->>C: Zod-validated, length-capped
  end
  A->>A: suggest(): humanized name, slug, summary (≤ 280), type by keyword vote, game query, version hints
  par
    A->>DB: duplicate? (canonical URL)
    A->>DB: fork parent listed? (forge parent URL)
    A->>DB: suggested slug taken? → fall back to owner-repo
    A->>G: searchGames(game query)
  end
  A->>A: maintainerStatus(linked forge logins vs repo owner)
  A-->>F: preview (README stripped)
  F->>F: fill untouched fields, auto-pick a game only on a single exact title match
```

How the type is guessed (`guessType`): count keyword matches for each type (for example "decompilation", "static recomp", "source port", "romhack", "plugin") with topics weighted 3, repo name 2 and description 1. A tie or no match returns nothing, and the submitter chooses.

## Technical flow: game catalog search

```mermaid
flowchart TD
  Q(["searchGamesAction(q): 2–100 chars, 60 per min"]) --> Par["In parallel"]
  Par --> Local["Local games: ILIKE or trigram ≥ 0.4, up to 6"]
  Par --> WD["Wikidata: items that are an instance of 'video game' (cached a day)"]
  WD --> WDres{"Results?"}
  WDres -->|yes| Merge
  WDres -->|"none or error"| IG{"IGDB configured?"}
  IG -->|no| Merge
  IG -->|yes| IGDB["IGDB search (Twitch app token cached in Redis)"]
  IGDB --> Merge["Merge: external hits already stored collapse into their local row"]
  Local --> Merge
  Merge --> Out["Up to 14 candidates + per-source status for the hint text"]
```

## Technical flow: submitting

```mermaid
sequenceDiagram
  autonumber
  participant F as SubmitProjectForm
  participant A as submitProjectAction
  participant H as Forge (cached preview)
  participant Cat as Catalog
  participant S as createProject
  participant DB as Postgres
  participant Q as BullMQ
  F->>A: game choice + slug, name, summary, type, gameVersion, repoUrl, parentProjectId, isAssetFree, aiAssistedTag
  A->>A: gatedActor (full write gate), submitProjectSchema (no isOpenSource field accepted)
  A->>H: fetchRepoPreview → isOpenSource from license
  A->>Cat: warmGameChoice: fetch and cache the external record before the transaction
  A->>S: createProject(…, resolveGameId)
  S->>S: require Community tier, rate limit 5/day, canonicalize repo URL, actorOwnsRepo?
  S->>DB: BEGIN
  S->>DB: resolveGame: local id, or re-fetch the Wikidata/IGDB record server-side and upsert by catalog ID
  S->>DB: duplicate repo? parent exists? slug free?
  S->>DB: INSERT project (maintainer = you if you own the repo) + empty score summary
  opt you own the repo
    S->>DB: users.tier = max(tier, Maintainer)
  end
  S->>DB: COMMIT
  S->>DB: recordIpEvent("project")
  S->>Q: sync-repo-telemetry (if repo) + recalculate-project
  A-->>F: {slug, message} → router.push(/p/slug)
```

When an IGDB game is chosen, the server checks whether Wikidata links that IGDB entry (property P5794) and prefers the Wikidata identity, so the same game reached through either catalog lands on one row. The client's copy of a catalog record is never trusted; it's always re-fetched on the server.

The same mutation is available as `POST /api/projects` for API clients, taking a `gameId` of an existing game instead of a catalog choice.

## Claiming after listing

If someone else listed your GitHub or GitLab repository, open `/p/<slug>` and press **Claim**. The same `actorOwnsRepo` check used at submission applies: your linked forge login must match the repo owner. Success sets you as maintainer, raises you to Maintainer tier, and refreshes scores so your reviews on that project count as zero-weight maintainer notes. If you are signed in but cannot claim, the page asks you to link the owning GitHub or GitLab account.

## Known gaps

- **Organization repos can't be claimed**, because ownership compares the repo's owner segment to a personal login.
- **Codeberg projects never get a maintainer.** See [SECURITY-README.md](../SECURITY-README.md#known-gaps) for the knock-on effects on the trust index.
- **Projects with no repository stay unclaimed.**
- **Staff cannot assign a maintainer** from the admin panel.
- **`is_asset_free` is self-declared** and never re-checked.
