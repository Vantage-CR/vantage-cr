# 0010 — Host-agnostic TS core; Tauri + hosted pipelines; tree-sitter now, LSP later

Status: locked (planning session 2026-07-22, building on concept §2.1/§2.2/§3)

## Context

Two deployment shapes (Tauri desktop; Hono server for hosted/self-hosted) must share one
implementation of everything that matters, or they will drift.

## Decision

- The domain core is pure, host-agnostic TypeScript reaching the outside world only through
  injected interfaces: `HostAdapter` (fs, git execution, secrets, process/env) and
  `ReviewSessionApi` (typed UI ↔ core boundary). Desktop: core runs in the webview,
  `HostAdapter` over Tauri IPC, heavy work (tree-sitter indexing) in a Web Worker. Hosted: the
  same core in a Hono server, same UI over Hono RPC. The Rust shell stays thin — no product
  logic.
- Git operations shell out to system `git` via `HostAdapter`; all four diff sources normalize
  to a local checkout + commit range.
- Code intel sits behind one `CodeIntel` interface (`resolveDefinition`, `findUsages`,
  `symbolsInRange`, `callGraph`, `chunkBoundaries`): tree-sitter WASM first (approximate,
  zero-setup), LSP adapters later as drop-ins.
- UI: React + Vite, CodeMirror 6 (read-only, decorations) for code, Zustand for state.
- Zod validates every trust boundary (agent proposals, file formats, RPC).

## Consequences

The UI is testable in a plain browser against a mock `HostAdapter` (Playwright e2e without
Tauri). Interface packages (`packages/protocol`) land before any host or feature code.
