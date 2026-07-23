# 0011 — Branch protection on the default branch

Status: locked (issue #2)

## Context

The work lifecycle (AGENTS.md) forbids direct commits to `main` and merging before CI, but
nothing enforced that server-side. Enforcement has to live in GitHub, not just in convention.

## Decision

Protect `main` with a rule codified as an idempotent script
([`scripts/apply-branch-protection.sh`](../../scripts/apply-branch-protection.sh)):

- A pull request is required before merging; **0 required approvals**. The project is
  individual-first, so the merge gate is CI plus the independent code-reviewer pass, not human
  sign-off. A required human approval would deadlock a solo maintainer.
- The `ci` and `cla` checks must pass — `cla` is the CLA workflow's job check (issue #1; the
  contributor-assistant action surfaces as the job named `cla`, not as a `license/cla` commit
  status), which only blocks a non-signer's PR if it is a *required* check. It runs only once
  CLA is enabled, so the script is run after CLA setup (public-flip checklist).
- No bypass for anyone: the ruleset is `enforcement: active` with an empty `bypass_actors` list
  (the rulesets-API equivalent of classic protection's `enforce_admins`), so direct pushes to
  `main` are rejected for everyone, honouring the lifecycle's "never commit directly to main"
  literally. Admins still merge PRs that meet the requirements; they just cannot bypass them —
  though any repo admin can inherently edit or delete the ruleset itself (a GitHub limitation,
  mitigated only by the script being the reviewable source of truth).
- `required_linear_history: true` — consistent with squash-only merges; no force pushes, no
  branch deletion.

The rule is stored as a script rather than applied by hand so it is reviewable, reproducible,
and self-documenting; GitHub has no native "protection-as-code in the repo" sync, so applying it
is a manual `bash scripts/apply-branch-protection.sh` after review.

## Plan constraint (activation is gated on repo visibility)

Both classic branch protection and repository rulesets require GitHub Pro (or a public repo) on
the free plan — a private free-plan repo returns HTTP 403 ("Upgrade to GitHub Pro or make this
repository public"). Vantage CR is private until the CLA is wired ([0002](0002-dual-licensing.md)),
so the ruleset **cannot be activated yet**. The script and this ADR codify the intended rule so
it applies the moment the constraint lifts; running `scripts/apply-branch-protection.sh` is a
step in the public-flip checklist (issue #1). This issue (#2) is therefore blocked on #1 and its
acceptance ("direct push rejected", "PR without green CI cannot merge") is verified only once the
repo is public and the script has run. Paying for Pro to protect the repo while still private is
the alternative, deferred as not worth it for an individual-first project that goes public anyway.

## Consequences

Required approvals stay at 0 until the project has more than one maintainer — revisit alongside
the trusted-reviewers open question (concept §9) and CODEOWNERS. Because `ci` and `cla` are
required checks matched by job name, renaming either job means updating both the workflow and
the script's `REQUIRED_CHECKS` — a rename without that update silently breaks the merge gate.
Required contexts are matched by name only, not pinned to an `integration_id`: pinning the
wrong integration would make a required check permanently unsatisfiable — name-only matching is
the deliberate trade-off for a repo with no third-party status-writing integrations installed.
