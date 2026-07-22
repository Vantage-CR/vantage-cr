# AI-assisted interactive code review tool — concept document

## 1. Core thesis

Most "AI code review" tools try to replace the reviewer's judgment with a
verdict. This tool does the opposite: **the human performs the review; the
AI removes the planning and navigation burden, and fights fatigue, by
presenting code in a strategic, context-building order.** The AI never
hands down a verdict — not on code quality, not on completeness, not on
whether another human's past review can be trusted. Every terminal
decision is an explicit human action. This principle is the thing every
other decision in this document has to stay consistent with.

## 2. Target audience & business model

- **Individuals first**, not teams/corporations: people learning a
  codebase, reviewing AI-written code, doing security review, or OSS
  maintainers trying to cut PR review time. Team/corporate use is a later
  concern, not a v1 design constraint.
- **Free for individuals and OSS use — full feature set, nothing
  paywalled.** No open-core split on the review functionality itself.
  Corporations should pay if the tool provides them business value —
  monetization targets organizations, not the individual reviewer.
- **Model-agnostic, BYO provider.** The user picks their own model and
  provider and pays for it directly (comparable to OpenCode/OpenClaw). The
  tool itself never proxies or logs API traffic — keys and requests go
  straight from the user's machine to their chosen provider.
- Consequence of model-agnosticism: **any safety-critical logic
  (completeness checking, audit integrity, plan-mutation rules) must live
  in deterministic application code, never in model judgment** — because
  the model attached to any given session could be weak, local, or
  behave inconsistently. The model proposes; the code enforces.

### 2.1 Licensing: true dual license

- **AGPL** for individuals and OSS use — chosen specifically for its
  anti-corporate-exploitation ethos (the network-use clause is what stops
  a company from quietly hosting a modified fork as a service without
  contributing back) and to count as genuine, OSI-recognized open source.
- **Separate commercial license** for organizational/for-profit use,
  offered alongside AGPL rather than instead of it (true dual licensing,
  à la MySQL/Qt) — not a source-available license with a noncommercial
  clause. This matters because AGPL alone doesn't force payment: a
  company can self-host and use it internally without ever triggering
  AGPL's obligations. The commercial license is the actual payment
  mechanism; AGPL's poor reputation with corporate legal departments
  (many blanket-ban it regardless of actual usage) reinforces rather than
  undermines this — it pushes companies toward the paid alternative
  instead of the free AGPL path.
- **Requires a CLA (Contributor License Agreement)** from day one, before
  any external contributions land — needed to hold full rights to every
  line so it can legally be offered under both licenses. Must not be
  retrofitted after contributors exist without one.
- **Pricing model: per-seat**, for the commercial license.
- **Dual deployment pipeline**: a business build adds features that are
  specifically meaningless for a single individual — SSO, seat tracking
  (for billing) — layered on top of the same core, rather than the core
  review functionality being split or crippled. Closest architectural
  precedent: GitLab CE/EE (same codebase, EE-only additive modules) and
  n8n (fair-code core + separate paid Enterprise build).

### 2.2 Cloud / hosted strategy

- **Local-first architecture.** The application's local state is the
  source of truth; sync is a projection of it, not a dependency — the
  tool keeps working fully offline regardless of sync state.
- **Snapshot-based sync, user-configurable interval** (real-time, every 2
  minutes, every 5 minutes, etc.) rather than a commit/write per
  individual action. This is what keeps rate-limited sync targets (e.g.
  a GitHub repo used as storage) viable — the UI should surface an
  explicit warning when a rate-limited target is paired with an
  aggressive interval.
- **Self-hosted deployments default to server-side storage**, enabling
  real-time saves synced across devices — the server is already a
  trusted extension of local in that deployment, so there's no reason to
  batch.
- **Auth priority: GitHub/GitLab login primary, passkey secondary, magic
  link tertiary.** No password storage at all. GitHub/GitLab login can
  double as the storage-repo grant (one OAuth consent, two jobs) for
  users who choose that path; passkey/magic-link users get storage
  connection as a separate onboarding step since no token rides along
  with login.
- **BYO-cloud, self-contained app**: the user selects their own cloud
  storage provider of choice, and calls/data go directly from the client
  to that provider where possible — same trust shape as the BYO-model-
  provider design.
- **Provider approach, reprioritized by actual effort/cost, given the
  data volume here (diffs, audit logs, text summaries) is small — not
  media-hosting scale:**
  1. **Filesystem-sync (favored default)** — write plain files to a local
     directory and let whatever sync client the user already runs
     (Dropbox, iCloud, Syncthing, a NAS mount) move them. Zero API
     integration, zero OAuth, zero backend — covers most cloud providers
     for free by not integrating with any of them directly.
  2. **Generic git-protocol push** — plain `git push` over SSH/PAT rather
     than a provider-specific REST API. Covers GitHub, GitLab, Gitea,
     Codeberg, or any self-hosted git server with one code path, no
     OAuth relay needed.
  3. **S3-compatible** (AWS S3, R2, Backblaze B2, self-hosted
     MinIO/DigitalOcean Spaces) — one connector covers this family;
     often can be talked to directly from the client with user-supplied
     keys, no backend needed.
  4. **WebDAV** — covers self-hosted/privacy-respecting options (e.g.
     Nextcloud) with plain HTTP basic auth, no OAuth relay.
  5. **GitHub/GitLab private repo via their API** — a private repo on the
     user's own account as storage, doubling up with login (see auth
     above). Rate-limited, hence the snapshot-interval warning above.
  6. **OAuth-based consumer drives** (Google Drive, Dropbox, OneDrive) —
     the only category that genuinely requires a minimal backend (an
     auth-relay/callback endpoint), since OAuth needs a registered
     redirect URI. This is the source of the "not fully zero" infra cost
     — domain, minimal hosting, usage limits — expected to be far lower
     than the cost of hosting user data directly.
  - **Proton Drive**: researched and currently excluded from the launch
    provider list. As of this research, Proton Drive has no public API
    supporting third-party production auth (an SDK exists but is
    explicitly not yet supported for third-party integration). Worth
    revisiting given Proton's own stated 2026 SDK rollout roadmap.
- **Paid convenience tier for individuals (Obsidian Sync model)**: BYO-
  cloud stays fully free and fully functional; a separate small paid tier
  exists purely to remove sync/storage setup friction for individuals who
  don't want to configure their own cloud. This is additive convenience,
  not a feature paywall — consistent with "nothing locked for
  individuals" — and is a distinct revenue lane from the
  business/commercial license.
- **Open question**: whether the business tier gets its own fully
  hosted-by-us cloud option, or relies on the same BYO-cloud mechanism
  (which may double as satisfying a business's own data-residency
  requirements better than a hosted offering would).
- **Open question — cross-device conflicts between snapshots**: with a
  non-real-time sync interval, two devices could both make local changes
  before either syncs. Most persisted state is fairly mergeable
  (append-only audit events, JSON metadata), so a merge — possibly a
  natural concatenation-by-sequence of the two audit logs rather than
  true conflict resolution — may be more tractable here than in a
  typical local-first app, but the exact strategy isn't decided.
- **Open question — visible sync state**: showing the reviewer something
  like "synced 2 min ago" (mirroring the relative-timestamp treatment
  already planned for the CR audit) would set the right expectation
  about what survives a crash or abrupt device switch, without
  overpromising real-time guarantees outside self-hosted mode.

## 3. Interaction model: a workspace, not a chatbot

The tool should feel like an IDE-adjacent workspace with AI integrated
into it — closer to an editor with a copilot than a chat app with a code
viewer bolted on. Concretely:

- The **plan/map is the primary navigational object**. A reviewer should
  always know where they are without scrolling through chat history —
  e.g. a persistent sidebar/minimap colored by coverage status.
  the AI panel shows summary (context) + advisory (flagged considerations,
  never a verdict).
- **Chat panels are contextual and dismissible**, not the main surface —
  see §6.

## 4. Review lifecycle

1. **Setup (Plan Mode)** — a separate, focused chat at the start of a
   review, analogous to Claude Code's Plan Mode. Reviewer and agent
   deliberate: what to focus on, what ordering/grouping strategy to use,
   which of the agent's own suggestions to take. Nothing here has side
   effects yet — no review actions, no audit events exist yet, matching
   Plan Mode's read-only-until-approved behavior.
   - It is **non-skippable but not necessarily slow** — repeat reviewers
     might get a "here's your usual setup, confirm or adjust" fast path,
     as long as it's still an affirmative confirm.
   - Whatever gets decided must be distilled into the plan's stated
     rationale *before* the step closes, because —
   - **The setup chat closes permanently once marked done.** It cannot be
     reopened or edited. This is a deliberate divergence from Claude
     Code's Plan Mode (which is re-enterable) — it exists to keep the
     plan-mutation safeguard (§5) airtight: there is exactly one route
     for changing the plan after setup (agent-mediated, via the popup
     chat), not two.
   - The "done" click is a commit point and probably deserves a short
     recap-and-confirm, not just a chat window closing.
2. **Ingest & map** — parse the diff/codebase, build a dependency/impact
   graph, cluster changes into logical review units, and build a
   **complete plan covering 100% of the diff** before any omission is
   considered.
3. **Guided walkthrough** — the agent presents chunks in a strategic
   order (configurable — see §7). The reviewer can detour at any point
   (see §6).
4. **Synthesis** — draft PR-ready comments from the reviewer's own notes;
   surface the completeness view; produce the audit record.

## 5. The plan/map: mutability and safeguards

- The map is **mutable but agent-gated**: the human can request changes
  (reorder, merge, "I don't think this needs its own review"), but only
  the **agent** can actually modify or remove items. This exists
  specifically so a human can't unilaterally shrink PR scope to fake a
  complete review.
- Refined flow: **build the complete plan first**, then the agent
  proactively adds actionable recommendation tags like *"safe to omit"*
  next to specific items (e.g. auto-generated files, pure renames), which
  the human can action. This is stronger than "human asks, agent judges"
  — the default bias is full coverage, and exclusions must be earned by
  a visible, human-actioned recommendation.
- Underlying invariant the agent protects: **every changed line must map
  to a plan item that reaches a terminal state** (reviewed+approved,
  reviewed+rejected, or explicitly-excluded-with-logged-reason). This is
  what makes the completeness proof (§8) mean something.
- Any agent-initiated plan restructuring is itself an audited event.

## 6. Navigation

- **Follow a call ("peek")**: from a chunk, click a function call (e.g.
  `_getUserNameFromUserId()`) to pop into a stacked view of that
  function's docstring + AI summary, reviewable inline, without losing
  the main flow. Maps directly onto vim's `gd` (go to definition) /
  `Ctrl-o` / `Ctrl-i` (jump list back/forward) — this should be built as
  the same interaction, not reinvented.
- **Peeking is not reviewing.** A peeked piece is flagged only as
  "viewed." Entering actual review mode requires an explicit **"Review
  this"** action, which is what promotes it into the tracked plan with
  its own summary/advisory/comments/chat.
- **Find all usages**: for any function/class, see every call site.
  Correctness of the definition is evaluated **separately** from
  correctness of each call site — a bad usage doesn't invalidate the
  utility itself, and vice versa. This is deliberate. The same call-graph
  data doubles as impact-of-change checking when the function itself was
  modified.
- **Git blame/history panel** per piece: chronological list of changes
  (author, what changed), each with a **cacheable** AI summary (commit
  content is immutable, so its summary only ever needs to be computed
  once), clickable through to the full diff/originating PR. Uses the
  same peek-without-losing-place pattern as following a call.
- **Full keyboard/vim-motion navigation is a hard requirement.**
  Superuser efficiency must never be sacrificed for accessibility.
  Suggested scheme:
  - `g` — go to: `gd` follow a call, `gu` find usages, `Ctrl-o`/`Ctrl-i`
    back/forward through the peek stack
  - `r` — review actions: `rr` review this, `ro` action an
    omit-recommendation, `ra`/`rj` approve/reject
  - `]`/`[` — next/previous chunk in the guided path
  - `Ctrl-w` + direction — move focus between panes
  - A **which-key-style delayed popup** shows available key-sequence
    continuations after a pause on a chord, without slowing down users
    who complete the sequence fast. The popup should be **context-
    filtered** — e.g. `ro` only appears if the current item actually has
    an omit-recommendation — so its absence itself communicates state.
  - Open question: vim mode as default UX, or an opt-in mode alongside a
    conventional mouse-driven one?

## 7. Customization of the review plan

- Reviewers should be able to set preferences like "review types first"
  or "review per function instead of per chunk."
- Design split: **anything touching completeness stays rule-governed,
  deterministic code** (the diff-coverage invariant can't be allowed to
  drift). **Anything touching ordering/grouping preference can be
  looser** — a small set of named strategies (grouping: by-file /
  by-function / by-logical-chunk; sequencing: types-first /
  dependency-order / bottom-up) as a structured layer, plus a thin
  free-text instruction layer on top for idiosyncratic asks.
- Hard boundary: **free-text preference can shape how the map is walked,
  never what's on it.** Preference instructions must never be able to
  affect coverage/exclusion.

## 8. Two audit layers

Kept deliberately separate:

1. **File audit (invisible, granular)** — a computed, line-level coverage
   ledger: for every line in the diff, untouched / seen / reviewed.
   Scoped only to changed lines (peeking into unrelated, unchanged code
   never counts for or against completeness). This is what powers "here's
   what's remaining" as an objective gap, not an opinion — closer to test-
   coverage tooling than to a log.
2. **CR audit (human-facing)** — an ordered sequence of actions: viewed
   this, reviewed that, flipped a decision. Append-only in the sense that
   history is never overwritten (decisions are versioned — "approved,
   later flipped to rejected" keeps both states visible), though the plan
   itself (§5) can still be restructured by the agent.

Explicit design decisions on the CR audit:
- Its purpose is **proving completeness/robustness**, explicitly **not**
  policing reviewer speed or efficiency.
- It's **a timeline, not a set of time points** — an ordered sequence
  (did A, then B, then C, then D). Relative time ("2 minutes ago") is
  fine to show the reviewer live, for their own recall — but the final
  exported record doesn't need to include timestamps at all, only
  sequence and outcomes. If a context (e.g. a regulated-industry
  compliance audit) ever requires real timestamps, that should be an
  opt-in export mode per engagement, not the default.

## 9. Review memory (reusing prior review history)

- Toggle at setup. Configurable **trusted reviewers** (self-only for now,
  given the individual-first scope) and a **validity period**.
- **Identity must be content-based (hash), not line-based**, since line
  numbers shift.
- **Unchanged code doesn't automatically mean "safe to skip."** Two
  separate axes:
  1. Has the code actually changed? (gates whether any shortcut is even
     possible — if changed, always full review, no bypass, regardless of
     memory.)
  2. If unchanged, how well does the reviewer likely still remember it?
     (recency + repetition — closer to spaced-repetition/forgetting-curve
     logic, e.g. Anki-style scheduling, than a simple binary.)
- Definition-vs-usage separation (§6) applies here too: a carried-forward
  credential covers exactly what it originally covered (the definition).
  A new or changed call site still needs its own coverage even if the
  function body is untouched.
- Carrying forward a prior review must be an **explicit, logged action**
  ("carried forward from prior review, N days ago, content-verified
  unchanged"), never a silent skip — it's an accelerant on the existing
  completeness model, not an exception to it.
- **Experimental**: a memory-confidence nudge based on recency +
  repetition — "you probably already know this — skip or reread?" The
  item **always stays in the plan** regardless; this is advisory framing
  only, never a numeric/false-precision confidence score.
- **Caveat, important**: other trusted reviewers' past approvals shown on
  a piece (e.g. "Anita Cones reviewed this 2 days ago ✅") are **advisory
  context only** — never a judgment call that substitutes for the current
  reviewer's own explicit terminal action on that piece. This extends the
  core "no verdicts" principle (§1) to human judgment, not just AI.
- Open question: should validity period be a single global setting, or
  should repetition extend the window (closer to true spaced repetition)?

## 10. Chat architecture

Three chat surfaces, each with a distinct visual identity that
communicates its scope:

- **Per-chunk chat** — embedded in each chunk. Signals: grounded, part of
  this piece's review record, retained. Resolved Q&A should fold back
  into the piece's summary automatically, so returning reviewers read the
  summary rather than re-scanning old chat.
- **General/side chat** — a minimized popup in the bottom-right corner
  (like Messenger or Claude Code's `/btw`). Signals: lightweight overlay,
  not part of the workspace record. Has full access to review context
  but **judges first whether a given question actually needs that
  context loaded** before pulling it in (for groundedness and cost/
  latency). Recovery from a wrong judgment call should be a one-message
  fix ("actually, does this apply to the code here?"), not a redo.
  This channel is the "work mode" continuation of the setup chat after
  Plan Mode closes.
- **Setup chat** — see §4. Separate, focused, closes permanently on
  completion.

## 11. Comments → PR mapping

- Freeform inline comments map cleanly to GitHub PR comments.
- Open question (not yet resolved): posted live as written, or drafted
  locally and pushed as a batch at synthesis time (GitHub's own
  "start a review" pending-comments pattern)? The batch model fits the
  synthesis stage described in §4 better.

## 12. Deferred / future ideas

- **Reviewer notes** — shareable, out-of-codebase annotations attached to
  a piece for tribal-knowledge rationale (e.g. "we explicitly allow null
  here to support xyz"). Deliberately **tabled** until staleness handling
  is worked out — a rationale note doesn't invalidate cleanly on code
  change the way a review credential does, and shipping it without a
  staleness model risks tribal knowledge silently rotting into false
  folklore.

## 13. Open questions for the next pass

- Vim motions: default experience or opt-in mode alongside conventional
  mouse-driven UX?
- Is the small set of named grouping/sequencing strategies (§7) enough
  range for real-world review styles, or too narrow?
- Mid-review strategy changes (e.g. switching from per-function to
  per-chunk three chunks in): routed through the popup chat like any
  other agent-mediated plan request, or does it deserve its own distinct
  action?
- Review-memory validity period: flat global window, or does repetition
  extend it?
- Trusted reviewers beyond self: how would trust actually be established
  if/when this extends beyond individual use?
- Comments: live-posted or batched at synthesis?
- Reviewer notes: revisit once a staleness/confirmation model exists.
- Business cloud: does the commercial tier get a fully hosted-by-us
  option distinct from BYO-cloud, or does BYO-cloud cover businesses too
  (possibly a better fit for their own data-residency requirements)?
- Proton Drive: revisit once Proton ships stable third-party auth support
  (tracking their 2026 SDK rollout).
