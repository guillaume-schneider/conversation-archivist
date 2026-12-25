import type { Engine } from "../../engines/engine";
import { contextSize } from "../../data/memory";
import { fileExtension, formatMediaSize, type MediaAttachmentMeta } from "../../shared/media-attachments";
import { engineGroup, strokeIcon, type StrokeName } from "./who-answers";

/**
 * The « Contexte » tab of a moteur's window (who-answers.ts): what this moteur has already been
 * given, what leaves anyway with the next message (shown, not asked), and what the person may join
 * to it, each as a block. Nothing is joined until « Utiliser ».
 */

/** Something the moteur has, or will have: its name, its weight, and its text when it is kept. */
export interface ContextPart {
  label: string;
  chars: number;
  text?: string;
  /** Said under it: when it was given, what it covers. */
  note?: string;
  icon?: StrokeName;
}

/** A block the person may join to the next message: sent before the question, under its name. */
export interface ContextOffer {
  id: string;
  label: string;
  /** Exactly what is sent, its name first. */
  text: string;
  note?: string;
  icon?: StrokeName;
}

export interface ContextView {
  /** What this moteur was given so far; `note`: said above, such as « Ne garde rien d’un message à l’autre ». */
  received: ContextPart[];
  receivedNote?: string;
  /** What leaves anyway with the next message, the conversation's own mechanics. */
  automatic?: ContextPart[];
  automaticNote?: string;
  /** Media and documents currently attached to the draft message, toggleable per engine. */
  media?: MediaAttachmentMeta[];
  offers: ContextOffer[];
  /** Said when there is nothing to join. */
  noOffer?: string;
}

/** What a moteur's window asks of its screen to show the « Contexte » tab. */
export interface WhoContext {
  load(engine: Engine): Promise<ContextView>;
  /** The blocks joined so far, by id. */
  chosen: string[];
  /** Attachment ids explicitly excluded for this engine (all attached media are included by default). */
  excludedMedia?: string[];
}

/** A block as it is sent: its name, then its text. */
export function contextBlock(label: string, body: string): string {
  return label + "\n" + body.trim();
}

/** The blocks joined, then the question, as a moteur reads them. */
export function withBlocks(blocks: { text: string }[], question: string): string {
  return blocks.length ? [...blocks.map(block => block.text.trim()), "Question\n" + question].join("\n\n") : question;
}

/** Tokens as data/memory counts them, from a length alone. */
const tokensIn = (chars: number) => Math.ceil(Math.max(0, chars) / 3.5);
export const weight = (chars: number) => "≈ " + tokensIn(chars).toLocaleString("fr-FR") + " tokens";

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

/** A part, opened to read its text when there is one. */
function partRow(part: ContextPart): HTMLElement {
  const head = make("span", "who-context-head");
  head.append(strokeIcon(part.icon ?? "page", 14), make("span", "who-context-name", part.label), make("span", "who-context-size", weight(part.chars)));
  const note = part.note ? make("span", "who-context-note", part.note) : undefined;
  if (!part.text) {
    const row = make("div", "who-context-part");
    row.append(head, ...(note ? [note] : []));
    return row;
  }
  const row = make("details", "who-context-part");
  const summary = make("summary");
  summary.append(head, ...(note ? [note] : []));
  row.append(summary, make("pre", "who-context-text", part.text));
  return row;
}

function section(title: string, note: string | undefined, rows: HTMLElement[], empty: string): HTMLElement {
  const box = make("section", "who-context-section");
  box.append(make("span", "who-label", title));
  if (note) box.append(make("p", "who-note", note));
  box.append(...(rows.length ? rows : [make("p", "who-note who-context-empty", empty)]));
  return box;
}

/**
 * Fills the tab: the parts as loaded, the offers as boxes. `toggle` keeps the person's choice in the
 * panel's draft; the total under the boxes follows it, against what the moteur reads.
 */
export function drawContextTab(
  box: HTMLElement,
  engine: Engine,
  view: ContextView,
  chosen: Set<string>,
  toggle: () => void,
  excludedMedia?: Set<string>
): void {
  const received = section("Déjà reçu", view.receivedNote, view.received.map(partRow), "Rien encore : ce moteur n’a rien reçu ici.");
  const automatic = view.automatic && section("Part avec le prochain message", view.automaticNote, view.automatic.map(partRow), "Seule votre question partira.");
  let mediaSection: HTMLElement | undefined;
  if (view.media?.length && excludedMedia) {
    const mediaList = make("div", "who-context-offers");
    const mediaSummary = make("p", "who-note who-context-total");
    const updateMediaSummary = () => {
      const totalCount = view.media!.length;
      const includedCount = view.media!.filter(item => !excludedMedia.has(item.id)).length;
      mediaSummary.textContent = includedCount === 0
        ? "Aucun média ne sera envoyé à ce moteur."
        : includedCount === totalCount
          ? (totalCount === 1 ? "1 média sera envoyé à ce moteur." : totalCount + " médias seront envoyés à ce moteur.")
          : includedCount + " sur " + totalCount + (includedCount === 1 ? " média sera envoyé à ce moteur." : " médias seront envoyés à ce moteur.");
    };
    for (const item of view.media) {
      const label = make("label", "who-context-offer");
      const check = make("input");
      check.type = "checkbox";
      check.checked = !excludedMedia.has(item.id);
      check.dataset.kind = "media";
      check.dataset.mediaId = item.id;
      check.addEventListener("change", () => {
        if (check.checked) excludedMedia.delete(item.id);
        else excludedMedia.add(item.id);
        updateMediaSummary();
        toggle();
      });
      const ext = fileExtension(item.name).replace(/^\./, "").toUpperCase() || (item.kind === "image" ? "IMAGE" : item.kind === "pdf" ? "PDF" : "TXT");
      const head = make("span", "who-context-head");
      head.append(
        strokeIcon("clip", 14),
        make("span", "who-context-name", item.name),
        make("span", "who-context-size", ext + " · " + formatMediaSize(item.sizeBytes))
      );
      label.append(check, head);
      const row = make("div", "who-context-choice");
      row.append(label);
      mediaList.append(row);
    }
    updateMediaSummary();
    mediaSection = section(
      "Médias joints au prochain message",
      "Décochez les fichiers que ce moteur ne doit pas recevoir (par exemple un modèle sans vision).",
      [mediaList, mediaSummary],
      ""
    );
  }
  const offers = make("div", "who-context-offers");
  const total = make("p", "who-note who-context-total");
  const room = contextSize(engine, engineGroup(engine) === "local");
  const sum = () => {
    const chars = view.offers.filter(offer => chosen.has(offer.id)).reduce((all, offer) => all + offer.text.length, 0);
    total.textContent = chars ? weight(chars) + " joints, sur environ " + room.toLocaleString("fr-FR") + " que lit ce moteur." : "Rien de joint : seule votre question, et ce qui part d’office.";
    total.classList.toggle("warn", tokensIn(chars) > room / 2);
  };
  for (const offer of view.offers) {
    const label = make("label", "who-context-offer");
    const check = make("input");
    check.type = "checkbox";
    check.checked = chosen.has(offer.id);
    check.dataset.kind = "context";
    check.addEventListener("change", () => {
      if (check.checked) chosen.add(offer.id);
      else chosen.delete(offer.id);
      sum();
      toggle();
    });
    const text = make("span", "who-context-head");
    text.append(strokeIcon(offer.icon ?? "page", 14), make("span", "who-context-name", offer.label), make("span", "who-context-size", weight(offer.text.length)));
    const see = make("details", "who-context-see");
    see.append(make("summary", "", "Voir"), make("pre", "who-context-text", offer.text));
    label.append(check, text, ...(offer.note ? [make("span", "who-context-note", offer.note)] : []));
    const row = make("div", "who-context-choice");
    row.append(label, see);
    offers.append(row);
  }
  const join = section("À joindre au prochain message", view.offers.length ? "Chaque bloc part avant votre question, sous son nom." : undefined,
    view.offers.length ? [offers, total] : [], view.noOffer ?? "Rien à joindre pour l’instant.");
  if (view.offers.length) sum();
  box.replaceChildren(received, ...(automatic ? [automatic] : []), ...(mediaSection ? [mediaSection] : []), join);
}
