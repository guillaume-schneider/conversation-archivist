import { action } from "./consultation-reader";
import { availableModels, continues, nextVoice, previous, voiceOf, type Consultation, type Recipient } from "./consultations";
import type { Engine } from "../../engines/engine";
import { engineIcon } from "./who-answers";

/**
 * Who a question goes to: a switch per voice, a moteur with its model and power. Each moteur is
 * offered once; one asked several times in the consultation (Sonnet and Opus on one account) has
 * a switch per voice. Opening a model menu never adds a recipient.
 */
export function modelPicker(form: HTMLFormElement, current: () => Consultation, changed: () => void, engines: Engine[]) {
  const toolbar = form.querySelector<HTMLElement>(".compare-recipients")!;
  const menu = document.createElement("div");
  menu.className = "compare-model-menu";
  menu.id = "compare-model-menu";
  menu.hidden = true;
  menu.setAttribute("role", "group");
  form.closest(".consultation")!.append(menu);
  let generation = 0;
  let active: string | undefined;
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
      if (!choice.items.length && !choice.loading) void load(choice);
      else paint(choice);
    }, "choose-model");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", menu.id);
    group.append(label, trigger);
    return { engine, voice, extra, group, box, label, name, trigger, value: "", power: "", loading: false, error: "",
      items: [] as Awaited<ReturnType<typeof availableModels>>["models"],
      levels: [] as { label: string; selected?: boolean }[] };
  }
  const choices = engines.map(engine => make(engine, engine.id, false));
  toolbar.append(...choices.map(c => c.group));
  const all = action("Tous", () => {
    for (const choice of choices) choice.box.checked = true;
    changed();
  }, "all-sites");
  toolbar.append(all);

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
    const trigger = choices.find(c => c.voice === active)?.trigger;
    trigger?.setAttribute("aria-expanded", "false");
    if (focus) trigger?.focus();
    active = undefined;
    menu.hidden = true;
    menu.replaceChildren();
  }
  function position() {
    const trigger = choices.find(c => c.voice === active)?.trigger;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const left = Math.max(10, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 10));
    const above = rect.top > window.innerHeight - rect.bottom;
    menu.style.left = left + "px";
    menu.style.maxHeight = Math.max(110, (above ? rect.top : window.innerHeight - rect.bottom) - 18) + "px";
    menu.style.top = (above ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6) + "px";
  }
  function paint(c: Choice) {
    if (active !== c.voice) return;
    const header = document.createElement("div");
    header.append(engineIcon(c.engine, 16), c.engine.name);
    const refresh = action("Actualiser", () => load(c));
    refresh.disabled = c.loading;
    header.append(refresh);
    menu.replaceChildren(header);
    const option = (label: string, pressed: boolean, pick: () => void, detail?: string, name = "model-option") => {
      const button = action(label, () => {
        pick();
        dismiss(true);
        changed();
      }, name);
      button.setAttribute("aria-pressed", String(pressed));
      if (detail) {
        const description = document.createElement("small");
        description.textContent = detail;
        button.append(description);
      }
      menu.append(button);
    };
    option("Par défaut", !c.value, () => { c.value = ""; }, c.engine.model ? "Celui du moteur : " + c.engine.model : "Utiliser le modèle actif sur le site");
    for (const item of c.items) {
      const detail = [item.selected ? "Actif sur le site" : "", item.detail].filter(Boolean).join(" · ");
      option(item.label, item.label === c.value, () => { c.value = item.label; }, detail);
    }
    if (c.levels.length) {
      const title = document.createElement("div");
      title.className = "power-title";
      title.textContent = "Puissance";
      menu.append(title);
      option("Par défaut", !c.power, () => { c.power = ""; }, c.engine.power ? "Celle du moteur : " + c.engine.power : "Celle active sur le site", "model-option power-option");
      for (const level of c.levels) option(level.label, level.label === c.power, () => { c.power = level.label; }, level.selected ? "Active sur le site" : undefined, "model-option power-option");
    }
    if (c.loading || c.error) {
      const note = document.createElement("p");
      note.setAttribute("role", "status");
      note.textContent = c.loading ? "Lecture des modèles disponibles…" : c.error;
      menu.append(note);
    }
    position();
  }
  async function load(c: Choice) {
    const version = generation;
    c.loading = true;
    c.error = "";
    paint(c);
    changed();
    try {
      const menu = await availableModels(current(), c.engine, c.voice);
      if (version !== generation) return;
      c.items = menu.models;
      c.levels = menu.power?.levels ?? [];
      if (!c.items.length) c.error = "Aucun modèle détecté. Vérifiez votre connexion ou gardez le modèle par défaut.";
    } catch (error) {
      if (version === generation) c.error = error instanceof Error ? error.message : String(error);
    } finally {
      if (version === generation) {
        c.loading = false;
        changed();
        paint(c);
      }
    }
  }
  function outside(event: Event) {
    const node = event.target as Node;
    if (active && !menu.contains(node) && !choices.some(c => c.trigger.contains(node))) dismiss();
  }
  const events = new AbortController();
  const options = { signal: events.signal };
  document.addEventListener("pointerdown", outside, options);
  document.addEventListener("focusin", outside, options);
  window.addEventListener("resize", position, options);
  form.addEventListener("scroll", position, options);
  form.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" && active) {
      event.preventDefault();
      menu.querySelector<HTMLButtonElement>(".model-option")?.focus();
    }
  });
  menu.onkeydown = event => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  };
  /** « Claude · Opus · Élevé » when Claude is asked more than once, else « Claude ». */
  function caption(c: Choice): string {
    const model = c.value || c.engine.model;
    const power = c.power || c.engine.power;
    return choices.filter(each => each.engine.id === c.engine.id).length > 1
      ? [c.engine.name, model || "par défaut", power].filter(Boolean).join(" · ") : c.engine.name;
  }
  return {
    choices, dismiss,
    get open() { return !!active; },
    get pending() { return choices.some(c => c.box.checked && c.loading); },
    /** The voices ticked, each with the model and power asked of it. */
    selected(): Recipient[] {
      return choices.filter(c => c.box.checked).map(c => ({ voice: c.voice, engine: c.engine,
        ...(c.value ? { model: c.value } : {}), ...(c.power ? { power: c.power } : {}) }));
    },
    /** The label of a voice, as its switch shows it. */
    name(voice: string): string {
      const choice = choices.find(c => c.voice === voice);
      return choice ? caption(choice) : voice;
    },
    reset() {
      generation++;
      dismiss();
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
        c.items = [];
        c.levels = [];
        c.loading = false;
        c.error = "";
      }
    },
    /** The first question's recipients, chosen elsewhere: a voice each, a moteur's first then its next. */
    prefill(recipients: { engineId: string; model?: string; power?: string }[]) {
      for (const c of choices) c.box.checked = false;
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
      }
      changed();
    },
    update(disabled: boolean) {
      if (disabled && !busy) dismiss();
      busy = disabled;
      all.disabled = busy;
      all.hidden = choices.every(c => c.box.checked);
      for (const c of choices) {
        const name = caption(c);
        const fresh = current().turns.length && !continues(previous(current(), c.voice));
        c.box.disabled = busy;
        c.name.textContent = name;
        c.label.title = fresh ? name + " · Nouvelle conversation" : name;
        c.trigger.hidden = !c.box.checked;
        c.trigger.disabled = busy;
        const shown = [c.value || c.engine.model || "Par défaut", c.power].filter(Boolean).join(" · ");
        c.trigger.textContent = c.loading ? "Chargement…" : shown;
        c.trigger.title = "Modèle " + name + " · " + shown;
        c.trigger.setAttribute("aria-label", c.trigger.title);
      }
    },
    destroy() { events.abort(); generation++; dismiss(); }
  };
}
