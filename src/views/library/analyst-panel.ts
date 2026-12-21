import { streamAnswer } from "./consultation-stream";
import type { RelayProgress } from "./relay";
import { ConsultationRun, sites, type Answer, type Site, type Turn } from "./consultations";
import { answerActions } from "./consultation-brins";
import { action, adjustable } from "./consultation-reader";
import { getSetting, setSetting } from "../../data/store";
import "./analyst-panel.css";

/** « Afficher l’Analyste »: one setting for both readers, on unless unticked. */
export const ANALYST_ENABLED = "consultation-analyst-enabled";
const INTRO_SEEN = "analyst-intro-seen";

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
  send(run: ConsultationRun, question: string, site: Site,
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void): Promise<void>;
  /** « + Contexte »: texts the person may add to the draft; a disabled one shows greyed. */
  contexts: { id: string; label: string; text(): string }[];
  /** Decisions the person confirmed, local to this source. */
  decisions: { list(): string[]; save(next: string[]): Promise<void> };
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
    <div class="compare-bar"><strong>✧ Analyste</strong><button data-dismiss>Fermer</button></div>
    <div class="compare-history"></div>
    <form>
      <div class="compare-bar analyst-tools">
        <select aria-label="Insérer un contexte"><option value="">+ Contexte</option></select>
        <button type="button" data-decisions>Décisions</button>
      </div>
      <div class="decision-list" hidden></div>
      <label>Texte transmis à l’analyste uniquement
        <textarea rows="7" required></textarea>
      </label>
      <div class="compare-bar">
        <select required aria-label="Site de l’analyste"><option value="">Choisir un site</option></select>
        <button type="button" data-stop hidden>Arrêter le suivi</button>
        <button type="submit">Envoyer</button>
      </div>
    </form>`;
  const close = dialog.querySelector("button")!;
  const form = dialog.querySelector("form")!;
  const field = form.querySelector("textarea")!;
  const select = form.querySelector<HTMLSelectElement>('[aria-label="Site de l’analyste"]')!;
  const context = form.querySelector<HTMLSelectElement>(".analyst-tools select")!;
  const memory = form.querySelector<HTMLButtonElement>("[data-decisions]")!;
  const decisions = form.querySelector<HTMLElement>(".decision-list")!;
  const send = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const stop = form.querySelector<HTMLButtonElement>("[data-stop]")!;
  const history = dialog.querySelector<HTMLElement>(".compare-history")!;
  for (const [site, name] of Object.entries(sites)) select.add(new Option(name, site));
  for (const choice of source.contexts) context.add(new Option(choice.label, choice.id));
  let run: ConsultationRun | undefined;
  let saving = false;
  let dismiss!: () => void;
  const closed = new Promise<void>(resolve => { dismiss = resolve; });
  const leave = () => { if (!run && !saving) dismiss(); };
  function insert(text: string) {
    field.value = [field.value, text].filter(Boolean).join("\n\n");
    field.focus();
    update();
  }
  context.onchange = () => {
    const choice = source.contexts.find(each => each.id === context.value);
    if (choice) insert(choice.text());
    context.value = "";
  };
  async function change(index: number, remove = false) {
    if (run || saving) return;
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
    source.contexts.forEach((choice, i) => { context.options[i + 1]!.disabled = !choice.text(); });
  }
  function displayDecisions() {
    const list = source.decisions.list();
    memory.textContent = "Décisions · " + list.length;
    displayContexts();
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
  const ideas = document.createElement("div");
  ideas.className = "compare-bar analyst-tools";
  ideas.append(action("Me conseiller", () => insert("Quels passages méritent d’être retenus et pourquoi ?")),
    action("Présélectionner", () => insert("Propose des brins à partir de citations exactes, avec leur source et les points restant à vérifier.")));
  form.querySelector("label")!.before(ideas);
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
  off.title = "Retire l’Analyste des lecteurs. Ses échanges restent gardés ; le réglage est dans Paramètres.";
  off.onclick = () => void switchOff();
  void getSetting(INTRO_SEEN).then(seen => {
    if (seen || !history.isConnected) return;
    const box = document.createElement("div");
    box.className = "analyst-intro";
    const text = document.createElement("p");
    text.textContent = "L’Analyste discute de ce que vous lisez avec l’IA de votre choix, dans un fil séparé. " +
      "Rien ne part avant « Envoyer » : vous relisez le texte transmis et choisissez le site. Ses échanges restent liés à ce que vous lisez.";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.textContent = "Compris";
    ok.onclick = () => { box.remove(); void setSetting(INTRO_SEEN, true); };
    const no = document.createElement("button");
    no.type = "button";
    no.textContent = "Désactiver l’Analyste";
    no.onclick = () => void switchOff();
    box.append(text, ok, no);
    history.prepend(box);
  });
  function update() {
    off.disabled = !!run || saving;
    const last = source.history()?.at(-1)?.answers[0];
    if (last?.source) select.value = last.site;
    select.disabled = !!run || !!last?.source;
    close.disabled = field.disabled = context.disabled = memory.disabled = !!run || saving;
    for (const button of ideas.querySelectorAll("button")) button.disabled = !!run || saving;
    stop.hidden = !run;
    send.disabled = !!run || saving || !select.value || !field.value.trim();
    send.textContent = select.value ? "Envoyer à " + sites[select.value as Site] : "Envoyer";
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
    article.append(status, section);
    history.append(question, article);
    const render = streamAnswer(body, reply);
    const draw = (step?: RelayProgress) => {
      render(step);
      status.textContent = sites[reply.site] + " · " + (reply.reason ?? ({
        saved: "Archivée", pending: run ? "En cours…" : "Suivi interrompu",
        unsaved: "Non archivée", stopped: "Suivi arrêté", failed: "Échec"
      })[reply.state]);
      if (reply.state === "saved") history.append(answerActions(reply, body));
    };
    draw();
    return draw;
  }
  source.history()?.forEach(append);
  if (!source.history()?.at(-1)?.answers[0]?.source) {
    const notice = document.createElement("div");
    notice.className = "analysis-preview";
    notice.textContent = "Le site choisi recevra ce brouillon dans un nouveau fil avec son modèle par défaut. Retirez les passages que vous ne souhaitez pas partager.";
    history.append(notice);
    const topic = document.createElement("h3");
    topic.textContent = source.topic;
    notice.prepend(topic);
    if (!source.draft) source.start(field, notice, update);
  }
  if (source.draft) field.value = source.draft;
  field.placeholder = source.placeholder ?? "Discuter du bilan…";
  field.oninput = select.onchange = update;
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
      await source.send(run, field.value, select.value as Site, entry => {
        history.querySelector(".analysis-preview")?.remove();
        draw = append(entry);
        field.value = "";
        history.scrollTop = history.scrollHeight;
      }, (_, step) => draw?.(step));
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
