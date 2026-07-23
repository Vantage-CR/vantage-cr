import {
	type CSSProperties,
	type ReactElement,
	useEffect,
	useState,
} from 'react';
import type { KeymapState } from './use-keymap';

/**
 * The which-key popup: after a short delay on a pending prefix, lists the
 * available continuations — only what the current context allows, so an
 * absent chord tells the reviewer the action does not apply. Entries are
 * clickable for mouse parity.
 */
export type WhichKeyProps = {
	pending: KeymapState;
	/**
	 * Fires the continuation as if its key were pressed (mouse parity).
	 * Dispatch a KeyboardEvent to the SAME target `useKeymap` listens on —
	 * the engine re-checks availability, so a stale pick safely cancels.
	 */
	onPick: (key: string) => void;
	/** Reveal delay in ms; tests pass 0. */
	delayMs?: number;
};

export function WhichKey({
	pending,
	onPick,
	delayMs = 400,
}: WhichKeyProps): ReactElement | undefined {
	const isPending = pending.prefix.length > 0;
	const [revealed, setRevealed] = useState(false);

	useEffect(() => {
		if (!isPending) {
			setRevealed(false);
			return;
		}
		if (delayMs === 0) {
			setRevealed(true);
			return;
		}
		const timer = setTimeout(() => setRevealed(true), delayMs);
		return () => clearTimeout(timer);
	}, [isPending, delayMs]);

	if (!isPending || !revealed) return undefined;
	return (
		<dialog open aria-label="Available keys" style={POPUP_STYLE}>
			<p style={PREFIX_STYLE}>{pending.prefix.join(' ')}</p>
			<ul style={LIST_STYLE}>
				{pending.available.map((continuation) => (
					<li key={continuation.key}>
						<button
							type="button"
							onClick={() => onPick(continuation.key)}
							style={ENTRY_STYLE}
						>
							<kbd style={KBD_STYLE}>{continuation.key}</kbd>
							<span>{continuation.label}</span>
						</button>
					</li>
				))}
			</ul>
		</dialog>
	);
}

const POPUP_STYLE: CSSProperties = {
	position: 'fixed',
	bottom: '2rem',
	left: '50%',
	transform: 'translateX(-50%)',
	margin: 0,
	padding: '0.5rem 0.75rem',
	border: '1px solid #444',
	borderRadius: 6,
	background: '#1e2228',
	color: '#e8e8e8',
};

const PREFIX_STYLE: CSSProperties = {
	margin: '0 0 0.4rem',
	opacity: 0.7,
	fontFamily: 'monospace',
};

const LIST_STYLE: CSSProperties = {
	listStyle: 'none',
	display: 'flex',
	gap: '0.75rem',
	margin: 0,
	padding: 0,
};

const ENTRY_STYLE: CSSProperties = {
	display: 'flex',
	gap: '0.4rem',
	alignItems: 'baseline',
	border: 'none',
	background: 'transparent',
	color: 'inherit',
	font: 'inherit',
	cursor: 'pointer',
};

const KBD_STYLE: CSSProperties = {
	padding: '0 0.3rem',
	border: '1px solid #555',
	borderRadius: 3,
	fontFamily: 'monospace',
};
