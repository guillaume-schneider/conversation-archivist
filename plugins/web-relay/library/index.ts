import { relayEngine } from "@brinfolio/core/engines/engine";
import type { EnginePlugin, LibraryPlugin } from "@brinfolio/core/plugins/contracts";
import { siteHomes, sites, type Site } from "@brinfolio/core/shared/web-providers";
import { RelaySession } from "./relay-session";

export const webRelayEnginePlugin: EnginePlugin = {
  id: "web-relay",
  name: "Relais web",
  kind: "relay",
  implicitEngines: () => (Object.keys(sites) as Site[]).map(relayEngine),
  newConversationUrls: siteHomes,
  canAnswer: engine => engine.kind === "relay" && !!engine.site && Object.hasOwn(siteHomes, engine.site),
  openSession: target => new RelaySession(target),
  freshSession: provider => RelaySession.fresh(provider),
  async checkConnection(site) {
    const session = RelaySession.fresh(site);
    try {
      return await session.checkConnection();
    } finally {
      await session.end().catch(() => {});
    }
  }
};

const webRelayLibraryPlugin: LibraryPlugin = {
  id: "web-relay",
  name: "Relais web (navigateur)",
  provides: ["engine"],
  setup(registry) {
    registry.registerEnginePlugin(webRelayEnginePlugin);
  }
};

export default webRelayLibraryPlugin;
