import { messagePassage, reloadMessageBrins } from "./brin-reader";
import { storePassage } from "./brins";
import { MAX_BRIN_TEXT, quoteOf, type BrinInput } from "../../data/brins";
import { createFolio, editFolio, folioBrin, listFolios, MAX_ITEMS } from "../../data/folios";
import { updateArchive } from "../../data/store";
import { sourceMessage, type Answer } from "./consultations";
import { action } from "./consultation-reader";

/** Match in the write transaction, including comparisons saved before brins were supported. */
export async function keepAnswer(answer: Answer, selection: string | BrinInput = "") {
  const key = answer.source?.key;
  if (!key || answer.state !== "saved") throw new Error("Cette réponse n’a pas été archivée.");
  let id: string | undefined;
  let reason = "La réponse a changé ou figure plusieurs fois. Sélectionnez le passage dans la conversation.";
  const summary = await updateArchive(key, archive => {
    const message = sourceMessage(archive, answer);
    if (!message) return false;
    let input: BrinInput;
    if (typeof selection === "string") {
      const excerpt = selection.trim() || message.text;
      const start = message.text.indexOf(excerpt);
      if (!excerpt.trim() || start < 0 || message.text.lastIndexOf(excerpt) !== start) {
        reason = "Sélection ambiguë ou introuvable. Essayez un passage plus précis dans la conversation.";
        return false;
      }
      input = { messageId: message.id, quote: quoteOf(message.text, start, start + excerpt.length), markdown: selection.trim() || answer.markdown };
    } else input = selection;
    if (input.messageId !== message.id) return false;
    if (Math.max(input.markdown.length, input.quote.exact.length) > MAX_BRIN_TEXT) {
      reason = "Réponse trop longue. Sélectionnez un passage plus court.";
      return false;
    }
    const kept = storePassage(archive, input, true);
    id = kept.brin.id;
    return kept.created;
  });
  if (!summary) throw new Error("Archive source introuvable.");
  if (!id) throw new Error(reason);
  return folioBrin(key, id);
}

export async function addAnswerToFolio(id: string, item: ReturnType<typeof folioBrin>) {
  return editFolio(id, draft => {
    if (draft.items.some(entry => entry.kind === "brin" && entry.archiveKey === item.archiveKey &&
        entry.brinId === item.brinId)) return undefined;
    if (draft.items.length >= MAX_ITEMS) throw new Error("Ce folio est plein.");
    draft.items.push(item);
    return draft;
  });
}

export function answerActions(answer: Answer, body: HTMLElement) {
  const bar = document.createElement("div");
  bar.className = "compare-bar";
  const add = action("+ Folio", () => { void retain(); });
  add.title = "Retenir un brin et choisir un folio";
  const destination = document.createElement("select");
  destination.setAttribute("aria-label", "Ajouter le brin à un folio");
  destination.hidden = true;
  const feedback = document.createElement("small");
  feedback.setAttribute("role", "status");
  let item: Awaited<ReturnType<typeof keepAnswer>> | undefined;
  add.onmousedown = event => event.preventDefault();
  async function retain() {
    const article = body.closest("article")!;
    destination.hidden = true;
    add.disabled = true;
    add.hidden = false;
    try {
      const passage = messagePassage(article);
      if (!passage) throw new Error("Passage indisponible. Ouvrez la conversation source pour le retenir.");
      item = await keepAnswer(answer, passage.input);
      await reloadMessageBrins(article);
      feedback.textContent = passage.excerpt ? "Extrait retenu" : "Réponse retenue";
      destination.replaceChildren(new Option("+ Folio", ""), new Option("Nouveau folio…", "+"));
      for (const folio of await listFolios()) destination.add(new Option(folio.title, folio.id));
      destination.hidden = false;
      add.hidden = true;
      destination.focus();
    } catch (error) { feedback.textContent = String(error); }
    finally { add.disabled = false; }
  }
  destination.onchange = async () => {
    if (!item || !destination.value) return;
    destination.disabled = true;
    try {
      const create = destination.value === "+";
      const title = create ? prompt("Titre du nouveau folio")?.trim() : "";
      if (create && !title) return;
      const folio = title ? await createFolio(title, [item]) : await addAnswerToFolio(destination.value, item);
      if (create) destination.add(new Option(folio.title, folio.id));
      feedback.textContent = "Dans « " + folio.title + " »";
    } catch (error) { feedback.textContent = String(error); }
    finally {
      destination.value = "";
      destination.disabled = false;
    }
  };
  bar.append(add, destination, feedback);
  return bar;
}
