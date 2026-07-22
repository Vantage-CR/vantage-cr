# 0009 — Keyboard-first workspace; three chat surfaces

Status: locked (concept §3, §6, §10); vim-default provisional

## Context

The tool is an IDE-adjacent workspace, not a chatbot: the plan/map is the primary navigational
object, chat panels are contextual and dismissible.

## Decision

- Full keyboard/vim-motion navigation is a hard requirement; superuser efficiency is never
  sacrificed. Chord grammar: `gd`/`gu` go-to/usages, `Ctrl-o`/`Ctrl-i` peek stack, `rr`/`ro`/
  `ra`/`rj` review actions, `]`/`[` chunk navigation, `Ctrl-w`+direction pane focus. A
  which-key-style delayed popup shows continuations, **context-filtered** so absence itself
  communicates state (e.g. `ro` only when an omit-recommendation exists).
- Three chat surfaces with distinct visual identities: per-chunk chat (grounded, part of the
  review record; resolved Q&A folds back into the piece's summary), general popup chat
  (bottom-right overlay, judges whether a question needs review context before loading it;
  work-mode continuation of the setup chat), and the setup chat (0006).

Provisional: vim-first is the default with full mouse parity and a first-launch toggle.

## Consequences

The keymap engine is custom (not an editor plugin) and owns chord state globally; chord
availability derives from item state. Phase 2/3 scope.
