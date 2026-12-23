/** Browser-facing providers, with the exact origins the extension may communicate with. */
export const webProviders = {
  chatgpt: { name: "ChatGPT", home: "https://chatgpt.com/", path: /^\/(?:g\/[^/]+\/)?c\/([\w-]+)/ },
  claude: { name: "Claude", home: "https://claude.ai/new", path: /^\/chat\/([\w-]+)/ },
  gemini: { name: "Gemini", home: "https://gemini.google.com/app", path: /^\/(?:u\/\d+\/)?(?:app|gem\/[^/]+)\/([\w-]+)/ },
  deepseek: { name: "DeepSeek", home: "https://chat.deepseek.com/", path: /^\/a\/chat\/s\/([\w-]+)(?:\/|$)/ },
  perplexity: { name: "Perplexity", home: "https://www.perplexity.ai/", path: /^\/search\/([\w-]+)(?:\/|$)/ },
  mistral: { name: "Mistral", home: "https://chat.mistral.ai/chat", path: /^\/chat\/(?!new(?:\/|$)|projects(?:\/|$))([\w-]+)(?:\/|$)/ }
} as const;

export type Site = keyof typeof webProviders;
export const webSites = Object.keys(webProviders) as Site[];
export const sites = Object.fromEntries(webSites.map(site => [site, webProviders[site].name])) as Record<Site, string>;
export const siteHomes = Object.fromEntries(webSites.map(site => [site, webProviders[site].home])) as Record<Site, string>;
export const siteOrigins = Object.fromEntries(webSites.map(site => [site, new URL(siteHomes[site]).origin])) as Record<Site, string>;

export function isSite(value: string): value is Site {
  return Object.hasOwn(webProviders, value);
}

export function siteForOrigin(origin: string): Site | undefined {
  return webSites.find(site => siteOrigins[site] === origin);
}
