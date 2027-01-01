# 09 · Security reports

## What it is

The product doc calls security "harder to determine. Anyone can lie and say 'VIRUS' or be on an older version of the software that an update would fix," and asks how to crowd-source it. The answer here is **evidence-gated, moderator-verified, version-pinned reports**:

- **Evidence-gated**: a report must link to a sandbox analysis on VirusTotal, Hybrid Analysis or Any.Run. Other hosts are rejected outright.
- **Moderator-verified**: a report has no effect on the score until a moderator marks it a verified threat.
- **Version-pinned**: each report targets one release, and a verified threat is cleared automatically when a newer release scans clean.
- **Trust-weighted**: a verified report's penalty scales with the reporter's tier and account age.
- **Conflict-free**: maintainers can't report their own project, and staff can't moderate reports they filed or on projects they maintain.

The full trust-index math and moderation rules live in [SECURITY-README.md](../SECURITY-README.md). This page covers the user-facing flow.

## Rules

| Rule | Value |
| --- | --- |
| Who can file | Community tier and up, except the project's maintainer |
| Evidence URL | HTTPS on `www.virustotal.com`, `virustotal.com`, `www.hybrid-analysis.com` or `any.run`; no credentials or custom ports |
| Behavior category | Unauthorized network, File dropper, Obfuscated binary, Credential access, Persistence, Other |
| Description | 20 to 4,000 characters |
| Rate limit | 5 reports per user per day |
| Weight | Fixed when filed: boosted tier multiplier × account-age factor (Community 0.5–1.0, Developer/Maintainer 1.0–2.0) |
| Penalty while verified | 50 × weight points off the trust index (25 to 100 points) |

## User flow: filing a report

```mermaid
flowchart TD
  Start([On a project page]) --> Vis{"Community tier or higher, and the project has releases?"}
  Vis -->|no| None["The section isn't shown"]
  Vis -->|yes| Expand["Expand 'Report a security issue'"]
  Expand --> Fill["Pick the version and behavior; paste the sandbox report URL; describe what you observed"]
  Fill --> File["Press 'File report'"]
  File --> Res{Result}
  Res -->|ok| OK["'Report filed for verification.' No visible change to the score yet"]
  Res -->|evidence host rejected| Bad["'evidence_url must be an https URL on …'"]
  Res -->|maintainer| Own["403: maintainers can't report their own project"]
  Res -->|429| RL["Rate limit message"]
  OK --> Queue["Report waits in the staff queue (badge count in the admin sidebar)"]
  Queue --> Decision(["Moderator decides — see the lifecycle below"])
```

## User flow: staff verifying a report

```mermaid
flowchart TD
  Badge([Admin sidebar: 'Security reports' badge]) --> List["/admin/reports, open reports first"]
  List --> Conflict{"You filed it, or maintain the project?"}
  Conflict -->|yes| Other["'Another moderator has to handle this.'"]
  Conflict -->|no| Evidence["Open the evidence link and read the description"]
  Evidence --> Decide{Does the evidence hold up?}
  Decide -->|yes| Verify["Verify, with an optional note: trust index drops"]
  Decide -->|no| FP["False positive: no score effect"]
  Verify --> Later{"Later: fixed in a newer release?"}
  Later -->|moderator confirms| Resolve["Resolved in newer release: penalty removed"]
  Later -->|newer release scans clean| Auto["Resolved automatically with a system note"]
  FP --> Reopen{"Admin thinks it needs another look?"}
  Reopen -->|yes| Pending["Reopen: back to pending"]
```

## Report lifecycle

```mermaid
stateDiagram-v2
  direction TB
  [*] --> pending_verification: report filed
  pending_verification --> verified_threat: moderator verifies
  pending_verification --> false_positive: moderator dismisses
  verified_threat --> resolved_in_newer_release: moderator resolves
  verified_threat --> resolved_in_newer_release: newer latest release scans clean
  verified_threat --> false_positive: moderator corrects
  false_positive --> pending_verification: admin reopens
  resolved_in_newer_release --> pending_verification: admin reopens
```

Only `verified_threat` lowers the trust index. It counts regardless of which release it was filed against, so publishing a new release alone doesn't clear it.

## UI

```text
┌───────────────────────────────────────────────────────────────┐
│ ▾ REPORT A SECURITY ISSUE                                      │  collapsed <details> by default
│ Reports need sandbox evidence and are verified before they     │
│ affect the trust index.                                        │
│ Version [v1.4 ▾]           Behavior [unauthorized network ▾]   │
│ Evidence URL [ virustotal.com, hybrid-analysis.com, or any.run]│
│ What did you observe?                                          │
│ [                                                            ] │
│ [ File report ]   status message                               │
└───────────────────────────────────────────────────────────────┘
```

The form is deliberately collapsed and uses the dark button style, so it doesn't compete with the review form. Reporters see no public trace of their report; outcomes show up as changes to the shield and the release panel. The staff side of the UI is described in [ADMIN-README.md](../ADMIN-README.md#security-reports).

## Technical flow

```mermaid
sequenceDiagram
  autonumber
  participant F as SecurityReportForm
  participant A as submitSecurityReportAction
  participant S as submitSecurityReport
  participant DB as Postgres
  participant Q as BullMQ
  participant M as Moderator (admin panel)
  participant W as Worker
  F->>A: slug + {releaseId, behaviorCategory, evidenceUrl, description}
  A->>A: gatedActor, createSecurityReportSchema (evidence allowlist)
  A->>S: submitSecurityReport
  S->>S: require Community tier
  S->>DB: load release ⋈ project, reporter is maintainer → 403
  S->>S: rate limit 5/day, reviewerWeight = boosted tier × age factor
  S->>DB: INSERT status = pending_verification
  S->>DB: recordIpEvent("security_report")
  S->>Q: recalculate-project (no score change while pending)
  M->>DB: moderateSecurityReport: permission, no conflict, valid transition, UPDATE … WHERE status = what the moderator saw
  M->>DB: moderation_actions audit row in the same transaction
  M->>Q: recalculate-project
  Q->>W: recompute STI with the verified penalty
```

`POST /api/reviews` with `{"kind": "security_report", "data": {...}}` is the JSON equivalent.

## Open question

The change-request notes ask whether evidence links from other hosts should be accepted and left "unverified". Today they're rejected at validation, so users are never sent to an unknown site from a report. See [13 · Requirements coverage](13-requirements-coverage.md#pending-change-requests).
