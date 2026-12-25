import type { ContentPlugin, ContentPluginContext, ContentPluginMessage } from "@brinfolio/core/plugins/contracts";
import type { MediaAttachment } from "@brinfolio/core/shared/media-attachments";
import { relayDiagnose } from "./diagnose";
import { relayChooseModel, relayChoosePower, relayConnection, relayModels, relaySend, relayState } from "./relay";

const webRelayContentPlugin: ContentPlugin = {
  id: "web-relay",
  name: "Relais web (navigateur)",
  provides: ["engine"],
  handleMessage(message: ContentPluginMessage, context: ContentPluginContext): Promise<unknown> | undefined {
    if (message.type === "ARCHIVIST_RELAY_CONNECTION") {
      return Promise.resolve(relayConnection(context.provider));
    }
    if (message.type === "ARCHIVIST_RELAY_DIAGNOSE") {
      return relayDiagnose(context.provider, () => context.extractMessages()).then(report => ({ report }));
    }
    if (message.type === "ARCHIVIST_RELAY_MODELS") {
      return relayModels(context.provider);
    }
    if (message.type === "ARCHIVIST_RELAY_POWER") {
      const label = typeof message.label === "string" ? message.label : "";
      const index = typeof message.index === "number" ? message.index : 0;
      return relayChoosePower(context.provider, label, index).then(current => ({ current: current ?? null }));
    }
    if (message.type === "ARCHIVIST_RELAY_MODEL") {
      const label = typeof message.label === "string" ? message.label : "";
      return relayChooseModel(context.provider, label).then(current => ({ current: current ?? null }));
    }
    if (message.type === "ARCHIVIST_RELAY_STATE") {
      return relayState(context.provider, () => context.extractMessages(), context.conversationKey());
    }
    if (message.type === "ARCHIVIST_RELAY_SEND") {
      if (context.isExportRunning()) {
        return Promise.reject(new Error("Une mise à jour est en cours dans cet onglet."));
      }
      const text = typeof message.text === "string" ? message.text : "";
      const attachments = Array.isArray(message.attachments) ? (message.attachments as MediaAttachment[]) : undefined;
      return relaySend(context.provider, text, async () => (await context.extractMessages()).length, attachments);
    }
    return undefined;
  }
};

export default webRelayContentPlugin;
