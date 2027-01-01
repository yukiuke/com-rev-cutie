# 03 · Project page

## What it is

`/p/<slug>` is everything known about one project: its scores and why, its releases and their scan results, how it runs on each OS, where it sits in its fork family, how its scores changed over time, and every review. It's also where signed-in users act on the project: claim it if they own the repository, review it, mark reviews helpful, report a security issue or undisclosed AI use, link its fork parent, or publish a release if they maintain it.

The page is server-rendered on every request. An invalid or unknown slug shows the 404 page ("That project isn't indexed (yet).").

## User flow: evaluating a project

```mermaid
flowchart TD
  Arrive([Open /p/slug from a card, lineage tree, or link]) --> Hero["Read the hero: type, sentiment, shield, summary, source signals, Signal"]
  Hero --> Trust{"Is it safe to run?"}
  Trust --> Shield["Shield number and label; '?' explains the trust index"]
  Trust --> Release["Release panel: scan verdict for the latest release, SHA-256"]
  Release -->|Developer tier or higher| Inspect["'Inspect SHA-256 / CI': full hash, VirusTotal link, repo link, CI status"]
  Hero --> Quality{"Is it any good on my setup?"}
  Quality --> Scores["Weighted scores: four bars"]
  Quality --> OS["OS compatibility: 'Your OS' highlighted"]
  Quality --> Wall["Testimonial wall: filter by OS and version"]
  Hero --> Orig{"Is it original?"}
  Orig --> Lineage["Fork lineage tree: upstream on top, 'Low orig' tags"]
  Hero --> Trend["Score history: 30 days, 90 days, 1 year"]
  Wall --> Act{"Want to contribute?"}
  Act -->|signed out| SignIn["'Sign in to leave a version-pinned review'"]
  Act -->|signed in| Review(["Write, edit, or withdraw a review, or mark someone else's review helpful — see 05"])
  Act -->|owns the repo and project is unclaimed| Claim(["Claim the project — see 04"])
  Act -->|Community tier or higher| Report(["Report a security issue — see 09"])
  Act -->|Community tier or higher, project not tagged AI-Assisted| Ai(["Report undisclosed AI use — see 10"])
  Act -->|Developer tier or higher| Fork(["Link fork parent — see 10"])
  Act -->|verified maintainer| Publish(["Publish a release — see 08"])
```

## UI

### Layout (large screens)

```text
┌──────────────────────────────────────────┬────────────────────────┐
│ [RECOMP] VERY POSITIVE 🛡 72 ? ✦AI       │ RELEASE      [v1.4 ▾]  │
│ Project Name                             │ Released 3 weeks ago   │
│ Game · Arcade · 1999  [Targets: Rev A]   │ CLEAN SCAN 0/71        │
│ Summary, up to 280 characters            │ ┌────────────────────┐ │
│ ✓OPEN SOURCE  ✓CI BUILDS  ASSET-FREE     │ │ SHA-256 a1b2c3d4…ef│ │
│                                          │ └────────────────────┘ │
│ Signal ?  Weighted   Last commit  Maint. │ [Inspect SHA-256 / CI] │
│ 78        reviews 14 2 days ago   @alice │  (Developer+ only)     │
│ github.com/owner/repo                    │                        │
│ hero, dark, 4 columns                    │ 2 columns              │
├──────────────────────────────────────────┴────────────────────────┤
│ PUBLISH A RELEASE (maintainer only, 2 columns)                    │
├──────────────────────┬──────────────────────┬─────────────────────┤
│ WEIGHTED SCORES ?    │ OS COMPATIBILITY     │ ⑂ FORK LINEAGE ?    │
│ Perf  ████████░ 4.2  │ ███████▆▆▃           │ DECOMP Upstream  81 │
│ Orig  ███████░░ 3.9  │ ● Win [YOUR OS] 4.3  │  └ RECOMP This   78 │
│ Comp  ████████░ 4.0  │ ● SteamOS  4.1 (4)   │ [Link Fork Parent ▾]│
│ Setup ██████░░░ 3.1  │ ● macOS    3.0 (1)   │  (Developer+ only)  │
├──────────────────────┴──────────────────────┴─────────────────────┤
│ SCORE HISTORY                                      [30d][90d][1y] │
│ 100 ┌──────────────────────────────────────────────────────────┐  │
│  50 │ - - - - - - - - - - - - - - - - - - - - - gate 60 - - - -│  │
│   0 └──────────────────────────────────────────────────────────┘  │
│ Signal 78 (+4 over 90 days) · Trust 72 (+0)                       │
├───────────────────────────────────────────────────────────────────┤
│ TESTIMONIAL WALL · 14 REVIEWS   [All OS][Win][SteamOS] | [All][v1.4]
│ ┌──────────── maintainer (dark, 2 col) ┐┌── developer (2 col) ────┐│
│ └──────────────────────────────────────┘└─────────────────────────┘│
│ ┌ community ┐┌ community ┐┌ community ┐┌ community ┐               │
├───────────────────────────────────────────────────────────────────┤
│ WRITE A REVIEW ?                         [REVIEWING AS COMMUNITY] │
│ ▸ REPORT A SECURITY ISSUE  (collapsed; Community tier or higher)  │
└───────────────────────────────────────────────────────────────────┘
```

### Hero tile

| Element | Notes |
| --- | --- |
| Type, sentiment, shield, AI tag | Same meanings as on cards. The shield has a `?` link to the FAQ. |
| Game line | Title, original platform, release year, and a **Targets:** pill when a game version is set |
| Source signals | **Open source**, **CI builds**, **Asset-free** pills: mint with a check when true, struck through when false. These feed the trust index. |
| Stats row | Signal (with `?`), weighted review count, last commit (relative time, from telemetry), maintainer `@username` or "Unclaimed" |
| Repo link | Opens in a new tab with `rel="noopener noreferrer nofollow"` |

### Release panel

- A version dropdown, newest first, with `(latest)` on the current release.
- Scan verdict pill for the selected release:

| Verdict | VirusTotal detections | Pill |
| --- | --- | --- |
| Clean scan | 0 | Mint |
| Unsigned Binary Heuristic | 1–3 | Mauve, plus a "No penalty" note and a `?` to the FAQ |
| Malware detections | 4 or more | Dark |
| Not scanned | No hash, or no VirusTotal result yet | Neutral |

- An **Outdated** pill on any release that isn't the latest.
- The SHA-256, shortened (`a1b2c3d4…ef5678`) or "—" when none was published.
- **Inspect SHA-256 / CI** (Developer tier and up): toggles the full hash, a link to the hash on VirusTotal, the repo link, and whether CI builds were detected.

### Weighted scores, OS compatibility, score history

- **Weighted scores**: four bars on a 1–5 scale for Performance, Originality, Completeness, Setup ease, with the caption "Bayesian-smoothed toward 3.2, weighted by reviewer tier, account age, and release recency."
- **OS compatibility**: a share bar and list of each OS's weighted average and review count. The visitor's OS is listed first with a **Your OS** pill. "No OS-tagged reviews yet." when empty.
- **Score history**: a dark chart of the Signal (thick mint line) and the trust index (thin lavender line) on a 0–100 axis, with dashed guide lines at the security gates (30 and 60). Range buttons switch between 30 days, 90 days (the default) and 1 year. Until enough daily snapshots exist it shows "Collecting history."

### Testimonial wall and forms

Covered in [05 · Reviews](05-reviews.md). The security report form is covered in [09 · Security reports](09-security-reports.md), the fork control in [10 · Fork lineage](10-fork-lineage.md), and the publish form in [08 · Releases and telemetry](08-releases-and-telemetry.md).

### What each viewer sees

| Control | Signed out | Unverified | Community | Developer | Maintainer of this project |
| --- | :---: | :---: | :---: | :---: | :---: |
| Everything read-only | ✓ | ✓ | ✓ | ✓ | ✓ |
| Write a review | "Sign in" prompt | ✓¹ | ✓ | ✓ | ✓ (shown as a zero-weight maintainer note) |
| Report a security issue | | | ✓ | ✓ | (hidden by server rule: 403) |
| Inspect SHA-256 / CI | | | | ✓ | ✓ |
| Link fork parent | | | | ✓ when no parent is set | ✓, and may change an existing parent |
| Publish a release | | | | | ✓ |

¹ Unless an admin raised the minimum review tier in site settings.

## Technical flow: rendering the page

```mermaid
flowchart TD
  Req([GET /p/slug]) --> Validate{"slugSchema: lowercase kebab-case, 2–140 chars"}
  Validate -->|invalid| NF[404 page]
  Validate -->|valid| Project["Project ⋈ game ⟕ score summary ⟕ maintainer username"]
  Project -->|not found| NF
  Project --> Parallel["Promise.all"]
  Parallel --> Rel["All releases, newest first, with VirusTotal verdict"]
  Parallel --> Rev["Up to 200 visible reviews, most helpful then newest; flags each as maintainer note or not"]
  Parallel --> Lin["getLineage: walk up to the root, then collect every descendant (depth ≤ 32)"]
  Parallel --> His["getScoreHistory: up to 365 daily snapshots, gaps carried forward"]
  Rel --> Viewer["getViewer: session tier and role"]
  Rev --> Viewer
  Lin --> Viewer
  His --> Viewer
  Viewer --> Opts{"Developer tier or higher?"}
  Opts -->|yes| ForkOpts["listProjectOptions for the fork dropdown"]
  Opts -->|no| Render
  ForkOpts --> Render[Server-render tiles]
  Render --> Meta["generateMetadata: page title and description from name and summary"]
```

Writes from this page are server actions (`src/app/actions.ts`). Each runs the shared write gate, calls the service, and then calls `revalidatePath("/p/<slug>")` so the next render shows the new review or release immediately. Scores catch up a few seconds later when the worker finishes the recalculation.
