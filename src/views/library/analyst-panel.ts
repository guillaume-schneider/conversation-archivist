import { streamAnswer } from "./consultation-stream";
import type { RelayProgress } from "./relay";
import { ConsultationRun, continues, type Answer, type Turn } from "./consultations";
import { openEngine } from "./engines";
import { answerEngine, answerName, type Engine } from "../../engines/engine";
import { listEngines } from "../../data/engines";
import { estimateTokens } from "../export/ai-exporter";
import { answerActions } from "./consultation-brins";
import { action, adjustable } from "./consultation-reader";
import { getSetting, setSetting } from "../../data/store";
import components from "../export/components.css?raw";
import "./analyst-panel.css";

/** « Afficher l’Analyste »: one setting for both readers, on unless unticked. */
export const ANALYST_ENABLED = "consultation-analyst-enabled";

export async function analystEnabled() {
  return await getSetting(ANALYST_ENABLED) !== false;
}

/** What the Analyste talks about: a consultation's turn, or one conversation. */
export interface AnalystSource {
  /** The panel's accessible name. */
  label: string;
  /** Shown above the first draft. */
  topic: string;
  /** The dialogue so far: a single site, one thread. */
  history(): Turn[] | undefined;
  /** Sends one question on that thread, and records it. */
  send(run: ConsultationRun, question: string, engine: Engine,
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void, model?: string): Promise<void>;
  /**
   * « + Contexte »: what the person may add to the draft. `available` says, without making it, whether
   * there is something (a choice that asks a question first, such as a range); otherwise its text does.
   * A text left empty adds nothing.
   */
  contexts: { id: string; label: string; text(): string; available?(): boolean }[];
  /**
   * Ready-made requests: each fills the draft, nothing is sent. `context` names what the request is about:
   * at the start of a dialogue, if nothing has been joined yet, it is joined with it, in view in the draft.
   */
  requests: { label: string; text: string; context?: string; hint?: string }[];
  /** Decisions the person confirmed, local to this source; none: the reader keeps them in the conversation's memory. */
  decisions?: { list(): string[]; save(next: string[]): Promise<void> };
  /** In place of the title: the reader's tabs (Analyste, Mémoire). */
  tabs?: HTMLElement;
  /** A button beside « + Contexte », such as « Mémoire » in the reader. */
  tool?: HTMLButtonElement;
  /** The first draft, and what to show with it before anything is sent. */
  start(field: HTMLTextAreaElement, notice: HTMLElement, update: () => void): void;
  /** A draft asked for by the reader, such as a selected passage: it replaces any other. */
  draft?: string | undefined;
  /** The empty field’s hint. */
  placeholder?: string;
  /** Once « Désactiver l’Analyste » has switched it off: the reader takes its commands away. */
  disable(): void;
}

/** The Analyste's panel, in `dialog`, until it is closed or `signal` ends it. */
export async function openAnalystPanel(dialog: HTMLElement, source: AnalystSource, signal?: AbortSignal) {
  dialog.classList.add("analyst");
  dialog.setAttribute("aria-label", source.label);
  dialog.innerHTML = `
    <div class="compare-bar analyst-head"><strong class="analyst-title">✧ Analyste</strong><button type="button" data-dismiss class="panel-close" aria-label="Fermer" title="Fermer">×</button></div>
    <div class="compare-history"></div>
    <form>
      <div class="decision-list" hidden></div>
      <label class="analyst-field"><span class="analyst-field-label">Texte transmis à l’analyste uniquement</span>
        <textarea rows="5" required></textarea>
      </label>
      <div class="compare-bar analyst-tools">
        <select aria-label="Insérer un contexte"><option value="">+ Contexte</option></select>
        <button type="button" data-decisions>Décisions</button>
      </div>
      <div class="compare-bar analyst-send">
        <select required aria-label="Moteur de l’analyste"><option value="">Choisir un moteur</option></select>
        <button type="button" data-stop hidden>Arrêter</button>
        <button type="submit">Envoyer</button>
      </div>
    </form>`;
  const kit = document.createElement("style");
  kit.textContent = "@scope (.analyst) {" + components + "}";
  dialog.prepend(kit);
  if (source.tabs) dialog.querySelector(".analyst-title")!.replaceWith(source.tabs);
  const close = dialog.querySelector<HTMLButtonElement>("[data-dismiss]")!;
  const form = dialog.querySelector("form")!;
  const field = form.querySelector("textarea")!;
  const select = form.querySelector<HTMLSelectElement>('[aria-label="Moteur de l’analyste"]')!;
  const context = form.querySelector<HTMLSelectElement>(".analyst-tools select")!;
  const memory = form.querySelector<HTMLButtonElement>("[data-decisions]")!;
  const decisions = form.querySelector<HTMLElement>(".decision-list")!;
  const send = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const stop = form.querySelector<HTMLButtonElement>("[data-stop]")!;
  const history = dialog.querySelector<HTMLElement>(".compare-history")!;
  if (!source.decisions) memory.remove();
  if (source.tool) form.querySelector(".analyst-tools")!.append(source.tool);
  // The engines, read once: a dialogue whose engine was deleted since shows it, and cannot go on.
  let engines: Engine[] = [];
  const chosen = () => engines.find(engine => engine.id === select.value);
  void listEngines().then(list => {
    engines = list;
    for (const engine of list) select.add(new Option(engine.name, engine.id));
    const last = source.history()?.at(-1)?.answers[0];
    if (continues(last) && !list.some(engine => engine.id === answerEngine(last!).id)) {
      const gone = new Option(answerName(last!) + " (supprimé)", answerEngine(last!).id);
      gone.disabled = true;
      select.add(gone);
    }
    update();
  });
  for (const choice of source.contexts) context.add(new Option(choice.label, choice.id));
  let run: ConsultationRun | undefined;
  let saving = false;
  let dismiss!: () => void;
  const closed = new Promise<void>(resolve => { dismiss = resolve; });
  const leave = () => { if (!run && !saving) dismiss(); };
  // Whether the draft already carries what it is about: a context, a passage, or a first draft.
  let joined = !!source.draft;
  function insert(...texts: string[]) {
    field.value = [field.value, ...texts].filter(Boolean).join("\n\n");
    field.focus();
    update();
  }
  context.onchange = () => {
    const choice = source.contexts.find(each => each.id === context.value);
    const text = choice?.text();
    if (text) { joined = true; insert(text); }
    context.value = "";
  };
  async function change(index: number, remove = false) {
    if (run || saving || !source.decisions) return;
    const next = [...source.decisions.list()];
    if (remove) next.splice(index, 1);
    else {
      const text = prompt("Décision à retenir", next[index] ?? "")?.trim();
      if (!text) return;
      next[index] = text;
    }
    saving = true;
    update();
    try {
      await source.decisions.save(next);
      displayDecisions();
    } catch (error) { alert(String(error)); }
    finally { saving = false; update(); if (signal?.aborted) leave(); }
  }
  function displayContexts() {
    source.contexts.forEach((choice, i) => { context.options[i + 1]!.disabled = !(choice.available ? choice.available() : choice.text()); });
  }
  function displayDecisions() {
    displayContexts();
    if (!source.decisions) return;
    const list = source.decisions.list();
    memory.textContent = "Décisions · " + list.length;
    decisions.replaceChildren("Locales à ce dialogue. Utilisez « + Contexte » pour les joindre au brouillon.");
    list.forEach((text, i) => {
      const line = document.createElement("p");
      line.append(text, " ", action("Modifier", () => change(i)), action("Oublier", () => change(i, true)));
      decisions.append(line);
    });
    decisions.append(action("+ Décision", () => change(list.length)));
  }
  displayDecisions();
  memory.onclick = () => { decisions.hidden = !decisions.hidden; };
  // Ways to start, shown with the first draft. A request speaks of « the joined conversation »: at
  // a dialogue's start, it joins it if nothing is. Later questions go on the same thread, where the site has it.
  const ideas = document.createElement("div");
  ideas.className = "analyst-ideas";
  ideas.append(...source.requests.map(request => {
    const idea = document.createElement("button");
    idea.type = "button";
    idea.className = "analyst-idea";
    const name = document.createElement("strong");
    name.textContent = request.label;
    idea.append(name);
    if (request.hint) {
      const hint = document.createElement("span");
      hint.textContent = request.hint;
      idea.append(hint);
    }
    idea.title = "Écrit la demande dans le champ ; rien ne part avant « Envoyer »";
    idea.onclick = () => {
      const fresh = !continues(source.history()?.at(-1)?.answers[0]);
      const about = fresh && !joined && request.context ? source.contexts.find(each => each.id === request.context)?.text() : "";
      if (about) joined = true;
      insert(...(about ? [about] : []), request.text);
    };
    return idea;
  }));
  // What the draft weighs, said before it is sent: nothing is ever cut without the person.
  const volume = document.createElement("small");
  volume.className = "analyst-volume";
  volume.setAttribute("aria-live", "polite");
  form.querySelector("label")!.after(volume);
  // The model: the site's own unless one is chosen; the list is read from the site when asked for.
  const model = document.createElement("select");
  model.setAttribute("aria-label", "Modèle de l’analyste");
  model.add(new Option("Modèle par défaut", ""));
  model.add(new Option("Choisir un modèle…", "load"));
  select.after(model);
  let listed = "";
  model.onchange = async () => {
    if (model.value !== "load") return update();
    const engine = chosen();
    model.value = "";
    if (!engine || listed === engine.id) return;
    model.disabled = true;
    model.options[1]!.text = "Lecture des modèles…";
    const thread = source.history()?.at(-1)?.answers[0]?.source;
    const session = openEngine(engine, thread);
    try {
      const { models } = await session.models();
      for (const option of [...model.options].slice(2)) option.remove();
      for (const item of models) model.add(new Option(item.label, item.label));
      listed = engine.id;
      model.options[1]!.text = models.length ? "Choisir un modèle…" : "Aucun modèle proposé";
    } catch (error) {
      model.options[1]!.text = "Modèles illisibles — réessayer";
      volume.textContent = String(error);
    } finally {
      await session.close().catch(() => {});
      model.disabled = !!run || saving;
      update();
    }
  };
  // Said once: what the Analyste does and sends. Switching it off stays at hand, at the panel's foot.
  const switchOff = async () => {
    if (run || saving) return;
    await setSetting(ANALYST_ENABLED, false);
    dismiss();
    source.disable();
  };
  const off = document.createElement("button");
  off.type = "button";
  off.className = "analyst-off";
  off.textContent = "Désactiver l’Analyste";
  off.title = "Retire l’Analyste des lecteurs. Ses échanges restent gardés ; le réglage est dans Paramètres → Analyste.";
  off.onclick = () => void switchOff();
  function update() {
    off.disabled = !!run || saving;
    const last = source.history()?.at(-1)?.answers[0];
    if (continues(last)) select.value = answerEngine(last!).id;
    select.disabled = !!run || continues(last);
    close.disabled = field.disabled = context.disabled = memory.disabled = !!run || saving;
    if (source.tool) source.tool.disabled = !!run || saving;
    for (const button of ideas.querySelectorAll("button")) button.disabled = !!run || saving;
    stop.hidden = !run;
    if (listed && listed !== select.value) {
      for (const option of [...model.options].slice(2)) option.remove();
      listed = "";
    }
    model.disabled = !!run || saving || !chosen();
    model.options[0]!.text = chosen()?.model ? "Modèle du moteur : " + chosen()!.model : "Modèle par défaut";
    // Measured against the engine's context when it says it (a local model), otherwise against what sites take.
    const tokens = estimateTokens(field.value);
    const room = chosen()?.contextTokens;
    const long = tokens > (room ?? 60000);
    volume.textContent = field.value.trim() ? "≈ " + tokens.toLocaleString("fr-FR") + " tokens" +
      (!long ? "" : room ? " · plus que la taille de contexte de « " + chosen()!.name + " » (" + room.toLocaleString("fr-FR") + ") : le début ou la fin sera perdu. Rien n’est retiré sans vous ; réduisez la portée au besoin."
        : " · long : certains sites coupent ou refusent un tel volume. Rien n’est retiré sans vous ; réduisez la portée au besoin.") : "";
    volume.classList.toggle("long", long);
    send.disabled = !!run || saving || !chosen() || !field.value.trim();
    send.textContent = chosen() ? "Envoyer à " + chosen()!.name : "Envoyer";
  }
  function append(entry: Turn) {
    const question = document.createElement("p");
    question.textContent = entry.question;
    const body = document.createElement("div");
    body.className = "compare-body";
    const status = document.createElement("small");
    const reply = entry.answers[0]!;
    const article = document.createElement("article");
    const section = document.createElement("section");
    section.append(body);
    // Its footer, as in a consultation: the message's tools (moved there once shown) and « + Folio ».
    const footer = document.createElement("div");
    footer.className = "compare-bar compare-actions";
    article.append(status, section, footer);
    history.append(question, article);
    let kept = false;
    const render = streamAnswer(body, reply);
    const draw = (step?: RelayProgress) => {
      render(step);
      status.textContent = answerName(reply) + " · " + (reply.reason ?? ({
        saved: "Archivée", answered: "Gardée ici", pending: run ? "En cours…" : "Suivi interrompu",
        unsaved: "Non archivée", stopped: "Suivi arrêté", failed: "Échec"
      })[reply.state]);
      if (reply.state === "saved" && !step && !kept) { kept = true; footer.append(answerActions(reply, body)); }
    };
    draw();
    return draw;
  }
  source.history()?.forEach(append);
  if (!continues(source.history()?.at(-1)?.answers[0])) {
    // The first draft: what it is about, what the Analyste does, and ways to start.
    const notice = document.createElement("div");
    notice.className = "analysis-preview";
    const topic = document.createElement("h3");
    topic.textContent = source.topic;
    const said = document.createElement("p");
    said.className = "analyst-lead";
    said.textContent = "Discutez-en avec l’IA de votre choix, dans un dialogue à part. Rien ne part avant « Envoyer » : " +
      "vous relisez le texte transmis, et retirez ce que vous ne voulez pas partager.";
    notice.append(topic, said);
    if (source.requests.length) {
      const begin = document.createElement("p");
      begin.className = "analyst-ideas-title";
      begin.textContent = "Pour commencer";
      notice.append(begin, ideas);
    }
    history.append(notice);
    if (!source.draft) source.start(field, notice, update);
    joined ||= !!field.value.trim();
  }
  if (source.draft) field.value = source.draft;
  field.placeholder = source.placeholder ?? "Discuter du bilan…";
  field.oninput = () => { if (!field.value.trim()) joined = false; update(); };
  select.onchange = update;
  const warn = (event: BeforeUnloadEvent) => { if (run) event.preventDefault(); };
  adjustable(dialog, "Largeur de l’analyste");
  stop.onclick = () => run?.stop();
  form.onsubmit = async event => {
    event.preventDefault();
    if (run || send.disabled) return;
    run = new ConsultationRun();
    update();
    let draw: ((step?: RelayProgress) => void) | undefined;
    try {
      await source.send(run, field.value, chosen()!, entry => {
        history.querySelector(".analysis-preview")?.remove();
        draw = append(entry);
        field.value = "";
        joined = false;
        history.scrollTop = history.scrollHeight;
      }, (_, step) => draw?.(step), model.value || undefined);
    } catch (error) { alert(String(error)); }
    finally {
      run = undefined;
      update();
      if (signal?.aborted) leave();
      field.focus();
    }
  };
  dialog.append(off);
  update();
  dialog.hidden = false;
  try {
    close.focus();
    window.addEventListener("beforeunload", warn);
    history.scrollTop = source.history()?.length ? history.scrollHeight : 0;
    close.onclick = leave;
    signal?.addEventListener("abort", leave, { once: true });
    await closed;
  } finally {
    signal?.removeEventListener("abort", leave);
    window.removeEventListener("beforeunload", warn);
    dialog.hidden = true;
    dialog.classList.remove("analyst");
    dialog.replaceChildren();
  }
}
