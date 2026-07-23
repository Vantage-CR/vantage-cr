import type { LineRange } from '@vantage-cr/protocol';

/**
 * Typed providers for the blame/history panel. The UI never runs git: hosts
 * implement these over the HostAdapter git port (e.g. `git log -L`) and the
 * summary cache (content-hash-keyed, concept §10). Everything stays
 * browser-testable with plain async stubs (ADR 0010).
 */

/** One commit in a piece's chronological history, newest first. */
export type HistoryEntry = {
	/** Full commit hash; also the peek ref for the historical slice. */
	hash: string;
	subject: string;
	author: string;
	/** ISO timestamp — display-only ("2 days ago"); exports stay sequence-only. */
	authoredAt: string;
	/**
	 * Content hash of the piece as of this commit — the key into the summary
	 * cache. Identical content across commits shares one summary slot.
	 */
	contentHash: string;
};

/** Chronological history of `range` in `path`, newest first. */
export type HistoryProvider = (
	path: string,
	range: LineRange,
) => Promise<readonly HistoryEntry[]>;

/**
 * Resolves a cached commit summary by content hash; undefined = no summary
 * cached yet (live generation is Phase 3 — the panel shows an explicit
 * placeholder, never fabricated content).
 */
export type SummaryProvider = (
	contentHash: string,
) => Promise<string | undefined>;

/** Loads `path` as of `ref` for historical peeks. */
export type HistoricalSourceProvider = (
	path: string,
	ref: string,
) => Promise<string>;
