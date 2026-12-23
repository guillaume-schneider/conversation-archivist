import { buildDiagnostics } from "../capture/diagnostics";
import type { StoredArchive } from "./schema";

/** Rebuild the message list and its dependent records from verified, ordered local ids. */
export function retainMessages(archive: StoredArchive, order: string[]): void {
  const messages = new Map(archive.messages.map(message => [message.id, message]));
  const kept = new Set(order);
  if (!order.length || kept.size !== order.length || messages.size !== archive.messages.length || order.some(id => !messages.has(id))) {
    throw new Error("Liste de messages incompatible avec l’archive.");
  }
  const removed = new Set([...messages.keys()].filter(id => !kept.has(id)));
  if (removed.size) archive.foreignMessageIds = [...new Set([...(archive.foreignMessageIds ?? []), ...removed])];
  archive.messages = order.map((id, index) => ({ ...messages.get(id)!, index }));
  const belongs = (item: { messageId?: string }) => !item.messageId || !removed.has(item.messageId);
  archive.sources = archive.sources.filter(belongs);
  archive.attachments = archive.attachments.filter(belongs);
  archive.artifacts = archive.artifacts.filter(belongs);
  archive.revisions = archive.revisions.filter(belongs);
  const oldWarnings = archive.diagnostics.warnings.filter(item => !item.messageId);
  archive.diagnostics = buildDiagnostics(archive.provider, archive);
  for (const item of oldWarnings) {
    if (!archive.diagnostics.warnings.some(w => w.code === item.code)) archive.diagnostics.warnings.push(item);
  }
  if (archive.diagnostics.warnings.length) archive.diagnostics.status = "partial";
}

interface ExportNode { parent: string | null; message?: { id: string } | null }

export const CHATGPT_REFERENCE = "chatgptRepairReferenceV1";
export interface RepairIndex {
  threads: Map<string, { members: Set<string>; order: string[] | undefined }>;
  known: Set<string>;
}

/** ChatGPT's conversations.json supplies both conversation membership and parent links.
 * A missing id alone proves nothing: only discard it if another conversation owns it. */
export function indexReference(data: unknown): RepairIndex {
  if (!Array.isArray(data)) throw new Error("Sélectionnez le fichier conversations.json de l’export ChatGPT.");
  const threads: RepairIndex["threads"] = new Map();
  const known = new Set<string>();
  for (const row of data) {
    const id = row?.conversation_id ?? row?.id;
    if (typeof id !== "string" || !row.mapping || typeof row.mapping !== "object" || typeof row.current_node !== "string") continue;
    const nodes: Record<string, ExportNode> = row.mapping;
    const members = new Set<string>();
    for (const node of Object.values(nodes)) {
      if (typeof node?.message?.id !== "string") continue;
      const key = "chatgpt-" + node.message.id;
      members.add(key);
      known.add(key);
    }
    const key = "chatgpt:" + id;
    if (threads.has(key)) throw new Error("La référence contient deux entrées pour la même conversation.");
    threads.set(key, { members, order: branchOrder(nodes, row.current_node) });
  }
  if (!threads.size) throw new Error("Aucune conversation ChatGPT identifiable dans ce fichier.");
  return { threads, known };
}

function branchOrder(nodes: Record<string, ExportNode>, leaf: string): string[] | undefined {
  const seen = new Set<string>();
  const order: string[] = [];
  for (let at: string | null = leaf; at !== null;) {
    const node: ExportNode | undefined = nodes[at];
    if (!node || seen.has(at) || !(node.parent === null || typeof node.parent === "string")) return undefined;
    seen.add(at);
    if (typeof node.message?.id === "string") order.push("chatgpt-" + node.message.id);
    at = node.parent;
  }
  return order.reverse();
}

export function verifiedOrder(index: RepairIndex, key: string, ids: string[]): string[] | undefined {
  const thread = index.threads.get(key);
  if (!thread?.order) return undefined;
  const local = new Set(ids);
  if (local.size !== ids.length) return undefined;
  const order = thread.order.filter(id => local.has(id));
  const kept = new Set(order);
  if (!kept.size || kept.size !== order.length) return undefined;
  for (const id of local) {
    if (!kept.has(id) && (!index.known.has(id) || thread.members.has(id))) return undefined;
  }
  return order;
}

export function verifyArchive(index: RepairIndex, archive: StoredArchive): "unverified" | "unchanged" | "repaired" {
  const ids = archive.messages.map(m => m.id);
  const order = verifiedOrder(index, archive.key, ids);
  if (!order) return "unverified";
  if (order.length === ids.length && order.every((id, i) => ids[i] === id)) return "unchanged";
  retainMessages(archive, order);
  return "repaired";
}
