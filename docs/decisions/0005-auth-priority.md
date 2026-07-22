# 0005 — Hosted auth: GitHub/GitLab OAuth primary, passkey, magic link; no passwords

Status: locked (concept §2.2)

## Context

Only hosted/self-hosted deployments need auth at all; the desktop app has none.

## Decision

Priority order: GitHub/GitLab login primary (the OAuth consent can double as the storage-repo
grant — one consent, two jobs), passkey secondary, magic link tertiary. No password storage,
ever. Passkey/magic-link users connect storage as a separate onboarding step.

## Consequences

Phase 7 scope. No credential database to protect beyond tokens.
