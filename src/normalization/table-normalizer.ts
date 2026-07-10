import { escapeMarkdown } from "../shared/utils";

export function tableToMarkdown(table: HTMLTableElement): string {
  const rows = Array.from(table.rows).map((row) =>
    Array.from(row.cells).map((cell) => normalizeCell(cell.textContent ?? ""))
  );
  if (rows.length === 0) return "";
  const header = rows[0] ?? [];
  const separator = header.map(() => "---");
  const body = rows.slice(1);
  return [header, separator, ...body].map((row) => `| ${row.join(" | ")} |`).join("\n");
}

function normalizeCell(value: string): string {
  return escapeMarkdown(value.replace(/\s+/g, " ").trim()).replace(/\n/g, "<br>");
}
