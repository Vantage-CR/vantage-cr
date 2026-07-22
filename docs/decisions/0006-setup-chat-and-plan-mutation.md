# 0006 — Setup chat closes permanently; one agent-mediated plan-mutation route

Status: locked (concept §4, §5); mid-review strategy-switch routing provisional

## Context

The plan/map is the completeness anchor. If a human could unilaterally shrink it, the
completeness proof would be fakeable.

## Decision

- Review setup is a separate, non-skippable Plan Mode chat with no side effects; its "done"
  click is a recap-and-confirm commit point, and the setup chat then **closes permanently**.
- After setup there is exactly one route for plan changes: agent-mediated requests via the
  popup chat. Only the agent can modify or remove plan items.
- The full plan covering 100% of the diff is built first; the agent then proactively tags
  items with actionable omit-recommendations (e.g. auto-generated files) which the human may
  action. Exclusions are earned, human-actioned, and logged.
- Every agent-initiated restructuring is itself an audited event, and the mutation gate in
  `packages/core` rejects any proposal that would orphan a changed line (see 0007).

Provisional: mid-review strategy changes (e.g. per-function → per-chunk) route through the
popup chat like any other plan request.

## Consequences

Whatever setup decides must be distilled into the plan's rationale before the step closes.
Divergence from Claude Code's re-enterable Plan Mode is deliberate.
