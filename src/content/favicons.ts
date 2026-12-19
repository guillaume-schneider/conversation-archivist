import { iconAddresses, MARKUP_FORMAT, renderMarkup } from "../render/render";
import type { ArchivedMessage } from "../shared/schema";

/**
 * The site icons a ChatGPT layout shows (beside a product, in a source pill) come from Google's
 * favicon service, which a page cannot read (no CORS) and the archive cannot load (offline, and
 * the Archives page allows no remote picture). The service worker fetches each one once, as a
 * data URL: a few hundred bytes. Returned by address, kept once for the archive (its `icons`):
 * a message whose capture is rendered again (render/render.ts) is rendered with them; another
 * one has them written into its reply. One that cannot be had is left out.
 */
export async function inlineFavicons(messages: ArchivedMessage[]): Promise<Record<string, string>> {
  const icons: Record<string, string> = {};
  const found = messages.filter((message) => message.html.includes("bf-favicon") || message.html.includes("data-bf-cites"));
  if (!found.length) return icons;
  const copies = new Map<string, Promise<string | undefined>>();
  const copy = (url: string) => {
    if (!copies.has(url)) {
      copies.set(url, chrome.runtime.sendMessage({ type: "ARCHIVIST_FAVICON", url }).then(
        (reply: { base64?: string; mime?: string } | undefined) =>
          reply?.base64 && /^image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp)$/.test(reply.mime ?? "")
            ? "data:" + reply.mime + ";base64," + reply.base64
            : undefined,
        () => undefined
      ));
    }
    return copies.get(url)!;
  };
  for (const message of found) {
    if (message.markup === MARKUP_FORMAT && message.rawHtml) {
      await Promise.all(iconAddresses(message.html).map(async (address) => {
        const data = icons[address] ?? await copy(address);
        if (data) icons[address] = data;
      }));
      const rendered = renderMarkup(message.rawHtml, { icons, ...(message.page ? { page: message.page } : {}) });
      if (rendered) {
        Object.assign(message, rendered);
        continue;
      }
    }
    const template = document.createElement("template");
    template.innerHTML = message.html;
    const images = Array.from(template.content.querySelectorAll("img.bf-favicon"));
    await Promise.all(images.map(async (image) => {
      const src = image.getAttribute("src") ?? "";
      const data = src.startsWith("data:") ? src : await copy(src);
      if (data) image.setAttribute("src", data);
      else image.remove();
    }));
    // A pill's sources, shown in a card by the reader, each with its site's icon.
    await Promise.all(Array.from(template.content.querySelectorAll("[data-bf-cites]")).map(async (link) => {
      let sources: Array<Record<string, string>>;
      try { sources = JSON.parse(link.getAttribute("data-bf-cites") ?? ""); } catch { return; }
      if (!Array.isArray(sources)) return;
      for (const source of sources) {
        if (typeof source?.icon !== "string" || source.icon.startsWith("data:")) continue;
        const data = await copy(source.icon);
        if (data) source.icon = data;
        else delete source.icon;
      }
      link.setAttribute("data-bf-cites", JSON.stringify(sources));
    }));
    message.html = template.innerHTML;
  }
  return icons;
}
