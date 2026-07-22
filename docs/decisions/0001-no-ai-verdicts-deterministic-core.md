# 0001 — No AI verdicts; the model proposes, deterministic code enforces

Status: locked (concept §1, §2)

## Context

Most AI review tools substitute model judgment for the reviewer's. The model here is BYO —
possibly weak, local, or inconsistent — so nothing safety-relevant can rest on it.

## Decision

The AI never issues a terminal judgment — not on code quality, completeness, or the
trustworthiness of past reviews (human or AI). Every terminal decision is an explicit human
action. All safety-critical logic (completeness checking, audit integrity, plan-mutation rules)
lives in deterministic application code in `packages/core`. Model output enters the system only
as Zod-validated structured proposals; proposal schemas carry no verdict fields, and the UI has
no surface to render one — the principle is enforced structurally, not by prompt.

## Consequences

Every feature design must route judgment to the human and mechanics to code. A weak model can
degrade convenience (worse summaries, worse ordering) but never correctness of the completeness
proof or audit record.
