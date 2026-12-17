import type { ConversationArchive, ExtractionDiagnostics, Provider } from "../shared/schema";
import { warning } from "../shared/utils";

export function buildDiagnostics(provider: Provider, archive: Omit<ConversationArchive, "diagnostics">): ExtractionDiagnostics {
  const warnings = [
    ...archive.messages.flatMap((message) =>
      message.warnings.map((details) => warning(details, details, message.id))
    ),
    ...archive.sources.flatMap((source) =>
      source.warnings.map((code) => warning(code, code === "SOURCE_URL_UNRESOLVED"
        ? "Source sans adresse web : " + (source.title ?? source.id)
        : code, source.messageId))
    ),
    ...archive.attachments.flatMap((attachment) =>
      attachment.warnings.map((code) => warning(code, /^ASSET_/.test(code)
        ? "Fichier non enregistré : " + (attachment.filename ?? attachment.id)
        : code, attachment.messageId))
    ),
    ...archive.artifacts.flatMap((artifact) =>
      artifact.warnings.map((details) => warning(details, details, artifact.messageId))
    )
  ];
  if (archive.messages.length === 0) {
    warnings.push(warning("NO_MESSAGES_FOUND", "Aucun message exploitable n'a ete detecte dans le DOM charge."));
  }
  const hasUnknownRoles = archive.messages.some((message) => message.role === "unknown");
  if (hasUnknownRoles) {
    warnings.push(warning("ROLE_DETECTION_PARTIAL", "Un ou plusieurs roles de messages sont incertains."));
  }
  return {
    status: archive.messages.length === 0 ? "failed" : warnings.length > 0 ? "partial" : "complete",
    provider,
    messageCount: archive.messages.length,
    sourceCount: archive.sources.length,
    attachmentCount: archive.attachments.length,
    artifactCount: archive.artifacts.length,
    warnings
  };
}
