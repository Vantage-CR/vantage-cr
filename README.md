# Vantage CR

An AI-assisted interactive code review workspace. **The human performs the review; the AI
removes the planning and navigation burden** — it maps the diff, proposes a strategic walk
order, summarizes context, and tracks line-level completeness. It never hands down a verdict:
every terminal decision (approve, reject, exclude) is an explicit human action, and everything
safety-relevant (coverage, audit integrity, plan mutation) is deterministic application code,
not model judgment.

Full concept: [`docs/concept.md`](docs/concept.md) · Roadmap: [`ROADMAP.md`](ROADMAP.md) ·
Decisions: [`docs/decisions/`](docs/decisions/)

## Status

Pre-alpha — Phase 0 (foundation) of the [roadmap](ROADMAP.md). Nothing runnable yet.

## Contributing / working in this repo

All work is tracked as GitHub Issues and driven through the `pnpm run work` CLI — see
[`AGENTS.md`](AGENTS.md) for the full lifecycle (it applies to humans and AI agents alike).
External contributions require signing the [CLA](CLA.md) (enforced by the
[`CLA` workflow](.github/workflows/cla.yml) once the repo is public).

The repo is private during early development; the steps to take it public are the
[public-flip checklist](docs/public-flip-checklist.md).

## License

- Everything outside `ee/`: [GNU AGPL-3.0-or-later](LICENSE-AGPL) — free for individuals and
  OSS use, full feature set, nothing paywalled.
- `ee/`: [commercial license](ee/LICENSE) for organization-only additive modules.
- The root [`LICENSE`](LICENSE) file is a licensing overview, not a single license — GitHub
  deliberately shows "View license" instead of a bare AGPL badge so the dual model is not
  misread at a glance.
- True dual licensing: a separate commercial license for organizational use is offered
  alongside the AGPL, per-seat. See [`docs/decisions/0002-dual-licensing.md`](docs/decisions/0002-dual-licensing.md).
