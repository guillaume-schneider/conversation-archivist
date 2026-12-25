import { EN_EXACT, EN_PATTERNS } from "./i18n/en";

/**
 * Lightweight, extensible multi-language system for Brinfolio (French + English, extensible
 * to any locale by adding a dictionary under `src/shared/i18n/`).
 *
 * Defaults to `"fr"` when unset so existing behaviour and French tests are unchanged.
 * Switching between French, English, and Automatic (browser) is lossless and instant via
 * DOM + ShadowRoot text/attribute mirroring and MutationObserver.
 */

export type Locale = "fr" | "en";
export type LanguagePref = "auto" | Locale;
export type TranslationRoot = Document | Element | ShadowRoot;

const KEY = "archivist.lang";

export const SUPPORTED_LOCALES: readonly Locale[] = ["fr", "en"];

export const LANGUAGE_LABELS: Record<LanguagePref, string> = {
  fr: "Français",
  en: "English",
  auto: "Automatique (navigateur)"
};

const listeners = new Set<(locale: Locale) => void>();
const trackedRoots = new Set<TranslationRoot>();

export function savedLanguage(): LanguagePref {
  try {
    const value = localStorage.getItem(KEY);
    if (value === "fr" || value === "en" || value === "auto") return value;
  } catch {}
  return "fr";
}

export function resolveLocale(pref: LanguagePref = savedLanguage()): Locale {
  if (pref === "fr" || pref === "en") return pref;
  const nav = (globalThis.navigator?.language ?? "fr").toLowerCase();
  return nav.startsWith("en") ? "en" : "fr";
}

export function currentLocale(): Locale {
  return resolveLocale(savedLanguage());
}

/** Translates a canonical French UI string into the active locale. */
export function translateText(text: string, locale: Locale = currentLocale()): string {
  if (locale === "fr" || !text) return text;
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const trailing = text.match(/\s*$/)?.[0] ?? "";
  const core = text.trim();
  if (!core) return text;
  const exact = EN_EXACT[core];
  if (exact !== undefined) return leading + exact + trailing;
  for (const [pattern, format] of EN_PATTERNS) {
    const match = core.match(pattern);
    if (match) return leading + format(...match.slice(1)) + trailing;
  }
  return text;
}

/** Formats a translated string with optional `{name}` placeholder interpolation. */
export function t(frText: string, params?: Record<string, string | number>, locale: Locale = currentLocale()): string {
  let out = translateText(frText, locale);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      out = out.replaceAll("{" + key + "}", String(value));
    }
  }
  return out;
}

/** BCP 47 locale tag for Intl / Date.toLocaleString / Number.toLocaleString. */
export function intlLocale(locale: Locale = currentLocale()): string {
  return locale === "en" ? "en-US" : "fr-FR";
}

// Lossless original-French caches so switching fr -> en -> fr restores exact original strings.
const originalTextNodes = new WeakMap<Text, string>();
const originalAttrs = new WeakMap<Element, Map<string, string>>();
const ATTRS = ["title", "placeholder", "aria-label"] as const;
const SKIP_TEXT_TAGS = new Set(["SCRIPT", "STYLE", "CODE", "PRE", "TEXTAREA"]);
const SKIP_ATTR_TAGS = new Set(["SCRIPT", "STYLE"]);
const CONTENT_GUARD = "article.message, .brin-quote, .fil-statement, .archive-title, [data-i18n-ignore]";

function translateElementAttrs(el: Element, locale: Locale): void {
  if (SKIP_ATTR_TAGS.has(el.tagName)) return;
  if (el.closest?.(CONTENT_GUARD)) return;
  let saved = originalAttrs.get(el);
  for (const attr of ATTRS) {
    const current = el.getAttribute(attr);
    if (current === null) continue;
    if (!saved) {
      saved = new Map();
      originalAttrs.set(el, saved);
    }
    const base = saved.get(attr) ?? current;
    if (!saved.has(attr)) saved.set(attr, base);
    const next = translateText(base, locale);
    if (next !== current) el.setAttribute(attr, next);
  }
}

function translateTextNode(node: Text, locale: Locale): void {
  const parent = node.parentElement;
  if (!parent || SKIP_TEXT_TAGS.has(parent.tagName)) return;
  if (parent.closest?.(CONTENT_GUARD)) return;
  const current = node.nodeValue ?? "";
  if (!current.trim()) return;
  const base = originalTextNodes.get(node) ?? current;
  if (!originalTextNodes.has(node)) originalTextNodes.set(node, base);
  const next = translateText(base, locale);
  if (next !== current) node.nodeValue = next;
}

/** Walks a Document, Element, or ShadowRoot and translates text nodes and UI attributes into `locale`. */
export function applyTranslations(root: TranslationRoot = document, locale: Locale = currentLocale()): void {
  const isDoc = root.nodeType === 9;
  const doc = isDoc ? (root as Document) : root.ownerDocument;
  if (!doc) return;
  if (isDoc && doc.documentElement) doc.documentElement.lang = locale;
  if (isDoc && (root as Document).title) {
    const titleEl = (root as Document).querySelector("title");
    if (titleEl?.firstChild && titleEl.firstChild.nodeType === 3) {
      translateTextNode(titleEl.firstChild as Text, locale);
    }
  }
  const container: Node | null = isDoc ? (root as Document).body : root;
  if (!container) return;

  if (container.nodeType === 1) translateElementAttrs(container as Element, locale);
  const walker = doc.createTreeWalker(container, 5 /* SHOW_ELEMENT | SHOW_TEXT */);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (node.nodeType === 1) {
      translateElementAttrs(node as Element, locale);
    } else if (node.nodeType === 3) {
      translateTextNode(node as Text, locale);
    }
  }
}

const observedRoots = new WeakSet<Node>();

/** Keeps dynamically inserted UI (and ShadowRoot views) translated whenever the active locale is not French. */
export function observeTranslations(root: Document | ShadowRoot = document): void {
  const target: Node | null = root.nodeType === 9 ? (root as Document).body : root;
  if (!target || observedRoots.has(target)) return;
  observedRoots.add(target);
  trackedRoots.add(root);

  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument;
  const Observer = doc?.defaultView?.MutationObserver ?? globalThis.MutationObserver;
  if (!Observer) return;

  let applying = false;
  const observer = new Observer(records => {
    const locale = currentLocale();
    if (applying || locale === "fr") return;
    applying = true;
    try {
      for (const record of records) {
        if (record.type === "characterData" && record.target.nodeType === 3) {
          const textNode = record.target as Text;
          const current = textNode.nodeValue ?? "";
          originalTextNodes.set(textNode, current);
          translateTextNode(textNode, locale);
        } else if (record.type === "attributes" && record.target.nodeType === 1 && record.attributeName) {
          const el = record.target as Element;
          const current = el.getAttribute(record.attributeName);
          if (current !== null) {
            let saved = originalAttrs.get(el);
            if (!saved) {
              saved = new Map();
              originalAttrs.set(el, saved);
            }
            saved.set(record.attributeName, current);
            translateElementAttrs(el, locale);
          }
        } else if (record.type === "childList") {
          for (const added of record.addedNodes) {
            if (added.nodeType === 3) translateTextNode(added as Text, locale);
            else if (added.nodeType === 1) applyTranslations(added as Element, locale);
          }
        }
      }
    } finally {
      applying = false;
    }
  });
  observer.observe(target, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: [...ATTRS]
  });
}

function applyAll(locale: Locale, primary?: TranslationRoot): void {
  if (primary) applyTranslations(primary, locale);
  for (const root of trackedRoots) {
    if (root !== primary) applyTranslations(root, locale);
  }
}

export function saveLanguage(pref: LanguagePref, doc: Document = document): Locale {
  try {
    if (pref === "fr") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {}
  const locale = resolveLocale(pref);
  applyAll(locale, doc);
  for (const fn of listeners) fn(locale);
  return locale;
}

export function onLanguageChange(fn: (locale: Locale) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Applies the saved language, observes dynamic DOM updates, and syncs across extension tabs. */
export function followLanguage(changed?: (locale: Locale) => void, doc: Document = document): void {
  applyTranslations(doc, currentLocale());
  observeTranslations(doc);
  if (changed) onLanguageChange(changed);
  globalThis.addEventListener?.("storage", event => {
    if (event.key !== KEY && event.key !== null) return;
    const locale = currentLocale();
    applyAll(locale, doc);
    for (const fn of listeners) fn(locale);
  });
}
