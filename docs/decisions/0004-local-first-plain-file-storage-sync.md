# 0004 — Local-first plain-file workspace; snapshot sync; provider priority

Status: locked (concept §2.2); merge strategy provisional

## Context

Local state must be the source of truth; sync is a projection, never a dependency. Data volume
(diffs, audit logs, summaries) is small — not media scale.

## Decision

A review workspace is a directory of plain files (`plan.json`, append-only sequence-numbered
`audit/cr-events.jsonl`, derivable `coverage.json`, `chats/*.jsonl`, content-hash-keyed
`summaries/`, `memory/credentials.jsonl`, `settings.json`). This format **is** the favored sync
provider: filesystem-sync via whatever client the user already runs. Further `SyncTarget`
implementations in priority order: generic git push → S3-compatible → WebDAV → GitHub/GitLab
repo API (rate-limit warning when paired with aggressive intervals) → OAuth consumer drives
(the only one needing a relay backend). Proton Drive excluded until their third-party SDK
ships. Sync is snapshot-based on a user-configurable interval; self-hosted deployments default
to real-time server-side storage. A paid convenience-sync tier (Obsidian Sync model) is
additive, never a feature paywall.

Provisional: cross-device conflicts merge by concatenation-by-sequence of append-only logs; a
visible "synced N min ago" indicator is shown.

## Consequences

The tool works fully offline regardless of sync state. Storage lands in Phase 0 as file-format
schemas in `packages/protocol`; sync engine in Phase 6.
