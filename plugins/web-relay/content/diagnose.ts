/**
 * « Diagnostiquer le site »: what the extension finds in a site's page, written out so that a
 * change on the site can be put right in one go. It runs in the window the extension opened,
 * as the relay does.
 *
 * It notes the page (without the conversation's id), each control's selectors and what they
 * match, and every button that may hold the models: the menu it opens, what the extension reads
 * there, and its submenus. Menus are opened and closed, nothing in them is chosen. Of the
 * conversation it notes no text: the composer and other controls are given by their length only;
 * only buttons and menus are given with their words (model names, levels).
 */
import type { ArchivedMessage, Provider } from "@brinfolio/core/data/schema";
import {
  MENU, MENU_ITEM, closeMenus, isChecked, isSubmenu, itemLabel, openModelMenu, openSubmenu, pickers, powerLevels, readMenu, relayControls,
  visibleText
} from "./relay";

const ATTRS = [
  "role", "data-testid", "data-test-id", "aria-label", "aria-haspopup", "aria-expanded", "aria-checked", "aria-selected",
  "aria-disabled", "aria-hidden", "aria-valuenow", "aria-valuemin", "aria-valuemax", "aria-valuetext", "data-state",
  "contenteditable", "disabled", "href"
];
const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "PATH", "MAT-ICON", "NOSCRIPT", "TEMPLATE"]);
/** Buttons that may choose the model or how hard it thinks, beside the ones the extension knows. */
const WORDS = /model|modèle|mode|effort|think|réflexion|power|puissance/i;

export async function relayDiagnose(provider: Provider, messages?: () => Promise<ArchivedMessage[]>): Promise<string> {
  const out: string[] = [];
  let marked = false;
  try {
    marked = sessionStorage.getItem("archivist-relay") === "1";
  } catch {
    // storage refused
  }
  out.push(
    "Diagnostic Brinfolio — " + provider + " — " + new Date().toISOString(),
    "Page : " + location.host + location.pathname.replace(/[^/]{12,}/g, "…"),
    "Fenêtre : " + innerWidth + "×" + innerHeight + ", " + document.visibilityState + (marked ? ", ouverte par l’extension" : ", onglet ordinaire"),
    "Navigateur : " + navigator.userAgent,
    "Script de page : " + pageScript()
  );
  if (provider === "gemini") {
    const host = document.querySelector("bard-mode-switcher");
    out.push("Emplacement du sélecteur (bard-mode-switcher) : " + (host ? host.children.length + " enfant(s)" : "absent"));
  }

  // What the extension reads of the conversation: each message's role and length, never its words.
  if (messages) {
    if (provider === "gemini") {
      out.push("", "== Tours dans la page : " + document.querySelectorAll("user-query").length + " user-query, " +
        document.querySelectorAll("model-response").length + " model-response");
      for (const turn of Array.from(document.querySelectorAll("model-response")).slice(-3)) {
        out.push("  " + head(turn) + " (" + (turn.textContent ?? "").trim().length + " car.)");
        for (const part of Array.from(turn.querySelectorAll("message-content, .model-response-text, .markdown")).slice(0, 4)) {
          out.push("    " + head(part) + " (" + (part.textContent ?? "").trim().length + " car.)");
        }
      }
    }
    try {
      const list = await messages();
      out.push("", "== Messages lus par l’extension : " + list.length);
      for (const message of list.slice(-6)) {
        out.push("  " + message.role + " : " + (message.markdown || message.text || "").length + " car." + (message.html ? ", html " + message.html.length : ""));
      }
    } catch (error) {
      out.push("", "== Messages lus par l’extension : échec, " + (error instanceof Error ? error.message : String(error)));
    }
  }

  out.push("", "== Commandes : chaque sélecteur, et ce qu’il trouve");
  const site = relayControls(provider);
  for (const [name, selectors] of Object.entries(site) as [string, string[]][]) {
    out.push(name);
    for (const selector of selectors) {
      let found: Element[];
      try {
        found = Array.from(document.querySelectorAll(selector));
      } catch {
        out.push("  " + selector + " → sélecteur inconnu de ce navigateur");
        continue;
      }
      out.push("  " + selector + " → " + found.length + (found[0] ? " : " + summary(found[0], name === "model") : ""));
    }
  }

  // The buttons around the composer, by their names: where the send and stop buttons are to be found
  // (some sites show their send button only once something is typed).
  const composer = site.composer.map(selector => { try { return document.querySelector(selector); } catch { return null; } }).find(Boolean);
  let around: Element | null | undefined = composer;
  for (let up = 0; up < 6 && around?.parentElement && around.querySelectorAll("button").length < 3; up++) around = around.parentElement;
  out.push("", "== Boutons autour du champ" + (composer ? "" : " : champ introuvable"));
  for (const button of Array.from(around && around !== composer ? around.querySelectorAll("button, [role='button']") : []).slice(0, 25)) {
    out.push("  " + summary(button, true));
  }

  const known = pickers(provider) ?? [];
  const others = Array.from(document.querySelectorAll<HTMLElement>("button, [role='button'], [role='combobox']")).filter(element => {
    const popup = element.getAttribute("aria-haspopup");
    return popup && popup !== "false" && WORDS.test([element.getAttribute("aria-label"), element.getAttribute("data-testid"),
      element.getAttribute("data-test-id"), visibleText(element)].join(" "));
  });
  const candidates = [...known, ...others.filter(element => !known.includes(element))].slice(0, 6);
  out.push("", "== Menus : " + known.length + " bouton(s) connu(s) de l’extension, " + (candidates.length - Math.min(known.length, 6)) + " autre(s)");
  for (const [at, picker] of candidates.entries()) {
    out.push("", "-- Bouton #" + at + (known.includes(picker) ? " (connu)" : " (autre)") + " dans " + parents(picker), "   " + summary(picker, true));
    const menu = await openModelMenu(picker);
    if (!menu) {
      out.push("   Son menu ne s’ouvre pas (appui, clic, puis Entrée essayés).");
      continue;
    }
    try {
      dump(menu, 2, out);
      const read = readMenu(menu, provider);
      out.push("   Lu par l’extension : modèles [" + read.models.map(item => (isChecked(item) ? "✓ " : "") + (itemLabel(item) || "?")).join(" | ") +
        "], puissance : " + (read.power ? read.power.kind : "aucune"));
      if (read.power) {
        const trace: string[] = [];
        const levels = await powerLevels(menu, read.power, trace);
        out.push("   Niveaux lus : " + (levels.map(level => (level.selected ? "✓ " : "") + level.label).join(" | ") || "aucun"));
        for (const line of trace) out.push("     " + line);
      }
      const submenus = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM)).filter(isSubmenu).slice(0, 3);
      for (const trigger of submenus) {
        const { items } = await openSubmenu(menu, trigger);
        out.push("   Sous-menu « " + (itemLabel(trigger) || "?") + " » : " +
          (items.length ? items.map(item => (isChecked(item) ? "✓ " : "") + (itemLabel(item) || "?")).join(" | ") : "ne s’ouvre pas"));
        const holder = items[0]?.closest(MENU);
        if (holder && holder !== menu) dump(holder, 3, out);
        else if (items[0]?.parentElement) dump(items[0].parentElement, 3, out);
      }
    } finally {
      await closeMenus();
    }
  }
  return out.join("\n");
}

/** What the script run in the page itself (capture/page-visible.ts) says of its work: it answers at once. */
function pageScript(): string {
  let said = "ne répond pas (page ouverte sans la marque, ou extension pas rechargée)";
  const hear = (event: Event) => {
    if (typeof (event as CustomEvent).detail === "string") said = (event as CustomEvent<string>).detail;
  };
  document.addEventListener("archivist-diagnose-reply", hear);
  document.dispatchEvent(new CustomEvent("archivist-diagnose"));
  document.removeEventListener("archivist-diagnose-reply", hear);
  return said;
}

/** An element in one line: its tag, attributes, a few classes; its words for buttons, else their length. */
function summary(element: Element, words: boolean): string {
  const text = visibleText(element).replace(/\s+/g, " ").trim();
  return head(element) + (text ? (words ? " « " + text.slice(0, 80) + " »" : " (" + text.length + " car.)") : "");
}

function head(element: Element): string {
  const parts = [element.tagName.toLowerCase()];
  for (const name of ATTRS) if (element.hasAttribute(name)) parts.push(name + '="' + (element.getAttribute(name) ?? "").slice(0, 60) + '"');
  const classes = Array.from(element.classList).slice(0, 6).join(" ");
  if (classes) parts.push('class="' + classes + '"');
  return parts.join(" ");
}

function parents(element: Element): string {
  return [element.parentElement, element.parentElement?.parentElement].filter((each): each is HTMLElement => Boolean(each))
    .map(each => each.tagName.toLowerCase() + Array.from(each.classList).slice(0, 2).map(name => "." + name).join("")).join(" < ");
}

/** A menu's structure, its words included (model names, levels, descriptions). */
function dump(element: Element, depth: number, out: string[]): void {
  if (SKIP.has(element.tagName.toUpperCase()) || depth > 22 || out.length > 1500) return;
  out.push("  ".repeat(depth) + head(element));
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) out.push("  ".repeat(depth + 1) + "« " + node.textContent.trim().slice(0, 60) + " »");
    else if (node.nodeType === Node.ELEMENT_NODE) dump(node as Element, depth + 1, out);
  }
}
