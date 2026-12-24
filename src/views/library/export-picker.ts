import type { ConversationArchive } from "../../data/schema";
import { estimateTokens, exportForAi, numberList } from "../export/ai-exporter";
import { formatMessageRanges, parseMessageRanges } from "../export/partial-export";
import { pickMessages, type PickerHandle } from "./message-picker";

/**
 * Partial export controls in the reader:
 * - « Choisir des messages… » in the Export popover opens the bottom bar where the user can tick
 *   individual messages (click / Shift+click) or enter one or more ranges (« 1-3, 5, 8-10 ») and
 *   choose any export format (Format IA, Markdown, HTML, JSON, ZIP).
 * - Selecting text with left-click in the conversation shows « Exporter » in the floating bubble,
 *   which opens this same bar with the selected message(s) already ticked.
 */

export interface ExportPickerOptions {
  root: ShadowRoot;
  archive: ConversationArchive;
  /** Called right before message picking begins (e.g. to close an export popover). */
  onStart?(): void;
  /** Runs the export for the chosen format and 1-based message numbers. */
  onExport(format: string, numbers: number[], button: HTMLButtonElement, withAnalyst: boolean): void | Promise<void>;
}

export interface ExportPickerController {
  /** Cancels any active picking session. */
  stop(): void;
  /** Opens the export bar with the given 1-based message numbers pre-ticked. */
  open(initial?: number[]): void;
  /** Opens the export bar with the messages matching `messageIds` pre-ticked. */
  openForIds(messageIds: string[]): void;
}

/**
 * Adds a « Choisir des messages… » button inside the reader's `.export` block and returns a
 * controller so the floating text-selection bubble can also open the bar for selected messages.
 */
export function attachExportPicker(exporter: HTMLElement, options: ExportPickerOptions): ExportPickerController {
  const total = options.archive.messages.length;
  const select = exporter.querySelector<HTMLSelectElement>("select");
  const download = exporter.querySelector<HTMLButtonElement>("button.download") ?? exporter.querySelector<HTMLButtonElement>("button");
  if (!total || !select || !download) return { stop: () => {}, open: () => {}, openForIds: () => {} };

  const numberById = new Map(options.archive.messages.map((message, index) => [message.id, index + 1]));

  let trigger: HTMLButtonElement | undefined;
  if (total >= 2) {
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "export-pick";
    trigger.textContent = "Choisir des messages…";
    trigger.title = "Cocher une partie des messages ou saisir une ou plusieurs plages à exporter ou copier";
    download.after(trigger);
  }

  let stopPick: (() => void) | undefined;

  function open(initial?: number[]) {
    stopPick?.();
    options.onStart?.();
    const analystBox = exporter.querySelector<HTMLInputElement>(".export-analyst input[type='checkbox']");
    const analystLabel = exporter.querySelector<HTMLElement>(".export-analyst");

    // Compact multi-range input inside the bottom bar: e.g. « 1-3, 5, 8-10 », synced with checkboxes.
    const rangeWrap = document.createElement("label");
    rangeWrap.className = "pick-bar-range";
    const rangeLabel = document.createElement("span");
    rangeLabel.textContent = "Plages";
    const rangesInput = document.createElement("input");
    rangesInput.type = "text";
    rangesInput.className = "pick-ranges";
    rangesInput.placeholder = total > 3 ? "ex. 1-3, " + total : "ex. 1-" + total;
    rangesInput.title = "Un ou plusieurs numéros et plages séparés par des virgules (ex. 1-3, 5, 8-10)";
    rangesInput.setAttribute("aria-label", "Plages de messages (ex. 1-3, 5, 8-10)");
    rangeWrap.append(rangeLabel, rangesInput);

    const formatSelect = select!.cloneNode(true) as HTMLSelectElement;
    formatSelect.value = select!.value;
    formatSelect.setAttribute("aria-label", "Format de l’extrait");

    let actionButton: HTMLButtonElement | undefined;
    let pickerHandle: PickerHandle | undefined;
    let syncingFromInput = false;

    const syncActionLabel = () => {
      if (actionButton) actionButton.textContent = formatSelect.value === "ai-copy" ? "Copier" : "Exporter";
    };
    formatSelect.addEventListener("change", () => {
      select!.value = formatSelect.value;
      const EventCtor = select!.ownerDocument.defaultView?.Event ?? Event;
      select!.dispatchEvent(new EventCtor("change"));
      syncActionLabel();
    });

    rangesInput.addEventListener("input", () => {
      if (!pickerHandle) return;
      syncingFromInput = true;
      try {
        pickerHandle.setSelection(parseMessageRanges(rangesInput.value, total));
      } finally {
        syncingFromInput = false;
      }
    });
    rangesInput.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (actionButton && !actionButton.disabled) actionButton.click();
    });

    const syncInputFromSelection = (numbers: number[]) => {
      if (syncingFromInput) return;
      rangesInput.value = formatMessageRanges(numbers);
    };

    stopPick = pickMessages(options.root, {
      ids: options.archive.messages.map(message => message.id),
      ...(initial?.length ? { initial } : {}),
      prompt: "Cliquez ou glissez sur les messages à exporter",
      hint: "Glisser-déposer, Maj+clic ou plages ci-dessous (ex. 1-3, 5, 8-10). Échap pour annuler.",
      actionLabel: formatSelect.value === "ai-copy" ? "Copier" : "Exporter",
      controls: [rangeWrap, formatSelect],
      weigh: numbers => {
        const tokens = estimateTokens(exportForAi(options.archive, { numbers })).toLocaleString("fr-FR");
        return numberList(numbers) + " · ≈ " + tokens + " tokens";
      },
      onReady: handle => {
        pickerHandle = handle;
      },
      onChange: (numbers, button) => {
        actionButton = button;
        syncActionLabel();
        syncInputFromSelection(numbers);
      },
      done: numbers => {
        stopPick = undefined;
        const format = formatSelect.value;
        const withAnalyst = Boolean(analystBox?.checked && !analystBox.disabled && analystLabel && !analystLabel.hidden);
        void options.onExport(format, numbers, download!, withAnalyst);
      },
      ended: () => {
        stopPick = undefined;
        trigger?.focus();
      }
    });
  }

  const openForIds = (messageIds: string[]) => {
    const numbers = [...new Set(messageIds.map(id => numberById.get(id)).filter((n): n is number => n !== undefined))].sort((a, b) => a - b);
    if (numbers.length) open(numbers);
  };

  trigger?.addEventListener("click", () => open());

  return {
    open,
    openForIds,
    stop: () => {
      stopPick?.();
      stopPick = undefined;
    }
  };
}
