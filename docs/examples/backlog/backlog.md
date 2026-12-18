# Cross-repository backlog

Generated 2026-01-15T12:00:00.000Z from 7 open issues and 6 open pull requests in 3 repositories (owner `example-org`, repo `example-user/tools`).

| View | Items | Rule |
|---|---|---|
| [Now](#now) | 1 | open, `priority:P0`, not blocked, not a draft |
| [Blocked](#blocked) | 4 | `status:blocked` label, or a `depends on` / `blocked by` reference to an item that is still open |
| [Waiting for Evidence](#waiting-for-evidence) | 2 | evidence required (`evidence:required` on the item or on an issue a pull request links to), work up for review (a non-draft pull request, or an issue with one linked) and no `Evidence` section in any of them; not blocked |
| [Security](#security) | 3 | label `area:security`, `kind:security` or `security` |
| [Ready for Release](#ready-for-release) | 2 | open pull request, not a draft, not blocked, checks green, no changes requested or review pending, no merge conflict, evidence supplied when required |

## Now

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [example-org/api#1](https://github.com/example-org/api/issues/1) | P0: Rotate signing keys for the release pipeline | alice | P0 | — | 1/2 | supplied by example-org/web#6 |

## Blocked

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [example-org/api#2](https://github.com/example-org/api/issues/2) | P1: Idempotent payment retries | bob | P1 | depends on example-org/api#1 (open); depends on example-org/web#5 (closed_or_missing) | 0/1 | not required |
| [example-org/web#4](https://github.com/example-org/web/issues/4) | P0: Migrate the session store | carol | P0 | — | 0/1 | not required |
| [example-org/web#9](https://github.com/example-org/web/pull/9) | Session cache | carol | — | blocked by example-org/web#4 (open); refs example-org/web#4 (open) | — | not required |
| [example-user/tools#2](https://github.com/example-user/tools/issues/2) | Shared lint config | unassigned | — | depends on example-org/api#2 (open); blocked by other-org/infra#7 (out_of_scope) | 0/1 | not required |

Blocked by:

- example-org/api#2: example-org/api#1
- example-org/web#4: label:status:blocked
- example-org/web#9: example-org/web#4
- example-user/tools#2: example-org/api#2

## Waiting for Evidence

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [example-org/api#3](https://github.com/example-org/api/issues/3) | P1: Webhook schema v2 | unassigned | P1 | part of example-org/api#10 (open); blocked by example-org/web#5 (closed_or_missing) | 0/2 | required, none yet |
| [example-org/api#8](https://github.com/example-org/api/pull/8) | Publish webhook schema v2 | unassigned | — | fixes example-org/api#3 (open) | — | required, none yet |

## Security

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [example-org/api#1](https://github.com/example-org/api/issues/1) | P0: Rotate signing keys for the release pipeline | alice | P0 | — | 1/2 | supplied by example-org/web#6 |
| [example-org/web#6](https://github.com/example-org/web/pull/6) | Rotate signing keys | alice | — | fixes example-org/api#1 (open) | — | supplied by example-org/web#6 |
| [example-org/web#12](https://github.com/example-org/web/pull/12) | Fix open redirect after login | dave | P1 | fixes example-org/web#13 (closed_or_missing) | — | not required |

## Ready for Release

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [example-org/web#6](https://github.com/example-org/web/pull/6) | Rotate signing keys | alice | — | fixes example-org/api#1 (open) | — | supplied by example-org/web#6 |
| [example-org/web#11](https://github.com/example-org/web/pull/11) | build(deps): bump example-lib from 1.2.0 to 1.2.1 | unassigned | — | — | — | not required |

## Gaps

Active issues missing an owner, a priority or acceptance criteria.

| Item | Missing |
|---|---|
| example-org/api#3 | owner |
| example-org/api#10 | acceptance_criteria |
| example-user/tools#2 | owner, priority |
| example-user/tools#5 | owner, priority, acceptance_criteria |

## Groups

| Repository | Issues | Pull requests | Blocked |
|---|---|---|---|
| example-org/api | 4 | 2 | 1 |
| example-org/web | 1 | 4 | 2 |
| example-user/tools | 2 | 0 | 1 |

| Priority | Items |
|---|---|
| (none) | 7 |
| P0 | 2 |
| P1 | 4 |

| Area | Items |
|---|---|
| (none) | 6 |
| api | 1 |
| docs | 1 |
| payments | 1 |
| security | 3 |
| web | 1 |

| Epic | Items |
|---|---|
| (none) | 9 |
| epic:checkout | 2 |
| example-org/api#10 | 1 |
| example-org/api#2 | 1 |

| Status | Items |
|---|---|
| blocked | 4 |
| draft | 1 |
| in_progress | 1 |
| in_review | 1 |
| ready_for_release | 2 |
| todo | 2 |
| waiting_for_evidence | 2 |

## Dependencies

Target state: `open` = in this backlog, `closed_or_missing` = repository in scope but not open there, `out_of_scope` = unknown.

- example-org/api#2 → depends on → example-org/api#1 (open)
- example-org/api#2 → depends on → example-org/web#5 (closed_or_missing, cross-repo)
- example-org/api#3 → part of → example-org/api#10 (open)
- example-org/api#3 → blocked by → example-org/web#5 (closed_or_missing, cross-repo)
- example-org/api#7 → part of → example-org/api#2 (open)
- example-org/api#8 → fixes → example-org/api#3 (open)
- example-org/web#6 → fixes → example-org/api#1 (open, cross-repo)
- example-org/web#9 → blocked by → example-org/web#4 (open)
- example-org/web#9 → refs → example-org/web#4 (open)
- example-org/web#12 → fixes → example-org/web#13 (closed_or_missing)
- example-user/tools#2 → depends on → example-org/api#2 (open, cross-repo)
- example-user/tools#2 → blocked by → other-org/infra#7 (out_of_scope, cross-repo)

```mermaid
graph LR
  n1["example-org/api #35;2"] -->|depends on| n2["example-org/api #35;1"]
  n1["example-org/api #35;2"] -->|depends on| n3["example-org/web #35;5"]
  n4["example-org/api #35;3"] -->|part of| n5["example-org/api #35;10"]
  n4["example-org/api #35;3"] -->|blocked by| n3["example-org/web #35;5"]
  n6["example-org/api #35;7"] -->|part of| n1["example-org/api #35;2"]
  n7["example-org/api #35;8"] -->|fixes| n4["example-org/api #35;3"]
  n8["example-org/web #35;6"] -->|fixes| n2["example-org/api #35;1"]
  n9["example-org/web #35;9"] -->|blocked by| n10["example-org/web #35;4"]
  n9["example-org/web #35;9"] -.->|refs| n10["example-org/web #35;4"]
  n11["example-org/web #35;12"] -->|fixes| n12["example-org/web #35;13"]
  n13["example-user/tools #35;2"] -->|depends on| n1["example-org/api #35;2"]
  n13["example-user/tools #35;2"] -->|blocked by| n14["other-org/infra #35;7"]
  classDef blocked fill:#fde2e2,stroke:#c0392b
  class n1,n10,n9,n13 blocked
```
