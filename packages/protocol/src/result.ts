/**
 * Discriminated result for expected runtime outcomes of valid use (not-found,
 * validation failure, business-rule rejection). Contract violations throw
 * instead — see AGENTS.md invariants.
 */
export type Result<T, E = Error> =
	| { ok: true; value: T }
	| { ok: false; error: E };

/** Wraps a value in a successful Result. */
export function ok<T>(value: T): Result<T, never> {
	return { ok: true, value };
}

/** Wraps an error in a failed Result. */
export function err<E>(error: E): Result<never, E> {
	return { ok: false, error };
}
