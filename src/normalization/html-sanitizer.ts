const ALLOWED_TAGS = new Set([
  "A",
  "B",
  "BLOCKQUOTE",
  "BR",
  "CODE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "EM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HR",
  "I",
  "IMG",
  "KBD",
  "LI",
  "MATH",
  "MI",
  "MN",
  "MO",
  "MSUB",
  "MSUP",
  "MROW",
  "OL",
  "P",
  "PRE",
  "S",
  "SPAN",
  "STRONG",
  "SUB",
  "SUP",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "UL"
]);

const URI_ATTRS = new Set(["href", "src"]);
const SAFE_ATTRS = new Set(["alt", "colspan", "datetime", "href", "rowspan", "src", "title"]);

export function sanitizeHtml(input: string): string {
  const template = document.createElement("template");
  template.innerHTML = input;
  sanitizeNode(template.content);
  return template.innerHTML;
}

function sanitizeNode(root: Node): void {
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === Node.COMMENT_NODE) {
      node.remove();
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const element = node as Element;
    if (!ALLOWED_TAGS.has(element.tagName)) {
      element.replaceWith(...Array.from(element.childNodes));
      sanitizeNode(root);
      continue;
    }
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      if (name === "class" && element.tagName === "CODE") {
        // Keep only the language token: the Markdown converter reads it for the fence.
        const language = Array.from(element.classList).filter((token) => /^(language|lang)-[\w#+.-]+$/.test(token));
        if (language.length > 0) element.setAttribute("class", language.join(" "));
        else element.removeAttribute(attr.name);
        continue;
      }
      if (name.startsWith("on") || !SAFE_ATTRS.has(name)) {
        element.removeAttribute(attr.name);
        continue;
      }
      if (URI_ATTRS.has(name) && !isSafeUri(attr.value)) {
        element.removeAttribute(attr.name);
      }
    }
    sanitizeNode(element);
  }
}

function isSafeUri(value: string): boolean {
  try {
    const url = new URL(value, location.href);
    return ["http:", "https:", "data:", "blob:"].includes(url.protocol);
  } catch {
    return false;
  }
}
