import plugins from "virtual:brinfolio-plugins/library";
import { pluginRegistry } from "./registry";

let initialised = false;

/** Registers every library plugin selected for this build into the core registry. */
export function initLibraryPlugins(): void {
  if (initialised) return;
  initialised = true;
  for (const plugin of plugins) {
    pluginRegistry.registerLibraryPlugin(plugin);
  }
}

initLibraryPlugins();
