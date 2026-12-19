/**
 * Claude's rich replies (2026-12), translated into Brinfolio's components (docs/composants.md).
 *
 * A citation is a pill after the sentence it backs: a link to the first source, named after its
 * site or its page, « +3 » when more stand behind it (those are only listed in a card Claude
 * loads on hover: not in the page), and an arrow drawn with an icon font, whose private glyph
 * shows as a box anywhere else. It becomes the pill with its card (bf-cite), with the site's
 * icon (copied when captured, inlineFavicons). Run on a detached copy, before sanitizing.
 */

export function normalizeClaudeWidgets(root: Element): void {
  if (!root.querySelector("[data-citations], [data-cds='Icon']")) return;
  const doc = root.ownerDocument;
  for (const group of Array.from(root.querySelectorAll("[data-citations]"))) {
    const pills: Element[] = [];
    for (const link of Array.from(group.querySelectorAll("a[href]"))) {
      const pill = citation(link, doc);
      if (pill) pills.push(pill);
    }
    group.replaceWith(...pills);
  }
  // Icons drawn with Claude's own font: a private glyph, a box elsewhere.
  for (const icon of Array.from(root.querySelectorAll("[data-cds='Icon']"))) icon.remove();
}

function citation(link: Element, doc: Document): Element | undefined {
  let url: URL;
  try {
    url = new URL(link.getAttribute("href") ?? "");
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(url.protocol)) return undefined;
  const site = url.hostname.replace(/^www\./, "");
  const shown = link.querySelector(".truncate")?.textContent?.trim() || link.textContent?.replace(/\s+/g, " ").trim() || site;
  // Read without the icon font's private glyphs, which follow the count.
  const more = Number(link.textContent?.replace(/[\ue000-\uf8ff]/g, "").match(/\+\s*(\d+)\s*$/)?.[1] ?? 0);
  const icon = "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(url.origin) + "&sz=32";
  const sources: Array<Record<string, string>> = [{
    url: url.href,
    // Named after its site, the pill says nothing of the page: the card shows where it leads.
    title: shown === site || site.startsWith(shown.toLowerCase() + ".") ? pageName(url) || site : shown,
    label: site,
    icon
  }];
  if (more) sources.push({ title: more > 1 ? more + " autres sources, listées par Claude seulement" : "1 autre source, listée par Claude seulement" });
  const holder = doc.createElement("a");
  holder.setAttribute("href", url.href);
  holder.setAttribute("data-bf-cites", JSON.stringify(sources));
  const pill = doc.createElement("span");
  pill.className = "bf-badge";
  const image = doc.createElement("img");
  image.className = "bf-favicon";
  image.setAttribute("src", icon);
  image.setAttribute("alt", "");
  const name = doc.createElement("span");
  name.className = "bf-truncate";
  name.textContent = shown;
  pill.append(image, name);
  if (more) {
    const count = doc.createElement("span");
    count.className = "bf-tone-tertiary";
    count.textContent = "+" + more;
    pill.append(count);
  }
  holder.append(pill);
  return holder;
}

/** A page's name from its address: its last path segment, words apart (« Elite Screens Spectrum… »). */
function pageName(url: URL): string {
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* left encoded */ }
  return path.replace(/\/+$/, "").split("/").filter(Boolean).pop()?.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_]+/g, " ").trim() ?? "";
}
