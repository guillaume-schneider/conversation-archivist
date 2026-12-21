import { contextStatuses, listFils } from "../../data/fils";
import { moveArchive } from "../../data/folders";
import type { StoredArchive } from "../../data/schema";
import { listEngines } from "../../data/engines";
import type { Engine } from "../../engines/engine";
import { canAnswer, openEngine, prepareEngine } from "./engines";
import { inFolder } from "./fil-view";
import { makeProposals, parseProposals, proposalRequest } from "./fil-proposals";
import { relayProviders, type RelayProgress } from "./relay";

/**
 * The window of « Tirer les fils »: the text to send, shown and changeable before it leaves;
 * the engine, the last one chosen for this; then the reply followed as it comes, and the fils it
 * proposes made (« Proposé », in « À revoir »). The exchange is a new conversation with that engine,
 * archived like any other and filed in the conversation's folder.
 */

export type SendPhase = RelayProgress["phase"];

export interface SendOutcome {
  markdown?: string;
  /** The archive of the exchange, once saved. */
  key?: string;
  failed?: string;
  stopped?: true;
}

/** Sends `text` as the first message of a new conversation with `engine`, and gives its reply. */
export type Send = (engine: Engine, text: string, progress: (phase: SendPhase) => void, signal: AbortSignal) => Promise<SendOutcome>;

export interface ProposalHooks {
  archive: StoredArchive;
  /** Shows the fils « À revoir » of the conversation's folder. */
  showReview(): void;
  /** Once something was saved: the list, the tabs' counts. */
  refresh(): void;
  send?: Send;
}

const SITE = "brinfolio.proposals.site";

export const relaySend: Send = async (engine, text, progress, signal) => {
  const session = openEngine(engine);
  signal.addEventListener("abort", () => session.stop());
  try {
    progress("opening");
    await prepareEngine(session, engine.model, engine.power);
    if (signal.aborted) return { stopped: true };
    const outcome = await session.reply(text, step => progress(step.phase));
    if (outcome.status === "done") {
      return { markdown: outcome.markdown, ...("update" in outcome && outcome.update.status === "updated" ? { key: outcome.update.update.summary.key } : {}) };
    }
    if (outcome.status === "stopped") return { stopped: true, ...(outcome.markdown ? { markdown: outcome.markdown } : {}) };
    return { failed: outcome.reason, ...(outcome.markdown ? { markdown: outcome.markdown } : {}) };
  } finally {
    await session.close();
  }
};

export async function openFilProposals(hooks: ProposalHooks): Promise<void> {
  const { archive } = hooks;
  const folder = archive.folderId ?? "none";
  const given = (await listFils()).filter(fil => inFolder(fil, folder) && contextStatuses.includes(fil.status));
  // The engines that can answer from here; the one chosen last (before engines: a site, read as its relay).
  const engines = (await listEngines()).filter(engine => canAnswer(engine) && (engine.kind !== "relay" || relayProviders.has(engine.site!)));
  if (!engines.length) throw new Error("Aucun site ne permet encore d’ouvrir une conversation d’ici.");
  const stored = localStorage.getItem(SITE) ?? "";
  const last = stored.includes(":") ? stored : stored && "relay:" + stored;
  const has = (id: string) => engines.some(engine => engine.id === id);
  const chosen = has(last) ? last : has("relay:" + archive.provider) ? "relay:" + archive.provider : engines[0]!.id;

  const dialog = make("dialog", "gather fil-proposals");
  dialog.setAttribute("aria-label", "Tirer les fils de cette conversation");
  const heading = make("h2", "", "Tirer les fils de « " + archive.conversation.title + " »");
  const intro = make("p", "gather-intro",
    "Ce texte part dans une nouvelle conversation, ouverte en arrière-plan avec le moteur choisi et archivée"
    + (archive.folderId ? " dans le même dossier" : "") + ". La réponse devient des fils « Proposé », avec les passages qu’elle cite retenus comme brins : à vous de les valider, dans « À revoir »."
    + (given.length ? ` Les ${given.length} fils validés ou à vérifier du dossier y sont, pour signaler ce qui les contredit ou les précise.` : ""));
  const settings = make("div", "gather-settings");
  const siteLabel = make("label", "gather-name", "Moteur");
  const site = make("select");
  site.setAttribute("aria-label", "Moteur de l’IA");
  for (const engine of engines) site.append(new Option(engine.name, engine.id));
  site.value = chosen;
  siteLabel.append(site);
  settings.append(siteLabel);
  const text = make("textarea", "fil-proposals-text");
  text.value = proposalRequest(archive, given);
  text.rows = 14;
  text.setAttribute("aria-label", "Texte envoyé");
  const size = make("p", "gather-status");
  const count = () => { size.textContent = text.value.length.toLocaleString("fr-FR") + " caractères"; };
  count();
  text.addEventListener("input", count);
  const state = make("p", "fil-proposals-state");
  state.setAttribute("role", "status");
  state.hidden = true;
  const reply = make("details", "fil-proposals-reply");
  reply.hidden = true;
  reply.append(make("summary", "", "La réponse"), make("pre"));
  const actions = make("div", "editor-actions gather-actions");
  const close = button("Fermer");
  const stop = button("Arrêter");
  stop.hidden = true;
  const review = button("Voir dans « À revoir »", "primary");
  review.hidden = true;
  const send = button("Envoyer", "primary");
  actions.append(close, stop, review, send);
  dialog.append(heading, intro, settings, text, size, state, reply, actions);
  document.body.append(dialog);

  let running: AbortController | undefined;
  const say = (words: string, failed = false) => {
    state.textContent = words;
    state.hidden = false;
    state.classList.toggle("failed", failed);
  };
  const end = () => { running?.abort(); dialog.close(); };
  close.addEventListener("click", end);
  dialog.addEventListener("close", () => { running?.abort(); dialog.remove(); });
  stop.addEventListener("click", () => running?.abort());
  review.addEventListener("click", () => { dialog.close(); hooks.showReview(); });

  send.addEventListener("click", () => void (async () => {
    const engine = engines.find(each => each.id === site.value);
    if (!engine || !text.value.trim() || running) return;
    localStorage.setItem(SITE, engine.id);
    const name = engine.name;
    const phases: Record<SendPhase, string> = {
      opening: "Ouverture de " + name + "…", sending: "Envoi…", waiting: name + " lit la conversation…",
      writing: name + " écrit…", saving: "Enregistrement de l’échange…"
    };
    running = new AbortController();
    send.disabled = site.disabled = text.readOnly = true;
    stop.hidden = false;
    reply.hidden = true;
    say(phases.opening);
    let outcome: SendOutcome;
    try {
      outcome = await (hooks.send ?? relaySend)(engine, text.value, phase => say(phases[phase]), running.signal);
    } catch (error) {
      outcome = { failed: error instanceof Error ? error.message : String(error) };
    }
    running = undefined;
    stop.hidden = true;
    if (outcome.key) {
      if (archive.folderId) await moveArchive(outcome.key, archive.folderId).catch(() => undefined);
      hooks.refresh();
    }
    if (outcome.markdown) {
      reply.querySelector("pre")!.textContent = outcome.markdown;
      reply.hidden = false;
    }
    const again = () => { send.disabled = site.disabled = text.readOnly = false; };
    if (outcome.stopped) { again(); return say("Suivi arrêté. La réponse continue sur le site ; elle n’est pas lue ici."); }
    if (outcome.failed) { again(); return say("Échec : " + outcome.failed + ".", true); }
    const proposals = parseProposals(outcome.markdown ?? "");
    if (!proposals.length) {
      again();
      return say("Aucun fil lu dans la réponse : " + name + " n’a pas suivi la forme demandée, ou n’a rien trouvé d’établi. La réponse est ci-dessous.", true);
    }
    try {
      const made = await makeProposals(archive.key, proposals, given, archive.folderId);
      hooks.refresh();
      say(made.fils + (made.fils > 1 ? " fils proposés" : " fil proposé")
        + (made.quotes ? ", " + made.quotes + (made.quotes > 1 ? " passages retenus comme brins" : " passage retenu comme brin") : "")
        + (made.missed ? " ; " + made.missed + (made.missed > 1 ? " citations introuvables telles quelles dans la conversation" : " citation introuvable telle quelle dans la conversation") : "")
        + ". Ils attendent votre décision dans « À revoir ».");
      send.hidden = true;
      review.hidden = false;
      review.focus();
    } catch (error) {
      again();
      say("Propositions non enregistrées : " + (error instanceof Error ? error.message : String(error)), true);
    }
  })());

  dialog.showModal();
  text.focus();
  text.setSelectionRange(0, 0);
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", content = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content) element.textContent = content;
  return element;
}

function button(content: string, className = ""): HTMLButtonElement {
  const element = make("button", className, content);
  element.type = "button";
  return element;
}
