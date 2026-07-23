import type { Result } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import { APICallError, generateText } from 'ai';
import type { ProviderConfig } from './provider-config';
import type { ProviderError, ProviderRegistry } from './provider-registry';

/**
 * The model probe: one minimal generation against the configured provider to
 * prove the key + model actually work, before any real review session relies
 * on them. Expected failures (missing key, bad credential, unknown model,
 * unreachable host) come back as classified Results — a probe never throws
 * on provider behavior.
 */

export type ProbeReport = {
	modelId: string;
	latencyMs: number;
};

export type ProbeInput = {
	registry: ProviderRegistry;
	config: ProviderConfig;
	/** Injectable clock for deterministic latency in tests. */
	now?: () => number;
};

export async function probeProvider(
	input: ProbeInput,
): Promise<Result<ProbeReport, ProviderError>> {
	const { registry, config } = input;
	const now = input.now ?? Date.now;

	const model = await registry.languageModel(config);
	if (!model.ok) return model;

	const startedAt = now();
	try {
		await generateText({
			model: model.value,
			prompt: 'ping',
			maxOutputTokens: 1,
		});
	} catch (error) {
		return err(classifyProbeError(error));
	}
	return ok({ modelId: config.modelId, latencyMs: now() - startedAt });
}

function classifyProbeError(error: unknown): ProviderError {
	if (APICallError.isInstance(error)) {
		const status = error.statusCode;
		if (status === 401 || status === 403) {
			return { code: 'unauthorized', message: error.message };
		}
		if (status === 404) {
			return { code: 'unknown-model', message: error.message };
		}
		return { code: 'provider-error', message: error.message };
	}
	// fetch rejections (DNS, CORS, offline) surface as TypeError; anything
	// else unknown is still a provider-side failure, not a caller bug.
	if (error instanceof TypeError) {
		return { code: 'network', message: error.message };
	}
	return {
		code: 'provider-error',
		message: error instanceof Error ? error.message : String(error),
	};
}
