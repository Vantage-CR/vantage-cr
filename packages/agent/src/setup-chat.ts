import type { ChangedRegion, PlanFile, Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import type { PlanAssemblyRejection } from './proposal-apply';
import { planFromProposal } from './proposal-apply';
import { planProposalPrompt } from './proposal-prompts';
import type { ProposalRejection } from './proposals';
import { parseProposal, planProposalSchema } from './proposals';

/**
 * The setup chat (ADR 0006): a deterministic Plan Mode state machine —
 * gathering → recap → closed. Its guarantees are structural, not behavioral:
 *
 * - Side-effect-free: the session owns no store and mutates no plan; it only
 *   RETURNS a PlanFile at confirm. The caller commits it.
 * - Non-skippable: this session is the only source of the initial plan, so
 *   there is no plan to review until it confirms.
 * - Permanent close: confirm() has no inverse. Every method throws once
 *   closed — a surface must not even offer them — and thereafter the single
 *   plan-mutation route is the agent-mediated gate path.
 * - Single-flight: one transport call at a time. Combined with the sync
 *   phase guards this makes the reopen-after-close race unconstructible: no
 *   phase transition can happen while a transport call is pending, so a late
 *   continuation can never resurrect a closed or revised session.
 *
 * Model calls go through an injected transport, so the machine tests with
 * scripted fakes and never touches a provider itself. Transport failures
 * (network, provider) are expected outcomes and come back as Results.
 */

export type ChatRole = 'user' | 'assistant';

export type ChatMessage = {
	role: ChatRole;
	text: string;
};

/** Sends the conversation to the model and resolves its reply text. */
export type ChatTransport = (
	system: string,
	messages: readonly ChatMessage[],
) => Promise<string>;

export type SetupChatPhase = 'gathering' | 'recap' | 'closed';

/** The transport itself failed (network, provider outage, rate limit). */
export type TransportRejection = {
	code: 'transport-failed';
	message: string;
};

export type RecapRejection =
	| ProposalRejection
	| PlanAssemblyRejection
	| TransportRejection;

export type SetupChat = {
	/** Current phase; drives which calls the surface may offer. */
	phase(): SetupChatPhase;
	/** The conversation so far (for rendering). */
	messages(): readonly ChatMessage[];
	/**
	 * One conversational turn while gathering. The reply is advisory
	 * planning talk; nothing here can touch a plan. On transport failure the
	 * message log is left untouched — no dangling user turns.
	 */
	send(userText: string): Promise<Result<ChatMessage, TransportRejection>>;
	/**
	 * Asks the model to distill the conversation into a plan proposal. A
	 * valid proposal assembles the draft plan and moves to recap; every model
	 * or transport failure is an expected outcome — the session stays in
	 * gathering for another round.
	 */
	requestRecap(): Promise<Result<PlanFile, RecapRejection>>;
	/** The draft plan awaiting confirmation (recap phase only). */
	draftPlan(): PlanFile | undefined;
	/** Recap didn't match intent — back to gathering for another round. */
	reviseRecap(): void;
	/**
	 * The commit point: returns the plan (rationale included) and closes the
	 * session permanently.
	 */
	confirm(): PlanFile;
};

export type SetupChatInput = {
	changedRegions: readonly ChangedRegion[];
	transport: ChatTransport;
};

export function createSetupChat(input: SetupChatInput): SetupChat {
	const { changedRegions, transport } = input;
	if (changedRegions.length === 0) {
		throw new Error('setup needs at least one changed region');
	}

	let phase: SetupChatPhase = 'gathering';
	let isTransportPending = false;
	const messages: ChatMessage[] = [];
	let draft: PlanFile | undefined;

	function requirePhase(expected: SetupChatPhase, action: string): void {
		if (phase === 'closed') {
			throw new Error(`the setup chat is closed permanently; cannot ${action}`);
		}
		if (phase !== expected) {
			throw new Error(`cannot ${action} while in '${phase}'`);
		}
	}

	/** Single-flight gate: a surface awaiting one call must not issue more. */
	function requireIdle(action: string): void {
		if (isTransportPending) {
			throw new Error(
				`a setup-chat call is already in flight; cannot ${action}`,
			);
		}
	}

	/**
	 * Unreachable by construction (single-flight + sync phase guards mean no
	 * transition can happen under a pending transport call); asserted so any
	 * future transition added carelessly fails loudly instead of reopening a
	 * closed session.
	 */
	function assertStillGathering(): void {
		if (phase !== 'gathering') {
			throw new Error('phase changed during an in-flight transport call');
		}
	}

	/** The only await in the machine: transport failures become Results. */
	async function callTransport(
		system: string,
		turns: readonly ChatMessage[],
	): Promise<Result<string, TransportRejection>> {
		isTransportPending = true;
		try {
			return ok(await transport(system, turns));
		} catch (error) {
			return err<TransportRejection>({
				code: 'transport-failed',
				message: error instanceof Error ? error.message : String(error),
			});
		} finally {
			isTransportPending = false;
		}
	}

	return {
		phase: () => phase,
		messages: () => [...messages],
		async send(userText) {
			requirePhase('gathering', 'send');
			requireIdle('send');
			if (userText.trim() === '') throw new Error('a message is required');
			const userTurn: ChatMessage = { role: 'user', text: userText };
			const replyText = await callTransport(SETUP_SYSTEM_PROMPT, [
				...messages,
				userTurn,
			]);
			if (!replyText.ok) return replyText;
			assertStillGathering();
			const reply: ChatMessage = { role: 'assistant', text: replyText.value };
			// Committed as a pair only on success: a failed transport leaves no
			// dangling user turn.
			messages.push(userTurn, reply);
			return ok(reply);
		},
		async requestRecap() {
			requirePhase('gathering', 'request a recap');
			requireIdle('request a recap');
			const prompt = planProposalPrompt({
				changedRegions,
				instructions: distillInstructions(messages),
			});
			const responseText = await callTransport(prompt.system, [
				{ role: 'user', text: prompt.user },
			]);
			if (!responseText.ok) return responseText;
			assertStillGathering();
			const proposal = parseProposal(responseText.value, planProposalSchema);
			if (!proposal.ok) return proposal;
			const plan = planFromProposal({
				changedRegions,
				proposal: proposal.value,
			});
			if (!plan.ok) return plan;
			draft = plan.value;
			phase = 'recap';
			return ok(plan.value);
		},
		draftPlan: () => draft,
		reviseRecap() {
			requirePhase('recap', 'revise');
			draft = undefined;
			phase = 'gathering';
		},
		confirm() {
			requirePhase('recap', 'confirm');
			const plan = draft;
			// Unreachable by construction: recap phase always holds a draft.
			if (plan === undefined) throw new Error('no draft plan to confirm');
			draft = undefined;
			phase = 'closed';
			return plan;
		},
	};
}

const SETUP_SYSTEM_PROMPT =
	'You are the review-planning assistant in a setup conversation. You help ' +
	'the reviewer decide how to group and order their review of a code diff. ' +
	'You never review, approve, reject, or judge code, and nothing you say ' +
	'here changes any plan — a separate confirmed recap does that. Be ' +
	'concise and concrete.';

/**
 * v1 distillation: the reviewer's own turns, verbatim, become the
 * non-binding instructions for the plan proposal. A model-written summary
 * can replace this later without changing any API.
 */
function distillInstructions(
	messages: readonly ChatMessage[],
): string | undefined {
	const userTurns = messages
		.filter((message) => message.role === 'user')
		.map((message) => message.text.trim())
		.filter((text) => text !== '');
	return userTurns.length === 0 ? undefined : userTurns.join(' | ');
}
