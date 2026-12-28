# 10 · Fork lineage and anti-slop

## What it is

The product doc's "slop" question is "is this a needless duplicate of something without adding significant value?", and its "intention" question relies on slop "heavily". Fork lineage makes duplication visible, and the anti-slop dampener makes it cost something in the rankings:

- **Fork lineage**: each project can point at one parent (`parent_project_id`). The site draws the full family tree, upstream originals on top.
- **Anti-slop dampener**: a project whose weighted Originality is below 2.5 loses 35% of its Signal, so a low-value clone sorts below the work it copied.
- **Hide Low-Originality Forks** filter on the hub, which removes those projects from results entirely.
- **AI-Assisted tag**, shown on cards, the project hero and lineage rows when the submitter disclosed meaningful AI assistance, or when staff confirmed a community report.

Originality ratings from Developer and Maintainer-tier reviewers count 2.0× instead of 1.6×, because they're best placed to judge whether code is new work.

## How forks get linked

| Path | Who | When |
| --- | --- | --- |
| Automatically at submission | Submitter | The forge says the repo is a fork and the upstream repo is already listed. A pre-checked "Link as a fork of …" box appears. |
| "Link Fork Parent" on the project page | Developer tier and up | The project has no parent yet. The project's maintainer can also change an existing parent. |
| `PUT /api/projects/:id/parent` | Same rules | JSON equivalent |

## User flow: linking a fork parent

```mermaid
flowchart TD
  Start([Developer-tier user on a project page]) --> Has{"Project already has a parent?"}
  Has -->|"yes, and you're not the maintainer"| Hidden["Control isn't shown"]
  Has -->|"no, or you're the maintainer"| Pick["Choose the upstream project from 'Link Fork Parent'"]
  Pick --> Link["Press 'Link'"]
  Link --> Res{Result}
  Res -->|ok| OK["'Fork parent linked.' Lineage tree redraws; Fork pill appears on the card"]
  Res -->|cycle| Cycle["'That link would create a lineage cycle.'"]
  Res -->|race| Race["'This project already has a fork parent.'"]
  Res -->|429| RL["Rate limit message (20 per hour)"]
  OK --> Rank["After recalculation, rankings reflect any originality difference"]
```

## User flow: spotting slop

```mermaid
flowchart TD
  Browse([Browsing the hub]) --> See["Fork pill or AI-Assisted pill on a card"]
  See --> Hover["Hover: hatched 'pts lost to low-originality penalty' segment, if dampened"]
  Hover --> Open["Open the project"]
  Open --> Tree["Fork lineage tile: where it sits; 'Low orig' tags on dampened projects; each node's Signal"]
  Tree --> Compare["Click the upstream node to compare"]
  Browse --> Filter["Or toggle 'Hide Low-Originality Forks' in search"]
```

## UI

```text
┌───────────────────────────────────────────────────────┐
│ ⑂ FORK LINEAGE ?                                      │
│ ┌───────────────────────────────────────────────────┐ │
│ │ DECOMP  Upstream Decomp               ▬▬▬▬▬▬  81  │ │  root
│ └───────────────────────────────────────────────────┘ │
│  ┃─ ┌───────────────────────────────────────────────┐ │
│  ┃  │ RECOMP  This Project (dark, current)  ▬▬▬▬ 78 │ │
│  ┃  └───────────────────────────────────────────────┘ │
│  ┃─ ┌───────────────────────────────────────────────┐ │
│     │ PORT  Quick Wrapper ✦ [LOW ORIG]      ▬▬   31 │ │
│     └───────────────────────────────────────────────┘ │
│ Upstream originals sit at the top. Low-originality    │
│ forks score lower by design.                          │
│ ───────────────────────────────────────────────────── │
│ Link Fork Parent [Choose upstream project… ▾] [Link]  │  Developer+ only
└───────────────────────────────────────────────────────┘
```

- Mauve connectors (`lineage` color) draw parent-to-child branches, indented per level.
- The current project's row is dark with a mint score; other rows link to their project pages.
- Each row shows the type, name, an AI-Assisted spark when the tag is on, a **Low orig** pill below 2.5 Originality, and a small Signal bar (hidden in narrow containers via a container query).
- With no relatives the tile reads "No known upstream or downstream forks."
- The hub shows the same component as **Featured fork lineage**: the root project with the most direct forks.

## Technical flow

```mermaid
sequenceDiagram
  autonumber
  participant F as LinkForkParent
  participant A as linkForkParentAction
  participant S as linkForkParent
  participant DB as Postgres
  participant Q as BullMQ
  F->>A: slug + {projectId, parentProjectId}
  A->>A: gatedActor, linkForkParentSchema
  A->>S: linkForkParent
  S->>S: require Developer tier, parent ≠ self, rate limit 20/hour
  S->>DB: BEGIN, SELECT project FOR UPDATE
  S->>DB: has parent and you're not the maintainer → 409
  S->>DB: WITH RECURSIVE ancestors of the proposed parent — contains this project? → 400 cycle
  S->>DB: parent exists? → 404
  S->>DB: UPDATE parent_project_id, COMMIT
  S->>Q: recalculate-project
  A-->>F: "Fork parent linked."
```

Reading the tree (`getLineage`): a recursive query walks up from the project to its root, then walks back down collecting every descendant, both capped at depth 32. Rows come back ordered by depth then creation date; the client builds the parent-to-children map and renders up to 12 levels.

## Known gaps

- **A disclosed AI-Assisted tag stays.** Community reports can add the tag after staff confirmation; they cannot clear a submitter's disclosure.
- **Any Developer-tier user can set a parent on an unclaimed project**, and only the maintainer can change it afterwards. On projects without a maintainer, a wrong link can only be fixed in the database.
