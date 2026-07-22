/**
 * The pure chord state machine behind keyboard-first review (ADR 0009). No
 * DOM, no React: callers feed normalized key tokens plus the current context;
 * the engine resolves chords, exposes pending continuations for which-key,
 * and hides (never greys) bindings whose `when` fails — absence communicates
 * state.
 */

export type KeyBinding<C, Command extends string = string> = {
	/** Normalized key tokens, e.g. ['r','a'] or ['Ctrl-w','h'] or [']']. */
	chord: readonly string[];
	command: Command;
	label: string;
	/** Availability filter; an unavailable chord neither fires nor lists. */
	when?: (context: C) => boolean;
};

export type Continuation = {
	key: string;
	label: string;
};

export type PressResult<Command extends string = string> =
	| { kind: 'idle' }
	| { kind: 'fired'; command: Command }
	| {
			kind: 'pending';
			prefix: readonly string[];
			available: readonly Continuation[];
	  }
	| { kind: 'cancelled' };

export type KeymapEngine<C, Command extends string = string> = {
	/** Feeds one key token; returns the resulting engine state. */
	press(key: string, context: C): PressResult<Command>;
	/** The continuations for a prefix under `context` (empty = not a prefix). */
	continuations(prefix: readonly string[], context: C): Continuation[];
	/** Clears any pending prefix. */
	reset(): void;
};

export function createKeymapEngine<C, Command extends string = string>(
	bindings: readonly KeyBinding<C, Command>[],
): KeymapEngine<C, Command> {
	assertUnambiguous(bindings);
	let pending: string[] = [];

	function available(context: C): readonly KeyBinding<C, Command>[] {
		return bindings.filter(
			(binding) => binding.when === undefined || binding.when(context),
		);
	}

	function continuationsFor(
		prefix: readonly string[],
		context: C,
	): Continuation[] {
		const result: Continuation[] = [];
		for (const binding of available(context)) {
			if (binding.chord.length <= prefix.length) continue;
			if (!prefix.every((key, i) => binding.chord[i] === key)) continue;
			const next = binding.chord[prefix.length];
			if (next === undefined || result.some((c) => c.key === next)) continue;
			result.push({
				key: next,
				// A leaf continuation shows the command label; a deeper prefix
				// shows +prefix to signal more keys follow.
				label:
					binding.chord.length === prefix.length + 1
						? binding.label
						: `+${next}`,
			});
		}
		return result;
	}

	return {
		press(key, context) {
			if (key === 'Escape') {
				const wasPending = pending.length > 0;
				pending = [];
				return wasPending ? { kind: 'cancelled' } : { kind: 'idle' };
			}
			const candidate = [...pending, key];
			const exact = available(context).find(
				(binding) =>
					binding.chord.length === candidate.length &&
					binding.chord.every((k, i) => k === candidate[i]),
			);
			if (exact !== undefined) {
				pending = [];
				return { kind: 'fired', command: exact.command };
			}
			const next = continuationsFor(candidate, context);
			if (next.length > 0) {
				pending = candidate;
				return { kind: 'pending', prefix: candidate, available: next };
			}
			const wasPending = pending.length > 0;
			pending = [];
			return wasPending ? { kind: 'cancelled' } : { kind: 'idle' };
		},
		continuations(prefix, context) {
			return continuationsFor(prefix, context);
		},
		reset() {
			pending = [];
		},
	};
}

/** A chord that is also another chord's prefix could never fire — reject it. */
function assertUnambiguous<C, Command extends string>(
	bindings: readonly KeyBinding<C, Command>[],
): void {
	for (const a of bindings) {
		for (const b of bindings) {
			if (a === b) continue;
			if (
				a.chord.length < b.chord.length &&
				a.chord.every((key, i) => key === b.chord[i])
			) {
				throw new Error(
					`chord "${a.chord.join(' ')}" is a prefix of "${b.chord.join(' ')}"`,
				);
			}
		}
	}
}
