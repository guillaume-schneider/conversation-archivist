import type { ArchivedMessage } from "../shared/schema";

// The DOM element each message was read from. Sources, attachments and artifacts are
// looked up inside it. It can be a detached snapshot when the page has since unmounted
// the original (ChatGPT virtualizes its timeline).
const wrappers = new WeakMap<ArchivedMessage, Element>();

export function registerMessageWrapper(message: ArchivedMessage, element: Element): void {
  wrappers.set(message, element);
}

export function findMessageWrapper(message: ArchivedMessage): Element | undefined {
  return wrappers.get(message);
}
