import plugins from "virtual:brinfolio-plugins/content";
import type { ContentPlugin, ContentPluginContext, ContentPluginMessage } from "./contracts";

const registered: ContentPlugin[] = [...plugins];

/** Dispatches a content-script message to the first plugin that handles it; undefined if none does. */
export function dispatchContentPluginMessage(
  message: ContentPluginMessage,
  context: ContentPluginContext
): Promise<unknown> | undefined {
  for (const plugin of registered) {
    const handled = plugin.handleMessage(message, context);
    if (handled !== undefined) return handled;
  }
  return undefined;
}

export function contentPlugins(): readonly ContentPlugin[] {
  return registered;
}
