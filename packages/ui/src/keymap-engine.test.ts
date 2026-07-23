import { describe, expect, it } from 'vitest';
import type { KeyBinding } from './keymap-engine';
import { createKeymapEngine } from './keymap-engine';

type Ctx = { armed: boolean };

const BINDINGS: readonly KeyBinding<Ctx>[] = [
	{ chord: ['g', 'd'], command: 'peek', label: 'peek' },
	{ chord: ['g', 'u'], command: 'usages', label: 'usages' },
	{
		chord: ['r', 'a'],
		command: 'approve',
		label: 'approve',
		when: (c) => c.armed,
	},
	{ chord: [']'], command: 'next', label: 'next' },
	{ chord: ['Ctrl-w', 'h'], command: 'panel-left', label: 'panel left' },
];

const ARMED: Ctx = { armed: true };
const DISARMED: Ctx = { armed: false };

describe('keymap engine', () => {
	it('fires a single-key chord immediately', () => {
		const engine = createKeymapEngine(BINDINGS);
		expect(engine.press(']', ARMED)).toEqual({
			kind: 'fired',
			command: 'next',
		});
	});

	it('walks a prefix to a fired chord, listing continuations meanwhile', () => {
		const engine = createKeymapEngine(BINDINGS);
		const pending = engine.press('g', ARMED);
		expect(pending).toEqual({
			kind: 'pending',
			prefix: ['g'],
			available: [
				{ key: 'd', label: 'peek' },
				{ key: 'u', label: 'usages' },
			],
		});
		expect(engine.press('d', ARMED)).toEqual({
			kind: 'fired',
			command: 'peek',
		});
	});

	it('hides when-filtered chords from firing AND from continuations', () => {
		const engine = createKeymapEngine(BINDINGS);
		// r leads only to the approve chord; disarmed it is not even a prefix.
		expect(engine.press('r', DISARMED)).toEqual({ kind: 'idle' });
		expect(engine.press('r', ARMED).kind).toBe('pending');
		expect(engine.continuations(['r'], DISARMED)).toEqual([]);
		expect(engine.continuations(['r'], ARMED)).toEqual([
			{ key: 'a', label: 'approve' },
		]);
	});

	it('cancels on Escape and on an unmatched continuation', () => {
		const engine = createKeymapEngine(BINDINGS);
		engine.press('g', ARMED);
		expect(engine.press('Escape', ARMED)).toEqual({ kind: 'cancelled' });
		engine.press('g', ARMED);
		expect(engine.press('z', ARMED)).toEqual({ kind: 'cancelled' });
		// After a cancel the machine is clean: ']' fires directly.
		expect(engine.press(']', ARMED)).toEqual({
			kind: 'fired',
			command: 'next',
		});
	});

	it('never fires a chord whose when fails AT FIRE TIME, even mid-prefix', () => {
		const engine = createKeymapEngine(BINDINGS);
		// Prefix accepted while armed…
		expect(engine.press('r', ARMED).kind).toBe('pending');
		// …context flips before the continuation: the chord must cancel, not fire.
		expect(engine.press('a', DISARMED)).toEqual({ kind: 'cancelled' });
	});

	it('supports modifier tokens as chord steps', () => {
		const engine = createKeymapEngine(BINDINGS);
		expect(engine.press('Ctrl-w', ARMED).kind).toBe('pending');
		expect(engine.press('h', ARMED)).toEqual({
			kind: 'fired',
			command: 'panel-left',
		});
	});

	it('rejects an ambiguous binding set (chord is another chord’s prefix)', () => {
		expect(() =>
			createKeymapEngine([
				{ chord: ['g'], command: 'a', label: 'a' },
				{ chord: ['g', 'd'], command: 'b', label: 'b' },
			]),
		).toThrow('prefix');
	});
});
