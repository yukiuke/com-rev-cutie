# 04 · Accounts and trust tiers

## What it is

The product doc asks to "distinguish between verified and unverified users by if they connect other accounts to the website", and to let that verification "add trust and weight" to ratings. This feature does exactly that: the accounts a person links decide their **trust tier**, and the tier decides both what they can do and how much their reviews count.

Pieces:

- **Sign-in** at `/signin` with GitHub, GitLab, Discord, Steam or an email magic link. Only configured providers appear.
- **Trust tiers**, assigned on every sign-in and never lowered.
- **Linked accounts** at `/settings/accounts`, to connect more providers to one account or disconnect them.
- **Maintainer verification**, which proves repo ownership through a linked GitHub or GitLab login.

Provider setup and environment variables are in the [developer README](dev/README.md#authentication-providers).

## Trust tiers

| Tier | How you get it | Unlocks | Review weight before age ramp |
| --- | --- | --- | --- |
| Unverified | Email magic link only | Write reviews (unless an admin raised the minimum) | 0.4× |
| Community | Discord, Steam, or a GitHub/GitLab account with no public repos | Submit projects, file security reports | 1.0× |
| Developer | GitHub or GitLab account with at least one public repo | Link fork parents, inspect SHA-256 / CI | 1.6× (2.0× for Originality and security reports) |
| Maintainer | Submitting a project whose repo owner matches your linked GitHub or GitLab login, or later claiming an unclaimed project you own | Publish releases for your own projects | Same as Developer, but **0** on your own projects |

Two more factors apply to every user (details in [06 · Scoring engine](06-scoring-engine.md)):

- **Account age ramp**: weight starts at half and reaches full after 180 days, measured from the creation date of the first OAuth account you linked (the "trust anchor"). Email-only accounts use their site join date.
- **Tiers only go up.** Disconnecting a provider never lowers your tier.

Staff **roles** (moderator, admin) are separate from tiers and never change them.

## User flow: signing in

```mermaid
flowchart TD
  Start([Click 'Sign in' in the header]) --> Page["/signin lists configured methods, each with the tier it grants"]
  Page --> Pick{Choose a method}
  Pick -->|GitHub / GitLab / Discord| OAuth["Redirect to the provider and approve"]
  Pick -->|Steam| SteamFlow["Redirect to steamcommunity.com and approve"]
  Pick -->|Email| Email["Enter email, press 'Send link'"]
  Email --> Inbox["Open the magic link (in development it's printed to the server console)"]
  OAuth --> Checks
  SteamFlow --> Checks
  Inbox --> Checks
  Checks{"IP banned? Account banned? New account while registrations are closed?"}
  Checks -->|any yes| Err["Back to /signin with a plain-language error"]
  Checks -->|all clear| Home["Signed in; header shows @username and tier pill"]
  Home --> Upgrade{"Want more weight?"}
  Upgrade -->|yes| Link(["Linked accounts: connect GitHub/GitLab — see below"])
  Upgrade -->|no| Browse([Browse and review])
```

## User flow: linking and unlinking accounts

```mermaid
flowchart TD
  Open([Click @username in the header]) --> Page["/settings/accounts: 'Connected' list and 'Add a sign-in method'"]
  Page --> Prompt{"No GitHub/GitLab linked?"}
  Prompt -->|yes| Hint["Tile: 'Maintain a project? Link the GitHub or GitLab account that owns its repository'"]
  Page --> Action{Choose}
  Action -->|"Connect a provider"| Connect["OAuth or Steam round trip while signed in"]
  Connect --> Already{"That provider account already belongs to another user?"}
  Already -->|yes| Refuse["Refused with an error on this page"]
  Already -->|no| Linked["Provider added; tier re-evaluated and possibly raised"]
  Action -->|"Disconnect"| Confirm["UnlinkButton asks for confirmation"]
  Confirm --> Last{"Is it your last sign-in method?"}
  Last -->|yes| Block1["409: link another method first"]
  Last -->|no| Proof{"Does its login prove ownership of a project you maintain?"}
  Proof -->|yes| Block2["409: keep it linked while you maintain that project"]
  Proof -->|no| Removed["Disconnected; tier unchanged"]
```

A verified email counts as a remaining sign-in method only when email sign-in is configured on the site.

## UI

### Sign-in page

```text
← Back to the hub
┌───────────────────────────────────────────────┐
│ Sign in                                        │  dark tile
│ Your sign-in method sets your review weight. ? │
└───────────────────────────────────────────────┘
┌───────────────────────────────────────────────┐
│ [ Continue with GitHub   Developer tier (1.6x)]│  one tile per configured OAuth provider
└───────────────────────────────────────────────┘
┌───────────────────────────────────────────────┐
│ [ Sign in through Steam  Community tier (1.0x)]│  only when AUTH_STEAM_ENABLED
└───────────────────────────────────────────────┘
┌───────────────────────────────────────────────┐
│ Email magic link · Unverified tier (0.4x)      │  only when email is configured
│ [ you@example.com                            ] │  (or always in development)
│ [ Send link ]                                  │
└───────────────────────────────────────────────┘
```

Errors (banned, registrations closed, Steam account already linked, generic failure) appear in a bordered alert above the buttons. Messages come from `src/lib/authErrors.ts`.

### Linked accounts page

- Dark header tile: "Signed in as @username · Tier", with a reminder that the username is only a display name and that ownership is checked against linked forge accounts.
- **Connected**: one row per provider with its stored login (for example `github/alice`) and a **Disconnect** button. A verified email shows as a "Magic link" row.
- **Add a sign-in method**: a **Connect** button for every configured provider not yet linked.

### Where the tier shows up

- The header pill next to `@username`.
- "Reviewing as Community" on the review form.
- Tier pills on developer review tiles, and "Unverified · 0.4x" on unverified community tiles.
- Gated controls simply don't render for lower tiers. The submit page explains what's missing and links to Linked accounts.

## Technical flow: OAuth and email sign-in

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as Auth.js (/api/auth/*)
  participant P as Provider
  participant DB as Postgres
  B->>A: signInAction(provider) — server action
  A->>P: OAuth redirect (GitLab asks for read_user read_api)
  P-->>A: callback with code → tokens + profile
  A->>DB: signIn callback: IP ban? linked user banned? registrations closed for a brand-new user?
  alt refused
    A-->>B: redirect /signin?error=banned or closed
  else allowed
    A->>DB: Drizzle adapter: create or link user, account, session row
    A->>DB: events.signIn → recordIpEvent("sign_in")
    A->>A: applySignIn: parse profile with Zod (parseOAuthProfile)
    opt GitLab
      A->>P: GET /users/:id/projects?visibility=public (count via x-total header)
    end
    A->>DB: tier = max(current, tierForSignals), set trust anchor if first OAuth, raise public_repo_count, replace placeholder username
    A->>DB: accounts.login = provider handle (refreshed every sign-in)
    A-->>B: session cookie (database session), redirect
  end
```

Tier rules (`tierForSignals` in `src/lib/auth/tiering.ts`):

```mermaid
flowchart TD
  S([Sign-in signals]) --> M{"Already maintains a project?"}
  M -->|yes| T3[Maintainer]
  M -->|no| O{"OAuth profile present?"}
  O -->|"no (email)"| T0[Unverified]
  O -->|yes| F{"GitHub or GitLab with public repos > 0?"}
  F -->|yes| T2[Developer]
  F -->|no| T1[Community]
  T3 --> Max["Stored tier = max(old tier, new tier)"]
  T2 --> Max
  T1 --> Max
  T0 --> Max
```

Account age comes from the provider: GitHub and GitLab `created_at`, Discord's snowflake ID (its top bits encode the creation time), Steam's `timecreated` on public profiles when a Web API key is set.

## Technical flow: Steam sign-in

Steam only speaks OpenID 2.0, which Auth.js v5 doesn't implement, so two custom routes handle it and then write the same `users`, `accounts` and `sessions` rows Auth.js would.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant L as GET /api/auth/steam/login
  participant S as steamcommunity.com
  participant C as GET /api/auth/steam/callback
  participant R as Redis
  participant DB as Postgres
  B->>L: full-page navigation (not a form or prefetching link)
  L->>R: rate limit "steamLogin" per IP (20 per 10 min)
  L->>DB: IP ban check
  L-->>B: 302 to Steam + httpOnly state cookie (10 min, path /api/auth/steam)
  B->>S: approve
  S-->>B: redirect to callback with signed openid.* params
  B->>C: callback
  C->>R: rate limit + IP ban check
  C->>C: Zod-parse params, state cookie must match, nonce must be fresh
  C->>R: SET steam:nonce:{nonce} NX — reject replays
  C->>S: check_authentication POST — Steam confirms the assertion
  opt STEAM_WEB_API_KEY set
    C->>S: GetPlayerSummaries — custom URL or persona name, account creation time
  end
  C->>DB: find or create user (refuse if Steam ID linked to someone else, if banned, or if registrations closed)
  C->>DB: applySignIn (Community tier), insert session row
  C-->>B: 303 redirect with session cookie (to / or back to Linked accounts)
```

## Technical flow: maintainer verification

Ownership is proven only by a linked GitHub or GitLab login, never by the display username.

```mermaid
flowchart TD
  Sub([Submit a project with a repo URL]) --> Parse["parseRepoUrl → host, owner, repo"]
  Parse --> Host{"Host?"}
  Host -->|codeberg.org| None["No Codeberg sign-in: project has no maintainer"]
  Host -->|github.com or gitlab.com| Login{"Linked account on that host whose stored login equals the repo owner (case-insensitive)?"}
  Login -->|no| None2["Project created without a maintainer"]
  Login -->|yes| Owner["projects.maintainer_user_id = you; tier raised to Maintainer in the same transaction"]
  None2 --> Later{"Later: signed-in user whose linked login matches the repo owner claims it?"}
  Later -->|yes| Owner
  Later -->|no| Stay["Stays unclaimed"]
  Owner --> Powers["Publish releases; your reviews show as zero-weight 'Maintainer notes'; can't report your own project"]
```

A signed-in user can claim an unclaimed project from `/p/<slug>` when their linked GitHub or GitLab login matches the repository owner (`actorOwnsRepo`, the same rule as submission). The claim locks the project row, sets `maintainer_user_id`, raises the claimant to Maintainer, and enqueues score recalculation so that user's reviews on the project become weight 0. A second claim, or a claim of an already maintained project, returns 409. A user who does not own the repo gets 403.

Repos owned by an organization (`github.com/some-org/repo`) can't be claimed, because the owner segment is an organization, not a personal login. Codeberg repos, and projects with no repository, also stay unclaimed. Staff assignment is out of scope. The submit form tells the user their status in advance (see [07 · Project submission](07-project-submission.md)).
