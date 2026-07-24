import { describe, expect, it } from 'vitest';
import {
	canPeekBack,
	canPeekForward,
	currentPeek,
	EMPTY_PEEK_STACK,
	type PeekEntry,
	peekBack,
	peekForward,
	pushPeek,
} from './peek-stack';

function entry(name: string): PeekEntry {
	return {
		path: `${name}.ts`,
		symbolName: name,
		range: { start: 1, end: 5 },
		source: 'definition',
	};
}

describe('peek stack — vim jumplist semantics', () => {
	it('starts closed with nothing to navigate', () => {
		expect(currentPeek(EMPTY_PEEK_STACK)).toBeUndefined();
		expect(canPeekBack(EMPTY_PEEK_STACK)).toBe(false);
		expect(canPeekForward(EMPTY_PEEK_STACK)).toBe(false);
	});

	it('push displays the entry; back closes; forward re-opens the history', () => {
		const one = pushPeek(EMPTY_PEEK_STACK, entry('a'));
		expect(currentPeek(one)?.symbolName).toBe('a');

		const closed = peekBack(one);
		expect(currentPeek(closed)).toBeUndefined();
		expect(canPeekForward(closed)).toBe(true);

		const reopened = peekForward(closed);
		expect(currentPeek(reopened)?.symbolName).toBe('a');
	});

	it('a new push truncates forward history', () => {
		const two = pushPeek(pushPeek(EMPTY_PEEK_STACK, entry('a')), entry('b'));
		const backAtA = peekBack(two);
		expect(currentPeek(backAtA)?.symbolName).toBe('a');

		const pushed = pushPeek(backAtA, entry('c'));
		expect(pushed.entries.map((e) => e.symbolName)).toEqual(['a', 'c']);
		expect(currentPeek(pushed)?.symbolName).toBe('c');
		expect(canPeekForward(pushed)).toBe(false);
	});

	it('push from closed truncates the entire retained history', () => {
		const closed = peekBack(pushPeek(EMPTY_PEEK_STACK, entry('a')));
		const pushed = pushPeek(closed, entry('b'));
		expect(pushed.entries.map((e) => e.symbolName)).toEqual(['b']);
		expect(pushed.index).toBe(0);
	});

	it('back and forward are clamped at the ends', () => {
		const one = pushPeek(EMPTY_PEEK_STACK, entry('a'));
		expect(peekForward(one)).toBe(one);
		expect(peekBack(peekBack(one))).toEqual({
			entries: one.entries,
			index: -1,
		});
	});
});
