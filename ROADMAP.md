# Roadmap — phases 0–8

Issues carry a `Phase N` milestone; each phase lists the [concept](docs/concept.md) sections it
implements. Core-first ordering: Phase 1 is fully exercisable via CLI/tests before any UI
exists; the UI develops against fixture workspaces. Traceability from concept decision to phase
lives in [docs/concept-map.md](docs/concept-map.md).

## Phase 0 — Foundation & governance *(concept §2.1)*

GitHub org + private repo + worktree container; issue-first work tracking (this system);
monorepo scaffold; CI (typecheck/test/biome + work gates); AGPL `LICENSE-AGPL` (+ root
`LICENSE` overview) + `ee/LICENSE` + CLA wired **before the repo goes public**;
`docs/concept-map.md` + seed ADRs; `packages/protocol`
with `HostAdapter`/`ReviewSessionApi` and the workspace file-format spec; `packages/core` trust
anchor started (coverage invariant + property tests).

## Phase 1 — Ingest, map & deterministic core *(§4.2, §5, §7, §8)*

Diff acquisition for all four sources (local repo, remote repo, GitHub PR, GitLab MR — all
normalized to a local checkout + commit range); tree-sitter chunking + dependency/impact graph;
plan builder guaranteeing 100% diff coverage; line-level file-audit ledger
(untouched/seen/reviewed, changed-lines-only scoping); plan-mutation gate; named
grouping/sequencing strategies (by-file / by-function / by-logical-chunk × types-first /
dependency-order / bottom-up) as deterministic orderings.
**Acceptance:** a CLI can ingest a real PR and emit a complete plan + coverage report; the
invariant is property-tested.

## Phase 2 — Workspace UI shell (Tauri) *(§3, §6)*

Tauri app + TauriHost; panel layout; plan sidebar/minimap colored by coverage; CodeMirror
diff/chunk viewer; keymap engine + context-filtered which-key; peek stack (`gd`,
`Ctrl-o`/`Ctrl-i`) with viewed-vs-reviewed distinction and explicit "Review this" promotion;
find-usages with definition-vs-call-site separation; git blame/history panel (summaries stubbed
until Phase 3).

## Phase 3 — Agent integration *(§2, §4.1, §5, §10)*

Provider/model config with keychain-stored keys (BYO, direct client→provider calls); setup chat
(Plan Mode: side-effect-free, non-skippable, recap-and-confirm commit point, closes permanently —
one plan-mutation route thereafter); proposal pipeline (clustering, ordering,
omit-recommendations, chunk summaries + advisories); per-chunk chat with resolved-Q&A fold-back
into summaries; popup side chat with context-need judgment; free-text ordering preferences
(structurally unable to touch coverage); cacheable blame summaries.

## Phase 4 — Review lifecycle, audits & synthesis *(§4.4, §8, §11)*

Terminal actions (`ra`/`rj`/`ro`); CR-audit timeline (append-only, versioned decision flips);
completeness view powered by the Phase 1 ledger; synthesis: draft comments from reviewer notes →
markdown export or batched GitHub/GitLab review posting. Sequence-only export, timestamps opt-in.

## Phase 5 — Review memory *(§9)*

Content-hash identity; changed ⇒ always-full-review gate; carry-forward as explicit logged
action; validity window (flat global first); advisory-only recency nudge; definition-vs-usage
credential scoping; trusted-reviewers advisory display (self-only).

## Phase 6 — Sync & cloud (free tier) *(§2.2)*

Snapshot engine with configurable interval; `SyncTarget` implementations in concept priority
order: fs-sync → git-push → S3-compatible → WebDAV → GitHub/GitLab repo API (with rate-limit ×
interval warning); "synced N min ago" indicator; concatenation-by-sequence merge for the
append-only logs.

## Phase 7 — Hosted pipeline *(§2.2)*

`apps/server` (Hono) running the same core; auth: GitHub/GitLab OAuth primary (token doubles as
storage-repo grant), passkey secondary, magic link tertiary, no passwords; server-side real-time
storage; `apps/relay` for consumer-drive OAuth; paid convenience-sync tier plumbing.

## Phase 8 — Business build *(§2.1)*

`ee/` modules: SSO, seat tracking/billing; separate build+release pipeline producing the
commercial artifact from the same core.
