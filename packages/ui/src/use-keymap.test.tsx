import { act, render, screen } from '@testing-library/react';
import { buildPlan } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { executeReviewCommand } from './execute-review-command';
import type { ReviewCommand } from './review-bindings';
import { useKeymap } from './use-keymap';
import { WhichKey } from './which-key';
import type { WorkspaceStore } from './workspace-store';
import { createWorkspaceStore } from './workspace-store';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'a.ts', ranges: [{ start: 1, end: 2 }] },
	{ path: 'b.ts', ranges: [{ start: 1, end: 1 }] },
];

function makeStore(): WorkspaceStore {
	return createWorkspaceStore({
		plan: buildPlan({ changedRegions: REGIONS, rationale: 'r' }),
		changedRegions: REGIONS,
		deviceId: 'test-device',
	});
}

type HarnessProps = {
	store: WorkspaceStore;
	commands: ReviewCommand[];
};

function Harness({ store, commands }: HarnessProps): ReactElement {
	const pending = useKeymap({
		store,
		onCommand: (command) => {
			commands.push(command);
			executeReviewCommand(store, command);
		},
	});
	return (
		<div>
			<WhichKey
				pending={pending}
				delayMs={0}
				onPick={(key) =>
					window.dispatchEvent(new KeyboardEvent('keydown', { key }))
				}
			/>
		</div>
	);
}

function pressKey(key: string, init?: KeyboardEventInit): void {
	act(() => {
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key, cancelable: true, ...init }),
		);
	});
}

describe('useKeymap + WhichKey', () => {
	it('drives a full review flow from the keyboard', () => {
		const store = makeStore();
		const commands: ReviewCommand[] = [];
		render(<Harness store={store} commands={commands} />);

		pressKey(']'); // focus first item
		pressKey('r');
		pressKey('a'); // approve it
		expect(commands).toEqual(['nav.next-item', 'review.approve']);
		expect(store.getState().plan.items[0]?.state).toBe('approved');
	});

	it('shows the which-key popup for a pending prefix and hides on cancel', () => {
		const store = makeStore();
		render(<Harness store={store} commands={[]} />);

		pressKey(']');
		pressKey('r');
		expect(screen.getByRole('dialog', { name: 'Available keys' })).toBeTruthy();
		expect(screen.getByText('approve')).toBeTruthy();
		// ro is absent — the plan has no omit recommendations (acceptance).
		expect(screen.queryByText('exclude (per recommendation)')).toBeNull();

		pressKey('Escape');
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('mouse parity: clicking a which-key entry fires the chord', () => {
		const store = makeStore();
		const commands: ReviewCommand[] = [];
		render(<Harness store={store} commands={commands} />);

		pressKey(']');
		pressKey('r');
		act(() => {
			screen.getByText('approve').click();
		});
		expect(commands).toContain('review.approve');
		expect(store.getState().plan.items[0]?.state).toBe('approved');
	});

	it('refreshes the popup when a context change withdraws continuations', () => {
		const store = makeStore();
		render(<Harness store={store} commands={[]} />);

		pressKey(']'); // focus a.ts#0
		pressKey('r');
		expect(screen.getByRole('dialog', { name: 'Available keys' })).toBeTruthy();

		// The focused item reaches a terminal state from outside the keyboard
		// flow (e.g. a synced decision) — every r-chord is now unavailable, so
		// the popup must close rather than advertise dead keys.
		act(() => store.getState().decide('a.ts#0', 'approved'));
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('folds unshifted letters so Caps Lock cannot dead-key chords', () => {
		const store = makeStore();
		const commands: ReviewCommand[] = [];
		render(<Harness store={store} commands={commands} />);
		pressKey(']');
		// Caps Lock: event.key is uppercase but shiftKey is false.
		pressKey('R', { shiftKey: false });
		pressKey('A', { shiftKey: false });
		expect(commands).toEqual(['nav.next-item', 'review.approve']);
	});

	it('ignores keys from editable targets', () => {
		const store = makeStore();
		const commands: ReviewCommand[] = [];
		render(
			<div>
				<Harness store={store} commands={commands} />
				<input aria-label="field" />
			</div>,
		);
		const input = screen.getByLabelText('field');
		act(() => {
			input.dispatchEvent(
				new KeyboardEvent('keydown', { key: ']', bubbles: true }),
			);
		});
		expect(commands).toEqual([]);
	});
});
