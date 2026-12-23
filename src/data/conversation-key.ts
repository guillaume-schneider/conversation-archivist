import type { Provider } from "./schema";
import { isSite, webProviders } from "../shared/web-providers";

/** Identifies a conversation across visits from its address. A new chat has no id yet. */
export function conversationKey(provider: Provider, url: string): string | undefined {
  if (!isSite(provider)) return undefined;
  const id = URL.parse(url)?.pathname.match(webProviders[provider].path)?.[1];
  return id ? provider + ":" + id : undefined;
}
