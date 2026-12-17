import type { MessageRole } from "../shared/schema";
import { textOf } from "../shared/utils";

export interface ThreadMessage {
  element: Element;
  /** Stable across scroll positions, so snapshots of one message can be merged. */
  key: string;
  role: MessageRole;
  imageSources?: string[];
}

/**
 * Accumulates snapshots of the thread taken at different scroll positions. Each message
 * is cloned when seen, since the page may unmount it later; a fuller copy replaces an
 * earlier one (content rendered late). Order is rebuilt from the overlap between
 * consecutive snapshots.
 */
export class ThreadCapture {
  private readonly entries = new Map<string, ThreadMessage & { length: number }>();
  private readonly order: string[] = [];

  get size(): number {
    return this.entries.size;
  }

  add(snapshot: ThreadMessage[]): void {
    const firstKnown = snapshot.find((message) => this.entries.has(message.key));
    // A snapshot sharing nothing with what is known is older: the sweep runs newest to oldest.
    let cursor = firstKnown ? this.order.indexOf(firstKnown.key) : 0;
    for (const message of snapshot) {
      const known = this.entries.get(message.key);
      const length = textOf(message.element).length;
      const imagesChanged = message.imageSources?.some((src, index) => src && src !== known?.imageSources?.[index]);
      if (!known || length > known.length || (imagesChanged && length >= known.length)) {
        const element = message.element.cloneNode(true) as Element;
        if (message.imageSources?.length) {
          element.querySelectorAll("img").forEach((image, index) => {
            const src = message.imageSources?.[index];
            if (src) image.setAttribute("src", src);
          });
        }
        this.entries.set(message.key, { ...message, element, length });
      }
      if (!known) {
        this.order.splice(cursor, 0, message.key);
      } else if (this.order[cursor] !== message.key) {
        cursor = this.order.indexOf(message.key);
      }
      cursor += 1;
    }
  }

  keys(): string[] {
    return [...this.order];
  }

  messages(): ThreadMessage[] {
    return this.order.flatMap((key) => this.entries.get(key) ?? []);
  }
}
