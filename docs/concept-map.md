# Concept map — decision → status → phase

Traceability from [the concept](concept.md) to implementation. Status values: **locked**
(decided in the concept or an approved plan; changing it needs a new ADR), **provisional**
(chosen to unblock implementation, cheap to reverse; flagged in its ADR), **open** (tracked,
undecided, not blocking).

| Concept | Section | Status | ADR | Phase |
| --- | --- | --- | --- | --- |
| Human reviews; AI never issues verdicts | §1 | locked | [0001](decisions/0001-no-ai-verdicts-deterministic-core.md) | all |
| Safety-critical logic deterministic, never model judgment | §2 | locked | [0001](decisions/0001-no-ai-verdicts-deterministic-core.md) | 0–1 |
| Individuals-first; free full feature set for individuals/OSS | §2 | locked | [0002](decisions/0002-dual-licensing.md) | — |
| AGPL + separate commercial license (true dual licensing) | §2.1 | locked | [0002](decisions/0002-dual-licensing.md) | 0 |
| CLA before any external contribution | §2.1 | locked | [0002](decisions/0002-dual-licensing.md) | 0 |
| Per-seat commercial pricing | §2.1 | locked | [0002](decisions/0002-dual-licensing.md) | 8 |
| Dual deployment pipeline (CE/EE-style `ee/`) | §2.1 | locked | [0002](decisions/0002-dual-licensing.md) | 8 |
| BYO model provider; no proxy/logging | §2 | locked | [0003](decisions/0003-byo-model-provider.md) | 3 |
| Local-first; sync is a projection | §2.2 | locked | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | 0, 6 |
| Snapshot sync, configurable interval, rate-limit warnings | §2.2 | locked | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | 6 |
| Plain-file workspace = filesystem-sync provider (favored) | §2.2 | locked | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | 0, 6 |
| Sync provider priority (git → S3 → WebDAV → GH/GL API → OAuth drives) | §2.2 | locked | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | 6 |
| Proton Drive excluded until third-party SDK ships | §2.2 | locked | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | — |
| Paid convenience-sync tier (additive, no paywall) | §2.2 | locked | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | 7 |
| Cross-device merge = concatenation-by-sequence | §2.2 | provisional | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | 6 |
| Visible sync-state indicator | §2.2 | provisional | [0004](decisions/0004-local-first-plain-file-storage-sync.md) | 6 |
| Auth: GH/GL OAuth > passkey > magic link; no passwords | §2.2 | locked | [0005](decisions/0005-auth-priority.md) | 7 |
| Business tier: hosted-by-us vs BYO-cloud | §2.2 | open | — | 8 |
| Workspace-not-chatbot; plan/map is primary navigation | §3 | locked | [0009](decisions/0009-keyboard-first-chat-surfaces.md) | 2 |
| Setup chat: non-skippable, side-effect-free, closes permanently | §4 | locked | [0006](decisions/0006-setup-chat-and-plan-mutation.md) | 3 |
| Complete plan first; agent-tagged omit-recommendations | §5 | locked | [0006](decisions/0006-setup-chat-and-plan-mutation.md) | 1, 3 |
| Agent-gated plan mutation; human can't shrink scope | §5 | locked | [0006](decisions/0006-setup-chat-and-plan-mutation.md) | 1 |
| Mid-review strategy switches via popup chat | §13 | provisional | [0006](decisions/0006-setup-chat-and-plan-mutation.md) | 3 |
| Every changed line → plan item → terminal state | §5 | locked | [0007](decisions/0007-coverage-invariant-and-audit-layers.md) | 0–1 |
| Completeness rule-governed; ordering preferences loose | §7 | locked | [0007](decisions/0007-coverage-invariant-and-audit-layers.md) | 1, 3 |
| Named grouping/sequencing strategies sufficiency | §7 | open | — | 3 |
| Two audit layers (file ledger + CR timeline), kept separate | §8 | locked | [0007](decisions/0007-coverage-invariant-and-audit-layers.md) | 1, 4 |
| Timeline not timestamps; sequence-only export, opt-in timestamps | §8 | locked | [0007](decisions/0007-coverage-invariant-and-audit-layers.md) | 4 |
| Peek ≠ review; explicit "Review this" promotion | §6 | locked | [0008](decisions/0008-peek-usage-review-memory.md) | 2 |
| Definition vs call-site evaluated separately | §6 | locked | [0008](decisions/0008-peek-usage-review-memory.md) | 2, 5 |
| Cacheable content-hash blame/commit summaries | §6 | locked | [0008](decisions/0008-peek-usage-review-memory.md) | 3 |
| Review memory: content-hash identity, two axes, explicit carry-forward | §9 | locked | [0008](decisions/0008-peek-usage-review-memory.md) | 5 |
| Other reviewers' approvals advisory-only | §9 | locked | [0008](decisions/0008-peek-usage-review-memory.md) | 5 |
| Validity period: flat window vs repetition-extended | §9 | provisional (flat first) | [0008](decisions/0008-peek-usage-review-memory.md) | 5 |
| Trusted reviewers beyond self | §9 | open | — | — |
| Reviewer notes (deferred until staleness model) | §12 | locked (deferred) | [0008](decisions/0008-peek-usage-review-memory.md) | — |
| Keyboard/vim-first hard requirement; context-filtered which-key | §6 | locked | [0009](decisions/0009-keyboard-first-chat-surfaces.md) | 2 |
| Vim-default with mouse parity + first-launch toggle | §13 | provisional | [0009](decisions/0009-keyboard-first-chat-surfaces.md) | 2 |
| Three chat surfaces with distinct identities | §10 | locked | [0009](decisions/0009-keyboard-first-chat-surfaces.md) | 3 |
| Comments: batched at synthesis (GitHub pending-review model) | §11 | provisional | — | 4 |
| Host-agnostic TS core; Tauri + Hono hosted pipelines | plan | locked | [0010](decisions/0010-architecture-host-agnostic-core.md) | 0 |
| tree-sitter now, LSP later, one `CodeIntel` interface | plan | locked | [0010](decisions/0010-architecture-host-agnostic-core.md) | 1 |
| Issue-first work tracking (threadwick port) | plan | locked | — (see [AGENTS.md](../AGENTS.md)) | 0 |
| Branch protection on main (PR + CI required, no direct push) | infra | locked | [0011](decisions/0011-branch-protection.md) | 0 |
