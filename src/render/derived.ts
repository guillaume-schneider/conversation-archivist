/**
 * The derivatives (docs/architecture.md, « Dérivés »): a message's html, text and Markdown, kept
 * with it as a cache of its rendering, stamped with the RENDER_VERSION that made them. Shown,
 * exported and written to the folder, a message is rendered again whenever its stamp is older
 * (renderMessage); here, the cache itself is brought up to date, so that what reads it without
 * rendering (search, the AI format, the library's lists) finds the current text.
 *
 * Done in the background, one archive at a time, without moving its updatedAt: a cache is no
 * change of the archive, and goes neither to the backup nor to other browsers for it.
 */

import { MARKUP_FORMAT, renderMarkup } from "./render";
import { RENDER_VERSION } from "./version";
import type { ConversationArchive } from "../shared/schema";

/** Renders again, in place, the messages whose cache an older rendering made. Whether one changed. */
export function refreshDerived(archive: ConversationArchive): boolean {
  let changed = false;
  for (const message of archive.messages) {
    if (message.markup !== MARKUP_FORMAT || !message.rawHtml || message.render === RENDER_VERSION) continue;
    const rendered = renderMarkup(message.rawHtml, { icons: archive.icons ?? {}, ...(message.page ? { page: message.page } : {}) });
    if (!rendered) continue;
    Object.assign(message, rendered, { render: RENDER_VERSION });
    changed = true;
  }
  return changed;
}
