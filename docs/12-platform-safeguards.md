# 12 · Platform safeguards

## What it is

The cross-cutting protections every feature relies on: who may write, how fast, which URLs the site accepts and fetches, how client IPs are trusted, and what the browser is allowed to do. None of these has its own page in the UI; users meet them only as error messages.

## The write gate

Every server action and REST mutation calls `gatedActor` before any feature logic. The order matters: cheap, anonymous checks come first.

```mermaid
flowchart TD
  In([Write request]) --> V["1. Zod schema (strict: unknown keys rejected)"]
  V --> CT{"REST route? 2. Content-Type must be application/json"}
  CT -->|"no (form-encoded)"| R400["400: blocks cross-site form posts"]
  CT -->|"yes, or server action"| IP{"3. Client IP in an active IP ban?"}
  IP -->|yes| R403a[403]
  IP -->|no| S{"4. Database session?"}
  S -->|no| R401[401]
  S -->|yes| B{"5. Active user ban?"}
  B -->|yes| R403b["403 with reason and end date"]
  B -->|no| RO{"6. Read-only mode, not staff?"}
  RO -->|yes| R403c[403]
  RO -->|no| Svc["7. Service: tier or permission, ownership, conflict rules"]
  Svc --> RL{"8. Rate limit for this action"}
  RL -->|exceeded| R429["429 'Retry in Ns'"]
  RL -->|ok| Tx["9. Transaction; then IP event and job enqueue"]
```

Server actions also benefit from Next.js's built-in origin check, and `form-action 'self'` in the CSP.

## Rate limits

A sliding-window log per action and subject, stored as a Redis sorted set (`rl:<action>:<subject>`). Rejected requests don't consume a slot.

| Action | Limit | Keyed by |
| --- | --- | --- |
| Search | 60 / minute | IP |
| Steam sign-in (start + callback) | 20 / 10 minutes | IP |
| Game search (submit form) | 60 / minute | User |
| Repo preview (submit and publish forms) | 20 / 10 minutes | User |
| Write a review | 10 / hour | User |
| Link a fork | 20 / hour | User |
| Submit a project | 5 / day | User |
| File a security report | 5 / day | User |
| Publish a release | 20 / day | User |

Search and the repo/game lookups are also why anonymous visitors can't spend the site's forge and catalog API quotas: lookups require a signed-in user.

## URL allowlists

```mermaid
flowchart TD
  URL([User-supplied URL]) --> Parse{"Parses as a URL?"}
  Parse -->|no| Reject[Rejected]
  Parse -->|yes| Proto{"https: ?"}
  Proto -->|no| Reject
  Proto -->|yes| Creds{"No username, password or custom port?"}
  Creds -->|no| Reject
  Creds -->|yes| Host{"Hostname exactly in the allowlist?"}
  Host -->|no| Reject
  Host -->|yes| Kind{Which field?}
  Kind -->|repo_url| Path{"At least /owner/repo?"}
  Path -->|no| Reject
  Path -->|yes| Canon["Canonicalize to https://host/owner/repo"]
  Kind -->|evidence_url| Accept[Accepted as-is]
```

| Field | Allowed hosts |
| --- | --- |
| `repo_url` | `github.com`, `gitlab.com`, `codeberg.org` |
| `evidence_url` | `www.virustotal.com`, `virustotal.com`, `www.hybrid-analysis.com`, `any.run` |

Exact hostname matching defeats lookalikes (`github.com.evil.io`), `user@host` tricks and alternate ports. The lists are code constants (`src/lib/constants.ts`), so changing them requires a code review.

## Outbound requests

The server only ever calls a fixed set of hosts, with URLs assembled from validated parts, never from raw user input.

| Host | Called by | Purpose |
| --- | --- | --- |
| `api.github.com`, `gitlab.com`, `codeberg.org` | Web (previews), worker (telemetry), Auth.js (GitLab repo count) | Repo metadata, releases, CI detection |
| `www.wikidata.org` | Web | Game search and records |
| `id.twitch.tv`, `api.igdb.com` | Web, only when IGDB is configured | Game search fallback |
| `www.virustotal.com` | Worker | Hash lookups |
| `steamcommunity.com`, `api.steampowered.com` | Web | Steam OpenID verification and profile |

The shared client (`src/lib/forge/client.ts`) refuses redirects, times out after 10 seconds, sends a descriptive User-Agent, caps README excerpts at 8 KB, and validates every JSON response with Zod. Everything returned is treated as untrusted text: length-capped and rendered only as React text.

Caching in Redis keeps third-party traffic low: repo previews 10 minutes, catalog searches a day, game records a week, the IGDB token until it expires.

## Client IP handling

```mermaid
flowchart TD
  H([X-Forwarded-For header]) --> Hops{"TRUSTED_PROXY_HOPS > 0?"}
  Hops -->|"no (default 0)"| Null["No trusted IP: nothing recorded, IP bans never match, admin IP pages say so"]
  Hops -->|yes| Pick["Take the entry N hops from the right; everything to its left is client-controlled"]
  Pick --> Use["Used for IP bans, user_ip_events, and rate limiting"]
  Null --> RLfb["Rate limiting falls back to the leftmost header value or X-Real-IP (best effort)"]
  Use --> Retain["user_ip_events purged daily after IP_RETENTION_DAYS (default 90)"]
```

IPs are recorded on sign-in and on every project, release, review and security report submission. Only admins can see them.

## Browser security headers

Set for every path in `next.config.ts`:

| Header | Value and effect |
| --- | --- |
| Content-Security-Policy | `default-src 'self'`; scripts from self (plus `unsafe-eval` only in development); images from self, `data:` and the GitHub, GitLab and Discord avatar hosts; `connect-src 'self'`; `frame-ancestors 'none'`; `form-action 'self'`; `object-src 'none'` |
| Strict-Transport-Security | Two years, include subdomains, preload |
| X-Frame-Options | `DENY` |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Permissions-Policy | Camera, microphone and geolocation disabled |

External links (repos, VirusTotal) open with `rel="noopener noreferrer nofollow"`. The Steam button is a plain link with full-page navigation, because a form would trip `form-action` on the off-site redirect and a prefetching link would burn rate-limit slots.

## Sessions

Auth.js uses **database sessions**: the cookie holds an opaque token, and role, tier and ban state are read from Postgres on every request. That's why a role change takes effect on the next page load and why banning someone signs them out everywhere (their session rows are deleted).

## Health check

`GET /api/health` pings Postgres and Redis with a 2-second timeout each and returns `200 {"status":"ok"}` or `503 {"status":"degraded"}`. The production compose file uses it as the `web` container's healthcheck.
