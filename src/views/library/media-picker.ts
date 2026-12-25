/**
 * Reusable media & document picker attached to any `.relay-box` composer
 * (main conversation composer and multi-AI consultation composer).
 *
 * Supports: file dialog button, clipboard paste on the textarea, and drag-and-drop on `.relay-box`.
 */

import {
  fileExtension,
  formatMediaSize,
  MEDIA_ACCEPT_ATTRIBUTE,
  mediaDataUrl,
  readMediaFile,
  type MediaAttachment
} from "../../shared/media-attachments";
import "./media-picker.css";

export interface MediaPickerOptions {
  /** The `.relay-box` container that receives the preview tray and drag-and-drop events. */
  box: HTMLElement;
  /** The composer `<textarea>` (paste events with files are intercepted here). */
  textarea: HTMLTextAreaElement;
  /** The `.relay-tools` bar where the attach button is inserted. */
  tools: HTMLElement;
  /** Optional element before which the attach button is placed inside `tools`. */
  insertBefore?: Element | null;
  /** Called whenever the attachment list changes. */
  onChange?: () => void;
  /** Called when a file is rejected (unsupported type, size limit, count limit). */
  onError?: (message: string) => void;
}

export interface MediaPicker {
  readonly button: HTMLButtonElement;
  readonly tray: HTMLElement;
  getAttachments(): MediaAttachment[];
  setAttachments(items: readonly MediaAttachment[]): void;
  hasAttachments(): boolean;
  clear(): void;
  setDisabled(disabled: boolean): void;
  destroy(): void;
}

const PAPERCLIP_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="m21.44 11.05-8.49 8.49a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.5 3.5 0 0 1 4.95 4.95l-8.49 8.49a1.5 1.5 0 0 1-2.12-2.12l7.78-7.78"/>' +
  "</svg>";

export function createMediaPicker(options: MediaPickerOptions): MediaPicker {
  const { box, textarea, tools, insertBefore, onChange, onError } = options;
  let items: MediaAttachment[] = [];
  let disabled = false;
  let dragDepth = 0;

  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = MEDIA_ACCEPT_ATTRIBUTE;
  input.hidden = true;
  input.className = "media-file-input";
  box.append(input);

  const tray = document.createElement("div");
  tray.className = "media-tray";
  tray.setAttribute("role", "list");
  tray.setAttribute("aria-label", "Médias et documents joints");
  tray.hidden = true;
  textarea.before(tray);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "media-attach-btn";
  button.title = "Joindre des images ou documents (PNG, JPEG, WebP, GIF, PDF, texte/code)";
  button.setAttribute("aria-label", "Joindre un média ou un document");
  button.innerHTML = PAPERCLIP_SVG + '<span class="media-attach-count" hidden></span>';
  const countBadge = button.querySelector<HTMLElement>(".media-attach-count")!;

  if (insertBefore && insertBefore.parentElement === tools) {
    tools.insertBefore(button, insertBefore);
  } else {
    tools.prepend(button);
  }

  function render(): void {
    tray.replaceChildren();
    tray.hidden = items.length === 0;
    countBadge.hidden = items.length === 0;
    countBadge.textContent = items.length ? String(items.length) : "";
    button.classList.toggle("has-media", items.length > 0);

    for (const att of items) {
      const chip = document.createElement("div");
      chip.className = "media-item " + (att.kind === "image" ? "is-image" : "is-doc");
      chip.setAttribute("role", "listitem");
      chip.title = att.name + " (" + formatMediaSize(att.sizeBytes) + ")";

      if (att.kind === "image") {
        const img = document.createElement("img");
        img.src = mediaDataUrl(att);
        img.alt = att.name;
        chip.append(img);
      } else {
        const badge = document.createElement("span");
        badge.className = "media-item-badge";
        badge.textContent = fileExtension(att.name).replace(/^\./, "").toUpperCase() || (att.kind === "pdf" ? "PDF" : "TXT");
        const meta = document.createElement("span");
        meta.className = "media-item-meta";
        const name = document.createElement("span");
        name.className = "media-item-name";
        name.textContent = att.name;
        const size = document.createElement("span");
        size.className = "media-item-size";
        size.textContent = formatMediaSize(att.sizeBytes);
        meta.append(name, size);
        chip.append(badge, meta);
      }

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "media-item-remove";
      remove.setAttribute("aria-label", "Retirer « " + att.name + " »");
      remove.title = "Retirer";
      remove.textContent = "×";
      remove.disabled = disabled;
      remove.addEventListener("click", () => {
        if (disabled) return;
        items = items.filter(each => each.id !== att.id);
        render();
        onChange?.();
      });
      chip.append(remove);
      tray.append(chip);
    }
  }

  async function addFiles(fileList: Iterable<File>): Promise<void> {
    if (disabled) return;
    const errors: string[] = [];
    let added = false;
    for (const file of fileList) {
      const result = await readMediaFile(file, items);
      if (result.error) {
        errors.push(result.error);
      } else if (result.attachment) {
        items = [...items, result.attachment];
        added = true;
      }
    }
    if (added) {
      render();
      onChange?.();
    }
    if (errors.length) {
      onError?.(errors[0]!);
    }
  }

  const onButtonClick = () => {
    if (disabled) return;
    input.value = "";
    input.click();
  };

  const onInputChange = () => {
    if (input.files?.length) void addFiles(Array.from(input.files));
    input.value = "";
  };

  const onPaste = (event: ClipboardEvent) => {
    if (disabled) return;
    const files: File[] = [];
    if (event.clipboardData?.items) {
      for (const item of Array.from(event.clipboardData.items)) {
        if (item.kind === "file") {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
    } else if (event.clipboardData?.files?.length) {
      files.push(...Array.from(event.clipboardData.files));
    }
    if (!files.length) return;
    // Keep text paste intact if clipboard also contains text; otherwise prevent raw filename paste.
    if (!event.clipboardData?.getData("text/plain")) event.preventDefault();
    void addFiles(files);
  };

  const hasDraggedFiles = (event: DragEvent): boolean =>
    Boolean(event.dataTransfer?.types && Array.from(event.dataTransfer.types).includes("Files"));

  const onDragEnter = (event: DragEvent) => {
    if (disabled || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    box.classList.add("media-drop-active");
  };

  const onDragOver = (event: DragEvent) => {
    if (disabled || !hasDraggedFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };

  const onDragLeave = (event: DragEvent) => {
    if (!hasDraggedFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) box.classList.remove("media-drop-active");
  };

  const onDrop = (event: DragEvent) => {
    dragDepth = 0;
    box.classList.remove("media-drop-active");
    if (disabled || !event.dataTransfer?.files?.length) return;
    event.preventDefault();
    void addFiles(Array.from(event.dataTransfer.files));
  };

  button.addEventListener("click", onButtonClick);
  input.addEventListener("change", onInputChange);
  textarea.addEventListener("paste", onPaste);
  box.addEventListener("dragenter", onDragEnter);
  box.addEventListener("dragover", onDragOver);
  box.addEventListener("dragleave", onDragLeave);
  box.addEventListener("drop", onDrop);

  return {
    button,
    tray,
    getAttachments: () => [...items],
    setAttachments(next) {
      items = [...next];
      render();
      onChange?.();
    },
    hasAttachments: () => items.length > 0,
    clear() {
      if (!items.length) return;
      items = [];
      render();
      onChange?.();
    },
    setDisabled(next) {
      disabled = next;
      button.disabled = next;
      input.disabled = next;
      tray.querySelectorAll<HTMLButtonElement>(".media-item-remove").forEach(btn => { btn.disabled = next; });
    },
    destroy() {
      button.removeEventListener("click", onButtonClick);
      input.removeEventListener("change", onInputChange);
      textarea.removeEventListener("paste", onPaste);
      box.removeEventListener("dragenter", onDragEnter);
      box.removeEventListener("dragover", onDragOver);
      box.removeEventListener("dragleave", onDragLeave);
      box.removeEventListener("drop", onDrop);
      button.remove();
      tray.remove();
      input.remove();
    }
  };
}
