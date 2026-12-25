# Feature-set documentation

This folder documents every feature of Community Review Cutie: what it does for users, how they move through it, what the screen looks like, and how it works under the hood. Each feature page has the same four parts:

1. **What it is**: the feature and the product goal it serves.
2. **User flow**: what a person does, step by step, as a top-to-bottom diagram.
3. **UI**: layout, states, and the controls that only some users see.
4. **Technical flow**: the requests, services, queues and tables involved, as a top-to-bottom diagram.

Operational topics already have their own guides at the repo root, and these pages link to them rather than repeating them:

- [README.md](../README.md): setup, configuration, providers, deployment.
- [SECURITY-README.md](../SECURITY-README.md): the Security Trust Index formula, triggers and known gaps.
- [ADMIN-README.md](../ADMIN-README.md): the staff guide to the admin panel.

## Pages

| # | Page | Covers |
| --- | --- | --- |
| 01 | [Architecture](01-architecture.md) | Containers, request gates, data model, invariants, design system |
| 02 | [Discovery hub and search](02-discovery-and-search.md) | Landing page, command search, Bento cards, Ecosystem Pulse |
| 03 | [Project page](03-project-page.md) | Project detail layout, release panel, scores, OS breakdown, history |
| 04 | [Accounts and trust tiers](04-accounts-and-trust.md) | Sign-in providers, Steam, trust tiers, linked accounts, maintainer verification |
| 05 | [Reviews](05-reviews.md) | Writing a review, the testimonial wall, review weight |
| 06 | [Scoring engine](06-scoring-engine.md) | Weights, Bayesian averages, Signal, sentiment, recalculation pipeline, history |
| 07 | [Project submission](07-project-submission.md) | Submit form, repo preview, game catalog, maintainer claim |
| 08 | [Releases and telemetry](08-releases-and-telemetry.md) | Publishing releases, the 6-hour forge sweep, VirusTotal |
| 09 | [Security reports](09-security-reports.md) | Filing a report, moderation lifecycle, effect on the trust index |
| 10 | [Fork lineage and anti-slop](10-fork-lineage.md) | Linking forks, the lineage tree, low-originality dampening |
| 11 | [Moderation and admin panel](11-moderation-and-admin.md) | Roles, flags, bans, IP bans, site settings, audit log |
| 12 | [Platform safeguards](12-platform-safeguards.md) | Rate limits, write gates, URL allowlists, outbound requests, headers |
| 13 | [Requirements coverage and open items](13-requirements-coverage.md) | How the original product doc maps to features; gaps and pending requests |

## Feature map

Every page on the site, and who can reach it.

```mermaid
flowchart TD
  Visitor([Anyone]) --> Hub["/ Discovery hub"]
  Visitor --> About["/about"]
  Visitor --> FAQ["/faq"]
  Visitor --> Project["/p/slug Project page"]
  Visitor --> SignIn["/signin"]
  Hub -->|click a card| Project
  SignIn --> Signed([Signed-in user])
  Signed --> Accounts["/settings/accounts Linked accounts"]
  Signed -->|Community tier or higher| Submit["/submit"]
  Submit -->|on success| Project
  Signed -->|on a project page| Review[Write a review]
  Signed -->|Community tier or higher| Report[File a security report]
  Signed -->|Developer tier or higher| Fork[Link a fork parent]
  Signed -->|verified maintainer| Release[Publish a release]
  Signed -->|moderator or admin| Admin["/admin panel"]
```

## Diagram conventions

- Diagrams are [Mermaid](https://mermaid.js.org/) and render on GitHub, GitLab, Codeberg and in most Markdown previews.
- Flowcharts run top to bottom (`flowchart TD`). Sequence diagrams are vertical by nature: time flows downward.
- Rounded nodes `([ ])` are people, cylinders `[( )]` are data stores, diamonds `{ }` are decisions.
- Screen layouts are drawn as text wireframes. They show structure and order, not exact styling; the components named on each page are the source of truth.

## Glossary

| Term | Meaning |
| --- | --- |
| Project | One indexed decomp, recomp, port, mod or plugin. Lives at `/p/<slug>`. |
| Release | A version of a project (`version_tag`), optionally with the SHA-256 of its binary. Reviews and security reports always target a release. |
| Trust tier | Unverified, Community, Developer or Maintainer. Set by which accounts a user has linked. Controls permissions and review weight. |
| Role | User, Moderator or Admin. Controls staff powers only; unrelated to tier. |
| Signal | The 0–100 composite score used for ranking (Composite Signal Score). |
| STI | Security Trust Index, 0–100. Shown as the shield. Gates the Signal. |
| Sentiment badge | A label such as "Very Positive" derived from the Signal. |
| Maintainer | The user whose linked GitHub or GitLab login owns the project's repository. |
| Fork lineage | The parent-and-child tree of projects that fork one another. |
| Telemetry | Metadata the worker pulls from the code host and VirusTotal. |
| Worker | The background BullMQ process that computes scores and syncs telemetry. |
