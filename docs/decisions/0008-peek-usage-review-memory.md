# 0008 — Peek ≠ review; definition vs usage; review-memory model

Status: locked (concept §6, §9); validity-period model provisional

## Context

Navigation shortcuts and prior-review reuse must accelerate the completeness model, never
create exceptions to it.

## Decision

- **Peeking is not reviewing**: a peeked piece is only "viewed"; entering review requires an
  explicit "Review this" action that promotes it into the tracked plan.
- **Definition and call sites are evaluated separately**: a bad usage doesn't invalidate the
  utility, and vice versa. The same call-graph data powers impact-of-change checking.
- Git blame/history summaries are cacheable by content hash (commits are immutable).
- Review memory: identity is content-hash-based, never line-based. Two axes: (1) changed code
  always gets full review, no bypass; (2) unchanged code gets a recency+repetition
  (spaced-repetition-style) advisory nudge — the item always stays in the plan, no numeric
  confidence scores. Carry-forward is an explicit, logged action ("carried forward, N days
  ago, content-verified unchanged"), never a silent skip. A carried credential covers exactly
  what it covered (the definition); new/changed call sites need their own coverage. Other
  trusted reviewers' approvals display as advisory context only (extends 0001 to human
  judgment); trusted reviewers = self-only for now.

Provisional: flat global validity window first; repetition-extended windows later. Reviewer
notes (shareable rationale annotations) are deferred until a staleness model exists.

## Consequences

Phase 2 (navigation) and Phase 5 (memory) scope. The file-audit ledger must distinguish
viewed from reviewed from day one.
