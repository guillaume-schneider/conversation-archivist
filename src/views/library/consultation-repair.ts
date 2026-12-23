import "./consultation-repair.css";
import { providerIcon } from "../../shared/provider-icons";
import { conversationKey } from "../../data/conversation-key";
import { listArchives, readArchive } from "../../data/store";
import { messageRevision, save, sites, turnParts, type Answer, type Consultation, type Turn } from "../../data/consultations";
import type { StoredArchive } from "../../data/schema";
import { webProviders } from "../../shared/web-providers";
import { action } from "./consultation-reader";

function compatible(answer: Answer, archive: { provider: string; key: string }, url: string) {
  const site = answer.site;
  return !!site && archive.provider === site && URL.parse(url)?.origin === new URL(webProviders[site].home).origin &&
    conversationKey(site, url) === archive.key;
}

export async function attachMessage(row: Consultation, turn: Turn, answer: Answer, archive: StoredArchive, id: string) {
  const url = archive.conversation.url;
  const message = archive.messages.find(each => each.id === id && each.role === "assistant");
  const markdown = (message?.markdown || message?.text || "").trim();
  if (!row.turns.includes(turn) || !turn.answers.includes(answer) || !markdown || !compatible(answer, archive, url))
    throw new Error("Cette réponse ne peut pas être rattachée à ce moteur.");
  const repaired: Answer = { ...answer, state: "saved", markdown, siteUrl: url,
    source: { key: archive.key, url, messageId: id, revision: messageRevision(archive, id), capturedAt: archive.updatedAt } };
  delete repaired.reason;
  const changed = { ...turn, answers: turn.answers.map(each => each === answer ? repaired : each) };
  const snapshot = { ...row, turns: row.turns.map(each => each === turn ? changed : each) };
  await save(snapshot, changed);
  Object.assign(answer, repaired);
  delete answer.reason;
  if (snapshot.updatedAt) row.updatedAt = snapshot.updatedAt;
}

export function repairDialog(host: HTMLElement, row: Consultation, turn: Turn, answer: Answer, finished: () => void) {
  if (!answer.site) return;
  const popup = document.createElement("dialog");
  const title = "Réparer la réponse de " + sites[answer.site];
  popup.className = "base-dialog repair-dialog";
  popup.setAttribute("aria-label", title);
  popup.innerHTML = `
    <header class="base-dialog-head"><span class="repair-provider" aria-hidden="true"></span><h2></h2></header>
    <div class="repair-fields">
      <details class="repair-question"><summary>Question de ce tour</summary><p></p></details>
      <div class="repair-archive"><label for="repair-thread">Conversation archivée</label></div>
      <select id="repair-thread"></select>
      <label>Réponse à rattacher<select></select></label>
      <blockquote aria-label="Aperçu de la réponse"></blockquote>
      <p role="status"></p>
    </div>
    <footer></footer>`;
  popup.querySelector(".repair-provider")!.innerHTML = providerIcon(answer.site);
  popup.querySelector("h2")!.textContent = title;
  popup.querySelector(".repair-question p")!.textContent = turnParts(turn).ask.trim() || turn.question;
  const [threads, messages] = popup.querySelectorAll("select");
  if (!threads || !messages) return;
  const preview = popup.querySelector("blockquote")!;
  const status = popup.querySelector<HTMLElement>('[role="status"]')!;
  let archive: StoredArchive | undefined;
  let generation = 0;
  const cancel = action("Annuler", () => popup.close());
  const refresh = action("Actualiser les archives", () => void load());
  const apply = action("Rattacher cette réponse", async () => {
    const id = messages.value;
    if (!archive || !id) return;
    const selected = archive;
    apply.disabled = cancel.disabled = refresh.disabled = threads.disabled = messages.disabled = true;
    try {
      const fresh = await readArchive(selected.key);
      const body = (a: StoredArchive) => a.messages.find(m => m.id === id && m.role === "assistant");
      if (!fresh || !body(fresh) || (body(fresh)?.markdown || body(fresh)?.text) !== (body(selected)?.markdown || body(selected)?.text))
        throw new Error("La réponse a changé. Actualisez les archives avant de la rattacher.");
      await attachMessage(row, turn, answer, fresh, id);
      popup.close();
      finished();
    } catch (error) {
      status.textContent = String(error);
      apply.disabled = cancel.disabled = refresh.disabled = threads.disabled = messages.disabled = false;
    }
  });
  popup.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
  popup.onclose = () => popup.remove();
  function show() {
    const message = archive?.messages.find(each => each.id === messages!.value);
    preview.textContent = (message?.markdown || message?.text || "").slice(0, 1200);
    apply.disabled = !message;
  }
  async function read() {
    const token = ++generation;
    archive = undefined;
    messages!.replaceChildren(new Option("Choisir une réponse", ""));
    show();
    if (!threads!.value) return;
    try {
      const result = await readArchive(threads!.value);
      if (token !== generation) return;
      archive = result;
      for (const [i, message] of (result?.messages ?? []).entries()) {
        if (message.role === "assistant" && (message.markdown || message.text).trim())
          messages!.add(new Option("№ " + (i + 1) + " · " + (message.text || message.markdown).slice(0, 100), message.id));
      }
      status.textContent = messages!.length === 1 ? "Aucune réponse dans cette archive. Mettez-la à jour depuis le site, puis actualisez la liste." : "";
    } catch (error) { if (token === generation) status.textContent = String(error); }
  }
  async function load() {
    refresh.disabled = threads!.disabled = true;
    ++generation;
    archive = undefined;
    messages!.replaceChildren();
    show();
    try {
      const archives = (await listArchives()).filter(each => compatible(answer, each, each.url));
      threads!.replaceChildren(new Option("Choisir une conversation", ""));
      for (const each of archives) threads!.add(new Option(each.title + " · " + each.url, each.key));
      threads!.value = answer.source?.key ?? archives.find(each => each.url === answer.siteUrl)?.key ?? "";
      status.textContent = "Si la conversation manque, ouvrez-la sur le site et capturez-la avec Brinfolio, puis actualisez les archives.";
      await read();
    } catch (error) { status.textContent = String(error); }
    finally { refresh.disabled = threads!.disabled = false; }
  }
  threads.onchange = () => void read();
  messages.onchange = show;
  refresh.className = "repair-refresh";
  apply.className = "repair-apply";
  popup.querySelector(".repair-archive")!.append(refresh);
  popup.querySelector("footer")!.append(cancel, apply);
  host.append(popup);
  popup.showModal();
  void load();
}
