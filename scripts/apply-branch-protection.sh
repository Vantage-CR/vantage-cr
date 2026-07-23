#!/usr/bin/env bash
# Applies (or re-applies) a branch-protection ruleset to the default branch.
# Idempotent: an existing ruleset of the same name is updated in place, else a
# new one is created. Run from anywhere inside the checkout:
#   bash scripts/apply-branch-protection.sh
#
# Uses repository *rulesets* rather than classic branch protection: rulesets are
# available on private repositories on the free plan, classic protection is not.
#
# The rule (see docs/decisions/0011-branch-protection.md):
#   - a pull request is required before merging (0 required approvals — the gate
#     is CI plus the independent agent review, not human sign-off);
#   - the `ci` status check must pass;
#   - no force-pushes, no branch deletion, linear history;
#   - no bypass actors, so direct pushes to the branch are rejected for everyone.
#
# Needs `gh` authenticated with repo admin scope.
set -euo pipefail

RULESET_NAME="protect-main"
# Required status checks. `cla` is the CLA workflow's job check (issue #1) —
# the contributor-assistant *action* surfaces as the workflow job named `cla`,
# not as a `license/cla` commit status (that context belongs to the hosted CLA
# assistant, which this repo does not use). It must be a required check for a
# non-signer's PR to actually be blocked; it only runs once
# CLA_SIGNATURES_TOKEN is set, so run this after CLA setup (see the
# public-flip checklist).
REQUIRED_CHECKS=("ci" "cla")

SLUG="$(gh repo view --json nameWithOwner --jq '.nameWithOwner')"
if [ -z "$SLUG" ]; then
	echo "apply-branch-protection: could not resolve owner/repo from gh; is the remote set and gh authed?" >&2
	exit 1
fi

# Build the required_status_checks array from REQUIRED_CHECKS.
CHECKS_JSON="$(printf '{ "context": "%s" },' "${REQUIRED_CHECKS[@]}")"
CHECKS_JSON="${CHECKS_JSON%,}"

BODY="$(cat <<JSON
{
  "name": "$RULESET_NAME",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] }
  },
  "rules": [
    { "type": "pull_request", "parameters": {
      "required_approving_review_count": 0,
      "dismiss_stale_reviews_on_push": false,
      "require_code_owner_review": false,
      "require_last_push_approval": false,
      "required_review_thread_resolution": false
    } },
    { "type": "required_status_checks", "parameters": {
      "strict_required_status_checks_policy": false,
      "required_status_checks": [ $CHECKS_JSON ]
    } },
    { "type": "non_fast_forward" },
    { "type": "deletion" },
    { "type": "required_linear_history" }
  ],
  "bypass_actors": []
}
JSON
)"

# Existence probe. This must hard-fail on a failed GET: swallowing the error
# would route to the create branch and silently duplicate the ruleset (GitHub
# does not enforce unique ruleset names), wedging every later run.
EXISTING_IDS="$(gh api --paginate "repos/$SLUG/rulesets" --jq ".[] | select(.name==\"$RULESET_NAME\") | .id")"

MATCH_COUNT=0
if [ -n "$EXISTING_IDS" ]; then
	MATCH_COUNT="$(wc -l <<<"$EXISTING_IDS" | tr -d '[:space:]')"
fi
if [ "$MATCH_COUNT" -gt 1 ]; then
	echo "apply-branch-protection: found $MATCH_COUNT rulesets named '$RULESET_NAME' (ids: $(tr '\n' ' ' <<<"$EXISTING_IDS"))." >&2
	echo "apply-branch-protection: delete the duplicates (gh api --method DELETE repos/$SLUG/rulesets/<id>) and re-run." >&2
	exit 1
fi
EXISTING_ID="$EXISTING_IDS"

if [ -n "$EXISTING_ID" ]; then
	echo "apply-branch-protection: updating ruleset '$RULESET_NAME' (#$EXISTING_ID) on $SLUG"
	gh api --method PUT "repos/$SLUG/rulesets/$EXISTING_ID" --input - <<<"$BODY" >/dev/null
else
	echo "apply-branch-protection: creating ruleset '$RULESET_NAME' on $SLUG"
	gh api --method POST "repos/$SLUG/rulesets" --input - <<<"$BODY" >/dev/null
fi

echo "apply-branch-protection: done. Active ruleset:"
gh api --paginate "repos/$SLUG/rulesets" \
	--jq ".[] | select(.name==\"$RULESET_NAME\") | {name, enforcement, target}"
