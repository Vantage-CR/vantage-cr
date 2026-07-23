/**
 * biome-ignore-all lint/style/useNamingConvention: fixtures mirror provider
 * wire formats (snake_case fields), which are not ours to rename.
 */
import type { SecretsPort } from '@vantage-cr/protocol';
import { ok } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import { probeProvider } from './probe';
import type { ProviderConfig } from './provider-config';
import { PROVIDER_KINDS, providerConfigSchema } from './provider-config';
import type { FetchLike } from './provider-registry';
import { createProviderRegistry } from './provider-registry';

// ---------------------------------------------------------------------------
// offline fakes
// ---------------------------------------------------------------------------

type FakeSecrets = SecretsPort & { store: Map<string, string> };

function makeSecrets(): FakeSecrets {
	const store = new Map<string, string>();
	return {
		store,
		async get(key) {
			return store.get(key);
		},
		async set(key, value) {
			store.set(key, value);
			return ok(undefined);
		},
		async remove(key) {
			store.delete(key);
			return ok(undefined);
		},
	};
}

type CapturedRequest = {
	url: string;
	headers: Record<string, string>;
	body: string;
};

function capturingFetch(respond: (url: string) => Response): {
	calls: CapturedRequest[];
	fetchImpl: FetchLike;
} {
	const calls: CapturedRequest[] = [];
	const fetchImpl: FetchLike = async (input, init) => {
		const request = new Request(input, init);
		calls.push({
			url: request.url,
			headers: Object.fromEntries(request.headers.entries()),
			body: await request.text(),
		});
		return respond(request.url);
	};
	return { calls, fetchImpl };
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' },
	});
}

const ANTHROPIC_OK = {
	id: 'msg_1',
	type: 'message',
	role: 'assistant',
	model: 'claude-test',
	content: [{ type: 'text', text: 'ok' }],
	stop_reason: 'end_turn',
	stop_sequence: null,
	usage: { input_tokens: 1, output_tokens: 1 },
};

const OPENAI_OK = {
	id: 'c1',
	object: 'chat.completion',
	created: 1,
	model: 'router-model',
	choices: [
		{
			index: 0,
			message: { role: 'assistant', content: 'ok' },
			finish_reason: 'stop',
		},
	],
	usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
};

const GOOGLE_OK = {
	candidates: [
		{
			content: { role: 'model', parts: [{ text: 'ok' }] },
			finishReason: 'STOP',
		},
	],
	usageMetadata: {
		promptTokenCount: 1,
		candidatesTokenCount: 1,
		totalTokenCount: 2,
	},
};

const ANTHROPIC_CONFIG: ProviderConfig = {
	id: 'my-anthropic',
	kind: 'anthropic',
	label: 'Claude',
	modelId: 'claude-test',
};

const OPENAI_CONFIG: ProviderConfig = {
	id: 'my-router',
	kind: 'openai-compatible',
	label: 'Router',
	modelId: 'router-model',
	baseUrl: 'https://router.example/v1',
};

const GOOGLE_CONFIG: ProviderConfig = {
	id: 'my-google',
	kind: 'google',
	label: 'Gemini',
	modelId: 'gemini-test',
};

function tickingClock(): () => number {
	const ticks = [1000, 1250];
	return () => ticks.shift() ?? 2000;
}

// ---------------------------------------------------------------------------
// tests
// ---------------------------------------------------------------------------

describe('provider config schema', () => {
	it('requires a baseUrl for openai-compatible providers', () => {
		const parsed = providerConfigSchema.safeParse({
			id: 'r',
			kind: 'openai-compatible',
			label: 'Router',
			modelId: 'm',
		});
		expect(parsed.success).toBe(false);
	});

	it('accepts the three provider kinds', () => {
		for (const config of [ANTHROPIC_CONFIG, OPENAI_CONFIG, GOOGLE_CONFIG]) {
			expect(providerConfigSchema.safeParse(config).success).toBe(true);
		}
	});

	it('PROVIDER_KINDS stays exhaustive over the schema union', () => {
		expect(providerConfigSchema.options).toHaveLength(PROVIDER_KINDS.length);
	});
});

describe('key storage round-trip', () => {
	it('save → has → remove goes through the injected keychain, namespaced', async () => {
		const secrets = makeSecrets();
		const registry = createProviderRegistry({ secrets });

		await registry.saveKey('my-anthropic', 'sk-test');
		expect(secrets.store.get('provider-key:my-anthropic')).toBe('sk-test');
		expect(await registry.hasKey('my-anthropic')).toBe(true);

		await registry.removeKey('my-anthropic');
		expect(await registry.hasKey('my-anthropic')).toBe(false);
	});

	it('a blank key is a caller bug', async () => {
		const registry = createProviderRegistry({ secrets: makeSecrets() });
		await expect(registry.saveKey('p', '  ')).rejects.toThrow(
			'a provider key is required',
		);
	});
});

describe('probe — the key reaches the provider directly', () => {
	it('acceptance: a configured key round-trips the keychain onto an Anthropic request', async () => {
		const secrets = makeSecrets();
		const { calls, fetchImpl } = capturingFetch(() =>
			jsonResponse(ANTHROPIC_OK),
		);
		const registry = createProviderRegistry({ secrets, fetchImpl });

		await registry.saveKey('my-anthropic', 'sk-test');
		const report = await probeProvider({
			registry,
			config: ANTHROPIC_CONFIG,
			now: tickingClock(),
		});

		expect(report).toEqual({
			ok: true,
			value: { modelId: 'claude-test', latencyMs: 250 },
		});
		const request = calls[0];
		// Direct to the provider host — no proxy in between (ADR 0003).
		expect(request?.url).toBe('https://api.anthropic.com/v1/messages');
		expect(request?.headers['x-api-key']).toBe('sk-test');
		expect(request?.headers['anthropic-dangerous-direct-browser-access']).toBe(
			'true',
		);
	});

	it('openai-compatible: bearer auth against the configured base URL', async () => {
		const secrets = makeSecrets();
		const { calls, fetchImpl } = capturingFetch(() => jsonResponse(OPENAI_OK));
		const registry = createProviderRegistry({ secrets, fetchImpl });

		await registry.saveKey('my-router', 'or-key');
		const report = await probeProvider({ registry, config: OPENAI_CONFIG });

		expect(report.ok).toBe(true);
		const request = calls[0];
		expect(request?.url).toBe('https://router.example/v1/chat/completions');
		expect(request?.headers.authorization).toBe('Bearer or-key');
	});

	it('google: key header on the generateContent endpoint', async () => {
		const secrets = makeSecrets();
		const { calls, fetchImpl } = capturingFetch(() => jsonResponse(GOOGLE_OK));
		const registry = createProviderRegistry({ secrets, fetchImpl });

		await registry.saveKey('my-google', 'g-key');
		const report = await probeProvider({ registry, config: GOOGLE_CONFIG });

		expect(report.ok).toBe(true);
		const request = calls[0];
		expect(request?.url).toContain('gemini-test');
		expect(request?.headers['x-goog-api-key']).toBe('g-key');
	});
});

describe('probe — classified expected failures, never throws', () => {
	it('missing key: no-key, and the provider is never contacted', async () => {
		const { calls, fetchImpl } = capturingFetch(() =>
			jsonResponse(ANTHROPIC_OK),
		);
		const registry = createProviderRegistry({
			secrets: makeSecrets(),
			fetchImpl,
		});
		const report = await probeProvider({ registry, config: ANTHROPIC_CONFIG });
		expect(report).toMatchObject({ ok: false, error: { code: 'no-key' } });
		expect(calls).toEqual([]);
	});

	it('401 → unauthorized; 404 → unknown-model; 429 → rate-limited; unreachable → network', async () => {
		const secrets = makeSecrets();
		const cases: readonly {
			respond: FetchLike;
			code: string;
		}[] = [
			{
				respond: async () =>
					jsonResponse(
						{
							type: 'error',
							error: { type: 'authentication_error', message: 'bad key' },
						},
						401,
					),
				code: 'unauthorized',
			},
			{
				respond: async () =>
					jsonResponse(
						{
							type: 'error',
							error: { type: 'not_found_error', message: 'no model' },
						},
						404,
					),
				code: 'unknown-model',
			},
			{
				respond: async () =>
					jsonResponse(
						{
							type: 'error',
							error: { type: 'rate_limit_error', message: 'slow down' },
						},
						429,
					),
				code: 'rate-limited',
			},
			{
				respond: async () => {
					throw new TypeError('fetch failed');
				},
				code: 'network',
			},
		];
		for (const { respond, code } of cases) {
			const registry = createProviderRegistry({ secrets, fetchImpl: respond });
			await registry.saveKey('my-anthropic', 'sk-test');
			const report = await probeProvider({
				registry,
				config: ANTHROPIC_CONFIG,
			});
			expect(report).toMatchObject({ ok: false, error: { code } });
		}
	});
});
