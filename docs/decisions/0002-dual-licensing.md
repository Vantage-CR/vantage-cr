# 0002 — True dual licensing: AGPL + commercial, CLA from day one, per-seat pricing

Status: locked (concept §2.1)

## Context

The tool is free for individuals and OSS with nothing paywalled; organizations should pay.
AGPL alone doesn't force payment — a company can self-host internally without triggering its
obligations — so the commercial license is the actual payment mechanism.

## Decision

- AGPL-3.0-or-later for the core (OSI-recognized, network-use clause blocks hosted forks).
- A separate commercial license offered alongside AGPL (MySQL/Qt-style true dual licensing),
  priced per-seat. AGPL's poor reputation with corporate legal departments pushes companies
  toward the paid path — a feature, not a bug.
- CLA required from day one, before any external contribution lands, so full rights exist to
  offer every line under both licenses ([CLA.md](../../CLA.md)). The repo stays private until
  the CLA gate is wired.
- Dual deployment pipeline: the business build adds organization-only modules (SSO, seat
  tracking) in `ee/` on top of the same core — GitLab CE/EE precedent. The core never depends
  on `ee/`.

## Consequences

Repo cannot go public before CLA enforcement is active. `ee/` carries its own license file.
Review functionality itself is never split or crippled.
