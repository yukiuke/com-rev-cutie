# Admin panel guide

This guide is for new **Moderators** and **Admins**. It covers how to get around the admin panel, what each page is for, what the panel records about you, and what it shows you about other people.

For how security reports feed the trust score, see [SECURITY-README.md](SECURITY-README.md). For creating the very first admin on a new deploy, see [Creating the first admin](docs/dev/README.md#creating-the-first-admin) in the developer README.

## Getting in

The panel lives at `/admin`. Once you have a staff role, an **Admin** link appears in the site header. Anyone without a staff role gets a 404 there, so the panel's existence isn't advertised.

Roles are granted by an admin from **Admin → Users**. A new role takes effect on your next page load; you don't need to sign out.

## Roles at a glance

| You can... | Moderator | Admin |
| --- | :---: | :---: |
| Open the panel and read the audit log | ✓ | ✓ |
| Remove and restore reviews | ✓ | ✓ |
| Permanently delete (purge) reviews | | ✓ |
| Flag reviews, users and security reports; resolve or dismiss flags | ✓ | ✓ |
| Verify, dismiss or resolve security reports | ✓ | ✓ |
| Reopen a closed security report | | ✓ |
| Ban and unban regular users | ✓ | ✓ |
| Ban and unban other staff | | ✓ |
| Add and edit games | ✓ | ✓ |
| Merge duplicate games | | ✓ |
| See users' IP addresses and search users by IP | | ✓ |
| Add and lift IP bans | | ✓ |
| Change anyone's role | | ✓ |
| Edit site settings | | ✓ |

The source of truth is `src/lib/auth/permissions.ts`. The panel hides pages and buttons you can't use, and the server checks the permission again on every action.

## Ground rules

These apply to every staff action, for moderators and admins alike, and the server enforces them:

- **No conflicts of interest.** You can't act on your own reviews, reports or account, and you can't moderate reviews or security reports on a project you maintain. Rows you can't act on say "Another moderator has to handle this."
- **You can't change your own role**, and the last admin can't be demoted.
- **A banned staff member loses all staff powers** until the ban ends.
- **Reasons and notes are permanent.** Whatever you type as a reason or note is stored in the audit log next to your username. Write it for the next moderator who reads it.
- **Destructive actions ask you to type something first:** `PURGE` to delete reviews, the username to change a role or ban a staff member, the game's slug to merge games, and the range itself for broad IP bans.

## Getting around

The sidebar lists the sections you have access to. **Flags** and **Security reports** show a badge with the number of items waiting.

| Shortcut | What it does |
| --- | --- |
| `Ctrl K` / `⌘ K` | Command palette: jump to a section, a user, or a project (or straight to that project's reviews) |
| `g` then a letter | Go to a section: `o` Overview, `f` Flags, `r` Reviews, `s` Security reports, `u` Users, `m` Games, `i` IP bans, `a` Audit log, `c` Site settings |
| `/` | Focus the page's search box |
| `j` / `k` | Next / previous row in a table |
| `x` | Select the current row (for bulk actions) |
| `Enter` or `o` | Open the current row's main action |
| `Esc` | Clear the selection, or close a dialog |
| `?` | Show these shortcuts |

Shortcuts are ignored while you're typing in a field. Every list is paginated and its filters live in the URL, so you can bookmark or share a filtered view with another staff member.

## The pages

### Overview

Counts of what needs attention (open flags, pending reports, active threats, banned users, active IP bans, removed reviews, staff actions in the last 24 hours), each linking to the matching filtered list, plus the most recent staff actions.

### Flags

Flags are staff-to-staff notes: "someone should take a second look at this." Any staff member can flag a review, a user or a security report from its row, with an optional note. The Flags page lists them, oldest open flag first, filterable by status (open, resolved, dismissed) and type.

**Resolve** a flag when you acted on it, **dismiss** it when no action was needed. Either way you can add a note. Flags on your own account have to be handled by someone else. Flags don't affect scores; they only organize staff work.

### Reviews

Every review on the site, filterable by visible, removed or all, by flagged reviews only, and by search (project, author or text).

- **Remove** hides a review from project pages and leaves it out of all scoring. A reason is required. The author can't post a new review on the same release, because the original still counts toward the one-review-per-release rule.
- **Restore** undoes a removal and puts the review back into scoring.
- **Delete forever** (admins only) erases the review. Type `PURGE` to confirm. A full copy of the review is kept in the audit log, and any open flags on it are closed.

You can select several rows with `x` and remove or restore them together. Scores recalculate in the background within a few seconds.

### Security reports

Reports from users that a release contains malware, each with a sandbox link (VirusTotal, Hybrid Analysis or Any.Run). Open the evidence before deciding.

| Action | When to use it | Effect |
| --- | --- | --- |
| **Verify** | The evidence shows a real threat | Lowers the project's Security Trust Index until it's resolved |
| **False positive** | The evidence doesn't hold up (also corrects a mistaken verify) | No effect on the score |
| **Resolved in newer release** | A verified threat has been fixed in a later release | Removes the penalty |
| **Reopen** (admins only) | A closed report needs another look | Returns it to pending |

A moderator note (up to 500 characters) is stored with the decision. If two staff members act on the same report at once, the second one is told to reload. A verified threat is also cleared automatically when a newer release scans clean on VirusTotal. That happens without a staff member, so it isn't in the audit log, but the report shows the note "Cleared by clean VirusTotal scan of a newer release". The full rules are in [SECURITY-README.md](SECURITY-README.md#moderation).

### Users

Search by username or email. Admins can also search by IP address or CIDR range. Filter by role or by banned users.

Opening a user shows their email, join date, trust anchor (the sign-in provider their account age comes from), public repo count, every review they wrote, flags on their account, ban history, security reports they filed, and the audit trail of actions **by or about** them. Admins also see the user's recent IP addresses, how many other accounts share each one, and a shortcut to ban that IP.

- **Ban** takes a reason, a duration (1, 7, 30 or 90 days, permanent, or a custom end date), and optionally removes all of the user's reviews. Banning signs the user out everywhere, blocks them from signing in, and blocks every kind of submission. Moderators can only ban regular users; banning staff needs an admin and the username typed to confirm.
- **Unban** lifts the active ban, with an optional note.
- **Change role** (admins only) needs the username typed to confirm. Demoting someone to a regular user signs them out.

The ban form labels the reason "shown to the user" and the suspension error on submissions includes it, so write it as if they'll read it. In practice a banned user is signed out and sees a generic "This account or network is suspended" message when they try to sign back in.

### Games

The list of games that projects point at. Games normally arrive automatically from Wikidata or IGDB the first time someone submits a project for them. Use this page to:

- fix a title, original platform or release year;
- link or correct a Wikidata ID (looks like `Q5230754`) or IGDB ID. New IDs are checked against the catalog before they're saved;
- **Add game by hand** for homebrew or prototypes that aren't in either catalog;
- **Merge** (admins only) a duplicate into the game you're keeping. Its projects move over, any catalog IDs the kept game is missing are copied across, and the duplicate is deleted. Type the duplicate's slug to confirm. Games that point at different Wikidata items can't be merged.

Filter to **No catalog ID** to find games that still need linking. Search first so both games in a merge are on the same page.

### IP bans (admins only)

Banned ranges can't sign in or submit anything; browsing still works.

1. Enter an address (`203.0.113.7`) or range (`203.0.113.0/24`), a reason and a duration.
2. Click **Preview impact** to see which accounts have used addresses in that range recently. Check for staff or innocent users who share a network.
3. Ban. Ranges wider than /24 (IPv4) or /48 (IPv6) need you to type the range to confirm. Ranges wider than /16 or /32 are refused, and so is any range containing your own current IP.

IP addresses are only captured when the server is configured to trust its proxy (`TRUSTED_PROXY_HOPS`). If it isn't, the page says so, no IPs are recorded, and IP bans never match anyone.

### Audit log

Every staff action, newest first. Search by action (for example `user.ban`), staff username or note. Each user's page shows the same log filtered to actions by or about that user. Entries can't be edited or deleted from the panel. See the next section for what's in it.

### Site settings (admins only)

Changes reach every server within about 30 seconds and are recorded in the audit log with before and after values.

| Setting | Use it when |
| --- | --- |
| **Read-only mode** | Something is going wrong and you need to stop all non-staff writes (reviews, reports, projects, releases) while browsing keeps working |
| **Registrations open** | Turn off to stop new accounts being created, for example during a spam wave. Existing users can still sign in and link providers |
| **Minimum tier to post reviews** | Raise it to shut out throwaway accounts during a brigading wave |
| **Announcement banner** | Plain text (up to 280 characters) shown under the header on every page. Leave empty to hide it |

## What the panel records

### The audit log

Every staff action writes one audit entry in the same database transaction as the change itself, so there's no way to make a change without the entry, or the other way round. Each entry stores:

- who did it (staff member's account);
- what they did (the action), and what it was done to (the target);
- the reason or note they typed;
- details such as before and after values, ban duration, or a full copy of a purged review;
- the staff member's IP address at the time (stored, but not shown in the panel);
- when it happened.

Entries are recorded the same way regardless of role. These are the moderator actions and the entries they write:

| Moderator action | Audit entry |
| --- | --- |
| Remove or restore a review | `review.remove`, `review.restore` |
| Flag a review, user or security report | `flag.create` |
| Resolve or dismiss flags | `flag.resolve`, `flag.dismiss` |
| Moderate a security report | `report.<status>` |
| Ban or unban a regular user | `user.ban`, `user.unban` |
| Add or edit a game | `game.create`, `game.update` |

Admins write the same entries for those actions, plus:

| Admin-only action | Audit entry |
| --- | --- |
| Permanently delete a review (with a full copy) | `review.purge` |
| Reopen a security report | `report.reopen` |
| Ban or unban a staff member | `user.ban`, `user.unban` |
| Change a role | `role.set` |
| Add or lift an IP ban | `ip.ban`, `ip.unban` |
| Change site settings | `settings.update` |
| Merge games | `game.merge` |

Moderators and admins can both read the whole log, including each other's actions.

Not in the audit log:

- creating the first admin directly in the database, or any other change made outside the app;
- automatic changes by the site itself, such as clean-scan resolution of security reports or recalculated scores;
- ordinary users' activity (reviews, reports, submissions). Those live in their own tables and are visible on each user's page.

If a staff account is deleted, its entries stay and show "deleted account" as the actor.

### How long things are kept

| Data | Kept for |
| --- | --- |
| Audit log entries, including the staff IP on each | Indefinitely |
| User IP addresses (from sign-ins and submissions) | `IP_RETENTION_DAYS`, 90 days by default, then deleted by the worker |
| Removed reviews | Indefinitely, until an admin purges them |
| Ban history, flags and their notes | Indefinitely |

## What the panel shows you about other people

Treat everything here as confidential; none of it is public on the site.

| Information | Moderators | Admins |
| --- | :---: | :---: |
| Users' email addresses (user list and user pages) | ✓ | ✓ |
| Who filed each security report, and their evidence link | ✓ | ✓ |
| Flag notes, removal reasons, ban reasons and moderator notes | ✓ | ✓ |
| Every staff member's actions in the audit log | ✓ | ✓ |
| IP ranges named in IP ban audit entries | ✓ | ✓ |
| Users' IP addresses, shared-IP links between accounts, IP search | | ✓ |
| The IP bans page | | ✓ |
| Staff IP addresses stored in audit entries | Database only | Database only |

Removal reasons, flag notes and moderator notes on reports are never shown on public pages.

**Known gap:** viewing IPs (`ip.view`) is admin-only, but the audit log shows the range on `ip.ban` and `ip.unban` entries to everyone who can read the log, so moderators can see which ranges were banned even though they can't open the IP bans page. Individual users' IPs and the staff IP on each entry are not exposed this way.
