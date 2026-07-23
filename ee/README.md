# ee/ — commercial modules

Additive, organization-only modules (SSO, seat tracking/billing) layered on top of the AGPL
core — the GitLab CE/EE model. Everything outside `ee/` is AGPL-3.0-or-later and fully
functional without anything in here; the core must never import from `ee/`.

Covered by [`ee/LICENSE`](LICENSE), not the repo's AGPL [`LICENSE-AGPL`](../LICENSE-AGPL).
Empty until
Phase 8 (see [`ROADMAP.md`](../ROADMAP.md)).
