# Cross-repository backlog

Generated 2026-12-18T14:35:33.129Z from 99 open issues and 4 open pull requests in 8 repositories (repo `Knitweb/pulse`, repo `Knitweb/monitor`, repo `Knitweb/news`, repo `Knitweb/vank`, repo `Knitweb/docs`, repo `Knitweb/bt`, repo `Knitweb/knitweb.github.io`, repo `Knitweb/gither`, repo `Knitweb/gither.github.io`, repo `Knitweb/node.knitweb.art`, repo `Knitweb/chemfield`, repo `Knitweb/knitfield`, repo `Knitweb/weave-core`, repo `Knitweb/weave-node`, repo `Knitweb/weave-client-web`, repo `Knitweb/weave-client-unity`, repo `Knitweb/control-plane`).

| View | Items | Rule |
|---|---|---|
| [Now](#now) | 3 | open, `priority:P0`, not blocked, not a draft |
| [Blocked](#blocked) | 9 | `status:blocked` label, or a `depends on` / `blocked by` reference to an item that is still open |
| [Waiting for Evidence](#waiting-for-evidence) | 0 | evidence required (`evidence:required` on the item or on an issue a pull request links to), work up for review (a non-draft pull request, or an issue with one linked) and no `Evidence` section in any of them; not blocked |
| [Security](#security) | 3 | label `area:security`, `kind:security` or `security` |
| [Ready for Release](#ready-for-release) | 3 | open pull request, not a draft, not blocked, checks green, no changes requested or review pending, no merge conflict, evidence supplied when required |

## Now

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [Knitweb/control-plane#7](https://github.com/Knitweb/control-plane/issues/7) | P0: Add adapter contracts for agent, Molgang, Numerai, and knowledge systems | unassigned | P0 | — | 0/4 | required, none yet |
| [Knitweb/control-plane#12](https://github.com/Knitweb/control-plane/issues/12) | P0: Map legacy Numerai Signals backlog to current pipeline | unassigned | P0 | — | 0/3 | required, none yet |
| [Knitweb/control-plane#14](https://github.com/Knitweb/control-plane/issues/14) | P0: Harden Paperclip deployment and Compose defaults | unassigned | P0 | — | 0/5 | required, none yet |

## Blocked

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [Knitweb/control-plane#8](https://github.com/Knitweb/control-plane/issues/8) | P0: Repository-wide security hardening | unassigned | P0 | — | 0/5 | required, none yet |
| [Knitweb/control-plane#11](https://github.com/Knitweb/control-plane/issues/11) | P0: Resolve Molgang Roblox/Web source-of-truth divergence | unassigned | P0 | — | 0/4 | required, none yet |
| [Knitweb/pulse#115](https://github.com/Knitweb/pulse/issues/115) | [IL-105] Register distill as a PoUW job class with split verification | unassigned | — | part of Knitweb/pulse#109 (open); blocked by Knitweb/pulse#110 (closed_or_missing); blocked by Knitweb/pulse#111 (open); blocked by Knitweb/pulse#112 (closed_or_missing) | 0/4 | not required |
| [Knitweb/pulse#123](https://github.com/Knitweb/pulse/issues/123) | [IL-113] Enforce the mining → settlement crossing contract | unassigned | — | part of Knitweb/pulse#109 (open); blocked by Knitweb/pulse#122 (open) | 0/3 | not required |
| [Knitweb/pulse#124](https://github.com/Knitweb/pulse/issues/124) | [IL-114] Off-wire mining producers: wrap the ML stack as spiders | unassigned | — | part of Knitweb/pulse#109 (open); blocked by Knitweb/pulse#123 (open) | 0/4 | not required |
| [Knitweb/pulse#125](https://github.com/Knitweb/pulse/issues/125) | [IL-115] One boundary: settlement = partial-replication = PII | unassigned | — | part of Knitweb/pulse#109 (open); blocked by Knitweb/pulse#122 (open); blocked by Knitweb/pulse#123 (open) | 0/3 | not required |
| [Knitweb/pulse#127](https://github.com/Knitweb/pulse/issues/127) | [IL-117] STM/LTM tiering with signed-intent promotion | unassigned | — | part of Knitweb/pulse#109 (open); blocked by Knitweb/pulse#111 (open) | 0/3 | not required |
| [Knitweb/pulse#130](https://github.com/Knitweb/pulse/issues/130) | [IL-120] Durable anchor binding, ephemeral recognition events | unassigned | — | part of Knitweb/pulse#109 (open); blocked by Knitweb/pulse#125 (open); blocked by Knitweb/pulse#128 (closed_or_missing) | 0/3 | not required |
| [Knitweb/pulse#449](https://github.com/Knitweb/pulse/pull/449) | The beacon in the running fabric, with a reveal threshold (#440) | unassigned | — | part of Knitweb/pulse#400 (open); depends on Knitweb/pulse#438 (open); fixes Knitweb/pulse#440 (open) | — | not required |

Blocked by:

- Knitweb/control-plane#8: label:status:blocked
- Knitweb/control-plane#11: label:status:blocked
- Knitweb/pulse#115: Knitweb/pulse#111
- Knitweb/pulse#123: Knitweb/pulse#122
- Knitweb/pulse#124: Knitweb/pulse#123
- Knitweb/pulse#125: Knitweb/pulse#122, Knitweb/pulse#123
- Knitweb/pulse#127: Knitweb/pulse#111
- Knitweb/pulse#130: Knitweb/pulse#125
- Knitweb/pulse#449: Knitweb/pulse#438

## Waiting for Evidence

_None._

## Security

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [Knitweb/control-plane#8](https://github.com/Knitweb/control-plane/issues/8) | P0: Repository-wide security hardening | unassigned | P0 | — | 0/5 | required, none yet |
| [Knitweb/control-plane#14](https://github.com/Knitweb/control-plane/issues/14) | P0: Harden Paperclip deployment and Compose defaults | unassigned | P0 | — | 0/5 | required, none yet |
| [Knitweb/gither#17](https://github.com/Knitweb/gither/issues/17) | Ontwerp beveiligingsmodel: signed refs en verifieerbaarheid | unassigned | — | — | missing | not required |

## Ready for Release

| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |
|---|---|---|---|---|---|---|
| [Knitweb/pulse#438](https://github.com/Knitweb/pulse/pull/438) | Grinding-resistant assignment seed: a commit-reveal beacon (#431) | unassigned | — | fixes Knitweb/pulse#431 (open) | — | not required |
| [Knitweb/pulse#446](https://github.com/Knitweb/pulse/pull/446) | Identity proofs: verify once per peer session, not per request (#443) | unassigned | — | part of Knitweb/pulse#400 (open); fixes Knitweb/pulse#443 (open) | — | not required |
| [Knitweb/pulse#450](https://github.com/Knitweb/pulse/pull/450) | Catch-up from peers: finalised checkpoints after a restart, credits a witness missed (#447) | unassigned | — | part of Knitweb/pulse#400 (open); part of Knitweb/pulse#410 (open); fixes Knitweb/pulse#447 (open) | — | not required |

## Gaps

Active issues missing an owner, a priority or acceptance criteria.

| Item | Missing |
|---|---|
| Knitweb/bt#1 | owner, priority, acceptance_criteria |
| Knitweb/bt#74 | owner, priority, acceptance_criteria |
| Knitweb/bt#116 | owner, priority, acceptance_criteria |
| Knitweb/control-plane#7 | owner |
| Knitweb/control-plane#8 | owner |
| Knitweb/control-plane#9 | owner |
| Knitweb/control-plane#11 | owner |
| Knitweb/control-plane#12 | owner |
| Knitweb/control-plane#14 | owner |
| Knitweb/docs#1 | owner, priority, acceptance_criteria |
| Knitweb/gither#1 | owner, priority, acceptance_criteria |
| Knitweb/gither#3 | owner, priority, acceptance_criteria |
| Knitweb/gither#4 | owner, priority, acceptance_criteria |
| Knitweb/gither#5 | owner, priority, acceptance_criteria |
| Knitweb/gither#6 | owner, priority, acceptance_criteria |
| Knitweb/gither#7 | owner, priority, acceptance_criteria |
| Knitweb/gither#9 | owner, priority, acceptance_criteria |
| Knitweb/gither#10 | owner, priority, acceptance_criteria |
| Knitweb/gither#11 | owner, priority, acceptance_criteria |
| Knitweb/gither#12 | owner, priority, acceptance_criteria |
| Knitweb/gither#13 | owner, priority, acceptance_criteria |
| Knitweb/gither#14 | owner, priority, acceptance_criteria |
| Knitweb/gither#15 | owner, priority, acceptance_criteria |
| Knitweb/gither#16 | owner, priority, acceptance_criteria |
| Knitweb/gither#17 | owner, priority, acceptance_criteria |
| Knitweb/gither#18 | owner, priority, acceptance_criteria |
| Knitweb/gither#21 | owner, priority, acceptance_criteria |
| Knitweb/gither#23 | owner, priority, acceptance_criteria |
| Knitweb/gither#24 | owner, priority, acceptance_criteria |
| Knitweb/gither#25 | owner, priority, acceptance_criteria |
| Knitweb/gither#26 | owner, priority, acceptance_criteria |
| Knitweb/gither#27 | owner, priority, acceptance_criteria |
| Knitweb/gither#28 | owner, priority, acceptance_criteria |
| Knitweb/gither#29 | owner, priority, acceptance_criteria |
| Knitweb/gither#30 | owner, priority, acceptance_criteria |
| Knitweb/gither#31 | owner, priority, acceptance_criteria |
| Knitweb/gither#32 | owner, priority, acceptance_criteria |
| Knitweb/gither#33 | owner, priority, acceptance_criteria |
| Knitweb/gither#34 | owner, priority, acceptance_criteria |
| Knitweb/gither#35 | owner, priority, acceptance_criteria |
| Knitweb/gither#36 | owner, priority, acceptance_criteria |
| Knitweb/gither#37 | owner, priority, acceptance_criteria |
| Knitweb/gither#38 | owner, priority, acceptance_criteria |
| Knitweb/gither#39 | owner, priority, acceptance_criteria |
| Knitweb/gither#40 | owner, priority, acceptance_criteria |
| Knitweb/gither#41 | owner, priority, acceptance_criteria |
| Knitweb/gither#42 | owner, priority, acceptance_criteria |
| Knitweb/gither#43 | owner, priority, acceptance_criteria |
| Knitweb/gither#44 | owner, priority, acceptance_criteria |
| Knitweb/gither#45 | owner, priority, acceptance_criteria |
| Knitweb/gither#46 | owner, priority, acceptance_criteria |
| Knitweb/gither#47 | owner, priority, acceptance_criteria |
| Knitweb/gither#48 | owner, priority, acceptance_criteria |
| Knitweb/gither#49 | owner, priority, acceptance_criteria |
| Knitweb/gither#50 | owner, priority, acceptance_criteria |
| Knitweb/gither#51 | owner, priority, acceptance_criteria |
| Knitweb/gither#52 | owner, priority, acceptance_criteria |
| Knitweb/gither#53 | owner, priority, acceptance_criteria |
| Knitweb/gither#57 | owner, priority, acceptance_criteria |
| Knitweb/gither#58 | owner, priority, acceptance_criteria |
| Knitweb/gither#61 | owner, priority, acceptance_criteria |
| Knitweb/gither#63 | owner, priority, acceptance_criteria |
| Knitweb/gither#64 | owner, priority, acceptance_criteria |
| Knitweb/gither#65 | owner, priority, acceptance_criteria |
| Knitweb/gither#66 | owner, priority, acceptance_criteria |
| Knitweb/gither#67 | owner, priority, acceptance_criteria |
| Knitweb/knitweb.github.io#1 | owner, priority, acceptance_criteria |
| Knitweb/monitor#1 | owner, priority |
| Knitweb/monitor#4 | owner, priority, acceptance_criteria |
| Knitweb/pulse#60 | owner, priority, acceptance_criteria |
| Knitweb/pulse#109 | owner, priority, acceptance_criteria |
| Knitweb/pulse#111 | owner, priority |
| Knitweb/pulse#115 | owner, priority |
| Knitweb/pulse#121 | owner, priority |
| Knitweb/pulse#122 | owner, priority |
| Knitweb/pulse#123 | owner, priority |
| Knitweb/pulse#124 | owner, priority |
| Knitweb/pulse#125 | owner, priority |
| Knitweb/pulse#126 | owner, priority |
| Knitweb/pulse#127 | owner, priority |
| Knitweb/pulse#130 | owner, priority |
| Knitweb/pulse#210 | owner, priority |
| Knitweb/pulse#212 | owner, priority |
| Knitweb/pulse#213 | owner, priority |
| Knitweb/pulse#270 | owner, priority |
| Knitweb/pulse#271 | owner, priority |
| Knitweb/pulse#272 | owner, priority |
| Knitweb/pulse#312 | owner, priority |
| Knitweb/pulse#400 | owner, priority |
| Knitweb/pulse#410 | owner, priority, acceptance_criteria |
| Knitweb/pulse#412 | owner, priority, acceptance_criteria |
| Knitweb/pulse#414 | owner, priority, acceptance_criteria |
| Knitweb/pulse#431 | owner, priority, acceptance_criteria |
| Knitweb/pulse#440 | owner, priority, acceptance_criteria |
| Knitweb/pulse#443 | owner, priority, acceptance_criteria |
| Knitweb/pulse#447 | owner, priority, acceptance_criteria |
| Knitweb/pulse#448 | owner, priority, acceptance_criteria |
| Knitweb/pulse#451 | owner, priority, acceptance_criteria |
| Knitweb/vank#1 | owner, priority, acceptance_criteria |

## Groups

| Repository | Issues | Pull requests | Blocked |
|---|---|---|---|
| Knitweb/bt | 3 | 0 | 0 |
| Knitweb/control-plane | 6 | 0 | 2 |
| Knitweb/docs | 1 | 0 | 0 |
| Knitweb/gither | 56 | 0 | 0 |
| Knitweb/knitweb.github.io | 1 | 0 | 0 |
| Knitweb/monitor | 2 | 0 | 0 |
| Knitweb/pulse | 29 | 4 | 7 |
| Knitweb/vank | 1 | 0 | 0 |

| Priority | Items |
|---|---|
| (none) | 97 |
| P0 | 5 |
| P1 | 1 |

| Area | Items |
|---|---|
| (none) | 97 |
| contracts | 1 |
| github | 1 |
| integrations | 2 |
| security | 2 |

| Epic | Items |
|---|---|
| (none) | 47 |
| epic:backends | 2 |
| epic:code-graph | 7 |
| epic:edge | 1 |
| epic:fabric | 2 |
| epic:federation | 2 |
| epic:gither | 6 |
| epic:governance | 2 |
| epic:identity | 4 |
| epic:interpret | 1 |
| epic:knowledge | 4 |
| epic:ops | 3 |
| epic:p2p-transport-and-mesh | 1 |
| epic:pouw | 1 |
| epic:reputation | 1 |
| epic:security-formal-ops-ux-docs | 1 |
| epic:settlement | 3 |
| epic:settlement-mining | 4 |
| Knitweb/pulse#109 | 10 |
| Knitweb/pulse#400 | 10 |
| Knitweb/pulse#410 | 2 |
| Knitweb/pulse#412 | 1 |

| Status | Items |
|---|---|
| blocked | 9 |
| in_progress | 6 |
| ready_for_release | 3 |
| todo | 85 |

## Dependencies

Target state: `open` = in this backlog, `closed_or_missing` = repository in scope but not open there, `out_of_scope` = unknown.

- Knitweb/pulse#111 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#111 → blocked by → Knitweb/pulse#110 (closed_or_missing)
- Knitweb/pulse#115 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#115 → blocked by → Knitweb/pulse#110 (closed_or_missing)
- Knitweb/pulse#115 → blocked by → Knitweb/pulse#111 (open)
- Knitweb/pulse#115 → blocked by → Knitweb/pulse#112 (closed_or_missing)
- Knitweb/pulse#121 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#121 → blocked by → Knitweb/pulse#117 (closed_or_missing)
- Knitweb/pulse#121 → blocked by → Knitweb/pulse#120 (closed_or_missing)
- Knitweb/pulse#122 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#123 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#123 → blocked by → Knitweb/pulse#122 (open)
- Knitweb/pulse#124 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#124 → blocked by → Knitweb/pulse#123 (open)
- Knitweb/pulse#125 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#125 → blocked by → Knitweb/pulse#122 (open)
- Knitweb/pulse#125 → blocked by → Knitweb/pulse#123 (open)
- Knitweb/pulse#126 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#126 → blocked by → Knitweb/pulse#110 (closed_or_missing)
- Knitweb/pulse#127 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#127 → blocked by → Knitweb/pulse#111 (open)
- Knitweb/pulse#130 → part of → Knitweb/pulse#109 (open)
- Knitweb/pulse#130 → blocked by → Knitweb/pulse#125 (open)
- Knitweb/pulse#130 → blocked by → Knitweb/pulse#128 (closed_or_missing)
- Knitweb/pulse#410 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#412 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#414 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#414 → depends on → Knitweb/pulse#403 (closed_or_missing)
- Knitweb/pulse#431 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#438 → fixes → Knitweb/pulse#431 (open)
- Knitweb/pulse#440 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#443 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#446 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#446 → fixes → Knitweb/pulse#443 (open)
- Knitweb/pulse#447 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#447 → part of → Knitweb/pulse#410 (open)
- Knitweb/pulse#448 → part of → Knitweb/pulse#412 (open)
- Knitweb/pulse#449 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#449 → depends on → Knitweb/pulse#438 (open)
- Knitweb/pulse#449 → fixes → Knitweb/pulse#440 (open)
- Knitweb/pulse#450 → part of → Knitweb/pulse#400 (open)
- Knitweb/pulse#450 → part of → Knitweb/pulse#410 (open)
- Knitweb/pulse#450 → fixes → Knitweb/pulse#447 (open)

```mermaid
graph LR
  n1["Knitweb/pulse #35;111"] -->|part of| n2["Knitweb/pulse #35;109"]
  n1["Knitweb/pulse #35;111"] -->|blocked by| n3["Knitweb/pulse #35;110"]
  n4["Knitweb/pulse #35;115"] -->|part of| n2["Knitweb/pulse #35;109"]
  n4["Knitweb/pulse #35;115"] -->|blocked by| n3["Knitweb/pulse #35;110"]
  n4["Knitweb/pulse #35;115"] -->|blocked by| n1["Knitweb/pulse #35;111"]
  n4["Knitweb/pulse #35;115"] -->|blocked by| n5["Knitweb/pulse #35;112"]
  n6["Knitweb/pulse #35;121"] -->|part of| n2["Knitweb/pulse #35;109"]
  n6["Knitweb/pulse #35;121"] -->|blocked by| n7["Knitweb/pulse #35;117"]
  n6["Knitweb/pulse #35;121"] -->|blocked by| n8["Knitweb/pulse #35;120"]
  n9["Knitweb/pulse #35;122"] -->|part of| n2["Knitweb/pulse #35;109"]
  n10["Knitweb/pulse #35;123"] -->|part of| n2["Knitweb/pulse #35;109"]
  n10["Knitweb/pulse #35;123"] -->|blocked by| n9["Knitweb/pulse #35;122"]
  n11["Knitweb/pulse #35;124"] -->|part of| n2["Knitweb/pulse #35;109"]
  n11["Knitweb/pulse #35;124"] -->|blocked by| n10["Knitweb/pulse #35;123"]
  n12["Knitweb/pulse #35;125"] -->|part of| n2["Knitweb/pulse #35;109"]
  n12["Knitweb/pulse #35;125"] -->|blocked by| n9["Knitweb/pulse #35;122"]
  n12["Knitweb/pulse #35;125"] -->|blocked by| n10["Knitweb/pulse #35;123"]
  n13["Knitweb/pulse #35;126"] -->|part of| n2["Knitweb/pulse #35;109"]
  n13["Knitweb/pulse #35;126"] -->|blocked by| n3["Knitweb/pulse #35;110"]
  n14["Knitweb/pulse #35;127"] -->|part of| n2["Knitweb/pulse #35;109"]
  n14["Knitweb/pulse #35;127"] -->|blocked by| n1["Knitweb/pulse #35;111"]
  n15["Knitweb/pulse #35;130"] -->|part of| n2["Knitweb/pulse #35;109"]
  n15["Knitweb/pulse #35;130"] -->|blocked by| n12["Knitweb/pulse #35;125"]
  n15["Knitweb/pulse #35;130"] -->|blocked by| n16["Knitweb/pulse #35;128"]
  n17["Knitweb/pulse #35;410"] -->|part of| n18["Knitweb/pulse #35;400"]
  n19["Knitweb/pulse #35;412"] -->|part of| n18["Knitweb/pulse #35;400"]
  n20["Knitweb/pulse #35;414"] -->|part of| n18["Knitweb/pulse #35;400"]
  n20["Knitweb/pulse #35;414"] -->|depends on| n21["Knitweb/pulse #35;403"]
  n22["Knitweb/pulse #35;431"] -->|part of| n18["Knitweb/pulse #35;400"]
  n23["Knitweb/pulse #35;438"] -->|fixes| n22["Knitweb/pulse #35;431"]
  n24["Knitweb/pulse #35;440"] -->|part of| n18["Knitweb/pulse #35;400"]
  n25["Knitweb/pulse #35;443"] -->|part of| n18["Knitweb/pulse #35;400"]
  n26["Knitweb/pulse #35;446"] -->|part of| n18["Knitweb/pulse #35;400"]
  n26["Knitweb/pulse #35;446"] -->|fixes| n25["Knitweb/pulse #35;443"]
  n27["Knitweb/pulse #35;447"] -->|part of| n18["Knitweb/pulse #35;400"]
  n27["Knitweb/pulse #35;447"] -->|part of| n17["Knitweb/pulse #35;410"]
  n28["Knitweb/pulse #35;448"] -->|part of| n19["Knitweb/pulse #35;412"]
  n29["Knitweb/pulse #35;449"] -->|part of| n18["Knitweb/pulse #35;400"]
  n29["Knitweb/pulse #35;449"] -->|depends on| n23["Knitweb/pulse #35;438"]
  n29["Knitweb/pulse #35;449"] -->|fixes| n24["Knitweb/pulse #35;440"]
  n30["Knitweb/pulse #35;450"] -->|part of| n18["Knitweb/pulse #35;400"]
  n30["Knitweb/pulse #35;450"] -->|part of| n17["Knitweb/pulse #35;410"]
  n30["Knitweb/pulse #35;450"] -->|fixes| n27["Knitweb/pulse #35;447"]
  classDef blocked fill:#fde2e2,stroke:#c0392b
  class n4,n10,n11,n12,n14,n15,n29 blocked
```
