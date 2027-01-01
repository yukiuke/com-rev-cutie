# com-rev-cutie

Community Review Cutie. A review site to judge video game decomps, recomps, ports, mods, and plugins, built for the fighting game community.

Stack: Next.js 15 (App Router) · Postgres 16 with `pg_trgm` · Redis 7 + BullMQ worker · Auth.js v5 · Drizzle ORM · Tailwind CSS v4.

## What runs where

Local development keeps the host OS clean: all Node tooling runs inside a [Toolbx](https://containertoolbx.org/) container, and the data services run as Podman containers.

| Container | Role | Needed when |
| --- | --- | --- |
| `com-rev-cutie` | Toolbx dev box with Node 22. Runs `next dev`, the worker, tests, and npm. | Any time you run Node. It idles at near-zero cost otherwise. |
| `com-rev-cutie-postgres-1` | Primary database. | Always. The site can't render without it. |
| `com-rev-cutie-redis-1` | BullMQ job queue and rate-limit counters. | Always. Mutations enqueue score recalculation and check rate limits. |

All three run during normal development. If you only want to browse, the background worker is optional, but scores won't refresh after new reviews until it runs. In production the toolbox isn't used: the app and worker ship as images built from the `Dockerfile` (see [Deploying to production](#deploying-to-production)).

## Flow 1: First-time setup on a development machine

### Prerequisites (host)

- Linux with `podman` and `toolbox` (preinstalled on Fedora Workstation and Silverblue).
- A compose provider for `podman compose`: either `podman-compose` or the Docker Compose CLI plugin. With the Docker plugin, Podman's user API socket must be running. The helper script starts it for you (`systemctl --user start podman.socket`) for the current session only, without enabling it at boot.
- About 3 GB of free disk space. The `fedora-toolbox:44` image is about 2.2 GB, `node_modules` is about 600 MB, and the Postgres and Redis images are about 350 MB together.

Nothing else gets installed on the host.

### One-command setup

```bash
git clone <repo-url> com-rev-cutie && cd com-rev-cutie
scripts/dev.sh setup
```

`setup` is safe to re-run. It does the following:

1. Creates the `com-rev-cutie` toolbox from `registry.fedoraproject.org/fedora-toolbox:44`. If the image isn't present locally it asks before pulling it, so you stay in control of large downloads on metered connections. Pass `-y` to skip the prompt.
2. Installs `nodejs22` and `nodejs22-npm` inside the toolbox with `dnf`.
3. Copies `.env.example` to `.env` with a freshly generated `AUTH_SECRET`, if `.env` doesn't exist yet.
4. Runs `npm ci` inside the toolbox.
5. Starts Postgres and Redis (`podman compose up -d`) and waits until both are ready.
6. Applies database migrations and seeds the sample data.

### Manual equivalent

If you'd rather run each step yourself:

```bash
toolbox create -c com-rev-cutie --image registry.fedoraproject.org/fedora-toolbox:44
toolbox run -c com-rev-cutie sudo dnf install -y nodejs22 nodejs22-npm
cp .env.example .env            # then set AUTH_SECRET=$(openssl rand -base64 32)
toolbox run -c com-rev-cutie npm ci
systemctl --user start podman.socket   # only needed for the Docker Compose plugin
podman compose up -d
scripts/dev.sh run npm run db:migrate
scripts/dev.sh run npm run db:seed
```

If your host shell uses nvm, asdf, or similar, its `PATH` leaks into the toolbox and can shadow the toolbox's Node. `scripts/dev.sh run` pins a clean `PATH` and loads `.env` for you, which is why the steps above use it.

## Flow 2: Daily development

```bash
scripts/dev.sh up                         # start Postgres, Redis, and the toolbox
scripts/dev.sh run npm run dev            # web app on http://localhost:3000
scripts/dev.sh run npm run worker:dev     # background worker, in a second terminal
scripts/dev.sh down                       # stop everything; data is kept
```

| Command | What it does |
| --- | --- |
| `scripts/dev.sh up` | Starts the Postgres and Redis containers, waits for them to be healthy, then starts the toolbox container. |
| `scripts/dev.sh down` | Stops all three containers. Database and Redis volumes are kept. |
| `scripts/dev.sh status` | Lists the three containers and their health. |
| `scripts/dev.sh run <cmd>` | Runs any command inside the toolbox with a clean `PATH` and `.env` loaded. |

`toolbox enter com-rev-cutie` gives you an interactive shell instead. Inside it, load the env file first (`set -a; . ./.env; set +a`) before running worker or database scripts. Next.js loads `.env` on its own, but `tsx` scripts don't.

The toolbox shares the host's network, so `localhost:3000` works from your host browser, and the app reaches Postgres and Redis on `127.0.0.1`.

### The worker

The web app never computes scores during a request. Every review, release, or security report enqueues a `recalculate-project` job, and the worker updates `project_score_summaries`. Without the worker running, new reviews show up on the testimonial wall right away, but sentiment badges and signal scores stay stale.

The worker also:

- applies pending migrations on startup, unless `RUN_MIGRATIONS=false` is set;
- schedules a repository and VirusTotal telemetry sweep every 6 hours;
- deletes recorded client IPs older than `IP_RETENTION_DAYS` (default 90) once a day.

## Flow 3: Signing in locally

With no provider keys configured, the sign-in page offers **email magic links** only. In development, no email is sent: the link is printed to the `npm run dev` terminal as `[auth] magic link for you@example.com: http://localhost:3000/api/auth/callback/nodemailer?...`. Open it in the same browser.

Email accounts start at the lowest trust tier. To test higher-tier features without configuring OAuth, promote your account directly:

```bash
podman exec com-rev-cutie-postgres-1 psql -U cutie -d comrevcutie \
  -c "UPDATE users SET tier = 'tier_2_developer' WHERE email = 'you@example.com';"
```

Staff work in the admin panel at `/admin`. There are two staff roles:

- **Moderators** can remove and restore reviews, flag reviews, users and security reports with notes, work the flag queue, moderate security reports, and ban regular users.
- **Admins** can do all of that, plus grant and revoke roles, ban staff, add and lift IP bans, permanently purge reviews, and edit site settings.

Bootstrap the first admin in the database; after that, roles are managed from **Admin → Users**. Locally (for production, see [Creating the first admin](#creating-the-first-admin)):

```bash
podman exec com-rev-cutie-postgres-1 psql -U cutie -d comrevcutie \
  -c "UPDATE users SET role = 'admin' WHERE email = 'you@example.com';"
```

Moderators and admins can also manage the game list at **Admin → Games**: fix titles and platforms, link Wikidata and IGDB IDs, and add homebrew by hand. Only admins can merge duplicate games.

Staff can't act on their own content or account, or on reviews and reports for projects they maintain. Every staff action is written to the audit log (**Admin → Audit log**). Press `?` in the panel for keyboard shortcuts, and `Ctrl K` to jump to any user or project. New staff should read [ADMIN-README.md](../../ADMIN-README.md), a guide to every panel page and to what the panel records and exposes. See [SECURITY-README.md](../../SECURITY-README.md) for how reports affect the Security Trust Index, and for IP capture.

To test real OAuth sign-in, configure a provider (see [Authentication providers](#authentication-providers)) with the callback URL pointing at `http://localhost:3000`. Steam needs no registration: set `AUTH_STEAM_ENABLED=true` in `.env` and restart the dev server. Steam accepts `localhost` as the return address.

### Linked accounts

Click your `@username` in the header to open **Linked accounts** (`/settings/accounts`). From there you can connect more providers to the same account, or disconnect them. Two things can't be disconnected:

- your last remaining sign-in method. A verified email counts only when email sign-in is configured;
- the GitHub or GitLab account that proves you own a project you maintain.

In the seed data, maintainers have forge logins like `sample-decomp-dolphin`, and their projects' repos live under those logins, e.g. `github.com/sample-decomp-dolphin/melee-decomp`. That shows the display username and the forge login are separate things.

### Trust tiers

Tiers are assigned on every sign-in and only ever go up, never down.

| Tier | How you get it | Can do | Review weight |
| --- | --- | --- | --- |
| `tier_0_unverified` | Email magic link only | Write reviews | 0.4 |
| `tier_1_community` | Discord, Steam, or GitHub/GitLab with no public repos | Above, plus submit projects and file security reports | 1.0 |
| `tier_2_developer` | GitHub or GitLab account with at least one public repo | Above, plus link fork lineage | 1.6 (2.0 for originality and security) |
| `tier_3_maintainer` | Submitting a project whose repo owner matches the login of a GitHub or GitLab account linked to you, on the same host as the repo | Above, plus publish releases for your own projects | 1.6 (2.0), but **0** on your own projects |

**Becoming a maintainer requires a linked GitHub or GitLab account.** Ownership is checked against the login stored for that linked account, never against your display username, and it doesn't matter which provider you signed in with first. A Steam, Discord, or email user can link GitHub later from Linked accounts and then claim their repos. Repos owned by an organization, rather than your personal login, can't be claimed yet.

### Submitting projects

Signed-in users at the Community tier or higher submit projects at `/submit`. Pasting a repository link fetches the repo's metadata, README excerpt and releases from the forge (cached for 10 minutes), then fills in the name, slug, summary, type, game search, fork parent and game-version hints. Only fields the user hasn't edited get filled. `is_open_source` comes from the forge's license data on the server, never from the form. A repository can be listed only once; URLs are stored in canonical form (`https://host/owner/repo`) and compared case-insensitively.

Games aren't maintained by hand. The game search looks in the local `games` table first, then [Wikidata](https://www.wikidata.org/) (items that are an instance of "video game"), then [IGDB](https://www.igdb.com/) when Wikidata has no results or is unavailable. A game is copied into `games` (with its `wikidata_id` or `igdb_id`) the first time someone submits a project for it, so later submitters share the same row. IGDB is optional; see [Game catalog](#game-catalog-optional).

Projects have an optional **game version** (`projects.game_version`, up to 80 characters) for the few cases where the release of the game matters, such as a ROM revision or region. It appears on cards and project pages and is searchable.

Maintainers publish releases from their project page. The form lists repo releases that aren't indexed yet and fills in the SHA-256 from GitHub's asset digest when there is one.

Maintainers can't file security reports against their own projects. Their reviews of their own projects are shown as "Maintainer notes" and carry zero weight. Each user gets one review per release.

## Flow 4: Testing and checks

```bash
scripts/dev.sh run npm run typecheck          # tsc --noEmit
scripts/dev.sh run npm run lint               # ESLint, including no-eval / no-danger / no child_process rules
scripts/dev.sh run npm test                   # unit tests (scoring math, schemas, tiering); no services needed
scripts/dev.sh run npm run test:integration   # mutation flows against the dev Postgres + Redis
scripts/dev.sh run npm run build              # production build
```

Integration tests create their own uniquely named rows and delete them afterwards, so they're safe to run against your dev database.

## Flow 5: Changing the database schema

The schema lives in `drizzle/schema.ts`; migrations live in `drizzle/migrations/`.

```bash
# 1. Edit drizzle/schema.ts
scripts/dev.sh run npm run db:generate   # writes a new SQL migration
scripts/dev.sh run npm run db:migrate    # applies it
```

To reset to clean sample data, re-run `scripts/dev.sh run npm run db:seed`. It truncates all tables, including users and sessions, and recomputes every score.

To wipe everything, volumes included:

```bash
podman compose down -v && scripts/dev.sh up && scripts/dev.sh run npm run db:migrate && scripts/dev.sh run npm run db:seed
```

## Deploying to production

`docker-compose.prod.yml` targets [Dokploy](https://dokploy.com/). It runs four services: `web` and `worker`, both built from the multi-stage `Dockerfile` as non-root, plus `postgres` and `redis`. Postgres and Redis are reachable only on `internal_net`; just `web` joins the external `dokploy-network`.

1. Create a `.env` on the server from `.env.example`. Set `DATABASE_URL=postgres://<user>:<password>@postgres:5432/<db>`, `REDIS_URL=redis://redis:6379`, a real `AUTH_SECRET`, `AUTH_URL=https://your.domain`, at least one OAuth provider, and `EMAIL_SERVER` if you want email sign-in.
2. Deploy with `docker compose -f docker-compose.prod.yml up -d --build`, or point Dokploy at the compose file.
3. The worker applies migrations on boot. Seed data isn't meant for production.
4. Create the first admin (below).

### Creating the first admin

A fresh production deploy has no admins and no seeded accounts. Every staff role starts as a database update. After the first admin exists, roles are granted and revoked from **Admin → Users**.

1. **Sign in on the live site** with the account that should become admin, using any configured provider. This creates the `users` row.

2. **Find the account.** OAuth sign-ins (Steam, Discord, and GitHub without a public email) often have no email, so look it up by username, which appears as `@username` in the site header:

   ```bash
   docker compose -f docker-compose.prod.yml exec postgres \
     sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, username, email, role, created_at FROM users ORDER BY created_at DESC LIMIT 10;"'
   ```

3. **Promote it by id**, so a typo can't hit the wrong row:

   ```bash
   docker compose -f docker-compose.prod.yml exec postgres \
     sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "UPDATE users SET role = '\''admin'\'' WHERE id = '\''<uuid>'\'' RETURNING username, role;"'
   ```

   It should report `UPDATE 1`. On Dokploy, you can run the same `psql` command from the postgres service's terminal instead.

4. **Reload the site.** Sessions are stored in the database and the role is read on every request, so you don't need to sign out. The **Admin** link appears in the header.

Notes:

- Run this from the server. Postgres is only reachable on `internal_net`.
- This bootstrap isn't written to the audit log, because it happens outside the app. Every later role change is.
- Promote a second admin from **Admin → Users** soon after. The app won't let anyone demote the last admin, and an admin can't change their own role. If the only admin account is lost, the database is the only way back.
- Changing the role doesn't change the trust tier. Tiers still come from linked accounts. Staff permissions come from the role alone.

Redis is configured with `maxmemory-policy noeviction`. Don't change it to an LRU policy, because BullMQ needs every queued job to stay in memory, and LRU eviction can silently drop them.

## Configuration reference

All configuration is read from environment variables, which come from `.env` in development. The app validates them with Zod at startup (`src/lib/env.ts`). Any variable not listed here is ignored.

### Core

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | — | Postgres connection URL. Dev: `postgres://cutie:cutie_dev_password@127.0.0.1:5432/comrevcutie`. |
| `REDIS_URL` | Yes | — | Redis URL for BullMQ and rate limiting. Dev: `redis://127.0.0.1:6379`. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Compose only | `cutie` / `cutie_dev_password` / `comrevcutie` | Used by the compose files to initialize the Postgres container. Keep them in sync with `DATABASE_URL`. Changing them after the first start requires wiping the `pg_data` volume. |
| `NODE_ENV` | No | `development` | `production` disables the console magic-link fallback and tightens the Content Security Policy (no `unsafe-eval`, no dev websocket). Set automatically by `next build` and `next start`. |
| `RUN_MIGRATIONS` | No | (unset = run) | Set to `false` to stop the worker from applying migrations on startup. |

### Authentication core

| Variable | Required | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | Yes in production | Encrypts Auth.js tokens. Generate with `openssl rand -base64 32`. `scripts/dev.sh setup` generates one for you. |
| `AUTH_URL` | Yes in production | Public base URL of the site, e.g. `https://reviews.example.com`. OAuth callback URLs are derived from it. |
| `AUTH_TRUST_HOST` | No | Read by Auth.js directly. The app already sets `trustHost: true`, so this is only needed if you run Auth.js code outside this app's config. |

### Authentication providers

An OAuth provider is enabled only when **both** its ID and secret are set. Their callback URLs follow the pattern `<AUTH_URL>/api/auth/callback/<provider>`. Steam is the exception on both counts; see the notes below the table.

| Provider | Variables | Where to create credentials | Callback path | Scopes | Profile data used |
| --- | --- | --- | --- | --- | --- |
| GitHub | `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | GitHub → Settings → Developer settings → OAuth Apps | `/api/auth/callback/github` | Defaults (`read:user`, `user:email`) | Numeric ID, `login` (stored on the linked account to prove repo ownership; also suggested as your username), account `created_at`, `public_repos` count |
| GitLab | `AUTH_GITLAB_ID`, `AUTH_GITLAB_SECRET` | gitlab.com → Preferences → Applications | `/api/auth/callback/gitlab` | `read_user read_api` (both required) | Numeric ID, `username`, account `created_at`, plus the public project count from the GitLab API |
| Discord | `AUTH_DISCORD_ID`, `AUTH_DISCORD_SECRET` | Discord Developer Portal → Applications → OAuth2 | `/api/auth/callback/discord` | Defaults (`identify`, `email`) | Snowflake ID (account age is derived from it), `username` |
| Email | `EMAIL_SERVER`, `EMAIL_FROM` | Any SMTP provider | `/api/auth/callback/nodemailer` | — | Email address only |
| Steam | `AUTH_STEAM_ENABLED=true`, optional `STEAM_WEB_API_KEY` | No app registration needed; the optional key comes from steamcommunity.com/dev/apikey | `/api/auth/steam/callback` | — (OpenID 2.0) | SteamID64. With the API key: your custom profile URL handle, or failing that `personaname`, as your username; `timecreated` (account age) on public profiles |

Notes on providers:

- **Email:** `EMAIL_SERVER` is an SMTP connection URL, e.g. `smtp://user:pass@smtp.example.com:587`. `EMAIL_FROM` is the sender address. In development, leaving `EMAIL_SERVER` empty prints magic links to the console. In production, leaving it empty disables email sign-in.
- **GitLab:** only gitlab.com is supported. Self-hosted GitLab instances aren't.
- **Codeberg:** accepted as a repository host, but there's no Codeberg sign-in yet, so Codeberg-hosted projects can't be maintainer-verified.
- **Steam:** Steam only offers OpenID 2.0, which Auth.js v5 doesn't implement, so it's handled by two custom routes (`src/app/api/auth/steam/`). They verify the assertion with Steam, then write the same `users`, `accounts`, and `sessions` rows Auth.js would, so sessions and sign-out work the same as for other providers. Steam accounts get the Community tier. Signing in with Steam while already signed in links Steam to your current account; a Steam account already linked to someone else is refused. Private profiles yield no display name or account age, even with the API key. The callback uses `AUTH_URL` as the site origin, so set it correctly in production.
- **Usernames are cosmetic.** Your username is taken from the first provider login that offers one, and it's unique on this site, but nothing security-related depends on it. Each linked account stores its own provider login (`accounts.login`), refreshed on every sign-in so forge renames are picked up. Repo ownership is checked against those stored logins.
- **Linked accounts:** connect or disconnect providers from `/settings/accounts`. Signing in with a new provider while already signed in links it to your current account; an account already linked to someone else is refused. The first OAuth provider you sign in with becomes the anchor for your account age. Later providers can still raise your tier, and disconnecting a provider never lowers it.

### Worker telemetry (optional)

Telemetry sources without a token are skipped; requests to sources with a token are authenticated.

| Variable | Purpose |
| --- | --- |
| `GITHUB_API_TOKEN` | GitHub token (no scopes needed for public repos) for fetching last-push date, license, CI workflows, and latest release. Without it, requests are unauthenticated and limited to 60 per hour. |
| `GITLAB_API_TOKEN` | GitLab token with `read_api`, for the same metadata on gitlab.com projects. |
| `VIRUSTOTAL_API_KEY` | VirusTotal API key for looking up release SHA-256 hashes. Without it, the VirusTotal part of the security trust index is skipped. |

Codeberg repositories are always queried without a token. The same tokens are used for the submission form's repo preview, so set `GITHUB_API_TOKEN` in production.

### Game catalog (optional)

Wikidata needs no credentials. IGDB is the fallback and is enabled only when both variables are set.

| Variable | Purpose |
| --- | --- |
| `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | Twitch application credentials (dev.twitch.tv → Applications, client type "Confidential"). Used to get an app access token for the IGDB API, cached in Redis. Without them, game search uses Wikidata only and IGDB IDs can't be added in the admin panel. |

### Fixed policy (not configurable)

These live in code on purpose, so changing them goes through review:

- **Repository hosts** (`repo_url`): HTTPS on `github.com`, `gitlab.com`, `codeberg.org`.
- **Evidence hosts** (`evidence_url` on security reports): HTTPS on `www.virustotal.com`, `virustotal.com`, `www.hybrid-analysis.com`, `any.run`.
- **Rate limits** (`src/lib/rateLimit.ts`). Search and Steam sign-in are limited per IP address; everything else is limited per signed-in user:

| Action | Limit |
| --- | --- |
| Search | 60 per minute |
| Game search on the submit form | 60 per minute |
| Repo preview on the submit form | 20 per 10 minutes |
| Steam sign-in (start and callback combined) | 20 per 10 minutes |
| Write a review | 10 per hour |
| Link a fork | 20 per hour |
| Submit a project | 5 per day |
| File a security report | 5 per day |
| Publish a release | 20 per day |

## Troubleshooting

- **`podman compose` fails with "Cannot connect to the Docker daemon":** Podman's user socket isn't running. Run `systemctl --user start podman.socket`; `scripts/dev.sh up` does this automatically.
- **`node: command not found`, or the wrong Node version, inside the toolbox:** your host `PATH` (nvm, asdf) is leaking in. Use `scripts/dev.sh run …`, which pins a clean `PATH`.
- **Worker or seed fails with "Invalid environment":** `.env` wasn't loaded. Use `scripts/dev.sh run …`, or source it first with `set -a; . ./.env; set +a`.
- **Scores don't update after a review:** the worker isn't running. Start it with `scripts/dev.sh run npm run worker:dev`.
- **Port 5432 or 6379 already in use:** another Postgres or Redis is running on the host. Stop it, or change the host port in `docker-compose.yml` and update `DATABASE_URL` / `REDIS_URL` to match.
