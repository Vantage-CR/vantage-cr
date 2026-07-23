import { z } from 'zod';

/**
 * Non-secret provider configuration (ADR 0003). The API key is deliberately
 * NOT part of this shape — it lives in the OS keychain under
 * `providerKeySecretName(id)` and is resolved through the HostAdapter secrets
 * port at call time, so config files can sync freely without ever carrying a
 * credential.
 */

export const PROVIDER_KINDS = [
	'anthropic',
	'openai-compatible',
	'google',
] as const;

export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export const providerConfigSchema = z
	.object({
		/** Stable identifier; also keys the keychain entry. */
		id: z.string().min(1),
		kind: z.enum(PROVIDER_KINDS),
		/** Human-readable name shown in the picker. */
		label: z.string().min(1),
		/** Model to use, in the provider's own naming. */
		modelId: z.string().min(1),
		/**
		 * Endpoint base. Required for openai-compatible (there is no default
		 * host: OpenRouter, Ollama, vLLM, … all differ); optional override for
		 * the others.
		 */
		baseUrl: z.url().optional(),
	})
	.refine(
		(config) =>
			config.kind !== 'openai-compatible' || config.baseUrl !== undefined,
		{ message: 'openai-compatible providers require a baseUrl' },
	);

export type ProviderConfig = z.infer<typeof providerConfigSchema>;

/** The keychain entry name for a provider's API key. */
export function providerKeySecretName(providerId: string): string {
	if (providerId.trim() === '') throw new Error('providerId is required');
	return `provider-key:${providerId}`;
}
