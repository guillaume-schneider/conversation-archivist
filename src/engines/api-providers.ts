/**
 * Known API providers whose origins are allowed directly from the extension page (CSP / manifest).
 * Shared keys are stored per provider id on this device only (see engines/keys.ts), while each
 * engine may still override its key individually.
 */

export type ApiProviderId = "anthropic" | "openai" | "mistral" | "openrouter" | "groq" | "deepseek" | "xai" | "gemini";

export interface ApiProviderSpec {
  id: ApiProviderId;
  label: string;
  origin: string;
  defaultUrl: string;
  kind: "openai" | "anthropic";
  placeholder: string;
}

export const API_PROVIDERS: readonly ApiProviderSpec[] = [
  { id: "anthropic", label: "Anthropic (Claude)", origin: "https://api.anthropic.com", defaultUrl: "https://api.anthropic.com/v1", kind: "anthropic", placeholder: "sk-ant-…" },
  { id: "openai", label: "OpenAI", origin: "https://api.openai.com", defaultUrl: "https://api.openai.com/v1", kind: "openai", placeholder: "sk-…" },
  { id: "mistral", label: "Mistral", origin: "https://api.mistral.ai", defaultUrl: "https://api.mistral.ai/v1", kind: "openai", placeholder: "Clé Mistral…" },
  { id: "openrouter", label: "OpenRouter", origin: "https://openrouter.ai", defaultUrl: "https://openrouter.ai/api/v1", kind: "openai", placeholder: "sk-or-…" },
  { id: "groq", label: "Groq", origin: "https://api.groq.com", defaultUrl: "https://api.groq.com/openai/v1", kind: "openai", placeholder: "gsk_…" },
  { id: "deepseek", label: "DeepSeek", origin: "https://api.deepseek.com", defaultUrl: "https://api.deepseek.com/v1", kind: "openai", placeholder: "sk-…" },
  { id: "xai", label: "xAI (Grok)", origin: "https://api.x.ai", defaultUrl: "https://api.x.ai/v1", kind: "openai", placeholder: "xai-…" },
  { id: "gemini", label: "Google (Gemini)", origin: "https://generativelanguage.googleapis.com", defaultUrl: "https://generativelanguage.googleapis.com/v1beta/openai", kind: "openai", placeholder: "AIza…" }
];

export function apiProviderById(id: string | undefined): ApiProviderSpec | undefined {
  return id ? API_PROVIDERS.find(provider => provider.id === id) : undefined;
}

export function apiProviderForUrl(url: string | undefined): ApiProviderSpec | undefined {
  const origin = URL.parse(url ?? "")?.origin;
  return origin ? API_PROVIDERS.find(provider => provider.origin === origin) : undefined;
}

export function openAiApiProviders(): ApiProviderSpec[] {
  return API_PROVIDERS.filter(provider => provider.kind === "openai");
}
