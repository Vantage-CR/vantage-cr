# 0007 — Coverage invariant and two separate audit layers

Status: locked (concept §5, §7, §8)

## Context

The tool's value proposition is a completeness proof that means something — closer to
test-coverage tooling than to a log.

## Decision

- Invariant: **every changed line maps to a plan item that reaches a terminal state**
  (reviewed+approved, reviewed+rejected, or explicitly-excluded-with-logged-reason). Pure,
  property-tested function in `packages/core`.
- Two audit layers, deliberately separate:
  1. **File audit** (invisible, granular): computed line-level ledger — untouched/seen/reviewed —
     scoped to changed lines only. Peeking unchanged code never counts for or against.
  2. **CR audit** (human-facing): ordered action sequence; history never overwritten (decision
     flips are versioned, both states visible).
- The CR audit proves completeness, not reviewer speed. It is a timeline, not time points:
  relative time may be shown live, but exports carry sequence and outcomes only; real
  timestamps are an opt-in export mode per engagement.
- Customization split: completeness is rule-governed deterministic code; ordering/grouping
  preference is a small set of named strategies plus a free-text layer that can shape how the
  map is walked, **never what's on it**.

## Consequences

The invariant function and mutation gate land first (Phase 0/1) and everything else builds on
them. Preference plumbing must be structurally unable to reach coverage.
