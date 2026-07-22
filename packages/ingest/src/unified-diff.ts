import type { ChangedRegion, LineRange } from '@vantage-cr/protocol';

/**
 * Mutable accumulator threaded through the line-by-line scan. `inHunk`
 * disambiguates header-looking content (a `+++ ` or `@@` inside a hunk body is
 * a content line, not a section header); `newLine` tracks the current new-side
 * line number.
 */
type ParseState = {
	currentPath: string | undefined;
	newLine: number;
	inHunk: boolean;
};

/**
 * Parses a unified `git diff` into the changed regions of each file's new
 * side — the lines that exist in the head revision and are therefore
 * reviewable. Pure and total: any string yields a result, never a throw.
 *
 * Only added lines (new-side line numbers) are reported. Deletions and pure
 * renames contribute no reviewable lines; the plan builder handles file-level
 * entries separately. Ranges are tightest when the diff is produced with
 * `-U0` (see acquireLocalDiff), but the new-line tracking here is correct for
 * any amount of context.
 *
 * Assumes standard `a/`/`b/` prefixes and unquoted (`core.quotepath=false`)
 * pathnames — the invocation in acquireLocalDiff pins both.
 */
export function parseUnifiedDiff(diff: string): ChangedRegion[] {
	const linesByPath = new Map<string, number[]>();
	const state: ParseState = {
		currentPath: undefined,
		newLine: 0,
		inHunk: false,
	};

	for (const line of diff.split('\n')) {
		if (state.inHunk) {
			consumeHunkLine(line, state, linesByPath);
		} else {
			consumeHeaderLine(line, state);
		}
	}

	return [...linesByPath.entries()]
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([path, lines]) => ({ path, ranges: toRanges(lines) }));
}

/** Handles a line while outside a hunk: only section/hunk headers matter. */
function consumeHeaderLine(line: string, state: ParseState): void {
	if (line.startsWith('diff --git ')) {
		state.currentPath = undefined;
		return;
	}
	if (line.startsWith('+++ ')) {
		state.currentPath = parseNewPath(line);
		return;
	}
	if (line.startsWith('@@')) {
		const start = parseHunkNewStart(line);
		if (start !== undefined) {
			state.newLine = start;
			state.inHunk = true;
		}
	}
}

/**
 * Handles a line while inside a hunk. Body lines are prefixed (+/-/space/\),
 * so a raw `diff --git`/`@@` can only be a new section, never content.
 */
function consumeHunkLine(
	line: string,
	state: ParseState,
	linesByPath: Map<string, number[]>,
): void {
	if (line.startsWith('diff --git ')) {
		state.inHunk = false;
		state.currentPath = undefined;
		return;
	}
	if (line.startsWith('@@')) {
		const start = parseHunkNewStart(line);
		if (start === undefined) state.inHunk = false;
		else state.newLine = start;
		return;
	}

	const marker = line.charAt(0);
	if (marker === '+') {
		if (state.currentPath !== undefined) {
			appendLine(linesByPath, state.currentPath, state.newLine);
		}
		state.newLine += 1;
		return;
	}
	// A '-' deletion, a "\ No newline at end of file" note, and the trailing
	// split artifact all leave the new-side counter untouched; a context line
	// (leading space) exists on both sides and advances it.
	if (marker !== '-' && marker !== '\\' && line !== '') {
		state.newLine += 1;
	}
}

function appendLine(
	linesByPath: Map<string, number[]>,
	path: string,
	line: number,
): void {
	const lines = linesByPath.get(path) ?? [];
	lines.push(line);
	linesByPath.set(path, lines);
}

/** Extracts the new-side start line from a hunk header `@@ -a,b +c,d @@`. */
function parseHunkNewStart(header: string): number | undefined {
	const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(header);
	if (match?.[1] === undefined) return undefined;
	const start = Number.parseInt(match[1], 10);
	return Number.isInteger(start) ? start : undefined;
}

/**
 * Extracts the file path from a `+++ b/path` header. Returns undefined for a
 * deleted file (`+++ /dev/null`), so its hunks contribute nothing.
 */
function parseNewPath(header: string): string | undefined {
	const raw = header.slice('+++ '.length);
	// git appends a tab + optional timestamp only with some options; strip it.
	const tabIndex = raw.indexOf('\t');
	const pathPart = tabIndex === -1 ? raw : raw.slice(0, tabIndex);
	if (pathPart === '/dev/null') return undefined;
	return pathPart.startsWith('b/') ? pathPart.slice('b/'.length) : pathPart;
}

function toRanges(lines: readonly number[]): LineRange[] {
	const sorted = [...new Set(lines)].sort((a, b) => a - b);
	const ranges: LineRange[] = [];
	for (const line of sorted) {
		const last = ranges.at(-1);
		if (last !== undefined && line === last.end + 1) {
			last.end = line;
		} else {
			ranges.push({ start: line, end: line });
		}
	}
	return ranges;
}
