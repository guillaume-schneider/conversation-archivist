import { action } from "./consultation-reader";
import { availableModels, continues, nextVoice, previous, voiceOf, type Consultation, type Recipient } from "./consultations";
import type { Engine } from "../../engines/engine";
import { drawWho, engineIcon } from "./who-answers";
import { knownChoices } from "./site-models";
import { voiceContext } from "./consultation-context";
import type { ContextView } from "./engine-context";
import type { JoinedBlock } from "../../data/consultations";
import { mediaMeta, type MediaAttachment } from "../../shared/media-attachments";
import { addEngineLink, drawEngineSearch, knownModels } from "./engine-search";

/**
 * Who a question goes to: a switch per voice, a moteur with its model and power. Each moteur is
 * offered once; one asked several times in the consultation (Sonnet and Opus on one account) has
 * a switch per voice. Opening a model menu never adds a recipient.
 */
export function modelPicker(
  form: HTMLFormElement,
  current: () => Consultation,
  changed: () => void,
  engines: Engine[],
  currentAttachments: () => MediaAttachment[] = () => []
) {
  const toolbar = form.querySelector<HTMLElement>(".compare-recipients")!;
  /** Per voice: the blocks joined to its next question (the « Contexte » tab), by id and as sent. */
  const joinedChoices = new Map<string, { ids: string[]; blocks: JoinedBlock[] }>();
  /** Per voice: attached media ids excluded for this voice (all attached media are sent by default). */
  const excludedMediaByVoice = new Map<string, string[]>();
  /** Per voice: its « Contexte » as last read, to take the chosen blocks from. */
  const views = new Map<string, ContextView>();
  /** Voices whose context is being read before their first question: sending waits. */
  const pending = new Set<string>();
  const setJoined = (voice: string, ids: string[]) => {
    const offers = views.get(voice)?.offers ?? [];
    const found = ids.flatMap(id => offers.filter(offer => offer.id === id));
    const blocks = found.map(({ label, text }) => ({ label, text }));
    if (blocks.length) joinedChoices.set(voice, { ids: found.map(offer => offer.id), blocks });
    else joinedChoices.delete(voice);
  };
  const menu = document.createElement("div");
  menu.className = "compare-voice-menu";
  menu.id = "compare-model-menu";
  menu.hidden = true;
  menu.setAttribute("role", "dialog");
  form.closest(".consultation")!.append(menu);
  let active: string | undefined;
  /** A voice just added to a consultation begun, with something to join: its window opens on « Contexte ». */
  let onContext: string | undefined;
  /** A second voice of a moteur, just added: its model first, then its context (two steps). */
  let guided: string | undefined;
  let busy = false;
  type Choice = ReturnType<typeof make>;
  function make(engine: Engine, voice: string, extra: boolean) {
    const group = document.createElement("div");
    group.className = "recipient";
    group.dataset.engine = engine.id;
    group.dataset.voice = voice;
    if (engine.site) group.dataset.site = engine.site;
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.onchange = changed;
    group.onclick = event => {
      if (event.target === group && !box.disabled) box.click();
    };
    const name = document.createElement("span");
    name.className = "recipient-name";
    name.textContent = engine.name;
    label.append(box, engineIcon(engine, 16), name);
    const trigger = action("", () => {
      if (active === voice) return dismiss();
      dismiss();
      active = voice;
      trigger.setAttribute("aria-expanded", "true");
      menu.setAttribute("aria-label", "Modèles de " + engine.name);
      menu.hidden = false;
      const choice = choices.find(c => c.voice === voice)!;
      const panel = document.createElement("div");
      panel.className = "who-panel";
      menu.replaceChildren(panel);
      const row = current();
      const remove = action("Retirer", () => {
        choice.box.checked = false;
        dismiss();
        changed();
        add.focus();
      }, "who-link danger");
      let read = engine.site ? knownChoices(engine.site) : undefined;
      drawWho(panel, {
        engines: [engine],
        choice: { engineId: engine.id, model: choice.value, power: choice.power },
        once: false, noOnce: true, footLinks: [remove],
        ...(onContext === voice ? { startTab: "context" as const } : {}),
        ...(guided === voice ? { guided: true } : {}),
        context: {
          chosen: joinedChoices.get(voice)?.ids ?? [],
          excludedMedia: excludedMediaByVoice.get(voice) ?? [],
          load: async each => {
            const base = await voiceContext(row, voice, each);
            const media = currentAttachments().map(mediaMeta);
            const view: ContextView = { ...base, ...(media.length ? { media } : {}) };
            views.set(voice, view);
            return view;
          }
        },
        models: async () => (await availableModels(row, engine, voice)).models,
        siteMenu: () => read,
        reread: async () => { read = { ...await availableModels(row, engine, voice), readAt: new Date().toISOString() }; },
        preview: async () => continues(previous(row, voice))
          ? { title: "Conversation en cours.", text: "Cette voix reprend ses propres échanges." }
          : { title: "Nouvelle conversation.", text: joinedChoices.get(voice)
            ? "Cette voix recevra les contextes joints, puis le prochain message."
            : "Cette voix recevra le texte du prochain message, brins insérés compris. « Contexte » pour lui joindre une mémoire ou d’autres réponses." },
        use: pick => {
          setJoined(voice, pick.context ?? []);
          if (pick.excludedMedia?.length) excludedMediaByVoice.set(voice, pick.excludedMedia);
          else excludedMediaByVoice.delete(voice);
          choice.value = pick.model ?? "";
          choice.power = pick.power ?? "";
          dismiss(true);
          changed();
        },
        cancel: () => dismiss(true)
      });
      position();
    }, "choose-model");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", menu.id);
    trigger.setAttribute("aria-haspopup", "dialog");
    group.append(label, trigger);
    return { engine, voice, extra, group, box, label, name, trigger, value: "", power: "" };
  }
  const choices = engines.map(engine => make(engine, engine.id, false));
  toolbar.append(...choices.map(c => c.group));
  const all = action("Tous", () => {
    for (const choice of choices) if (!choice.group.hidden) choice.box.checked = true;
    changed();
  }, "all-sites");
  const search = document.createElement("div");
  search.className = "engine-search compare-engine-search";
  search.hidden = true;
  search.setAttribute("role", "dialog");
  search.setAttribute("aria-label", "Ajouter un moteur");
  menu.after(search);
  const add = action("＋ Ajouter un moteur", () => {
    if (!search.hidden) return dismiss(true);
    dismiss();
    search.hidden = false;
    add.setAttribute("aria-expanded", "true");
    drawEngineSearch(search, {
      engines, known: knownModels, add: addEngineLink(),
      choose: pick => {
        const engine = engines.find(each => each.id === pick.engineId)!;
        const voice = nextVoice(engine, choices.filter(c => c.box.checked || previous(current(), c.voice)).map(c => c.voice));
        const c = choices.find(each => each.voice === voice) ?? addVoice(engine, voice);
        c.box.checked = true;
        c.value = pick.model ?? "";
        c.power = pick.power ?? "";
        joinedChoices.delete(voice);
        dismiss();
        changed();
        // Another voice of a moteur already asked: told apart by its model, chosen before its context.
        const again = voice !== engine.id;
        const open = (context = false) => {
          onContext = context && !again ? voice : undefined;
          guided = again && current().turns.length ? voice : undefined;
          c.trigger.click();
          onContext = guided = undefined;
          if (!menu.contains(document.activeElement)) menu.querySelector<HTMLButtonElement>("button")?.focus();
        };
        const row = current();
        if (!row.turns.length || continues(previous(row, voice))) return open();
        // A new voice in a consultation begun: the memory of its one source conversation, joined at once.
        pending.add(voice);
        let offered = false;
        void voiceContext(row, voice, engine).then(view => {
          views.set(voice, view);
          offered = view.offers.length > 0;
          const memories = view.offers.filter(offer => offer.id.startsWith("memory:"));
          if (memories.length === 1 && !joinedChoices.has(voice)) setJoined(voice, [memories[0]!.id]);
        }, () => undefined).finally(() => {
          pending.delete(voice);
          changed();
          if (c.box.checked && !active && search.hidden) open(offered);
        });
      },
      cancel: () => dismiss(true)
    });
    position();
  }, "compose-add");
  add.title = "Ajouter un moteur, ou une nouvelle voix du même moteur";
  add.setAttribute("aria-haspopup", "dialog");
  add.setAttribute("aria-expanded", "false");
  toolbar.append(all, add);

  /** Another voice of a moteur, after its others. */
  function addVoice(engine: Engine, voice: string): Choice {
    const choice = make(engine, voice, true);
    const after = choices.filter(c => c.engine.id === engine.id).at(-1);
    if (after) after.group.after(choice.group);
    else all.before(choice.group);
    choices.splice(after ? choices.indexOf(after) + 1 : choices.length, 0, choice);
    return choice;
  }
  function dropExtras() {
    for (const c of choices.filter(each => each.extra)) {
      c.group.remove();
      choices.splice(choices.indexOf(c), 1);
    }
  }

  function dismiss(focus = false) {
    if (!search.hidden) {
      search.hidden = true;
      add.setAttribute("aria-expanded", "false");
      if (focus) add.focus();
    }
    const trigger = choices.find(c => c.voice === active)?.trigger;
    trigger?.setAttribute("aria-expanded", "false");
    if (focus) trigger?.focus();
    active = undefined;
    menu.hidden = true;
    menu.replaceChildren();
  }
  function position() {
    const popup = search.hidden ? menu : search;
    const trigger = search.hidden ? choices.find(c => c.voice === active)?.trigger : add;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const left = Math.max(10, Math.min(rect.left, window.innerWidth - popup.offsetWidth - 10));
    const above = rect.top > window.innerHeight - rect.bottom;
    popup.style.left = left + "px";
    const room = Math.max(110, (above ? rect.top : window.innerHeight - rect.bottom) - 18);
    popup.style.setProperty("--who-room", room + "px");
    popup.style.maxHeight = Math.min(search.hidden ? 620 : 480, room) + "px";
    popup.style.top = above ? "auto" : rect.bottom + 6 + "px";
    popup.style.bottom = above ? window.innerHeight - rect.top + 6 + "px" : "auto";
  }
  function outside(event: Event) {
    const node = event.target as Node;
    if (!search.hidden && !search.contains(node) && !add.contains(node)) dismiss();
    if (active && !menu.contains(node) && !choices.some(c => c.trigger.contains(node))) dismiss();
  }
  const events = new AbortController();
  const options = { signal: events.signal };
  document.addEventListener("pointerdown", outside, options);
  document.addEventListener("focusin", outside, options);
  window.addEventListener("resize", position, options);
  form.addEventListener("scroll", position, options);
  /** « Claude · Opus · Élevé » when Claude is asked more than once, else « Claude ». */
  function caption(c: Choice): string {
    const model = c.value || c.engine.model;
    const power = c.power || c.engine.power;
    const siblings = choices.filter(each => each.engine.id === c.engine.id);
    return siblings.length > 1
      ? [c.engine.name + " № " + (siblings.indexOf(c) + 1), model || "par défaut", power].filter(Boolean).join(" · ") : c.engine.name;
  }
  return {
    choices, dismiss,
    get open() { return !!active || !search.hidden; },
    get pendingMemory() { return choices.some(c => c.box.checked && pending.has(c.voice)); },
    /** The voices ticked, each with the model and power asked of it. */
    selected(): Recipient[] {
      const liveIds = new Set(currentAttachments().map(att => att.id));
      return choices.filter(c => c.box.checked).map(c => {
        const joined = joinedChoices.get(c.voice)?.blocks;
        const excluded = (excludedMediaByVoice.get(c.voice) ?? []).filter(id => liveIds.has(id));
        return { voice: c.voice, engine: c.engine,
          ...(c.value ? { model: c.value } : {}), ...(c.power ? { power: c.power } : {}),
          ...(joined ? { joined } : {}), ...(excluded.length ? { excludedMedia: excluded } : {}) };
      });
    },
    /** The label of a voice, as its switch shows it. */
    name(voice: string): string {
      const choice = choices.find(c => c.voice === voice);
      return choice ? caption(choice) : voice;
    },
    /** The question left with its blocks: the next one starts with none. */
    sent() {
      joinedChoices.clear();
      excludedMediaByVoice.clear();
      views.clear();
    },
    reset() {
      dismiss();
      joinedChoices.clear();
      excludedMediaByVoice.clear();
      views.clear();
      pending.clear();
      dropExtras();
      const row = current();
      // Each voice of the consultation beyond its moteur's first: a switch of its own.
      const voices = [...new Set(row.turns.flatMap(turn => turn.answers.map(voiceOf)))];
      for (const voice of voices) {
        const engine = engines.find(each => voice.startsWith(each.id + "~"));
        if (engine && !choices.some(c => c.voice === voice)) addVoice(engine, voice);
      }
      for (const c of choices) {
        const prior = previous(row, c.voice);
        c.box.checked = continues(prior);
        c.value = prior?.requestedModel && prior.requestedModel !== c.engine.model ? prior.requestedModel : "";
        c.power = prior?.requestedPower ?? "";
      }
    },
    /** The first question's recipients, chosen elsewhere: a voice each, a moteur's first then its next. */
    prefill(recipients: { engineId: string; model?: string; power?: string; excludedMedia?: string[] }[]) {
      for (const c of choices) c.box.checked = false;
      excludedMediaByVoice.clear();
      const used: string[] = [];
      for (const each of recipients) {
        const engine = engines.find(item => item.id === each.engineId);
        if (!engine) continue;
        const voice = nextVoice(engine, used);
        used.push(voice);
        const choice = choices.find(c => c.voice === voice) ?? addVoice(engine, voice);
        choice.box.checked = true;
        choice.value = each.model && each.model !== engine.model ? each.model : "";
        choice.power = each.power && each.power !== engine.power ? each.power : "";
        if (each.excludedMedia?.length) excludedMediaByVoice.set(voice, [...each.excludedMedia]);
      }
      changed();
    },
    update(disabled: boolean) {
      if (disabled && !busy) dismiss();
      busy = disabled;
      all.disabled = busy;
      add.disabled = busy;
      for (const c of choices) {
        const name = caption(c);
        const fresh = current().turns.length && !continues(previous(current(), c.voice));
        c.group.hidden = !!current().turns.length && !c.box.checked && !previous(current(), c.voice);
        c.box.disabled = busy;
        c.name.textContent = name;
        c.label.title = fresh ? name + " · Nouvelle conversation" : name;
        c.trigger.hidden = !c.box.checked;
        c.trigger.disabled = busy;
        const shown = [c.value || c.engine.model || "Par défaut", c.power].filter(Boolean).join(" · ");
        c.trigger.textContent = shown;
        // The blocks joined to its next question, on its chip: one by its name, several by their number.
        const joined = c.box.checked ? joinedChoices.get(c.voice)?.blocks ?? [] : [];
        const liveMedia = currentAttachments();
        const excluded = c.box.checked ? (excludedMediaByVoice.get(c.voice) ?? []).filter(id => liveMedia.some(att => att.id === id)) : [];
        const mediaHint = excluded.length
          ? (excluded.length >= liveMedia.length ? "sans médias" : (liveMedia.length - excluded.length) + "/" + liveMedia.length + " médias")
          : "";
        const saidParts = [
          joined.length === 1 ? joined[0]!.label : joined.length ? "+" + joined.length + " contextes" : "",
          mediaHint
        ].filter(Boolean);
        const said = saidParts.join(" · ");
        if (said) {
          const hint = document.createElement("small");
          hint.className = "recipient-memory";
          hint.textContent = said;
          c.trigger.append(hint);
        }
        c.trigger.title = [name, shown, ...joined.map(each => each.label), mediaHint].filter(Boolean).join(" · ");
        c.trigger.setAttribute("aria-label", c.trigger.title);
      }
      all.hidden = choices.every(c => c.group.hidden || c.box.checked);
    },
    destroy() { events.abort(); joinedChoices.clear(); excludedMediaByVoice.clear(); views.clear(); dismiss(); }
  };
}
