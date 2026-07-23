import { z } from 'zod';

/**
 * Non-secret provider configuration (ADR 0003). The API key is deliberately
 * NOT part of this shape — it lives in the OS keychain under
 * `providerKeySecretName(id)` and is resolved through the HostAdapter secrets
 * port at call time, so config files can sync freely without ever carrying a
 * credential.
 *
 * A discriminated union per kind so the per-kind invariants are compile
 * errors, not runtime throws: openai-compatible REQUIRES a baseUrl (there is
 * no default host — OpenRouter, Ollama, vLLM all differ), the others take it
 * as an optional override.
 */

export const PROVIDER_KINDS = [
	'anthropic',
	'openai-compatible',
	'google',
] as const;

export type ProviderKind = (typeof PROVIDER_KINDS)[number];

const providerConfigBase = {
	/** Stable identifier; also keys the keychain entry. */
	id: z.string().min(1),
	/** Human-readable name shown in the picker. */
	label: z.string().min(1),
	/** Model to use, in the provider's own naming. */
	modelId: z.string().min(1),
};

export const providerConfigSchema = z.discriminatedUnion('kind', [
	z.object({
		...providerConfigBase,
		kind: z.literal('anthropic'),
		baseUrl: z.url().optional(),
	}),
	z.object({
		...providerConfigBase,
		kind: z.literal('openai-compatible'),
		baseUrl: z.url(),
	}),
	z.object({
		...providerConfigBase,
		kind: z.literal('google'),
		baseUrl: z.url().optional(),
	}),
]);

export type ProviderConfig = z.infer<typeof providerConfigSchema>;

/** The keychain entry name for a provider's API key. */
export function providerKeySecretName(providerId: string): string {
	if (providerId.trim() === '') throw new Error('providerId is required');
	return `provider-key:${providerId}`;
}
