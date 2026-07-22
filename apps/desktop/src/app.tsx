import type { HostAdapter } from '@vantage-cr/protocol';
import { type ReactElement, useEffect, useState } from 'react';

export type AppProps = {
	host: HostAdapter;
};

type BootState =
	| { phase: 'loading' }
	| {
			phase: 'ready';
			workspacesDir: string;
			workspaces: readonly string[];
			gitVersion: string;
	  }
	| { phase: 'error'; message: string };

/**
 * Window basics for #11: boot, round-trip the adapter (workspacesDir →
 * readDir), list the workspaces, and append a boot line to `boot.log` through
 * the fs port so the acceptance run can verify the loop from outside the app.
 * The review workspace UI proper arrives with #12+.
 */
export function App({ host }: AppProps): ReactElement {
	const [state, setState] = useState<BootState>({ phase: 'loading' });

	useEffect(() => {
		let cancelled = false;
		void bootThroughAdapter(host).then((next) => {
			if (!cancelled) setState(next);
		});
		return () => {
			cancelled = true;
		};
	}, [host]);

	if (state.phase === 'loading') return <main>Starting…</main>;
	if (state.phase === 'error') {
		return (
			<main>
				<h1>Vantage CR</h1>
				<p role="alert">Adapter error: {state.message}</p>
			</main>
		);
	}
	return (
		<main>
			<h1>Vantage CR</h1>
			<p>
				<code>{state.gitVersion}</code>
			</p>
			<p>
				Workspaces in <code>{state.workspacesDir}</code>:
			</p>
			{state.workspaces.length === 0 ? (
				<p>No workspaces yet.</p>
			) : (
				<ul>
					{state.workspaces.map((name) => (
						<li key={name}>{name}</li>
					))}
				</ul>
			)}
		</main>
	);
}

/** The adapter round-trip; exported for direct unit testing. */
export async function bootThroughAdapter(
	host: HostAdapter,
): Promise<BootState> {
	try {
		const workspacesDir = await host.workspacesDir();
		const listed = await host.fs.readDir(workspacesDir);
		if (!listed.ok) return { phase: 'error', message: listed.error.message };
		// Dot-entries (like the boot log itself) are not workspaces.
		const workspaces = listed.value
			.filter((name) => !name.startsWith('.'))
			.sort();
		// Round-trips the scoped-git shell permission alongside the fs ports.
		const git = await host.git.run(workspacesDir, ['--version']);
		const gitVersion = git.ok
			? git.value.trim()
			: `unavailable: ${git.error.message}`;
		await host.fs.appendTextFile(
			`${workspacesDir}/.boot.log`,
			`booted; ${workspaces.length} workspace(s); ${gitVersion}\n`,
		);
		return { phase: 'ready', workspacesDir, workspaces, gitVersion };
	} catch (error) {
		return {
			phase: 'error',
			message: error instanceof Error ? error.message : String(error),
		};
	}
}
