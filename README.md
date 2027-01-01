# Community Review Cutie

Community Review Cutie is a review site for fighting-game decomps, recomps, ports, mods, and plugins. People rate each release on how it runs, how original it is, how complete it is, and how hard it is to set up. Scores are weighted by how much the site can trust the reviewer.

The site does not host downloads. Project pages link to the repository on GitHub, GitLab, or Codeberg. When a maintainer has published a SHA-256 hash for a release, the project page shows it so you can check the file you got.

Visit the site at [https://YOUR-SITE-HERE](https://YOUR-SITE-HERE).

## A first visit

```mermaid
flowchart TD
  Land([Open the site]) --> Search[Search or browse Top signal]
  Search --> Card[Read a project card]
  Card --> Page[Open the project page]
  Page --> Repo[Follow the repository link to download]
  Page --> SignIn[Sign in if you want to review or submit]
```

Anyone can browse, search, and open project pages. Sign in when you want to write a review, list a project, or file a report.

## Find a project

The home page is the discovery hub. Highest-signal projects appear first.

![Discovery hub with search, site stats, and project cards](docs/screenshots/hub.png)

Click the search bar, or press `Ctrl K` (`⌘ K` on a Mac). Type a project name, game, or game version. Search tolerates small typos.

![Search focused, with type and OS filters open](docs/screenshots/search.png)

When the search bar is focused, a filter drawer opens:

- **Type:** Decomp, Recomp, Port, Mod, Plugin
- **OS:** Win, SteamOS, macOS, Android
- **Hide Low-Originality Forks:** hides forks the community rated below 2.5 for originality

You can also click a colored segment of the **Indexed projects** tile to filter to that type. Press Escape to close the drawer. **Clear all** restores the default list.

## Read a card

Each card shows the project name, game, type, sentiment badge, security shield, review count, and Signal.

![A project card at rest](docs/screenshots/card.png)

On desktop, hover or focus the card to see the 30-day Signal trend, the four score bars, ratings by operating system, and common review tags. On mobile, tap the card to open the project page, which shows the same details.

![A project card expanded on hover](docs/screenshots/card-hover.png)

**Signal** is the 0 to 100 number in the bottom-right corner. Results are sorted by it.

```mermaid
flowchart TD
  Perf[Performance 35%] --> Blend[Weighted blend]
  Orig[Originality 30%] --> Blend
  Comp[Completeness 25%] --> Blend
  Setup[Setup ease 10%] --> Blend
  Blend --> Penalties{Penalties?}
  Penalties -->|Security Trust Index below 60| Gate[Multiply Signal down]
  Penalties -->|Originality below 2.5| Slop[Multiply Signal by 0.65]
  Penalties -->|Neither| Signal[Final Signal]
  Gate --> Signal
  Slop --> Signal
```

The sentiment badge is a plain-language label for that Signal, from Overwhelmingly Positive down to Overwhelmingly Negative, or Unrated when nobody has reviewed the project yet.

The shield is the **Security Trust Index**, also 0 to 100. 60 and above reads as Trusted, 30 to 59 as Caution, and below 30 as Unsafe. A low trust index pulls the Signal down even when reviews are kind.

A **Fork** pill means the project is derived from another project listed here. **AI-Assisted** means the submitter disclosed heavy AI use, or staff confirmed a community report. Neither pill is a penalty on its own.

## Open a project

Click a card to open the project page.

![Project page with scores, release panel, and repository link](docs/screenshots/project.png)

On this page you can:

- Read the summary, game, and optional target game version
- Check the Signal, sentiment, and shield
- See weighted scores for performance, originality, completeness, and setup ease
- Compare ratings by operating system; your OS is highlighted
- Follow the fork family tree when the project has relatives on the site
- Watch score history over 30 days, 90 days, or a year
- Read reviews on the wall, and filter them by OS or version
- Open the repository link under the summary

Downloads live on the repository, not on this site. If the Release panel shows a SHA-256 hash, compare it with the file you downloaded. The panel shows the first 8 and last 6 characters. Developer-tier accounts can open the full hash with **Inspect SHA-256 / CI**. If the maintainer left a note on the review wall, that note also shows the full hash of the latest release. A dash means no hash was published. Each release stores one hash, so a file for a different operating system will not match. If your file should match and does not, do not run it.

## Sign in

Click **Sign in** in the header.

![Sign-in page with the available methods](docs/screenshots/signin.png)

Your sign-in method sets your starting trust tier. You can link more accounts later. A tier only goes up.

| Sign-in                                        | Starting tier | What it unlocks                                                         |
| ---------------------------------------------- | ------------- | ----------------------------------------------------------------------- |
| Email link                                     | Unverified    | Write reviews, at a lower weight                                        |
| Discord or Steam                               | Community     | Reviews at full community weight, plus submit projects and file reports |
| GitHub or GitLab with no public repos          | Community     | Same as Discord or Steam                                                |
| GitHub or GitLab with at least one public repo | Developer     | Higher review weight, inspect SHA-256 / CI, link fork parents           |

Only the methods configured on this site appear on the sign-in page.

Click your `@username` in the header to open **Linked accounts**. There you can connect or disconnect providers. You cannot disconnect your last way to sign in, or the GitHub or GitLab account that proves you maintain a project.

```mermaid
flowchart TD
  Visitor([Visitor]) --> Browse[Browse, search, read scores]
  Signed([Signed in]) --> Review[Write a review]
  Community([Community tier or higher]) --> Submit[Submit a project]
  Community --> Report[File a security or AI-use report]
  Developer([Developer tier or higher]) --> Fork[Link a fork parent]
  Maintainer([Verified maintainer]) --> Release[Publish a release]
  Visitor --> Signed
  Signed --> Community
  Community --> Developer
  Developer --> Maintainer
```

## Write a review

Sign in, open the project, and scroll past the reviews to **Write a review**.

![Write a review form on a project page](docs/screenshots/review.png)

1. Pick the version you actually ran.
2. Check that the filled-in OS and CPU match your machine.
3. Rate Performance, Originality, Completeness, and Setup ease.
4. Add up to three tags.
5. Optionally describe your hardware and what happened.

You get one review per release. You can edit that review, or withdraw it. A withdrawn review cannot be replaced on that release. When a new version ships, you can review that version too.

The review appears on the wall right away. Scores refresh a few seconds later; reload if the Signal has not moved yet.

A maintainer can leave setup notes on their own project. Those notes show on the wall and do not count toward the score.

New accounts start at half weight and reach full weight after 180 days. Reviews of older releases also count less after newer versions ship.

## Submit, claim, and maintain a project

Community tier or higher can list a project. Click **Submit** in the header.

![Submit a project form](docs/screenshots/submit.png)

Paste a public repository link from github.com, gitlab.com, or codeberg.org. The form fills in what it can from the repository. Check every guess before you send it. Each repository can be listed only once.

Games come from a public catalog search. If a game is missing, try the original title or a shorter search.

**Game version** is optional. Leave it empty unless the project only works with one release of the game, such as a specific ROM revision or region.

If the repository belongs to a GitHub or GitLab account you have linked here, you become its verified maintainer. You can also claim an unclaimed listing when you own that repository. Organization-owned repositories and Codeberg repositories cannot be verified yet.

Maintainers publish new releases from their project page. The form lists repository releases that are not indexed yet.

## Report a problem

Open the project page while signed in at Community tier or higher.

**Report a security issue** sits at the bottom of the page. A report needs a VirusTotal, Hybrid Analysis, or Any.Run link. It does not change the score until a moderator checks the evidence.

If a project used AI heavily and did not disclose it, Community tier or higher can file an AI-use report on that page, unless the project is already tagged AI-Assisted.

Developer tier or higher can link a fork to its parent from the Fork lineage tile. After a parent is set, only the project's maintainer can change it.

## Need more help

The site itself has the longer explanations:

- [About](https://YOUR-SITE-HERE/about) — why the site exists and what it rates
- [FAQ](https://YOUR-SITE-HERE/faq) — score tables, search, accounts, reviews, and reports