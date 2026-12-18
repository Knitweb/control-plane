# Nexus Control Plane: the five views

Issue #9 asks for five views — `Now`, `Blocked`, `Waiting for Evidence`, `Security`, `Ready for
Release` — in a "Nexus Control Plane" GitHub Projects (v2) board. This page is the fallback that
issue #9 itself allows: the view definitions and the data model written down as a static,
reproducible report, plus how to turn that into real Projects v2 saved views once access allows
it.

## Status: the board exists, saved views cannot be created with the access this ran with

- A project named **Nexus Control Plane** already exists: `https://github.com/orgs/Knitweb/projects/8`
  (node id `PVT_kwDOEY9x6s4BeLLA`). It has the default GitHub-created fields (`Status`, `Labels`,
  `Repository`, …) and 8 items, but no custom saved views yet.
- Creating a saved view (`createProjectV2View`), filtering one (`updateProjectV2View`, which does
  take a `filter: String`), and adding items to the board (`addProjectV2ItemById`) are all real
  GraphQL mutations — they exist in the schema. Each one requires the OAuth `project` scope.
- The token this ran with carries `admin:public_key, gist, read:org, read:project, repo, workflow`
  — `read:project`, not `project`. Calling any of the three mutations above fails with:

  ```
  INSUFFICIENT_SCOPES: the field requires one of the following scopes: ['project'],
  but your token has only been granted: [...,'read:project',...]
  ```

  (Verified directly against the GitHub GraphQL API, not inferred from `gh`'s own error
  messages.) This is a narrower, more specific finding than PR #29's "GitHub has no API to create
  project views" — the mutations exist; they are scope-gated, and this run does not have that
  scope. Getting it requires the repository/org owner to run `gh auth refresh -s project` (or
  mint a token with that scope) — nothing in this PR asks for or assumes that happened.
- Nothing about project membership or saved views changed as a result of this PR. The two test
  calls above (`createProjectV2View` with a throwaway name, `addProjectV2ItemById` for one real
  item) both failed before any write occurred; GitHub rejects the mutation before it touches
  project state.

### How to finish this once `project` scope is available

```graphql
mutation {
  createProjectV2View(input: {
    projectId: "PVT_kwDOEY9x6s4BeLLA"
    name: "Now"
    layout: TABLE_LAYOUT
  }) { projectV2View { id } }
}
```

then, for each view, set its filter with the query string from the table below:

```graphql
mutation {
  updateProjectV2View(input: {
    viewId: "<id from createProjectV2View>"
    filter: "is:open label:\"priority:P0\" -label:\"status:blocked\""
  }) { projectV2View { id } }
}
```

Repeat for `Blocked`, `Waiting for Evidence`, `Security`, `Ready for Release` with the filter
strings below. Add items with `addProjectV2ItemById(input: {projectId, contentId})` — the content
id is an issue or PR node id (`gh api graphql` or `gh issue view --json id`). `ledgerfield/ledgerfield`
is outside the `Knitweb` org, so its issues need adding individually; repositories inside `Knitweb`
can instead be linked to the project (`linkProjectV2ToRepository`) so new issues join automatically.

## The five views

The filter rules below are the same ones already implemented, tested and running in
`src/backlog.ts` (added in PR #29; see `src/test/backlog.test.ts`, 52 tests). This page restates
them as GitHub Issues search syntax — close enough to use as a Projects v2 view filter — so the
views stay reproducible from plain text even if the generated snapshot or the project board were
both lost. The label names (`status:blocked`, `evidence:required`, `kind:security`, `priority:P0`,
`area:security`) are this repository's own vocabulary; `Knitweb/pulse` and `Knitweb/bt` use a
related but not identical vocabulary (`P0`/`P1`/`P2`, `type:security`,
`epic:security-formal-ops-ux-docs`), folded in below rather than replaced with a new one.

| View | Rule (as implemented in `src/backlog.ts`) | Issues-search filter |
|---|---|---|
| **Now** | Open, carries a P0 priority label, not blocked, not a draft PR. | `is:open (label:"priority:P0" OR label:"P0") -label:"status:blocked"` |
| **Blocked** | Has `status:blocked`, or an open `Depends on` / `Blocked by` reference (same-repo or cross-repo; only an *open* target blocks). | `is:open label:"status:blocked"` — plus the dependency-graph edges listed in `docs/backlog/backlog.md` under "Dependencies", which a label filter alone cannot express. |
| **Waiting for Evidence** | `evidence:required`, with a non-draft PR up (on the issue or linked to it) but no `Evidence` section yet in either. | `is:open label:"evidence:required"` — the "PR up, no Evidence section yet" half is evaluated by the generator, not expressible as a single Issues-search filter. |
| **Security** | A security label: `kind:security`, `area:security` (control-plane), `type:security` (pulse), or an `epic:*security*` label (bt). | `is:open (label:"kind:security" OR label:"area:security" OR label:"type:security" OR label:"epic:security-formal-ops-ux-docs")` |
| **Ready for Release** | An open, non-draft PR: checks green, no changes requested or pending review, no merge conflict, and evidence supplied if the linked issue required it. | Not expressible as an issue-label filter at all — it is a PR-state rule. Projects v2 can approximate it with `is:pr is:open draft:false`, but "checks green" and "evidence supplied" still need the generator or manual review. |

`Waiting for Evidence` and `Ready for Release` are the two views a label-only Projects v2 filter
cannot fully reproduce: they depend on PR check state and on whether an `Evidence` section exists
in the PR/issue body, neither of which the Projects v2 filter language can query. Treat the
Projects v2 version of those two as an approximation and `docs/backlog/backlog.md` (regenerated by
this PR's script) as the source of truth.

## Data model: what "every active item shows" means

Per item (`src/backlog.ts`'s `BacklogItem`), populated from the issue/PR itself — `"unknown"`
where GitHub has nothing to read, never fabricated:

| Field | Source | Shown as |
|---|---|---|
| Owner | assignees | GitHub login, or `unassigned` |
| Priority | a `priority:P*` / `P*` / `prio:*` label | the label value, or `—` |
| Dependencies | `Part of` / `Fixes` / `Depends on` / `Blocked by` / `Blocks` / `Refs` references in the body, same-repo or cross-repo, each resolved to `open` / `closed_or_missing` / `out_of_scope` | a list of `relation → target (state)` |
| Acceptance criteria | a parsed `## Acceptance criteria` checklist | `checked/total` |
| Evidence | `evidence:required` label plus any linked PR/issue's `## Evidence` section | `required, none yet` / `required, supplied by #N` / `not required` |

The live snapshot (`npm run backlog`, or this PR's `scripts/control_plane/build_nexus_views.py`)
also reports **Gaps**: active issues missing an owner, priority, or acceptance criteria. As of
this PR almost every open issue across these repositories has a gap — filling those in is backlog
triage, not something a PR can do on anyone's behalf, so this PR leaves that list for the owner
rather than inventing owners or priorities for issues that do not state them.

## Current snapshot

Regenerate with:

```sh
GH_TOKEN=$(gh auth token) python3 scripts/control_plane/build_nexus_views.py
```

(equivalent to `npm run build && node dist/backlog-github.js --repo <each repo> --out docs/backlog`,
which `scripts/control_plane/build_nexus_views.py` wraps rather than reimplements — the view rules,
dependency parser and GraphQL pagination already exist and are tested in `src/backlog.ts` /
`src/backlog-github.ts`, and duplicating that logic in Python would drift from it the first time
either one changes).

The repository list covers the ones issue #9 and its linked issues (#7, #8, #11, #12) name —
`Knitweb/pulse`, `Knitweb/bt`, `Knitweb/control-plane`, `ledgerfield/ledgerfield` — plus the rest of
the public `Knitweb` repositories already in scope since PR #29/#32. `ledgerfield/ledgerfield` is
newly added by this PR; the previous snapshot (PR #32) did not include it.

Output: `docs/backlog/backlog.json` (machine-readable) and `docs/backlog/backlog.md` (the five
view tables, a gaps list, group-by-repository/priority/area/epic counts, the dependency graph as
both an edge list and a Mermaid diagram).

## Molgang synchronization issues: one canonical successor

Issue #11 (`Knitweb/control-plane`, open, `status:blocked`, P0) is already the canonical,
currently-open successor for Molgang Roblox/Web source-of-truth synchronization. Its own body
lists the predecessor issues it supersedes:

- `febuz/molgang-roblox#7` — "Sync routine blocked: origin/master has diverged completely" (closed)
- `febuz/molgang-web#1` — "Sync routine blocked — molgang-roblox local checkout diverged from origin/master" (closed)
- `febuz/molgang-web#2` — "sync-routine blocked: molgang-roblox branches diverged, manual reconciliation required" (closed)

All three predecessors are already closed, so no closing action was needed or taken here. Those
two repositories have since been renamed/migrated (`febuz/molgang-roblox` → `molgang/world`,
`febuz/molgang-web` → `molgang/webapp`); a search of `molgang/world`, `molgang/webapp`,
`molgang/pages`, `molgang/physics` and `Knitweb/molgang` for open sync/divergence/reconciliation
issues found none that duplicate #11's topic. `Knitweb/molgang#58`
("refactor: reconcile the three MOLGANG engines onto one canonical via the /api contract") covered
related ground at the code level and is also already closed.

One open issue is adjacent but not a duplicate: `Knitweb/molgang#82`, "Backlog hygiene: sync
Molgang+Pulse issue items to project/sprint board," is about syncing *issue tracking*, not game
state, and sits in an already-archived repository. It is noted here for cross-reference only — no
label, comment, or close action was taken on it or on any of the closed predecessors, per this
PR's read-only scope for issue content outside `Knitweb/control-plane`.

## Legacy Numerai issues: already mapped, by a separate issue

`Knitweb/control-plane#12` ("Map legacy Numerai Signals backlog to current pipeline") is the issue
that does this work, and it already has data: `mappings/numerai_signal-legacy.json` (added in PR
#25) maps all 18 `febuz/numerai_signal` issues to a disposition (`superseded`, `stale`,
`duplicate`, `rejected`, `active`) against the current pipeline, `febuz/numerai-crypto-signals`.
Per PR #29, that mapping still needs sign-off before #12 can close. This PR does not duplicate
that mapping or sign it off — it only cross-references it here, and leaves #12 and the mapping
file untouched.
