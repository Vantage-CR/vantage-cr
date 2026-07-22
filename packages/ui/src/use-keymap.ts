import { useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import type { Continuation, KeymapEngine } from './keymap-engine';
import { createKeymapEngine } from './keymap-engine';
import {
	REVIEW_BINDINGS,
	type ReviewCommand,
	type ReviewContext,
	selectReviewContext,
} from './review-bindings';
import type { WorkspaceStore } from './workspace-store';

type ReviewKeymapEngine = KeymapEngine<ReviewContext, ReviewCommand>;

/**
 * Attaches the review keymap to the window: normalizes KeyboardEvents to
 * engine tokens, skips editable targets, fires commands, and exposes the
 * pending which-key state.
 */

export type KeymapState = {
	prefix: readonly string[];
	available: readonly Continuation[];
};

export type UseKeymapInput = {
	store: WorkspaceStore;
	onCommand: (command: ReviewCommand) => void;
	/** Defaults to window; injectable for tests. */
	target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
};

export function useKeymap(input: UseKeymapInput): KeymapState {
	const { store, onCommand, target } = input;
	const engine = useMemo(() => createKeymapEngine(REVIEW_BINDINGS), []);
	const context = useStore(store, selectReviewContext);
	const [pending, setPending] = useState<KeymapState>(EMPTY_PENDING);

	// A context change mid-chord re-filters the advertised continuations: the
	// popup must never offer a key the engine would now cancel (the engine
	// itself re-checks `when` at fire time — this keeps the display honest).
	useEffect(() => {
		setPending((current) => {
			if (current.prefix.length === 0) return current;
			const available = engine.continuations(current.prefix, context);
			return available.length === 0
				? EMPTY_PENDING
				: { prefix: current.prefix, available };
		});
	}, [engine, context]);

	useEffect(() => {
		const listenTarget = target ?? window;
		const onKeyDown = (event: Event): void =>
			handleKeyEvent(engine, context, event, setPending, onCommand);
		listenTarget.addEventListener('keydown', onKeyDown);
		return () => {
			// Only detach — the pending chord must survive re-registration
			// (any store event or an inline onCommand prop re-runs this effect
			// mid-chord). Each press re-evaluates availability against the
			// fresh context anyway.
			listenTarget.removeEventListener('keydown', onKeyDown);
		};
	}, [engine, context, onCommand, target]);

	return pending;
}

function handleKeyEvent(
	engine: ReviewKeymapEngine,
	context: ReviewContext,
	event: Event,
	setPending: (state: KeymapState) => void,
	onCommand: (command: ReviewCommand) => void,
): void {
	if (!(event instanceof KeyboardEvent)) return;
	if (isEditableTarget(event.target)) return;
	const key = normalizeKey(event);
	if (key === undefined) return;
	const result = engine.press(key, context);
	if (result.kind === 'idle') return;
	event.preventDefault();
	if (result.kind === 'pending') {
		setPending({ prefix: result.prefix, available: result.available });
		return;
	}
	setPending(EMPTY_PENDING);
	// The engine is typed over ReviewCommand, so fired.command already is one.
	if (result.kind === 'fired') onCommand(result.command);
}

const EMPTY_PENDING: KeymapState = { prefix: [], available: [] };

/** KeyboardEvent → engine token ('a', ']', 'Ctrl-w', 'Escape'), or skip. */
export function normalizeKey(event: KeyboardEvent): string | undefined {
	if (event.metaKey || event.altKey) return undefined;
	if (event.key === 'Escape') return 'Escape';
	if (event.key === 'Control' || event.key === 'Shift') return undefined;
	const base = event.key.length === 1 ? event.key : undefined;
	if (base === undefined) return undefined;
	// Caps Lock must not dead-key the grammar: unshifted letters fold to
	// lowercase. A deliberate Shift+letter stays uppercase (a distinct token
	// for a future grammar); punctuation arrives layout-resolved in event.key.
	const folded = event.shiftKey ? base : base.toLowerCase();
	return event.ctrlKey ? `Ctrl-${folded.toLowerCase()}` : folded;
}

function isEditableTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target.isContentEditable ||
		target.tagName === 'INPUT' ||
		target.tagName === 'TEXTAREA' ||
		target.tagName === 'SELECT'
	);
}
