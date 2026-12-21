/**
 * Markdown back to formatted text, for the copies brins keep (see data/brins.ts): the
 * subset render/markdown-converter.ts writes — paragraphs, headings, lists, quotes,
 * code, tables, bold, italics, links. Built element by element, never through innerHTML:
 * a copy read from a file edited by hand cannot slip markup in. Images are named, not
 * loaded; links open outside, and only http(s) ones are links.
 */

export interface RenderOptions {
  /** Shifted two levels down (the default), for a copy shown inside a card; as written, for a whole answer. */
  headings?: "shifted" | "as-written";
}

/** For a whole answer read in the reader: its headings at the level it gave them. */
export const WHOLE: RenderOptions = { headings: "as-written" };

const ITEM = /^(\s*)([-*+]|\d+[.)])(\s+|$)(.*)$/;
const RULE = /^\s{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

function indentOf(space: string): number {
  let width = 0;
  for (const char of space) width += char === "\t" ? 4 - (width % 4) : 1;
  return width;
}

/** The line without up to `width` columns of its leading space. */
function dedent(line: string, width: number): string {
  let column = 0;
  let index = 0;
  while (index < line.length && column < width && (line[index] === " " || line[index] === "\t")) {
    column += line[index] === "\t" ? 4 - (column % 4) : 1;
    index++;
  }
  return line.slice(index);
}

export function renderMarkdown(markdown: string, doc: Document = document, options: RenderOptions = {}): DocumentFragment {
  const out = doc.createDocumentFragment();
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let index = 0;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, ...children: (Node | string)[]) => {
    const node = doc.createElement(tag);
    node.append(...children);
    return node;
  };

  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.trim()) {
      index++;
      continue;
    }
    // Fenced code: kept as it is, up to the closing fence (or the end of a cut copy).
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      for (index++; index < lines.length && !lines[index]!.trim().startsWith(fence[1]!); index++) body.push(lines[index]!);
      index++;
      const code = element("code", body.join("\n"));
      if (fence[2]) code.dataset.language = fence[2];
      out.append(element("pre", code));
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) {
      const written = heading[1]!.length;
      const level = (options.headings === "as-written" ? written : Math.min(written + 2, 6)) as 1 | 2 | 3 | 4 | 5 | 6;
      out.append(element(`h${level}`, inline(heading[2]!, doc)));
      index++;
      continue;
    }
    if (RULE.test(line)) {
      out.append(element("hr"));
      index++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      for (; index < lines.length && /^\s*>/.test(lines[index]!); index++) quoted.push(lines[index]!.replace(/^\s*>\s?/, ""));
      out.append(element("blockquote", renderMarkdown(quoted.join("\n"), doc, options)));
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[] = [];
      for (; index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index]!); index++) rows.push(lines[index]!);
      out.append(table(rows, doc));
      continue;
    }
    if (ITEM.test(line)) {
      index = list(lines, index, out, doc, options);
      continue;
    }
    // A paragraph runs to the next blank line or block; its line breaks stay.
    // At least its first line: one that looks like a block no rule took stays plain text.
    const paragraph = element("p");
    for (let first = true; index < lines.length && lines[index]!.trim() && (first || !startsBlock(lines[index]!)); index++, first = false) {
      if (!first) paragraph.append(element("br"));
      paragraph.append(inline(lines[index]!, doc));
    }
    out.append(paragraph);
  }
  return out;
}

function startsBlock(line: string): boolean {
  return RULE.test(line) || /^\s*(```|~~~|#{1,6}\s|>|\|.*\|\s*$|[-*+]\s|\d+[.)]\s)/.test(line);
}

/**
 * A list from lines[start], to its last item: items at one indentation and of one kind,
 * each with the lines indented under it (paragraphs, nested lists, code), blank lines
 * between them allowed. Returns the index of the first line after the list.
 */
function list(lines: string[], start: number, out: DocumentFragment, doc: Document, options: RenderOptions): number {
  const head = ITEM.exec(lines[start]!)!;
  const indent = indentOf(head[1]!);
  const ordered = /\d/.test(head[2]!);
  const node = doc.createElement(ordered ? "ol" : "ul");
  const number = /^\d+/.exec(head[2]!);
  if (ordered && number && Number(number[0]) !== 1) node.setAttribute("start", String(Number(number[0])));
  const sibling = (line: string) => {
    const match = ITEM.exec(line);
    return !!match && !RULE.test(line) && Math.abs(indentOf(match[1]!) - indent) < 2 && /\d/.test(match[2]!) === ordered;
  };
  let index = start;
  while (index < lines.length && sibling(lines[index]!)) {
    const match = ITEM.exec(lines[index]!)!;
    const content = indentOf(match[1]!) + match[2]!.length + (match[3] ? Math.max(1, Math.min(indentOf(match[3]), 4)) : 1);
    const body = [match[4]!];
    let loose = false;
    for (index++; index < lines.length; index++) {
      const line = lines[index]!;
      if (!line.trim()) {
        let next = index;
        while (next < lines.length && !lines[next]!.trim()) next++;
        if (next >= lines.length || indentOf(/^\s*/.exec(lines[next]!)![0]) <= indent + 1) break;
        for (; index < next; index++) body.push("");
        index--;
        loose = true;
        continue;
      }
      const deeper = indentOf(/^\s*/.exec(line)![0]) > indent + 1;
      if (deeper) body.push(dedent(line, content));
      else if (!sibling(line) && !startsBlock(line) && body[body.length - 1]!.trim()) body.push(line.trim());
      else break;
    }
    const item = doc.createElement("li");
    const rendered = renderMarkdown(body.join("\n"), doc, options);
    const first = rendered.firstChild;
    // A tight item's first paragraph is its text, without a paragraph's margins.
    if (!loose && first?.nodeName === "P") (first as Element).replaceWith(...first.childNodes);
    item.append(rendered);
    node.append(item);
    // Blank lines between two items of this list: it goes on.
    let next = index;
    while (next < lines.length && !lines[next]!.trim()) next++;
    if (next < lines.length && sibling(lines[next]!)) index = next;
  }
  out.append(node);
  return index;
}

function cells(row: string): string[] {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|"));
}

function table(rows: string[], doc: Document): HTMLTableElement {
  const element = doc.createElement("table");
  const separator = rows.length > 1 && /^[\s|:-]+$/.test(rows[1]!) && rows[1]!.includes("-");
  const body = doc.createElement("tbody");
  rows.forEach((row, n) => {
    if (separator && n === 1) return;
    const header = separator && n === 0;
    const line = doc.createElement("tr");
    for (const cell of cells(row)) {
      const node = doc.createElement(header ? "th" : "td");
      node.append(inline(cell, doc));
      line.append(node);
    }
    if (header) {
      const head = doc.createElement("thead");
      head.append(line);
      element.append(head);
    } else body.append(line);
  });
  element.append(body);
  return element;
}

const INLINE = new RegExp([
  /\\([\\`*_{}[\]()#+\-.!|$>~])/.source,             // 1 an escaped character
  /(`+)([\s\S]*?[^`])\2(?!`)/.source,                  // 2-3 code
  /!\[([^\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)/.source, // 4-5 an image
  /\[([^\]]+)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"]*")?\)/.source,   // 6-7 a link, one level of parentheses in its address
  /\*\*(?=\S)([\s\S]*?\S)\*\*/.source,                 // 8 bold
  /__(?=\S)([\s\S]*?\S)__/.source,                     // 9 bold
  String.raw`(?<![\p{L}\p{N}])_(?=\S)([\s\S]*?\S)_(?![\p{L}\p{N}])`, // 10 italics, not inside a word
  /\*(?=\S)([\s\S]*?\S)\*/.source,                     // 11 italics
  /\$([^$\n]+)\$/.source                               // 12 math
].join("|"), "gu");

function inline(text: string, doc: Document): DocumentFragment {
  const out = doc.createDocumentFragment();
  let last = 0;
  // Its own copy: bold or a link's label call this again, which must not move the outer search.
  const pattern = new RegExp(INLINE);
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index > last) out.append(text.slice(last, match.index));
    last = match.index + match[0].length;
    const [, escaped, , code, alt, , label, href, bold, bold2, italic, italic2, math] = match;
    if (escaped !== undefined) out.append(escaped);
    else if (code !== undefined) out.append(Object.assign(doc.createElement("code"), { textContent: code.trim() }));
    else if (alt !== undefined) out.append(`[image${alt.trim() ? " : " + alt.trim() : ""}]`);
    else if (label !== undefined) {
      const content = inline(label, doc);
      if (/^https?:\/\//i.test(href!)) {
        const link = doc.createElement("a");
        link.href = href!;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.append(content);
        out.append(link);
      } else out.append(content);
    } else if (bold !== undefined || bold2 !== undefined) {
      const strong = doc.createElement("strong");
      strong.append(inline((bold ?? bold2)!, doc));
      out.append(strong);
    } else if (italic !== undefined || italic2 !== undefined) {
      const em = doc.createElement("em");
      em.append(inline((italic ?? italic2)!, doc));
      out.append(em);
    } else if (math !== undefined) out.append(Object.assign(doc.createElement("code"), { textContent: math, className: "math" }));
  }
  if (last < text.length) out.append(text.slice(last));
  return out;
}
