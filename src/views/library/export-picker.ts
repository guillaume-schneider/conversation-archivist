import type { ConversationArchive } from "../../data/schema";
import { estimateTokens, exportForAi, numberList } from "../export/ai-exporter";
import { pickMessages } from "./message-picker";

/**
 * « Choisir des messages… » in the reader's export control: lets the user tick any subset of
 * messages directly in the thread (click / Shift+click), pick or switch any export format in the
 * bottom bar (Format IA, Markdown, HTML, JSON, ZIP), and export or copy only that part.
 */

export interface ExportPickerOptions {
  root: ShadowRoot;
  archive: ConversationArchive;
  /** Runs the export for the chosen format and 1-based message numbers. */
  onExport(format: string, numbers: number[], button: HTMLButtonElement, withAnalyst: boolean): void | Promise<void>;
}

/**
 * Adds a « Choisir des messages… » button inside the reader's `.export` block and wires it to
 * `pickMessages`. Returns a cleanup function that cancels any active picking session.
 */
export function attachExportPicker(exporter: HTMLElement, options: ExportPickerOptions): () => void {
  if (options.archive.messages.length < 2) return () => {};
  const select = exporter.querySelector<HTMLSelectElement>("select");
  const download = exporter.querySelector<HTMLButtonElement>("button.download") ?? exporter.querySelector<HTMLButtonElement>("button");
  if (!select || !download) return () => {};

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "export-pick";
  trigger.textContent = "Choisir des messages…";
  trigger.title = "Cocher une partie des messages de la conversation à exporter ou copier dans le format choisi";
  download.after(trigger);

  let stopPick: (() => void) | undefined;

  trigger.addEventListener("click", () => {
    stopPick?.();
    const analystBox = exporter.querySelector<HTMLInputElement>(".export-analyst input[type='checkbox']");
    const analystLabel = exporter.querySelector<HTMLElement>(".export-analyst");

    const formatSelect = select.cloneNode(true) as HTMLSelectElement;
    formatSelect.value = select.value;
    formatSelect.setAttribute("aria-label", "Format de l’extrait");

    let actionButton: HTMLButtonElement | undefined;
    const syncActionLabel = () => {
      if (actionButton) actionButton.textContent = formatSelect.value === "ai-copy" ? "Copier" : "Exporter";
    };
    formatSelect.addEventListener("change", () => {
      select.value = formatSelect.value;
      const EventCtor = select.ownerDocument.defaultView?.Event ?? Event;
      select.dispatchEvent(new EventCtor("change"));
      syncActionLabel();
    });

    stopPick = pickMessages(options.root, {
      ids: options.archive.messages.map(message => message.id),
      prompt: "Cliquez les messages à exporter",
      actionLabel: formatSelect.value === "ai-copy" ? "Copier" : "Exporter",
      controls: [formatSelect],
      weigh: numbers => {
        const tokens = estimateTokens(exportForAi(options.archive, { numbers })).toLocaleString("fr-FR");
        return numberList(numbers) + " · ≈ " + tokens + " tokens";
      },
      onChange: (_numbers, button) => {
        actionButton = button;
        syncActionLabel();
      },
      done: numbers => {
        stopPick = undefined;
        const format = formatSelect.value;
        const withAnalyst = Boolean(analystBox?.checked && !analystBox.disabled && analystLabel && !analystLabel.hidden);
        void options.onExport(format, numbers, download, withAnalyst);
      },
      ended: () => {
        stopPick = undefined;
        trigger.focus();
      }
    });
  });

  return () => {
    stopPick?.();
    stopPick = undefined;
  };
}
