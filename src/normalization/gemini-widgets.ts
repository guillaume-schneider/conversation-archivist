/**
 * Gemini's rich replies (2026-12), translated into Brinfolio's components (docs/composants.md):
 * its source chips, footnotes and closing question with suggested answers are Angular elements
 * holding blocks inside paragraphs, which the sanitizer would flatten into broken text.
 * Run on a detached copy, before sanitizing.
 */

const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|avif|heic)$/i;

export function normalizeGeminiWidgets(root: Element): void {
  if (!root.querySelector("source-inline-chip, source-footnote, follow-up")) return;
  const doc = root.ownerDocument;
  for (const chip of Array.from(root.querySelectorAll("source-inline-chip"))) {
    const title = chip.querySelector(".source-title")?.textContent?.trim() ?? "";
    if (!title) {
      chip.remove();
      continue;
    }
    const count = chip.querySelector(".source-count")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const named = citedNames(chip.querySelector("[aria-label]")?.getAttribute("aria-label") ?? "");
    const links = Array.from(chip.querySelectorAll("a[href]"), (link) => link.getAttribute("href") ?? "").filter((href) => /^https?:\/\//.test(href));
    const name = doc.createElement("span");
    name.textContent = title;
    const more = doc.createElement("span");
    more.textContent = count;
    // Files the person joined (pictures): the export links each to its archived copy
    // (imageReferences, html-exporter.ts), from the title and the count it finds here.
    if (IMAGE_FILE.test(title) && named.every((source) => IMAGE_FILE.test(source.title)) && !links.length) {
      const reference = doc.createElement("span");
      reference.className = "bf-file-ref";
      reference.append(name, ...(count ? [more] : []));
      chip.replaceWith(reference);
      continue;
    }
    // Sources on the web: a pill showing them in a card, as ChatGPT's.
    const sources = (named.length ? named : [{ title }]).slice(0, 12).map((source, i) => ({ ...source, ...(links[i] ? { url: links[i] } : {}) }));
    const pill = doc.createElement("span");
    pill.className = "bf-badge";
    more.className = "bf-tone-tertiary";
    pill.append(name, ...(count ? [more] : []));
    const holder = doc.createElement(links[0] ? "a" : "span");
    if (links[0]) holder.setAttribute("href", links[0]);
    holder.setAttribute("data-bf-cites", JSON.stringify(sources));
    holder.append(pill);
    chip.replaceWith(holder);
  }
  // A footnote marker left empty (its number is drawn on hover only).
  for (const footnote of Array.from(root.querySelectorAll("source-footnote"))) {
    if (!footnote.textContent?.trim()) footnote.remove();
  }
  // Its closing question is part of the reply; the answers it suggests are folded under it.
  for (const followUp of Array.from(root.querySelectorAll("follow-up"))) {
    const question = followUp.querySelector(".follow-up-text")?.textContent?.trim();
    const answers = Array.from(followUp.querySelectorAll(".follow-up-button"), (button) => button.textContent?.trim() ?? "").filter(Boolean);
    const parts: Element[] = [];
    if (question) {
      const paragraph = doc.createElement("p");
      paragraph.textContent = question;
      parts.push(paragraph);
    }
    if (answers.length) {
      const details = doc.createElement("details");
      details.className = "bf-followups";
      const summary = doc.createElement("summary");
      summary.textContent = answers.length > 1 ? "Réponses proposées par Gemini" : "Réponse proposée par Gemini";
      const list = doc.createElement("ul");
      for (const answer of answers) {
        const item = doc.createElement("li");
        item.textContent = answer;
        list.append(item);
      }
      details.append(summary, list);
      parts.push(details);
    }
    followUp.replaceWith(...parts);
  }
}

/**
 * The sources a chip stands for, from its label: « … pour les citations de PNG: a.png et
 * PNG: b.png. Appuyer… » (or English). A kind before a colon is kept as the source's label.
 */
function citedNames(label: string): Array<{ title: string; label?: string }> {
  const list = label.match(/\b(?:citations? de|citations? (?:of|for))\s+(.+?)(?:\s+et d'autres|\s+and others)?\.\s/i)?.[1];
  if (!list) return [];
  return list.split(/,\s+|\s+(?:et|and)\s+/).flatMap((item) => {
    const kind = item.match(/^([^:]{1,24}):\s*(.+)$/);
    const title = (kind ? kind[2]! : item).trim();
    return title ? [{ title, ...(kind ? { label: kind[1]!.trim() } : {}) }] : [];
  });
}
