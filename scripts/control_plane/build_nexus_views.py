#!/usr/bin/env python3
"""Regenerate the Nexus Control Plane backlog snapshot (issue #9).

This does not reimplement the view rules, the dependency parser or the
GitHub search pagination. Those already exist, are tested, and live in
``src/backlog.ts`` / ``src/backlog-github.ts`` (added in PR #29, 52 tests
in ``src/test/backlog.test.ts``). Re-writing that logic here in Python
would drift from the TypeScript rules the first time either one changes.

Instead this script:
  1. builds the TypeScript project (``npm run build``), and
  2. runs the existing generator (``node dist/backlog-github.js``) against
     the repository list the "Nexus Control Plane" project (#9) names,
  3. writes ``docs/backlog/backlog.json`` and ``docs/backlog/backlog.md``.

See ``docs/control_plane/NEXUS_VIEWS.md`` for what the five views mean,
the data model used to populate owner/priority/dependencies/acceptance
criteria/evidence, and the current status of the GitHub Projects (v2)
board itself.

Usage:
    GH_TOKEN=$(gh auth token) python3 scripts/control_plane/build_nexus_views.py

A read-only token is enough (same requirement as ``npm run backlog``).
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# The repositories named in Knitweb/control-plane#9 and its linked issues
# (#7, #8, #11, #12), plus the other repositories already covered by the
# committed snapshot. Keep this list in sync with the header this script
# writes to docs/backlog/backlog.md.
REPOS = [
    "Knitweb/pulse",
    "Knitweb/monitor",
    "Knitweb/news",
    "Knitweb/vank",
    "Knitweb/docs",
    "Knitweb/bt",
    "Knitweb/knitweb.github.io",
    "Knitweb/gither",
    "Knitweb/gither.github.io",
    "Knitweb/node.knitweb.art",
    "Knitweb/chemfield",
    "Knitweb/knitfield",
    "Knitweb/weave-core",
    "Knitweb/weave-node",
    "Knitweb/weave-client-web",
    "Knitweb/weave-client-unity",
    "Knitweb/control-plane",
    "ledgerfield/ledgerfield",
]

OUT_DIR = "docs/backlog"


def main() -> int:
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if not token:
        print(
            "GITHUB_TOKEN or GH_TOKEN must be set (a read-only token is enough).\n"
            "Try: GH_TOKEN=$(gh auth token) python3 scripts/control_plane/build_nexus_views.py",
            file=sys.stderr,
        )
        return 2

    build = subprocess.run(["npm", "run", "build"], cwd=REPO_ROOT)
    if build.returncode != 0:
        return build.returncode

    args = ["node", "dist/backlog-github.js"]
    for repo in REPOS:
        args += ["--repo", repo]
    args += ["--out", OUT_DIR]

    run = subprocess.run(args, cwd=REPO_ROOT, env=os.environ)
    return run.returncode


if __name__ == "__main__":
    raise SystemExit(main())
