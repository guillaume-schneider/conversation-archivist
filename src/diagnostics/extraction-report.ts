import type { ExtractionDiagnostics } from "../shared/schema";

export function diagnosticsToMarkdown(report: ExtractionDiagnostics): string {
  const lines = [
    "# Rapport d'extraction",
    "",
    `- Statut : ${report.status}`,
    `- Plateforme : ${report.provider}`,
    `- Messages : ${report.messageCount}`,
    `- Sources : ${report.sourceCount}`,
    `- Fichiers et images : ${report.attachmentCount}`,
    `- Artifacts : ${report.artifactCount}`,
    ...(report.coverage ? [
      "",
      "## Couverture de l’archive",
      "",
      `- Premier message : ${report.coverage.first}`,
      `- Dernier message : ${report.coverage.last}`,
      `- Fin de la collecte : ${report.coverage.reason}`
    ] : []),
    "",
    "## Avertissements",
    ""
  ];
  if (report.warnings.length === 0) {
    lines.push("Aucun avertissement.");
  } else {
    for (const item of report.warnings) {
      lines.push(`- ${item.code}${item.messageId ? ` (${item.messageId})` : ""} : ${item.details}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
