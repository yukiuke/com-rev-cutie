# 11 · Moderation and admin panel

## What it is

Crowd-sourced scores need humans behind them when the math isn't enough: verifying malware reports, removing abusive or brigaded reviews, banning bad actors, and tightening the site during an attack. Staff do this in the admin panel at `/admin`.

This page is an overview with diagrams. [ADMIN-README.md](../ADMIN-README.md) is the full staff guide to each page, and [SECURITY-README.md](../SECURITY-README.md#staff-tools-bans-and-the-audit-log) covers the enforcement rules in depth.

## Roles

| Capability | Moderator | Admin |
| --- | :---: | :---: |
| Open the panel, read the audit log | ✓ | ✓ |
| Remove and restore reviews | ✓ | ✓ |
| Purge reviews permanently | | ✓ |
| Flag reviews, users, security reports; resolve or dismiss flags | ✓ | ✓ |
| Verify, dismiss, resolve security reports | ✓ | ✓ |
| Reopen closed reports | | ✓ |
| Ban and unban regular users | ✓ | ✓ |
| Ban and unban staff | | ✓ |
| Add and edit games | ✓ | ✓ |
| Merge games | | ✓ |
| See IPs, search by IP, add and lift IP bans | | ✓ |
| Change roles | | ✓ |
| Edit site settings | | ✓ |

Permissions are defined in `src/lib/auth/permissions.ts` and checked on the server for every action (`requirePermission`), which also rejects banned staff. Non-staff get a 404 at `/admin`, so the panel isn't advertised.

Rules for everyone: no acting on your own content or account, or on reviews and reports for projects you maintain; nobody changes their own role; the last admin can't be demoted; every reason and note is permanent in the audit log.

## Panel map

```mermaid
flowchart TD
  Header([Header 'Admin' link, staff only]) --> Overview["Overview: counts of open work, recent staff actions"]
  Overview --> Flags["Flags: staff-to-staff notes; resolve or dismiss"]
  Overview --> Reviews["Reviews: search, filter removed/flagged; remove, restore, purge; bulk select"]
  Overview --> Reports["Security reports: verify, false positive, resolve, reopen"]
  Overview --> Users["Users: search; profile with reviews, bans, reports, audit trail; ban, unban, change role"]
  Overview --> Games["Games: fix titles and platforms, link Wikidata/IGDB IDs, add homebrew, merge"]
  Overview --> IPBans["IP bans (admin): preview impact, ban ranges"]
  Overview --> Audit["Audit log: every staff action, searchable"]
  Overview --> Settings["Site settings (admin): read-only, registrations, minimum review tier, banner"]
```

## UI

```text
┌──────────────┬────────────────────────────────────────────────────┐
│ ADMIN        │ Page header: title, description, filters (in URL)  │
│ @mod · Mod   │ ┌────────────────────────────────────────────────┐ │
│              │ │ [ ] row  details …              [Action ▾]     │ │
│ Overview     │ │ [x] row  details …              [Action ▾]     │ │
│ Flags     (3)│ │ [ ] row  "Another moderator has to handle this"│ │
│ Reviews      │ └────────────────────────────────────────────────┘ │
│ Security  (2)│ Bulk bar: 2 selected [Remove] [Restore]            │
│ Users        │ ‹ Prev  Page 1  Next ›                             │
│ Games        │                                                    │
│ IP bans      │                                                    │
│ Audit log    │                                                    │
│ Settings     │                                                    │
└──────────────┴────────────────────────────────────────────────────┘
```

- Sidebar items appear only when the role has the permission. Flags and Security reports show live badge counts.
- Keyboard-first: `Ctrl/⌘ K` opens a command palette (sections, users, projects); `g` + letter jumps to a section; `j`/`k` move between rows; `x` selects; `Enter` or `o` opens; `/` focuses search; `?` lists shortcuts.
- Filters and pagination live in the URL, so a filtered view can be shared.
- Destructive actions need typed confirmation: `PURGE`, the username (role change or banning staff), the game slug (merge), or the range itself (broad IP bans).

## User flow: handling a brigading wave

A worked example combining several tools.

```mermaid
flowchart TD
  Spot([Sudden flood of low reviews on one project]) --> Raise["Admin: Site settings → raise 'Minimum tier to post reviews' (takes effect within ~30 s)"]
  Raise --> Find["Reviews page: search the project; filter newest"]
  Find --> Select["Select offending rows with x"]
  Select --> Remove["Remove with a reason: hidden from the page and from scoring"]
  Remove --> Recalc["One debounced recalculation restores the project's scores"]
  Find --> Who["Open a reviewer's profile"]
  Who --> Ban["Ban with duration; optionally remove all their reviews; signs them out everywhere"]
  Who -->|admin, shared IPs visible| IP["Ban the IP range after 'Preview impact'"]
  Ban --> Calm{"Wave over?"}
  IP --> Calm
  Calm -->|yes| Lower["Lower the minimum tier again; everything is in the audit log"]
```

## User flow: emergency lockdown

```mermaid
flowchart TD
  Incident([Something is going wrong]) --> RO["Admin: Site settings → Read-only mode on"]
  RO --> Effect["Within ~30 s: every non-staff write returns 403; browsing continues"]
  Effect --> Banner["Notice bar shows 'Read-only' plus the announcement text"]
  Banner --> Optional["Optionally: Registrations open → off (existing users can still sign in and link providers)"]
  Optional --> Fix[Investigate and fix]
  Fix --> Off["Turn read-only off; settings changes are audited with before and after values"]
```

## Technical flow: a staff action

```mermaid
sequenceDiagram
  autonumber
  participant UI as Admin page (client)
  participant A as src/app/admin/actions.ts
  participant S as moderation service
  participant DB as Postgres
  participant Q as BullMQ
  UI->>A: e.g. removeReviews {reviewIds[], reason}
  A->>A: gatedActor (staff bypass read-only), Zod schema
  A->>S: removeReviews(actor, input)
  S->>S: requirePermission("review.remove") — also rejects banned staff
  S->>DB: BEGIN
  S->>DB: load targets, refuse own content and projects you maintain
  S->>DB: UPDATE reviews SET removed_at, removed_by, removal_reason
  S->>DB: INSERT moderation_actions (actor, action, target, note, metadata, actor IP)
  S->>DB: COMMIT
  S->>Q: recalculate-project for each affected project
  A-->>UI: result, page revalidates
```

Every staff action follows this shape: permission check, conflict-of-interest check, change plus audit row in one transaction, then any recalculation. Concurrent decisions on the same security report are guarded by a conditional update on the status the moderator saw, so the second one gets a 409.

## What bans do

| | User ban | IP ban |
| --- | --- | --- |
| Stored in | `user_bans` (reason, optional expiry) | `ip_bans` (CIDR, reason, optional expiry) |
| Takes effect | Immediately; all sessions deleted | Immediately |
| Blocks | Sign-in (Auth.js and Steam) and every write | Sign-in and every write from matching IPs |
| Browsing | Still works signed out | Still works |
| Limits | Moderators can't ban staff | /16 (IPv4) or /32 (IPv6) at widest; can't include your own IP |

IP matching only works when `TRUSTED_PROXY_HOPS` is configured; otherwise no IPs are recorded and IP bans never match. See [12 · Platform safeguards](12-platform-safeguards.md#client-ip-handling).
