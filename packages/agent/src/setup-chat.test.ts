import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import type { ChatMessage, ChatTransport } from './setup-chat';
import { createSetupChat } from './setup-chat';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'auth.ts', ranges: [{ start: 1, end: 5 }] },
	{ path: 'util.ts', ranges: [{ start: 3, end: 3 }] },
];

const VALID_PROPOSAL = JSON.stringify({
	rationale: 'auth first, utilities after',
	items: [
		{ title: 'auth changes', regionIndexes: [0] },
		{ title: 'utility tweak', regionIndexes: [1] },
	],
});

type TransportCall = {
	system: string;
	messages: readonly ChatMessage[];
};

/** Scripted transport: pops replies in order and records every call. */
function scriptedTransport(replies: string[]): {
	calls: TransportCall[];
	transport: ChatTransport;
} {
	const calls: TransportCall[] = [];
	return {
		calls,
		transport: async (system, messages) => {
			calls.push({ system, messages });
			const reply = replies.shift();
			if (reply === undefined) throw new Error('script exhausted');
			return reply;
		},
	};
}

describe('setup chat — gathering and recap', () => {
	it('walks chat → recap → confirm; the plan carries the distilled rationale', async () => {
		const { calls, transport } = scriptedTransport([
			'How about grouping auth separately?',
			VALID_PROPOSAL,
		]);
		const chat = createSetupChat({ changedRegions: REGIONS, transport });

		const reply = await chat.send('Group by feature, tests last.');
		expect(reply.ok).toBe(true);
		if (reply.ok) expect(reply.value.role).toBe('assistant');
		expect(chat.phase()).toBe('gathering');

		const recap = await chat.requestRecap();
		expect(recap.ok).toBe(true);
		expect(chat.phase()).toBe('recap');
		expect(chat.draftPlan()?.items).toHaveLength(2);
		// The conversation reached the proposal prompt as non-binding
		// instructions — the distillation input.
		expect(calls[1]?.messages[0]?.text).toContain(
			'Group by feature, tests last.',
		);

		const plan = chat.confirm();
		expect(plan.rationale).toBe('auth first, utilities after');
		expect(plan.items.every((item) => item.state === 'pending')).toBe(true);
		expect(chat.phase()).toBe('closed');
	});

	it('is side-effect-free: no plan exists before confirm', async () => {
		const { transport } = scriptedTransport([VALID_PROPOSAL]);
		const chat = createSetupChat({ changedRegions: REGIONS, transport });
		expect(chat.draftPlan()).toBeUndefined();
		await chat.requestRecap();
		// A draft exists but only confirm() hands it out as the plan.
		expect(chat.phase()).toBe('recap');
	});

	it('model failures are rounds, not crashes: bad JSON, verdicts, bad partitions', async () => {
		const { transport } = scriptedTransport([
			'Sure, here is my thinking in prose.',
			JSON.stringify({
				rationale: 'r',
				items: [{ title: 't', regionIndexes: [0, 1] }],
				verdict: 'approve',
			}),
			JSON.stringify({
				rationale: 'r',
				items: [{ title: 't', regionIndexes: [0] }], // misses region 1
			}),
			VALID_PROPOSAL,
		]);
		const chat = createSetupChat({ changedRegions: REGIONS, transport });

		const prose = await chat.requestRecap();
		expect(prose).toMatchObject({ ok: false, error: { code: 'invalid-json' } });
		const smuggled = await chat.requestRecap();
		expect(smuggled).toMatchObject({
			ok: false,
			error: { code: 'invalid-shape' },
		});
		const partial = await chat.requestRecap();
		expect(partial).toMatchObject({
			ok: false,
			error: { code: 'invalid-region-refs' },
		});
		expect(chat.phase()).toBe('gathering'); // still open for another round

		const recovered = await chat.requestRecap();
		expect(recovered.ok).toBe(true);
		expect(chat.phase()).toBe('recap');
	});

	it('reviseRecap returns to gathering and drops the draft', async () => {
		const { transport } = scriptedTransport([VALID_PROPOSAL, VALID_PROPOSAL]);
		const chat = createSetupChat({ changedRegions: REGIONS, transport });
		await chat.requestRecap();
		chat.reviseRecap();
		expect(chat.phase()).toBe('gathering');
		expect(chat.draftPlan()).toBeUndefined();
		await chat.requestRecap();
		expect(chat.confirm().rationale).toBe('auth first, utilities after');
	});
});

describe('setup chat — permanent close (ADR 0006)', () => {
	it('acceptance: after done-confirm nothing reopens it, and the plan kept its rationale', async () => {
		const { transport } = scriptedTransport([VALID_PROPOSAL]);
		const chat = createSetupChat({ changedRegions: REGIONS, transport });
		await chat.requestRecap();
		const plan = chat.confirm();
		expect(plan.rationale).toBe('auth first, utilities after');

		expect(chat.phase()).toBe('closed');
		await expect(chat.send('one more thing')).rejects.toThrow(
			'closed permanently',
		);
		await expect(chat.requestRecap()).rejects.toThrow('closed permanently');
		expect(() => chat.confirm()).toThrow('closed permanently');
		expect(() => chat.reviseRecap()).toThrow('closed permanently');
		expect(chat.phase()).toBe('closed');
		expect(chat.draftPlan()).toBeUndefined();
	});

	it('phase guards: confirm and revise need a recap; send needs gathering', async () => {
		const { transport } = scriptedTransport([VALID_PROPOSAL]);
		const chat = createSetupChat({ changedRegions: REGIONS, transport });
		expect(() => chat.confirm()).toThrow("while in 'gathering'");
		expect(() => chat.reviseRecap()).toThrow("while in 'gathering'");

		await chat.requestRecap();
		await expect(chat.send('hi')).rejects.toThrow("while in 'recap'");
		await expect(chat.requestRecap()).rejects.toThrow("while in 'recap'");
	});
});

describe('setup chat — single flight and transport failures', () => {
	function deferredTransport(): {
		transport: ChatTransport;
		resolve: (text: string) => void;
	} {
		let resolveNow: ((text: string) => void) | undefined;
		return {
			transport: () =>
				new Promise((resolve) => {
					resolveNow = resolve;
				}),
			resolve: (text) => {
				if (resolveNow === undefined) throw new Error('nothing pending');
				resolveNow(text);
			},
		};
	}

	it("the reviewer's reopen race is unconstructible: no second call while one is in flight", async () => {
		const { transport, resolve } = deferredTransport();
		const chat = createSetupChat({ changedRegions: REGIONS, transport });

		const pendingRecap = chat.requestRecap();
		// Step 2 of the race — a concurrent request — throws instead of racing.
		await expect(chat.requestRecap()).rejects.toThrow('already in flight');
		await expect(chat.send('hi')).rejects.toThrow('already in flight');

		resolve(VALID_PROPOSAL);
		const recap = await pendingRecap;
		expect(recap.ok).toBe(true);
		chat.confirm();
		expect(chat.phase()).toBe('closed');
		expect(() => chat.confirm()).toThrow('closed permanently');
	});

	it('a failing transport is a Result and leaves no dangling user turn', async () => {
		const chat = createSetupChat({
			changedRegions: REGIONS,
			transport: async () => {
				throw new Error('socket hang up');
			},
		});
		const sent = await chat.send('hello?');
		expect(sent).toMatchObject({
			ok: false,
			error: { code: 'transport-failed' },
		});
		expect(chat.messages()).toEqual([]);

		const recap = await chat.requestRecap();
		expect(recap).toMatchObject({
			ok: false,
			error: { code: 'transport-failed' },
		});
		expect(chat.phase()).toBe('gathering');
	});
});
