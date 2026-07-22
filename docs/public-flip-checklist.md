# Public-flip checklist

The steps to safely take `vantage-cr/vantage-cr` from private to public. The repo stays private
until the CLA path is in place (ADR [0002](decisions/0002-dual-licensing.md)); this checklist is
the single gate. Work top to bottom — each step is verifiable.

## 1. Licensing & contribution terms

- [ ] AGPL-3.0 [`LICENSE`](../LICENSE) present at repo root.
- [ ] Commercial [`ee/LICENSE`](../ee/LICENSE) present; nothing outside `ee/` depends on `ee/`.
- [ ] [`CLA.md`](../CLA.md) present and current.
- [ ] [`README`](../README.md) states the dual license and links the CLA.

## 2. CLA enforcement (issue #1)

- [ ] Create a fine-grained PAT with `contents: write` on this repo and add it as the repo secret
      **`CLA_SIGNATURES_TOKEN`** (`gh secret set CLA_SIGNATURES_TOKEN`). Until this exists the
      [`CLA` workflow](../.github/workflows/cla.yml) is a deliberate no-op.
- [ ] Open a throwaway PR from a non-member (or a second account) and confirm the bot comments and
      holds the `license/cla` status until they comment the sign phrase — this is issue #1's
      "a PR from a non-signer is blocked" acceptance, verifiable only once public.
- [ ] Confirm the `cla-signatures` branch is created and records the signature.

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

- [ ] Run `bash scripts/apply-branch-protection.sh` — the ruleset only applies once public. This is
      the activation + verification of issue #2; direct pushes to `main` and un-checked PRs are now
      rejected. Merge PR #29 to close #2.
- [ ] Re-run the CLA test from step 2 now that the repo is public.
- [ ] Confirm CI (`ci`) is green on `main` and required by the ruleset.
