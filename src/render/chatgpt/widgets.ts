/**
 * ChatGPT's rich replies (2026-12) lay out diagrams, cards, grids, sliders and source pills with
 * elements marked data-d-component, styled by hashed classes and inline styles the sanitizer
 * drops. This rewrites them, on a detached copy, into stable `bf-*` classes the reader styles.
 * Run before sanitizing: the data-d-* attributes and styles these rules read are dropped there.
 */

import { evaluateDilExpression } from "./dil-expression";
import type { LayoutDescription, PageData } from "../../data/schema";

/** Components laid out by the reader; the others (text, link, list…) are plain HTML already. */
const LAID_OUT = new Set(["box", "row", "grid", "grid-item", "card", "caption", "title", "label", "badge", "spacer", "icon"]);
const SIZES = new Set(["3xs", "xs", "sm", "lg", "xl", "2xl"]);
const TONES = new Set(["success", "danger", "warning", "secondary", "tertiary"]);

export function normalizeWidgets(root: Element, page?: PageData): void {
  if (!root.querySelector("[data-d-component]")) return;
  const doc = root.ownerDocument;
  // Each laid out reply's description: kept beside the capture (page.layouts), or, in a capture
  // made before it was, in an attribute of its container.
  const containers = root.matches("[data-dil-source-message-id], [data-brinfolio-dil]") ? [root] : [];
  for (const scope of [...containers, ...Array.from(root.querySelectorAll("[data-dil-source-message-id], [data-brinfolio-dil]"))]) {
    const kept = page?.layouts?.[scope.getAttribute("data-dil-source-message-id") ?? ""];
    const description = kept ?? readDescription(scope.getAttribute("data-brinfolio-dil"));
    if (description) bindLive(scope, description);
    scope.removeAttribute("data-brinfolio-dil");
  }
  // A site's icon (beside a product, in a source pill): Google's favicon service draws it, and
  // the capture copies it into the page (inlineFavicons); any other picture there goes.
  for (const favicon of Array.from(root.querySelectorAll("[data-d-component='favicon']"))) {
    const src = favicon.querySelector("img")?.getAttribute("src") ?? "";
    if (!isFaviconService(src)) { favicon.remove(); continue; }
    const image = doc.createElement("img");
    image.className = parseFloat(favicon.getAttribute("style")?.match(/height:\s*(\d+)/)?.[1] ?? "0") >= 24 ? "bf-favicon bf-favicon-lg" : "bf-favicon";
    image.setAttribute("src", src);
    image.setAttribute("alt", "");
    favicon.replaceWith(image);
  }
  // Placeholders and the buttons laid over pictures.
  for (const noise of Array.from(root.querySelectorAll(
    "[data-d-component='loading-block'], [data-d-image-loading], [data-d-image-frame] button, [data-d-image-frame] [aria-hidden='true']"
  ))) noise.remove();
  // A picture's frame holds the picture only.
  for (const frame of Array.from(root.querySelectorAll("[data-d-image-frame]"))) {
    const image = frame.querySelector("img");
    if (!image) { frame.remove(); continue; }
    image.classList.add("bf-thumb");
    frame.replaceWith(image);
  }
  // A figure ChatGPT draws (a diagram, a chart) comes as an SVG picture, its text coloured for
  // the theme it was drawn in: written into the page instead, its text follows the reader's.
  for (const image of Array.from(root.querySelectorAll("img[data-d-component='svg']"))) {
    const figure = svgFigure(image.getAttribute("src") ?? "", doc, image.getAttribute("style") ?? "");
    if (figure) image.replaceWith(figure);
    else image.classList.add("bf-figure");
  }
  for (const divider of Array.from(root.querySelectorAll("[data-d-component='divider']"))) {
    const rule = doc.createElement("hr");
    rule.className = "bf-divider";
    divider.replaceWith(rule);
  }
  // A slider shows the value chosen when the reply was archived.
  for (const slider of Array.from(root.querySelectorAll("[data-d-component='slider']"))) {
    const thumb = slider.querySelector("[role='slider']");
    const meter = doc.createElement("meter");
    meter.className = "bf-slider";
    for (const [attr, name] of [["aria-valuemin", "min"], ["aria-valuemax", "max"], ["aria-valuenow", "value"]] as const) {
      const value = thumb?.getAttribute(attr);
      if (value && Number.isFinite(Number(value))) meter.setAttribute(name, value);
    }
    // A slider whose formulas were read moves again in the reader (see bindLive).
    const name = slider.getAttribute("data-bf-var");
    if (name) {
      meter.setAttribute("data-bf-var", name);
      for (const attr of ["min", "max"]) meter.setAttribute(attr, slider.getAttribute("data-bf-" + attr)!);
      meter.setAttribute("data-bf-step", slider.getAttribute("data-bf-step")!);
    }
    slider.replaceWith(meter);
  }
  for (const element of Array.from(root.querySelectorAll("[data-d-component]"))) {
    for (const token of widgetClasses(element)) element.classList.add(token);
    // A colour the reply chose itself (a pastel box) is kept as is, the only style kept.
    const custom = customBackground(element.getAttribute("style") ?? "");
    if (custom && element.classList.contains("bf-bg-custom")) element.setAttribute("style", "background-color: " + custom);
  }
  // A slider moved values the page computed: the archive keeps those of its capture.
  for (const meter of Array.from(root.querySelectorAll("meter.bf-slider:not([data-bf-var])"))) {
    meter.setAttribute("title", "Valeur au moment de l’archivage");
    (meter.closest(".bf-card") ?? meter.parentElement)?.classList.add("bf-frozen");
  }
  lineBreaks(root);
  // The sanitizer keeps no <label>: a span keeps its class.
  for (const label of Array.from(root.querySelectorAll("label.bf-label"))) rename(label, "span");
  // A block inside a paragraph (a source pill) would close it when the HTML is parsed again.
  for (const block of Array.from(root.querySelectorAll("p div, h1 div, h2 div, h3 div, span div")).reverse()) {
    rename(block, "span");
  }
}

function widgetClasses(element: Element): string[] {
  const component = element.getAttribute("data-d-component") ?? "";
  const inline = element.hasAttribute("data-d-inline");
  const style = element.getAttribute("style") ?? "";
  const tokens: string[] = [];
  // A list item's text is wrapped in a « label »: it is no label.
  if (element.hasAttribute("data-d-list-item-content")) return ["bf-item"];
  if (component === "icon" && element.tagName.toLowerCase() === "svg") {
    tokens.push("bf-icon");
    // Its size, as ChatGPT gives it (font-size: 20px): the reader's icons are 1.15em otherwise.
    const pixels = Number(style.match(/font-size:\s*(\d+)px/)?.[1] ?? 0);
    if (pixels >= 24) tokens.push("bf-icon-lg");
    else if (pixels >= 20) tokens.push("bf-icon-md");
  }
  else if (LAID_OUT.has(component) && !(inline && component === "box")) tokens.push("bf-" + component);
  const attr = (name: string) => element.getAttribute("data-d-" + name);
  // A plain text keeps its size, tone and dotted underline (a note in small grey, a product's name).
  if (attr("text-decoration") === "underline-dotted") tokens.push("bf-underline-dotted");
  if (!tokens.length && !element.hasAttribute("data-d-text-align") && !attr("size") && !/(?:^|;)\s*color:/.test(style)) return tokens;
  if (component === "box" && attr("direction") === "row") tokens.push("bf-dir-row");
  if (attr("align") === "center") tokens.push("bf-align-center");
  if (attr("justify") === "center") tokens.push("bf-justify-center");
  if (attr("text-align") === "center") tokens.push("bf-text-center");
  if (element.hasAttribute("data-d-has-border")) tokens.push("bf-border");
  if (attr("tabular-nums") === "true") tokens.push("bf-tabular");
  const size = attr("size");
  if (size && SIZES.has(size)) tokens.push("bf-size-" + size);
  if (/(?:^|;)\s*flex:\s*1\b/.test(style)) tokens.push("bf-grow");
  // A square of a set size (a number, an icon in its tile): kept at that size, its content centred.
  const width = Number(style.match(/(?:^|;)\s*width:\s*(\d+)px/)?.[1] ?? 0);
  const height = Number(style.match(/(?:^|;)\s*height:\s*(\d+)px/)?.[1] ?? 0);
  if (element.hasAttribute("data-d-has-width") && width && width === height && width <= 96) {
    tokens.push("bf-tile", "bf-tile-" + [24, 32, 40, 44, 48, 56, 64, 80, 96].find(size => size >= width));
  }
  // The space between its items, in ChatGPT's steps of 4 px.
  const gap = style.match(/(?:^|;)\s*gap:\s*calc\(var\(--spacing[^)]*\)\s*\*\s*(\d+)\)/)?.[1];
  if (gap && Number(gap) <= 8) tokens.push("bf-gap-" + gap);
  const columns = style.match(/grid-template-columns:\s*repeat\(\s*(\d+)/)?.[1];
  if (columns && Number(columns) >= 1 && Number(columns) <= 6) tokens.push("bf-cols-" + columns);
  const padBlock = style.match(/padding-block:\s*calc\(var\(--spacing[^)]*\)\s*\*\s*(\d)\)/)?.[1];
  const padInline = style.match(/padding-inline:\s*calc\(var\(--spacing[^)]*\)\s*\*\s*(\d)\)/)?.[1];
  if (padBlock && Number(padBlock) <= 6) tokens.push("bf-padb-" + padBlock);
  if (padInline && Number(padInline) <= 6) tokens.push("bf-padi-" + padInline);
  const surface = style.match(/--smoothing-background-color:\s*var\(--color-surface(-secondary|-elevated)?\)/);
  if (surface) tokens.push(surface[1] === "-secondary" ? "bf-bg-secondary" : "bf-bg-surface");
  const custom = customBackground(style);
  if (custom) tokens.push("bf-bg-custom", isLight(custom) ? "bf-on-light" : "bf-on-dark");
  const tone = style.match(/(?:^|;)\s*color:\s*var\(--color-text-([a-z]+)\)/)?.[1];
  if (tone && TONES.has(tone)) tokens.push("bf-tone-" + tone);
  return tokens;
}

type DilDescription = LayoutDescription;

/** A description as dil-state.ts writes it, checked: undefined when it is not one. */
export function readDescription(value: string | null | undefined): DilDescription | undefined {
  let description: Partial<DilDescription>;
  try {
    description = JSON.parse(value ?? "");
  } catch {
    return undefined;
  }
  if (typeof description?.code !== "string") return undefined;
  const state = description.state && typeof description.state === "object" && !Array.isArray(description.state) ? description.state : {};
  return { code: description.code, state, cites: Array.isArray(description.cites) ? description.cites : [] };
}

const IDENTIFIER = "[A-Za-z_$][\\w$]*";
const NUMBER = "-?\\d+(?:\\.\\d+)?";

/**
 * Makes a ChatGPT simulator live again, from the description src/capture/chatgpt/dil-state.ts wrote on
 * its reply: its sliders get their bounds and state name, the texts showing a formula's result
 * get the formula (data-bf-expr), and the reply its state (data-bf-state); the reader does the
 * rest. The source is read as text, never run, and only formulas evaluateDilExpression accepts
 * are kept. If one part cannot be matched, nothing is bound: the reply shows the values it had.
 * Source pills become links to the sources they stand for.
 */
function bindLive(scope: Element, description: DilDescription): void {
  linkCites(scope, Array.isArray(description.cites) ? description.cites : []);
  const code = description.code;
  // const [clients,setClients]=DIL.useState(100,{key:"clients"})
  const state: Record<string, number> = {};
  const keyed = new RegExp(`const\\s*\\[\\s*(${IDENTIFIER})\\s*,\\s*${IDENTIFIER}\\s*\\]\\s*=\\s*DIL\\.useState\\(\\s*(${NUMBER})\\s*,\\s*\\{\\s*key:\\s*"([^"]+)"\\s*\\}\\s*\\)`, "g");
  for (const [, name, initial, key] of code.matchAll(keyed)) {
    const current = description.state?.[key!];
    state[name!] = typeof current === "number" && Number.isFinite(current) ? current : Number(initial);
  }
  const names = Object.keys(state);
  if (!names.length) return;
  const mentions = (expression: string) => names.some((name) => new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(expression));
  const sliders: Array<{ name: string; min: string; max: string; step: string }> = [];
  const formulas: string[] = [];
  for (const part of dynamicParts(code)) {
    const slider = part.match(/^__dil\.jsx\("slider",(\{[\s\S]*\})\)$/);
    if (slider) {
      const prop = (name: string) => slider[1]!.match(new RegExp(`"${name}":(${NUMBER})`))?.[1];
      const name = slider[1]!.match(new RegExp(`"value":(${IDENTIFIER})`))?.[1];
      if (!name || !(name in state)) return;
      sliders.push({ name, min: prop("min") ?? "0", max: prop("max") ?? "100", step: prop("step") ?? "1" });
      continue;
    }
    // A formula alone, or inside one text element: __dil.jsx("bold",null,clients)
    const wrapped = part.match(/^__dil\.jsx\("[a-z-]+",null,([^()]*|\([\s\S]*\)[\s\S]*)\)$/);
    const formula = wrapped && !wrapped[1]!.includes("__dil") ? wrapped[1]! : part.startsWith("__dil") ? undefined : part;
    if (formula === undefined) {
      if (mentions(part)) return; // a component drawn from the state: it would not follow
      continue;
    }
    if (!mentions(formula)) continue;
    if (evaluateDilExpression(formula, state) === undefined) return;
    formulas.push(formula);
  }
  const shown = Array.from(scope.querySelectorAll("[data-d-component='slider']"));
  if (shown.length !== sliders.length || (!sliders.length && !formulas.length)) return;
  // Each formula's value as the page shows it, in the source's order.
  const flat = (text: string | null) => (text ?? "").replace(/[\s\u00a0\u202f]+/g, " ").trim();
  const leaves = Array.from(scope.querySelectorAll("*")).filter((element) => !element.firstElementChild);
  const targets: Element[] = [];
  let from = 0;
  for (const formula of formulas) {
    const value = flat(String(evaluateDilExpression(formula, state)));
    const index = leaves.findIndex((leaf, i) => i >= from && flat(leaf.textContent) === value);
    if (index < 0) return;
    targets.push(leaves[index]!);
    from = index + 1;
  }
  targets.forEach((target, i) => target.setAttribute("data-bf-expr", formulas[i]!));
  shown.forEach((element, i) => {
    const slider = sliders[i]!;
    element.setAttribute("data-bf-var", slider.name);
    element.setAttribute("data-bf-min", slider.min);
    element.setAttribute("data-bf-max", slider.max);
    element.setAttribute("data-bf-step", slider.step);
  });
  scope.classList.add("bf-live");
  scope.setAttribute("data-bf-state", JSON.stringify(state));
}

/** What the source computes, in its order: each __dilSafe(()=>(…),null). */
function dynamicParts(code: string): string[] {
  const parts: string[] = [];
  const marker = "__dilSafe(()=>(";
  for (let at = code.indexOf(marker); at >= 0; at = code.indexOf(marker, at)) {
    const start = at + marker.length;
    let depth = 1;
    let quote = "";
    let i = start;
    for (; i < code.length && depth > 0; i++) {
      const c = code[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = "";
      } else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    parts.push(code.slice(start, i - 1));
    at = i;
  }
  return parts;
}

/**
 * Each source pill, a link to the first source it stands for. All of them, with their site's
 * icon (copied when captured, inlineFavicons), go in data-bf-cites: the reader shows them in a
 * card when the pill is pointed at, as ChatGPT does. Kept out of the text, the Markdown and the search.
 */
function linkCites(scope: Element, cites: DilDescription["cites"]): void {
  const pills = Array.from(scope.querySelectorAll("[data-d-component='badge']"));
  if (!cites.length || pills.length !== cites.length) return;
  pills.forEach((pill, i) => {
    const sources = (cites[i] ?? []).filter((source) => /^https?:\/\//.test(source?.url ?? ""));
    if (!sources.length) return;
    const link = pill.ownerDocument.createElement("a");
    link.setAttribute("href", sources[0]!.url);
    link.setAttribute("data-bf-cites", JSON.stringify(sources.slice(0, CITES_MAX).map((source) => ({
      url: source.url,
      title: String(source.title ?? "").slice(0, 300),
      label: String(source.label ?? "").slice(0, 100),
      ...(typeof source.date === "string" && source.date ? { date: source.date.slice(0, 40) } : {}),
      icon: "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(new URL(source.url).origin) + "&sz=32"
    }))));
    pill.replaceWith(link);
    link.append(pill);
  });
}

const CITES_MAX = 12;

/**
 * The SVG a data URL holds, as an element of `doc`: parsed as XML (nothing loads or runs),
 * its handlers and theme colour taken off; the sanitizer keeps its shapes and text only.
 */
/**
 * `style`: the picture's own. One drawn at a set height over the whole width (the lines that
 * join a box to the ones under it) is stretched to that width, its lines kept thin, so that
 * they meet the boxes they join wherever the reader's width puts them.
 */
function svgFigure(src: string, doc: Document, style = ""): Element | undefined {
  const data = src.match(/^data:image\/svg\+xml(?:;charset=[\w-]+)?,([\s\S]*)$/i)?.[1];
  if (!data || data.length > 400_000) return undefined;
  let text: string;
  try { text = decodeURIComponent(data); } catch { return undefined; }
  const Parser = (doc.defaultView ?? document.defaultView)?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(text, "image/svg+xml").documentElement;
  if (parsed.tagName.toLowerCase() !== "svg" || parsed.querySelector("parsererror")) return undefined;
  for (const element of [parsed, ...Array.from(parsed.querySelectorAll("*"))]) {
    for (const attr of Array.from(element.attributes)) if (/^on/i.test(attr.name)) element.removeAttribute(attr.name);
  }
  for (const attr of ["style", "width", "height", "font-family", "data-d-component"]) parsed.removeAttribute(attr);
  const figure = doc.importNode(parsed, true) as Element;
  figure.setAttribute("class", "bf-figure");
  figure.setAttribute("role", "img");
  const height = Number(style.match(/(?:^|;)\s*height:\s*(\d+)px/)?.[1] ?? 0);
  if (height && height <= 200 && /(?:^|;)\s*width:\s*100%/.test(style) && !figure.querySelector("text")) {
    figure.setAttribute("class", "bf-figure bf-figure-stretch");
    figure.setAttribute("preserveAspectRatio", "none");
    figure.setAttribute("height", String(height));
    for (const shape of Array.from(figure.querySelectorAll("path, line, polyline, polygon, rect, circle, ellipse"))) {
      shape.setAttribute("vector-effect", "non-scaling-stroke");
    }
  }
  return figure;
}

/** Google's favicon service, which ChatGPT draws site icons with. */
export function isFaviconService(src: string): boolean {
  return /^https:\/\/www\.google\.com\/s2\/favicons\?/.test(src);
}

/** A background written as a colour, not a theme token: #RRGGBB, or undefined. */
function customBackground(style: string): string | undefined {
  const hex = style.match(/--smoothing-background-color:\s*#([0-9a-f]{6})\b/i)?.[1];
  return hex ? "#" + hex.toLowerCase() : undefined;
}

function isLight(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.5;
}

/** ChatGPT shows the newlines of its text (a title, then its description, in one paragraph). */
function lineBreaks(root: Element): void {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (text.data.includes("\n") && text.parentElement?.closest("[data-d-text-flow]") && !text.parentElement.closest("pre, code")) texts.push(text);
  }
  for (const text of texts) {
    const lines = text.data.split("\n");
    const parts: Node[] = [];
    lines.forEach((line, i) => {
      if (i > 0) parts.push(doc.createElement("br"));
      if (line) parts.push(doc.createTextNode(line));
    });
    text.replaceWith(...parts);
  }
}

function rename(element: Element, tag: string): Element {
  const replacement = element.ownerDocument.createElement(tag);
  for (const attr of Array.from(element.attributes)) replacement.setAttribute(attr.name, attr.value);
  replacement.append(...Array.from(element.childNodes));
  element.replaceWith(replacement);
  return replacement;
}

/**
 * The HTML of a ChatGPT reply archived before these layouts were kept, rebuilt from the page's
 * own markup. Divs are read as spans first: one inside a paragraph would otherwise close it.
 */
export function rebuildWidgetMarkup(raw: string, normalize: (root: Element) => void): Element {
  const template = document.createElement("template");
  template.innerHTML = "<div>" + raw.replace(/<div\b/g, "<span data-bf-div=\"\"").replace(/<\/div>/g, "</span>") + "</div>";
  const root = template.content.firstElementChild!;
  for (const span of Array.from(root.querySelectorAll("span[data-bf-div]")).reverse()) {
    span.removeAttribute("data-bf-div");
    if (!span.parentElement?.closest("p, h1, h2, h3, h4, h5, h6, span:not([data-bf-div])")) rename(span, "div");
  }
  normalize(root);
  return root;
}
