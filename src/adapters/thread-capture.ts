import type { MessageRole } from "../shared/schema";
import { textOf } from "../shared/utils";

export interface ThreadMessage {
  element: Element;
  /** Stable across scroll positions, so snapshots of one message can be merged. */
  key: string;
  role: MessageRole;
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
      if (!known || length > known.length) {
        this.entries.set(message.key, { ...message, element: message.element.cloneNode(true) as Element, length });
      }
      const position = this.order.indexOf(message.key);
      if (position >= 0) {
        cursor = position + 1;
      } else {
        this.order.splice(cursor, 0, message.key);
        cursor += 1;
      }
    }
  }

  messages(): ThreadMessage[] {
    return this.order.flatMap((key) => this.entries.get(key) ?? []);
  }
}
