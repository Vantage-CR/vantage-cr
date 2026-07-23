import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { Result, SecretsPort } from '@vantage-cr/protocol';
import { err, ok } from '@vantage-cr/protocol';
import type { LanguageModel } from 'ai';
import type { ProviderConfig } from './provider-config';
import { providerKeySecretName } from './provider-config';

/**
 * The UI-facing provider layer (ADR 0003): BYO model, keys in the OS
 * keychain, calls straight from the webview to the provider — never proxied,
 * never logged. Everything the outside world touches is injected (secrets
 * port, fetch), so the whole layer tests offline.
 */

/** Injectable fetch; providers receive it verbatim (testing, middleware). */
export type FetchLike = typeof globalThis.fetch;

export type ProviderErrorCode =
	/** No key in the keychain for this provider. */
	| 'no-key'
	/** The provider rejected the credential (401/403). */
	| 'unauthorized'
	/** The provider does not know the requested model (404). */
	| 'unknown-model'
	/** The provider was unreachable (DNS, CORS, offline). */
	| 'network'
	/** Any other provider-side failure (rate limit, 5xx, malformed reply). */
	| 'provider-error';

export type ProviderError = {
	code: ProviderErrorCode;
	message: string;
};

export type ProviderRegistry = {
	/** Stores the key in the keychain; a blank key is a caller bug. */
	saveKey(providerId: string, key: string): Promise<Result<void>>;
	hasKey(providerId: string): Promise<boolean>;
	removeKey(providerId: string): Promise<Result<void>>;
	/**
	 * Builds the AI SDK model for `config`, resolving the key from the
	 * keychain at call time. `no-key` is the only expected failure here —
	 * credential and model validity only surface once the provider is called.
	 */
	languageModel(
		config: ProviderConfig,
	): Promise<Result<LanguageModel, ProviderError>>;
};

export type ProviderRegistryInput = {
	secrets: SecretsPort;
	/** Defaults to global fetch; inject to test or intercept. */
	fetchImpl?: FetchLike;
};

export function createProviderRegistry(
	input: ProviderRegistryInput,
): ProviderRegistry {
	const { secrets, fetchImpl } = input;

	return {
		async saveKey(providerId, key) {
			// Contract, not user-input validation: the settings surface must
			// reject blank keys before calling.
			if (key.trim() === '') throw new Error('a provider key is required');
			return secrets.set(providerKeySecretName(providerId), key);
		},
		async hasKey(providerId) {
			const key = await secrets.get(providerKeySecretName(providerId));
			return key !== undefined;
		},
		removeKey(providerId) {
			return secrets.remove(providerKeySecretName(providerId));
		},
		async languageModel(config) {
			const key = await secrets.get(providerKeySecretName(config.id));
			if (key === undefined) {
				return err<ProviderError>({
					code: 'no-key',
					message: `no key stored for provider '${config.id}'`,
				});
			}
			return ok(buildModel(config, key, fetchImpl));
		},
	};
}

function buildModel(
	config: ProviderConfig,
	key: string,
	fetchImpl: FetchLike | undefined,
): LanguageModel {
	switch (config.kind) {
		case 'anthropic':
			return createAnthropic({
				apiKey: key,
				baseURL: config.baseUrl,
				fetch: fetchImpl,
				// The webview calls Anthropic directly (ADR 0003); without this
				// opt-in header the API rejects browser-origin requests.
				headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
			})(config.modelId);
		case 'openai-compatible': {
			// The schema guarantees baseUrl for this kind; re-checked because
			// the type does not carry the refinement.
			if (config.baseUrl === undefined) {
				throw new Error('openai-compatible providers require a baseUrl');
			}
			return createOpenAICompatible({
				name: config.id,
				apiKey: key,
				baseURL: config.baseUrl,
				fetch: fetchImpl,
			})(config.modelId);
		}
		case 'google':
			return createGoogleGenerativeAI({
				apiKey: key,
				baseURL: config.baseUrl,
				fetch: fetchImpl,
			})(config.modelId);
	}
}
