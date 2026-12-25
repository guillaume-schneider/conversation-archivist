import { buildDiagnostics } from "../capture/diagnostics";
import type { ArchivedAttachment, ArchivedMessage, ConversationArchive, StoredArchive } from "./schema";

export type IssueSeverity = "warning" | "error";

export interface IntegrityIssue {
  code:
    | "empty"
    | "capture-failed"
    | "capture-partial"
    | "duplicate-ids"
    | "empty-messages"
    | "broken-order"
    | "failed-media"
    | "partial-coverage";
  severity: IssueSeverity;
  label: string;
}

export interface LocalAuditReport {
  key: string;
  status: "ok" | "warning" | "corrupted";
  issues: IntegrityIssue[];
}

export interface SiteComparison {
  key: string;
  status: "ok" | "diverged" | "unsafe";
  safeToRepair: boolean;
  missingOnLocal: number;
  extraOnLocal: number;
  modified: number;
  reordered: boolean;
  localCount: number;
  siteCount: number;
  summary: string;
  reason?: string;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Fast, offline integrity audit of a stored archive. */
export function auditArchive(archive: StoredArchive): LocalAuditReport {
  const issues: IntegrityIssue[] = [];

  if (!archive.messages.length) {
    issues.push({ code: "empty", severity: "error", label: "Aucun message enregistré" });
  }

  if (archive.diagnostics.status === "failed") {
    issues.push({ code: "capture-failed", severity: "error", label: "Capture marquée en échec" });
  } else if (archive.diagnostics.status === "partial" || archive.diagnostics.warnings.length > 0) {
    const count = archive.diagnostics.warnings.length;
    issues.push({
      code: "capture-partial",
      severity: "warning",
      label: count ? `Capture partielle (${count} avertissement${count > 1 ? "s" : ""})` : "Capture partielle"
    });
  }

  const seenIds = new Set<string>();
  let duplicateIds = 0;
  let emptyMessages = 0;
  let brokenOrder = false;
  for (let i = 0; i < archive.messages.length; i++) {
    const message = archive.messages[i]!;
    if (seenIds.has(message.id)) duplicateIds++;
    else seenIds.add(message.id);
    if (message.index !== i) brokenOrder = true;
    const hasContent = normalizeText(message.text).length > 0 || message.attachmentRefs.length > 0 || message.artifactRefs.length > 0;
    if (!hasContent) emptyMessages++;
  }

  if (duplicateIds > 0) {
    issues.push({
      code: "duplicate-ids",
      severity: "error",
      label: `${duplicateIds} identifiant${duplicateIds > 1 ? "s" : ""} de message en double`
    });
  }
  if (emptyMessages > 0) {
    issues.push({
      code: "empty-messages",
      severity: "warning",
      label: `${emptyMessages} message${emptyMessages > 1 ? "s vides" : " vide"}`
    });
  }
  if (brokenOrder) {
    issues.push({ code: "broken-order", severity: "warning", label: "Numérotation des messages incohérente" });
  }

  const failedMedia = archive.attachments.filter(item => item.status === "failed").length;
  if (failedMedia > 0) {
    issues.push({
      code: "failed-media",
      severity: "warning",
      label: `${failedMedia} média${failedMedia > 1 ? "s non téléchargés" : " non téléchargé"}`
    });
  }

  const reason = archive.diagnostics.coverage?.reason ?? "";
  if (reason && /timeout|stopped|limit|partial|aborted/i.test(reason)) {
    issues.push({ code: "partial-coverage", severity: "warning", label: "Défilement interrompu lors de la capture" });
  }

  const hasError = issues.some(issue => issue.severity === "error");
  const status: LocalAuditReport["status"] = hasError ? "corrupted" : issues.length ? "warning" : "ok";
  return { key: archive.key, status, issues };
}

function messageSignature(message: ArchivedMessage): string {
  return message.role + ":" + normalizeText(message.text).slice(0, 180);
}

/**
 * Compares a local archive against a fresh complete capture from the site.
 * Never marks an archive safe to repair if the site capture itself failed or is empty.
 */
export function compareWithSite(local: StoredArchive, site: ConversationArchive): SiteComparison {
  const localCount = local.messages.length;
  const siteCount = site.messages.length;

  if (!siteCount || site.diagnostics.status === "failed") {
    const reason = !siteCount ? "La capture du site ne contient aucun message." : "La capture du site a échoué.";
    return {
      key: local.key,
      status: "unsafe",
      safeToRepair: false,
      missingOnLocal: 0,
      extraOnLocal: 0,
      modified: 0,
      reordered: false,
      localCount,
      siteCount,
      summary: "Vérification impossible (capture du site incomplète)",
      reason
    };
  }

  const localById = new Map<string, number>();
  local.messages.forEach((msg, index) => {
    if (!localById.has(msg.id)) localById.set(msg.id, index);
  });

  const localBySig = new Map<string, number[]>();
  local.messages.forEach((msg, index) => {
    const sig = messageSignature(msg);
    const list = localBySig.get(sig) ?? [];
    list.push(index);
    localBySig.set(sig, list);
  });

  const matchedLocal = new Set<number>();
  const matchedOrder: number[] = [];
  let missingOnLocal = 0;
  let modified = 0;

  for (const siteMsg of site.messages) {
    let localIndex = localById.get(siteMsg.id);
    if (localIndex !== undefined && matchedLocal.has(localIndex)) localIndex = undefined;
    if (localIndex === undefined) {
      const candidates = localBySig.get(messageSignature(siteMsg));
      localIndex = candidates?.find(index => !matchedLocal.has(index));
    }
    if (localIndex === undefined) {
      missingOnLocal++;
      continue;
    }
    matchedLocal.add(localIndex);
    matchedOrder.push(localIndex);
    const localMsg = local.messages[localIndex]!;
    if (normalizeText(localMsg.text) !== normalizeText(siteMsg.text)) {
      modified++;
    }
  }

  const extraOnLocal = local.messages.length - matchedLocal.size;
  let reordered = false;
  for (let i = 1; i < matchedOrder.length; i++) {
    if (matchedOrder[i]! < matchedOrder[i - 1]!) {
      reordered = true;
      break;
    }
  }

  const parts: string[] = [];
  if (missingOnLocal) parts.push(`${missingOnLocal} manquant${missingOnLocal > 1 ? "s" : ""}`);
  if (extraOnLocal) parts.push(`${extraOnLocal} en trop`);
  if (modified) parts.push(`${modified} modifié${modified > 1 ? "s" : ""}`);
  if (reordered) parts.push("ordre différent");

  if (!parts.length) {
    return {
      key: local.key,
      status: "ok",
      safeToRepair: false,
      missingOnLocal: 0,
      extraOnLocal: 0,
      modified: 0,
      reordered: false,
      localCount,
      siteCount,
      summary: "Conforme au site"
    };
  }

  // Guardrail: if the site capture itself is partial and would drop a lot of local messages,
  // block automatic repair so we never overwrite a fuller archive with a partial page load.
  const partialDrop = site.diagnostics.status === "partial" && extraOnLocal > 0;
  if (partialDrop) {
    return {
      key: local.key,
      status: "unsafe",
      safeToRepair: false,
      missingOnLocal,
      extraOnLocal,
      modified,
      reordered,
      localCount,
      siteCount,
      summary: parts.join(", ") + " (capture site partielle : réparation bloquée)",
      reason: "La capture du site est partielle et retirerait des messages locaux."
    };
  }

  return {
    key: local.key,
    status: "diverged",
    safeToRepair: true,
    missingOnLocal,
    extraOnLocal,
    modified,
    reordered,
    localCount,
    siteCount,
    summary: parts.join(", ")
  };
}

/**
 * Rebuilds a StoredArchive from a verified complete site capture while preserving
 * all Brinfolio-owned data (folder, tags, custom title, brins, memory, icons, downloaded attachments).
 */
export function repairArchiveFromSite(local: StoredArchive, site: ConversationArchive, now = new Date().toISOString()): StoredArchive {
  if (!site.messages.length || site.diagnostics.status === "failed") {
    throw new Error("Impossible de réparer : la capture du site est vide ou en échec.");
  }

  const localById = new Map(local.messages.map(msg => [msg.id, msg]));
  const messages: ArchivedMessage[] = site.messages.map((msg, index) => {
    const prev = localById.get(msg.id);
    return {
      ...msg,
      index,
      ...(prev?.engine && !msg.engine ? { engine: prev.engine } : {}),
      ...(prev?.usage && !msg.usage ? { usage: prev.usage } : {}),
      ...(prev?.power && !msg.power ? { power: prev.power } : {}),
      ...(prev?.context && !msg.context ? { context: prev.context } : {})
    };
  });

  const keptMessageIds = new Set(messages.map(msg => msg.id));
  // Keep already-downloaded offline attachments belonging to retained messages so local files are never lost.
  const existingDownloaded = local.attachments.filter(
    att => att.status === "downloaded" && (!att.messageId || keptMessageIds.has(att.messageId))
  );
  const existingKeys = new Set(existingDownloaded.map(att => `${att.messageId ?? ""}|${att.originalUrl ?? att.id}`));
  const attachments: ArchivedAttachment[] = [
    ...existingDownloaded,
    ...site.attachments.filter(att => !existingKeys.has(`${att.messageId ?? ""}|${att.originalUrl ?? att.id}`))
  ];

  // Preserve custom user title if the conversation was renamed in Brinfolio.
  const conversation = local.conversation.providerTitle
    ? { ...site.conversation, title: local.conversation.title, providerTitle: site.conversation.title === site.conversation.title ? local.conversation.providerTitle : site.conversation.title }
    : { ...site.conversation };

  const repaired: StoredArchive = {
    ...local,
    schemaVersion: site.schemaVersion,
    provider: local.provider,
    conversation,
    messages,
    sources: [...site.sources],
    attachments,
    artifacts: [...site.artifacts],
    ...(local.icons || site.icons ? { icons: { ...(local.icons ?? {}), ...(site.icons ?? {}) } } : {}),
    diagnostics: buildDiagnostics(local.provider, {
      schemaVersion: site.schemaVersion,
      provider: local.provider,
      conversation,
      messages,
      sources: site.sources,
      attachments,
      artifacts: site.artifacts
    }),
    updatedAt: now
  };
  if (site.diagnostics.coverage) repaired.diagnostics.coverage = site.diagnostics.coverage;
  return repaired;
}
