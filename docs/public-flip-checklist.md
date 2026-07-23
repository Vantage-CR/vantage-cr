# Public-flip checklist

The steps to safely take `vantage-cr/vantage-cr` from private to public. The repo stays private
until the CLA path is in place (ADR [0002](decisions/0002-dual-licensing.md)); this checklist is
the single gate. Work top to bottom — each step is verifiable.

## 1. Licensing & contribution terms

- [ ] Licensing overview [`LICENSE`](../LICENSE) + AGPL-3.0 text [`LICENSE-AGPL`](../LICENSE-AGPL)
      present at repo root (the overview keeps GitHub's badge at "View license", not bare AGPL).
- [ ] Commercial [`ee/LICENSE`](../ee/LICENSE) present; nothing outside `ee/` depends on `ee/`.
- [ ] [`CLA.md`](../CLA.md) present and current.
- [ ] [`README`](../README.md) states the dual license and links the CLA.

## 2. CLA enforcement setup (issue #1) — pre-flip

- [ ] Create a fine-grained PAT with `contents: write` on this repo and add it as the repo secret
      **`CLA_SIGNATURES_TOKEN`** (`gh secret set CLA_SIGNATURES_TOKEN`). Until this exists the
      [`CLA` workflow](../.github/workflows/cla.yml) is a deliberate no-op.
- [ ] Trigger the workflow once (e.g. a maintainer PR) and confirm it posts a `license/cla` commit
      status and creates the `cla-signatures` branch. The status context must exist before it can
      be made a required check.
- [ ] **Make `license/cla` a required status check on `main`** — a red CLA status does not block a
      merge unless the ruleset requires that context. Add `license/cla` alongside `ci` in
      `scripts/apply-branch-protection.sh` (issue #2) and re-run it. Without this, issue #1's
      "a PR from a non-signer is blocked" acceptance is **not actually enforced**.

## 3. Trust model & membership visibility

- [ ] All org members who file/triage issues must be **public** members of `vantage-cr`
      (`gh api --method PUT orgs/vantage-cr/public_members/<login>`). CI's `GITHUB_TOKEN` cannot
      see private membership, so a private member's own issues read as untrusted and the
      `work check` gate fails. (Eiluviann is already public.)

## 4. Secret & content scan

- [ ] No secrets, tokens, or `.env` files in history (`gh secret list`; run a scanner such as
      `gitleaks detect`). BYO-provider design means no provider keys should ever be in-repo.
- [ ] `SECURITY.md` present with a disclosure contact.

## 5. Repo settings

- [ ] Description and topics set; wiki/projects disabled if unused.
- [ ] Issue templates active (blank issues disabled) — already configured.
- [ ] Default branch is `main`.

## 6. Flip

- [ ] `gh repo edit vantage-cr/vantage-cr --visibility public --accept-visibility-change-consequences`

## 7. Post-flip (activates the visibility-gated work)

- [ ] Merge PR #29 (adds `scripts/apply-branch-protection.sh`), then run
      `bash scripts/apply-branch-protection.sh` — the ruleset only applies once public. This
      activates and closes issue #2; direct pushes to `main` and un-checked PRs are now rejected.
      Confirm the required checks include both `ci` and `license/cla` (step 2).
- [ ] **Verify issue #1's acceptance**: open a PR from a non-member (or a second account) and
      confirm the CLA bot holds it — the `license/cla` required check stays failing — until they
      post the sign phrase, after which the check goes green and the PR becomes mergeable. This is
      the "a PR from a non-signer is blocked" acceptance, exercisable only now that the repo is
      public.
- [ ] Confirm CI (`ci`) is green on `main`.
