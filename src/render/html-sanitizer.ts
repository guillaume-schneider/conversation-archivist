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
  "METER",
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
  "DETAILS",
  "SUMMARY",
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
const METER_ATTRS = new Set(["min", "max", "value"]);
/** Shapes of the icons a layout carries (svg.bf-icon), and the attributes that draw them. */
const SVG_TAGS = new Set(["svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect", "text", "tspan", "title"]);
/** The SVG elements whose text is shown: a figure's labels. */
const SVG_TEXT = new Set(["text", "tspan", "title"]);
const SVG_ATTRS = new Set([
  "viewbox", "width", "height", "d", "fill", "fill-rule", "clip-rule", "fill-opacity", "stroke", "stroke-width",
  "stroke-linecap", "stroke-linejoin", "stroke-opacity", "opacity", "cx", "cy", "r", "rx", "ry", "x", "y",
  "x1", "y1", "x2", "y2", "points", "transform", "aria-hidden",
  "text-anchor", "dominant-baseline", "font-size", "font-weight", "font-style", "letter-spacing", "dx", "dy", "role", "aria-label",
  "preserveaspectratio", "vector-effect"
]);
/**
 * What a live ChatGPT simulator keeps (see bindLive): a formula on the text showing its result,
 * a state name and step on a slider, the state on the reply. The reader only reads them, with
 * evaluateDilExpression: they are never run.
 */
const LIVE_ATTRS: Record<string, (value: string, element: Element) => boolean> = {
  "data-bf-expr": (value) => value.length <= 400 && /^[\w\s.,+\-*/%()"'<>=!?:&|{}\u00a0-\uffff]*$/.test(value) && !/[`;\[\]]/.test(value),
  "data-bf-var": (value, element) => element.tagName === "METER" && /^[A-Za-z_$][\w$]*$/.test(value),
  "data-bf-step": (value, element) => element.tagName === "METER" && Number.isFinite(Number(value)) && Number(value) > 0,
  "data-bf-cites": (value, element) => (element.tagName === "A" || element.tagName === "SPAN") && validCites(value),
  "data-bf-state": (value, element) => element.classList.contains("bf-live") && value.length <= 2000 && /^\{(?:"[A-Za-z_$][\w$]*":-?\d+(?:\.\d+)?(?:e[+-]?\d+)?,?)*\}$/.test(value)
};

/** A source pill's sources: links and texts only; an icon is Google's favicon service or a picture inlined. */
function validCites(value: string): boolean {
  if (value.length > 60000) return false;
  let list: unknown;
  try { list = JSON.parse(value); } catch { return false; }
  return Array.isArray(list) && list.length > 0 && list.length <= 12 && list.every((item) => {
    if (!item || typeof item !== "object") return false;
    const entries = Object.entries(item as Record<string, unknown>);
    return entries.every(([key, field]) => ["url", "title", "label", "date", "icon"].includes(key) && typeof field === "string")
      // A source may have no address (a file Gemini cites): then it has a title.
      && ("url" in item ? /^https?:\/\//.test(String((item as Record<string, unknown>).url)) : Boolean((item as Record<string, unknown>).title))
      && (!("icon" in item) || /^(https:\/\/www\.google\.com\/s2\/favicons\?[\w%.=&-]+|data:image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+)$/.test(String((item as Record<string, unknown>).icon)));
  });
}

/** Layout classes written by normalizeWidgets; any other class is the page's own. */
const LAYOUT_CLASS = /^bf-[a-z0-9-]+$/;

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
    renameLegacy(element);
    if (element.tagName.toLowerCase() === "svg" && (element.classList.contains("bf-icon") || element.classList.contains("bf-figure"))) {
      sanitizeSvg(element);
      continue;
    }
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
      if (name === "class") {
        keepLayoutClasses(element);
        continue;
      }
      if (LIVE_ATTRS[name]?.(attr.value, element)) continue;
      if (name === "style" && element.classList.contains("bf-bg-custom") && /^background-color: #[0-9a-f]{6}$/.test(attr.value)) continue;
      if (element.tagName === "METER" && METER_ATTRS.has(name) && Number.isFinite(Number(attr.value))) continue;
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

/**
 * Components were first named dw-* (data-dw-* for their data), before Brinfolio's own
 * vocabulary (docs/composants.md): an archive holding them, read, imported or synced, has
 * them under their current names, then checked as any.
 */
function renameLegacy(element: Element): void {
  for (const token of Array.from(element.classList)) {
    if (token.startsWith("dw-")) element.classList.replace(token, "bf-" + token.slice(3));
  }
  for (const attr of Array.from(element.attributes)) {
    if (!attr.name.startsWith("data-dw-")) continue;
    if (!element.hasAttribute("data-bf-" + attr.name.slice(8))) element.setAttribute("data-bf-" + attr.name.slice(8), attr.value);
    element.removeAttribute(attr.name);
  }
}

function keepLayoutClasses(element: Element): void {
  const kept = Array.from(element.classList).filter((token) => LAYOUT_CLASS.test(token));
  if (kept.length) element.setAttribute("class", kept.join(" "));
  else element.removeAttribute("class");
}

/** An icon keeps its shapes and their drawing attributes; anything else in it goes. */
function sanitizeSvg(element: Element): void {
  for (const attr of Array.from(element.attributes)) {
    const name = attr.name.toLowerCase();
    if (name === "class") keepLayoutClasses(element);
    else if (!SVG_ATTRS.has(name) || /url\(|javascript:/i.test(attr.value)) element.removeAttribute(attr.name);
  }
  const showsText = SVG_TEXT.has(element.tagName.toLowerCase());
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE && showsText) continue;
    if (child.nodeType !== Node.ELEMENT_NODE || !SVG_TAGS.has((child as Element).tagName.toLowerCase()) || (child as Element).tagName.toLowerCase() === "svg") {
      child.remove();
      continue;
    }
    sanitizeSvg(child as Element);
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
