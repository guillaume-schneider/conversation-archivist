import { repairDialog } from "./consultation-repair";
import { startComparisonBrins, endBrins } from "./brin-reader";
import { drawReview, keepPassage, reviewEngine, reviewSettings, reviewed, runReview, type ReviewRun } from "./consultation-review";
import components from "../export/components.css?raw";
import "../export/reader-messages.css";
import "./live-motion.css";
import { mountQuestion, streamAnswer } from "./consultation-stream";
import "./consultation.css";
import "./consultation-layout.css";
import { action, comparison, iconButton, progressFor, summary } from "./consultation-reader";
import { composition } from "./consultation-composition";
import { answerActions } from "./consultation-brins";
import { discuss } from "./consultation-analyst";
import { modelPicker } from "./consultation-models";
import { readerSummary, widthPicker } from "../export/reader-controls";
import "./reply-box.css";
import "../export/reader-controls.css";
import "./consultation-reply.css";
import { answerEngine, answerName, capabilities } from "../../engines/engine";
import { listEngines } from "../../data/engines";
import { ConsultationRun, continues, forget, hasAnalyst, withoutAnalyst, listConsultations, previous, save, sites,
  voiceOf, type Answer, type Consultation, type Turn } from "./consultations";
import { newConversationUrls, type RelayProgress } from "./relay";
import { createMediaPicker } from "./media-picker";
import { readFiles } from "../../data/store";
import type { MediaAttachment } from "../../shared/media-attachments";

const phases = { opening: "Connexion…", sending: "Envoi…", waiting: "En attente…", writing: "Rédaction…", saving: "Archivage…" };
const states = { saved: "Archivée", answered: "Gardée ici", unsaved: "Archive non mise à jour", pending: "Suivi interrompu", failed: "Échec", stopped: "Suivi arrêté" };
/** Answered as it should: archived on its site, or kept here by an engine that has no site. */
const done = (answer: Answer) => answer.state === "saved" || answer.state === "answered";

/** A first question asked from the page that starts one: its voices, and where it is filed. */
export interface ConsultationStart {
  question: string;
  attachments?: MediaAttachment[];
  recipients: { engineId: string; model?: string; power?: string; excludedMedia?: string[] }[];
  folder?: string;
  tag?: string;
}

export async function openConsultations(initialId = "", selectedRow?: (id: string) => void, signal?: AbortSignal,
  analystEnabled = false, exportZip?: (row: Consultation, button: HTMLButtonElement) => Promise<void>, start?: ConsultationStart,
  newQuestion?: () => void) {
  await navigator.locks.request("brinfolio:consultations", { ifAvailable: true }, async lock => {
    if (!lock) throw new Error("Une consultation est déjà ouverte dans un autre onglet.");
    let rows = await listConsultations();
    if (signal?.aborted) return;
    if (initialId && !rows.some(item => item.id === initialId)) throw new Error("Cette consultation n’est plus disponible dans ce navigateur.");
    const dialog = document.createElement("section");
    dialog.id = "consultation-view";
    dialog.className = "comparison consultation";
    dialog.setAttribute("aria-label", "Comparer les IA");
    dialog.innerHTML = `
      <nav class="reader-bar compare-top">
        <button type="button" data-close>← Toutes les archives</button>
        <button data-summary aria-label="Afficher le sommaire">☰ Sommaire</button>
        <span class="compare-sep" aria-hidden="true"></span>
        <select aria-label="Consultation"></select>
        <span class="reader-actions">
          <span class="reader-bar-panels" role="group" aria-label="Panneaux latéraux">
            <button data-brins>Brins</button>
            <button data-adviser>✧ Analyste</button>
          </span>
          <button data-compose>Composer</button>
          <span class="reader-popover-wrap compare-export-wrap">
            <button type="button" class="reader-export-trigger" aria-haspopup="dialog" aria-expanded="false">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 19h14"/></svg>
              <span>Exporter</span>
              <span class="reader-export-caret" aria-hidden="true">▾</span>
            </button>
            <div class="reader-popover reader-export-popover compare-export-popover" hidden>
              <button type="button" class="download" data-export-zip>Exporter ZIP</button>
              <label class="export-analyst" title="Cochez pour joindre les dialogues avec l’Analyste et les décisions"><input type="checkbox" data-export-analyst> avec l’Analyste</label>
            </div>
          </span>
          ${widthPicker(["Compacte", "Confort", "Pleine largeur"])}
          <span class="reader-popover-wrap compare-more-wrap">
            <button type="button" class="reader-more-trigger" aria-label="Plus d’actions" title="Plus d’actions" aria-haspopup="menu" aria-expanded="false">⋯</button>
            <div class="reader-popover reader-more-popover" role="menu" hidden>
              <button type="button" data-delete title="Dissocier les conversations">Dissocier les conversations</button>
            </div>
          </span>
        </span>
      </nav>
      <div class="compare-workspace">
      ${readerSummary}
      <div class="compare-thread">
      <div class="compare-history"></div>
      <button data-reply hidden aria-expanded="false" aria-controls="compare-question">Répondre</button>
      <form class="compare-compose">
        <div class="compare-setup" hidden>
          <div class="setup-heading"><b>Moteurs à consulter</b><span aria-live="polite"></span></div>
          <label for="compare-question">Question commune</label>
        </div>
        <div class="relay-box">
          <textarea id="compare-question" rows="2" aria-label="Question" placeholder="Poser une nouvelle question…"></textarea>
          <div class="relay-tools">
            <span class="setup-shortcut" hidden>Ctrl + Entrée pour envoyer</span>
            <div class="compare-recipients" role="group" aria-label="Destinataires et modèles"></div>
            <button type="submit">Envoyer</button>
          </div>
        </div>
        <div class="relay-foot">
          <small role="status"></small>
          <button type="button" data-insert>Insérer un brin</button>
          <button type="button" data-reduce>Réduire</button>
          <button type="button" data-stop hidden>Arrêter le suivi</button>
        </div>
      </form></div>
      <div class="compare-drawer" hidden></div></div>`;
    const picker = dialog.querySelector("select")!;
    const history = dialog.querySelector<HTMLElement>(".compare-history")!;
    const form = dialog.querySelector("form")!;
    const input = dialog.querySelector("textarea")!;
    const note = dialog.querySelector("small")!;
    const submit = dialog.querySelector<HTMLButtonElement>("[type=submit]")!;
    const stop = dialog.querySelector<HTMLButtonElement>("[data-stop]")!;
    const remove = dialog.querySelector<HTMLButtonElement>("[data-delete]")!;
    const rename = action("", () => {}, "rename");
    iconButton(rename, "M4 20h4L19.5 8.5a2.1 2.1 0 0 0-4-4L4 16zM14 6l4 4", "Renommer la consultation");
    const close = dialog.querySelector<HTMLButtonElement>("[data-close]")!;
    const kit = document.createElement("style");
    kit.textContent = "@scope (.consultation, .compare-focus) {" + components + "}";
    dialog.append(kit);
    dialog.querySelector("aside")!.classList.add("compare-summary");
    const outline = summary(dialog, history);
    outline.bindWidths("wide", "comparison-width");
    const drawer = dialog.querySelector<HTMLElement>(".compare-drawer")!;
    const adviser = dialog.querySelector<HTMLButtonElement>("[data-adviser]")!;
    const compose = dialog.querySelector<HTMLButtonElement>("[data-compose]")!;
    const brins = dialog.querySelector<HTMLButtonElement>("[data-brins]")!;
    const reply = dialog.querySelector<HTMLButtonElement>("[data-reply]")!;
    iconButton(reply, "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z", "Répondre", true);
    const reduce = form.querySelector<HTMLButtonElement>("[data-reduce]")!;
    const collapse = (hidden: boolean) => {
      reply.setAttribute("aria-expanded", String(!hidden));
      form.hidden = hidden;
      reply.hidden = !hidden;
      if (hidden) models.dismiss();
    };
    reply.onclick = () => { collapse(false); input.focus(); };
    reduce.onclick = () => collapse(true);
    const measures = new WeakMap<Element, () => void>();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(changes => {
      for (const change of changes) measures.get(change.target)?.();
    }) : undefined;
    let loading = false;
    let row: Consultation;
    const engines = await listEngines();
    const media = createMediaPicker({
      box: form.querySelector<HTMLElement>(".relay-box")!,
      textarea: input,
      tools: form.querySelector<HTMLElement>(".relay-tools")!,
      insertBefore: submit,
      onChange: () => update(),
      onError: message => { note.textContent = message; }
    });
    const models = modelPicker(form, () => row, update, engines, () => media.getAttachments());
    // The bilan at the end of each turn: its engine, announced in the consultation, or why there is none.
    const reviewChoice = await reviewSettings();
    // Said under the title when there is one, or when the engine chosen can no longer make it; otherwise quiet.
    const reviewFound = analystEnabled ? reviewEngine(engines, reviewChoice) : undefined;
    const reviewWith = reviewFound && ("engine" in reviewFound || (reviewChoice.engineId && !reviewChoice.off)) ? reviewFound : undefined;
    const reviewViews = new Map<Turn, () => void>();
    const reviews = new Map<Turn, ReviewRun>();
    const { choices } = models;
    const recipients = form.querySelector<HTMLElement>(".compare-recipients")!;
    const allSites = recipients.querySelector<HTMLButtonElement>(".all-sites")!;
    const setup = form.querySelector<HTMLElement>(".compare-setup")!;
    const shortcut = form.querySelector<HTMLElement>(".setup-shortcut")!;
    if (/Mac/.test(navigator.platform)) shortcut.textContent = "⌘ + Entrée pour envoyer";
    let run: ConsultationRun | undefined;
    let analysing = false;
    let activeAnalysis: Promise<void> | undefined;
    let activeSend: Promise<void> | undefined;
    const panel = composition(drawer, () => row, brins, text => {
      collapse(false);
      input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
      update();
      input.focus();
    });
    compose.onclick = () => panel.show(true);
    const insert = form.querySelector<HTMLButtonElement>("[data-insert]")!;
    insert.onclick = brins.onclick = () => panel.show(false);
    const download = dialog.querySelector<HTMLButtonElement>("[data-export-zip]")!;
    const withAnalyst = dialog.querySelector<HTMLInputElement>("[data-export-analyst]")!;
    const analystChoice = withAnalyst.closest("label")!;
    const exportWrap = dialog.querySelector<HTMLElement>(".compare-export-wrap")!;
    const moreWrap = dialog.querySelector<HTMLElement>(".compare-more-wrap")!;
    let closeBarPopover: (() => void) | undefined;
    const wireBarPopover = (wrap: HTMLElement) => {
      const trigger = wrap.querySelector<HTMLButtonElement>("button")!;
      const popover = wrap.querySelector<HTMLElement>(".reader-popover")!;
      const close = () => {
        popover.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("keydown", onKey);
        if (closeBarPopover === close) closeBarPopover = undefined;
      };
      const outside = (event: Event) => {
        if (!popover.contains(event.target as Node) && !trigger.contains(event.target as Node)) close();
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
        trigger.focus();
      };
      trigger.addEventListener("click", () => {
        const wasOpen = !popover.hidden;
        closeBarPopover?.();
        if (wasOpen) return;
        popover.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        closeBarPopover = close;
        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("keydown", onKey);
      });
      return close;
    };
    const closeExport = wireBarPopover(exportWrap);
    const closeMore = wireBarPopover(moreWrap);
    if (!exportZip) exportWrap.remove();
    download.onclick = async () => {
      closeExport();
      download.disabled = true;
      try { await exportZip?.(structuredClone(withAnalyst.checked ? row : withoutAnalyst(row)), download); }
      catch (error) { alert(String(error)); }
      finally { update(); }
    };
    remove.addEventListener("click", () => closeMore(), true);
    if (!analystEnabled) adviser.remove();
    adviser.onclick = () => {
      const current = outline.current() ?? row.turns.at(-1);
      if (current) viewsAnalyst.get(current)?.click();
    };
    const viewsAnalyst = new Map<Turn, HTMLButtonElement>();
    const warn = (event: BeforeUnloadEvent) => {
      if (run) event.preventDefault();
    };
    const selected = () => models.selected();
    function updateSend() {
      submit.disabled = !!run || loading || analysing || models.pendingMemory ||
        selected().length < (row.turns.length ? 1 : 2) || (!input.value.trim() && !media.hasAttachments());
    }

    function update() {
      const targets = selected();
      const enough = targets.length >= (row.turns.length ? 1 : 2);
      const busy = !!run || loading || analysing;
      media.setDisabled(busy);
      download.disabled = busy || !row.turns.length;
      analystChoice.hidden = !hasAnalyst(row);
      withAnalyst.disabled = busy;
      adviser.disabled = busy || !row.turns.length;
      compose.disabled = brins.disabled = analysing || !row.turns.length;
      reduce.hidden = !row.turns.length || busy;
      updateSend();
      setup.querySelector("span")!.textContent = targets.length + " sur " + choices.length + " sélectionnés";
      submit.textContent = row.turns.length ? "Envoyer (" + targets.length + ")" :
        enough ? "Consulter " + targets.length + " moteurs" : "Lancer la consultation";
      input.disabled = picker.disabled = close.disabled = busy;
      remove.hidden = rename.hidden = !row.turns.length;
      remove.disabled = rename.disabled = busy;
      for (const button of history.querySelectorAll<HTMLButtonElement>(".compare-target, .compare-analyst, .compare-ask, .compare-repair")) button.disabled = busy;
      stop.hidden = !run;
      models.update(loading || analysing);
      insert.hidden = !row.turns.length;
      insert.disabled = busy;
      const newSites = targets.filter(each => !continues(previous(row, each.voice))).map(each => models.name(each.voice));
      note.textContent = run ? "Gardez cet onglet ouvert." :
        !enough ? (row.turns.length ? "Choisissez un destinataire." : "Choisissez au moins deux moteurs.") :
        !row.turns.length ? "Seuls les moteurs sélectionnés recevront votre question." :
        targets.some(each => each.joined?.length) ? "Les contextes joints partent avant la question, pour la voix correspondante." :
        newSites.length ? "Nouvelle conversation pour " + newSites.join(", ") + ". Seul le texte du message sera transmis, brins insérés compris." :
        targets.length === 1 ? "Répondre uniquement à " + models.name(targets[0]!.voice) :
        "Chaque moteur garde sa propre conversation.";
    }

    const views = new Map<Answer, (step?: RelayProgress) => void>();
    let number = 0;
    function heading() {
      const fresh = !row.turns.length;
      dialog.classList.toggle("new-consultation", fresh);
      setup.hidden = shortcut.hidden = !fresh;
      if (fresh) {
        setup.querySelector(".setup-heading")!.append(allSites);
        allSites.textContent = "Tout sélectionner";
        setup.querySelector(":scope > label")!.before(recipients);
      } else {
        allSites.textContent = "Tous";
        recipients.append(allSites);
        submit.before(recipients);
      }
      input.placeholder = fresh ? "Posez une question et ajoutez le contexte utile à tous les moteurs…" : "Poser une nouvelle question…";
      let head = history.querySelector<HTMLElement>(".compare-heading");
      if (!head) {
        head = document.createElement("div");
        head.className = "compare-heading";
        head.innerHTML = `<div class="compare-bar"><b>Consultation</b><span></span>
          </div><h1></h1>`;
        history.prepend(head);
      }
      const answers = row.turns.flatMap(t => t.answers);
      const count = (n: number, label: string) => n + " " + label + (n > 1 ? "s" : "");
      const firstDate = row.turns[0]?.createdAt;
      head.querySelector("span")!.textContent = row.turns.length ? [
        ...(firstDate ? [new Date(firstDate).toLocaleDateString("fr-FR", { dateStyle: "long" })] : []),
        count(new Set(answers.map(voiceOf)).size, "destinataire"), count(row.turns.length, "question"), count(answers.length, "réponse")
      ].join("   ·   ") : "";
      head.querySelector("h1")!.textContent = row.title || row.turns[0]?.question.slice(0, 110) || "Comparer les réponses des IA";
      document.title = head.querySelector("h1")!.textContent + " · Brinfolio";
      head.querySelector("h1")!.append(rename);
      announceReview(head);
    }

    /** Under the title: who makes the bilan of each turn, and how to cut it for this consultation. */
    function announceReview(head: HTMLElement) {
      head.querySelector(".compare-review-note")?.remove();
      if (!reviewWith) return;
      const line = document.createElement("p");
      line.className = "compare-review-note";
      if (!("engine" in reviewWith)) line.textContent = reviewWith.reason;
      else {
        const { engine } = reviewWith;
        line.textContent = row.reviewOff ? "Pas de bilan de fin de tour dans cette consultation. "
          : "Bilan de fin de tour : les réponses de chaque tour partent sans clic à « " + engine.name + " », " +
            (capabilities(engine).leavesDevice ? "hors de cette machine" : "sur cette machine") + ". ";
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.textContent = row.reviewOff ? "Le rétablir" : "Couper pour cette consultation";
        toggle.onclick = async () => {
          if (row.reviewOff) delete row.reviewOff;
          else {
            row.reviewOff = true;
            for (const review of reviews.values()) review.stop();
          }
          announceReview(head);
          if (row.turns.length) await save(row).catch(error => { note.textContent = String(error); });
        };
        line.append(toggle);
      }
      head.append(line);
    }

    function startReview(turn: Turn) {
      if (!reviewWith || !("engine" in reviewWith) || row.reviewOff || reviews.has(turn) || !reviewed(turn).length) return;
      const review = runReview(row, turn, reviewWith.engine, () => reviewViews.get(turn)?.());
      reviews.set(turn, review);
      void review.done.finally(() => {
        reviews.delete(turn);
        reviewViews.get(turn)?.();
      });
    }
    function appendTurn(turn: Turn) {
      const question = document.createElement("div");
      question.className = "compare-question";
      question.innerHTML = "<b>Vous</b><span></span><section></section>";
      question.querySelector("span")!.textContent = "№ " + (++number) + "   ·   " +
        (turn.answers.length === 1 ? answerName(turn.answers[0]!) + " uniquement" : turn.answers.length + " réponses");
      mountQuestion(question, turn.question, turn.attachments, () => readFiles("consultation:" + row.id));
      const grid = document.createElement("div");
      grid.className = "compare-grid";
      const size = document.createElement("select");
      size.setAttribute("aria-label", "Hauteur des réponses");
      for (const [label, value] of [["Auto", "52vh"], ["Compacte", "25vh"], ["Grande", "70vh"], ["Intégrale", "none"]] as const)
        size.add(new Option(label, value));
      size.onchange = () => grid.style.setProperty("--limit", size.value);
      const tools = document.createElement("div");
      tools.className = "compare-bar compare-tools";
      const analyst = document.createElement("button");
      analyst.className = "compare-analyst";
      analyst.disabled = !!run;
      const refreshLabel = () => { analyst.textContent = turn.analysis?.length ? "Discuter du bilan" : "✧ Analyste"; };
      refreshLabel();
      viewsAnalyst.set(turn, analyst);
      analyst.onclick = () => openAnalyst();
      async function openAnalyst(passage?: string) {
        if (!analystEnabled || analysing || run || loading) return;
        analysing = true;
        panel.hide();
        update();
        try {
          activeAnalysis = discuss(row, turn, drawer, passage, panel.text(), signal, () => {
            analystEnabled = false;
            adviser.remove();
            for (const button of dialog.querySelectorAll(".compare-analyst, .compare-ask")) button.remove();
          });
          await activeAnalysis;
        } finally { activeAnalysis = undefined; analysing = false; refreshLabel(); panel.reload(); update(); }
      }
      const count = document.createElement("b");
      count.textContent = turn.answers.length === 1 ? "Aparté" : turn.answers.length + " réponses";
      const height = document.createElement("label");
      height.append("Hauteur ", size);
      tools.append(count, height);
      if (analystEnabled) tools.append(analyst);
      history.append(question, tools, grid);
      const bilan = document.createElement("div");
      bilan.className = "compare-review";
      bilan.setAttribute("aria-live", "polite");
      history.append(bilan);
      const drawBilan = () => drawReview(bilan, turn, {
        keep: async passage => {
          await keepPassage(turn, passage, () => save(row, turn));
          drawBilan();
          panel.reload();
        },
        drop: async passage => {
          passage.state = "dropped";
          await save(row, turn);
          drawBilan();
        },
        ...(reviewWith && "engine" in reviewWith ? { retry: () => startReview(turn) } : {}),
        ...(reviews.has(turn) ? { stop: () => reviews.get(turn)?.stop() } : {})
      });
      reviewViews.set(turn, drawBilan);
      if (analystEnabled) drawBilan();
      let reveal: (index: number) => void;
      for (const [index, answer] of turn.answers.entries()) {
        const card = document.createElement("article");
        card.innerHTML = `<div class="compare-bar"><strong></strong><button>Épingler</button></div>
          <small role="status"></small><section><div class="compare-body" tabindex="0"></div></section>
          <a target="_blank" rel="noopener" hidden>Ouvrir la conversation</a>`;
        const status = card.querySelector("small")!;
        const body = card.querySelector<HTMLElement>(".compare-body")!;
        body.setAttribute("aria-label", "Réponse de " + answerName(answer));
        const error = action(answerName(answer) + " · à vérifier", () => {
          reveal(index);
          target.focus();
        }, "compare-error");
        tools.append(error);
        const measure = progressFor(body, answerName(answer));
        measures.set(body, measure);
        observer?.observe(body);
        const link = card.querySelector("a")!;
        const target = document.createElement("button");
        target.className = "compare-target";
        target.type = "button";
        target.disabled = !!run;
        target.onclick = () => {
          const retry = !done(answer);
          if (retry && input.value.trim() && input.value !== turn.question && !confirm("Remplacer le brouillon par la question précédente ?")) return;
          for (const { voice, box } of choices) box.checked = voice === voiceOf(answer);
          if (retry) input.value = turn.question;
          update();
          if (retry) note.textContent = answer.site ? "Vérifiez sur " + sites[answer.site] + " si la question est déjà partie avant de renvoyer." : "";
          collapse(false);
          input.focus();
        };
        const footer = document.createElement("div");
        footer.className = "compare-bar compare-actions";
        const ask = action("✧", () => {
          const selection = window.getSelection();
          const excerpt = selection && body.contains(selection.anchorNode) && body.contains(selection.focusNode)
            ? selection.toString().trim() : "";
          void openAnalyst(answerName(answer) + "\n" + (excerpt || answer.markdown));
        }, "compare-ask");
        ask.title = "Interroger l’analyste sur la sélection ou la réponse";
        ask.setAttribute("aria-label", ask.title);
        ask.onmousedown = event => event.preventDefault();
        const repair = action("Réparer…", () => {
          if (run || loading || analysing) return;
          repairDialog(dialog, row, turn, answer, () => {
            footer.querySelector(".compare-bar")?.remove();
            draw();
            update();
          });
        }, "compare-repair");
        footer.append(link, ask, target);
        if (answer.site) footer.append(repair);
        if (!analystEnabled) ask.remove();
        card.append(footer);
        const render = streamAnswer(body, answer, measure);
        const draw = (step?: RelayProgress) => {
          status.textContent = step ? phases[step.phase] : done(answer) ? "" :
            [states[answer.state], answer.reason].filter(Boolean).join(" · ");
          error.hidden = !!step || done(answer) || turn.answers.length < 3;
          ask.hidden = !answer.markdown;
          ask.disabled = !!run;
          render(step);
          target.hidden = !!step;
          if (!step && answer.state === "saved") footer.insertBefore(answerActions(answer, body), analystEnabled ? ask : target);
          target.textContent = done(answer) ? "Répondre à " + answerName(answer) : "Préparer une relance";
          card.classList.toggle("issue", !step && !done(answer));
          if (answer.source) {
            link.href = "?key=" + encodeURIComponent(answer.source.key);
            link.hidden = false;
          } else if (!step && answer.site) {
            const home = newConversationUrls[answer.site]!;
            const url = URL.parse(answer.siteUrl ?? "");
            link.href = url?.origin === new URL(home).origin ? url.href : home;
            link.textContent = "Vérifier sur " + sites[answer.site];
            link.hidden = false;
          }
        };
        views.set(answer, draw);
        draw(run ? { phase: "opening" } : undefined);
        grid.append(card);
      }
      reveal = comparison(turn, grid, tools, number);
      outline.add(turn, question, reveal);
      number += turn.answers.length;
      return question;
    }

    function options() {
      picker.replaceChildren(new Option("+ Nouvelle consultation", ""));
      for (const item of rows) picker.add(new Option((item.title || item.turns[0]!.question).slice(0, 65), item.id));
      picker.value = row.turns.length ? row.id : "";
      if (!signal?.aborted) selectedRow?.(picker.value);
    }
    function select(id: string) {
      startComparisonBrins(dialog);
      row = rows.find(item => item.id === id) ?? { id: crypto.randomUUID(), turns: [] };
      views.clear();
      viewsAnalyst.clear();
      reviewViews.clear();
      observer?.disconnect();
      outline.clear();
      panel.reset();
      number = 0;
      history.replaceChildren();
      heading();
      if (!row.turns.length) history.insertAdjacentHTML("beforeend", '<div class="compare-start">Choisissez au moins deux moteurs, ou un même moteur avec d’autres réglages. Leurs réponses apparaîtront côte à côte dans une seule archive.</div>');
      collapse(!!row.turns.length);
      row.turns.forEach(appendTurn);
      outline.filter();
      models.reset();
      input.value = "";
      media.clear();
      options();
      update();
      history.scrollTop = 0;
    }
    picker.onchange = () => {
      // « + Nouvelle consultation »: the page of the first question, with the moteurs asked last.
      if (!picker.value && newQuestion) {
        picker.value = row.turns.length ? row.id : "";
        newQuestion();
        return;
      }
      select(picker.value);
    };
    input.oninput = updateSend;
    input.onkeydown = event => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing && !submit.disabled) {
        event.preventDefault();
        form.requestSubmit();
      }
    };
    rename.onclick = async () => {
      const title = prompt("Titre de la consultation", row.title || row.turns[0]?.question.slice(0, 110))?.trim();
      if (!title) return;
      loading = true;
      update();
      try {
        const next = { ...row, title };
        await save(next);
        rows = rows.map(item => item.id === next.id ? next : item);
        row = next;
        heading();
        options();
      } catch (error) { alert(String(error)); }
      finally { loading = false; update(); }
    };
    remove.onclick = async () => {
      if (!confirm("Dissocier les conversations et supprimer la consultation, ses décisions et son brouillon, y compris sur les appareils synchronisés ? Les archives sources réapparaîtront séparément. Les conversations sur les sites seront conservées.")) return;
      loading = true;
      update();
      try {
        await forget(row.id);
        finish();
      } catch (error) { note.textContent = String(error); }
      finally { loading = false; update(); }
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (run || submit.disabled) return;
      models.dismiss();
      run = new ConsultationRun();
      update();
      let sent: Turn | undefined;
      const attachments = media.getAttachments();
      try {
        activeSend = run.send(row, input.value, selected(), turn => {
          sent = turn;
          models.sent();
          if (row.turns.length === 1) history.replaceChildren();
          heading();
          const question = appendTurn(turn);
          outline.filter();
          input.value = "";
          media.clear();
          update();
          rows = [row, ...rows.filter(item => item.id !== row.id)];
          options();
          if (row.turns.length > 1) history.scrollTop += question.getBoundingClientRect().top - history.getBoundingClientRect().top;
        }, (answer, step) => views.get(answer)?.(step), {}, undefined, attachments);
        await activeSend;
      } catch (error) {
        alert("Consultation incomplète. Vérifiez les sites avant de renvoyer. " + String(error));
      } finally {
        run = undefined;
        activeSend = undefined;
        outline.filter();
        panel.reload();
        update();
        // The turn is over: its bilan, without a click, if this consultation has one.
        if (sent && analystEnabled) startReview(sent);
      }
    };
    stop.onclick = () => run?.stop();
    let finish!: () => void;
    const closed = new Promise<void>(resolve => { finish = resolve; });
    close.onclick = finish;
    const escape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Escape" || document.querySelector("dialog[open], .brin-panel")) return;
      if (models.open) { models.dismiss(true); return; }
      if (drawer.hidden && !form.hidden) {
        if (row.turns.length && !run && !input.value.trim()) collapse(true);
        if (row.turns.length || input.value.trim()) return;
      }
      if (!drawer.hidden) drawer.querySelector<HTMLButtonElement>("[data-dismiss]")?.click();
      else if (!close.disabled) finish();
    };
    select(initialId);
    document.body.append(dialog);
    try {
      signal?.addEventListener("abort", finish, { once: true });
      window.addEventListener("keydown", escape);
      window.addEventListener("beforeunload", warn);
      if (!initialId) input.focus();
      // Asked from the page that starts one: sent at once, filed where it was meant to go.
      if (start && !initialId) {
        models.prefill(start.recipients);
        input.value = start.question;
        if (start.attachments?.length) media.setAttachments(start.attachments);
        if (start.folder) row!.folderId = start.folder;
        if (start.tag) row!.tags = [start.tag];
        update();
        if (!submit.disabled) form.requestSubmit();
      }
      await closed;
    } finally {
      signal?.removeEventListener("abort", finish);
      window.removeEventListener("keydown", escape);
      observer?.disconnect();
      media.destroy();
      models.destroy();
      endBrins(dialog);
      dialog.remove();
      // A bilan under way is not finished for nobody: stopped, then saved as such.
      for (const review of reviews.values()) review.stop();
      // Leaving via browser history must not release the write lock halfway through a turn.
      if (activeSend || activeAnalysis || reviews.size) await Promise.allSettled([activeSend, activeAnalysis, ...[...reviews.values()].map(review => review.done)]);
      window.removeEventListener("beforeunload", warn);
    }
  });
}
