import {
	Annotation,
	type EditorState,
	StateField,
	type Transaction,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import type { LineCoverageState } from '@vantage-cr/protocol';

/**
 * Per-line coverage decorations for the chunk viewer (pure CM6 extension, no
 * React): each changed line carries `data-coverage` so themes color the ledger
 * state, exactly as the deterministic core derived it. Rebuilds are O(changed
 * lines) via RangeSetBuilder and arrive through an annotated transaction; on
 * ordinary doc changes the set maps through positions.
 */

/** One line of the ledger slice for the file being displayed. */
export type CoverageLine = {
	/** 1-based line number in the displayed document. */
	line: number;
	state: LineCoverageState;
};

export type CoverageUpdate = {
	lines: readonly CoverageLine[];
	/**
	 * The doc line count this update was computed against; a mismatch drops
	 * the update instead of mis-painting. This protects EXTERNAL dispatchers
	 * that compute updates asynchronously — ChunkViewer's own path dispatches
	 * synchronously after a swap, where the effect's cancellation already
	 * prevents cross-document application. Line count is an identity proxy,
	 * not proof; async callers should also gate on the path they loaded.
	 */
	forDocLines: number;
};

/** Dispatch `view.dispatch({ annotations: setCoverage.of(update) })` to apply. */
export const setCoverage = Annotation.define<CoverageUpdate>();

const LINE_DECORATIONS: Record<LineCoverageState, Decoration> = {
	untouched: coverageLineDecoration('untouched'),
	seen: coverageLineDecoration('seen'),
	reviewed: coverageLineDecoration('reviewed'),
};

export const coverageField = StateField.define<DecorationSet>({
	create() {
		return Decoration.none;
	},
	update(value, transaction) {
		const update = coverageUpdateOf(transaction);
		if (update !== undefined) {
			return buildCoverageSet(transaction.state, update);
		}
		return transaction.docChanged ? value.map(transaction.changes) : value;
	},
	provide: (field) => EditorView.decorations.from(field),
});

/** Colors ride on CSS variables so hosts can theme; defaults included. */
export const coverageTheme = EditorView.baseTheme({
	'.cm-line[data-coverage="untouched"]': {
		background: 'var(--vcr-untouched, rgba(138, 143, 152, 0.16))',
	},
	'.cm-line[data-coverage="seen"]': {
		background: 'var(--vcr-seen, rgba(76, 141, 214, 0.18))',
	},
	'.cm-line[data-coverage="reviewed"]': {
		background: 'var(--vcr-reviewed, rgba(63, 157, 99, 0.18))',
	},
});

/** The extension bundle the viewer installs. */
export function coverageDecorations() {
	return [coverageField, coverageTheme];
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function coverageUpdateOf(
	transaction: Transaction,
): CoverageUpdate | undefined {
	return transaction.annotation(setCoverage);
}

function buildCoverageSet(
	state: EditorState,
	update: CoverageUpdate,
): DecorationSet {
	if (update.forDocLines !== state.doc.lines) return Decoration.none;
	// RangeSetBuilder requires ascending positions; the ledger is per-line
	// unique, so a sort suffices.
	const ascending = [...update.lines].sort((a, b) => a.line - b.line);
	const decorations: { from: number; decoration: Decoration }[] = [];
	for (const entry of ascending) {
		if (entry.line < 1 || entry.line > state.doc.lines) continue;
		decorations.push({
			from: state.doc.line(entry.line).from,
			decoration: LINE_DECORATIONS[entry.state],
		});
	}
	return Decoration.set(
		decorations.map(({ from, decoration }) => decoration.range(from)),
	);
}

function coverageLineDecoration(state: LineCoverageState): Decoration {
	return Decoration.line({
		attributes: { 'data-coverage': state, class: 'vcr-changed-line' },
	});
}
