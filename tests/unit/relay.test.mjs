import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";
import { bundleCode } from "./bundle.mjs";

const bundles = {};
before(async () => {
  for (const name of ["capture/content-script", "capture/page-visible", "background/service-worker", "views/library/library"]) {
    bundles[name] = await bundleCode(name, "iife");
  }
  const clock = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/shared/clock.ts", preserveEntrySignatures: "strict", output: { format: "iife", name: "clock" } } }
  });
  bundles["shared/clock"] = clock.output.find(entry => entry.type === "chunk").code;
  const engines = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/data/engines.ts", preserveEntrySignatures: "strict", output: { format: "iife", name: "engines" } } }
  });
  bundles["data/engines"] = engines.output.find(entry => entry.type === "chunk").code;
  const store = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/data/store.ts", preserveEntrySignatures: "strict", output: { format: "iife", name: "store" } } }
  });
  bundles["data/store"] = store.output.find(entry => entry.type === "chunk").code;
});

/**
 * What claude.ai shows (structure read from the site in December 2026): each turn in an article
 * with a screen-reader heading, its text, a time and a toolbar of icon buttons; the title in the
 * header beside « Share »; the composer, its send button and the model picker below.
 */
const icon = "\uE001";
const userTurn = text => `<div data-testid="transcript-row" class="shell-turn"><article role="article" aria-label="Message"><i></i><span><span></span></span>
  <h3 class="sr-only">Vous avez dit :</h3>
  <div class="group/message-row flex"><div class="cds-message-bubble"><div class="ground-next cds-message-foldable"><div class="cds-user-message-body">
    <div data-testid="user-message" class="_zpz02"><p class="whitespace-pre-wrap">${text}</p></div></div></div></div>
    <div data-testid="user-message-actions" role="toolbar" aria-label="Message actions"><time><span>18 déc. 11:37</span><span class="sr-only">Envoyé</span></time>
      <button data-testid="user-message-retry" aria-label="Retry"><span>${icon}</span></button><span></span>
      <button data-testid="user-message-edit" aria-label="Edit"><span>${icon}</span></button><span></span>
      <button data-testid="action-bar-copy" aria-label="Copy"><span>${icon}</span></button></div></div>
  <span><span data-testid="failed-send-status-region" class="sr-only"></span></span></article></div>`;
const replyTurn = (text, streaming = false) => `<div data-testid="transcript-row" class="shell-turn"><article role="article" aria-label="Message"><i></i><span><span></span></span>
  <div data-testid="assistant-message" data-is-streaming="${streaming}" class="group/message-row relative flex">
    <h3 class="sr-only select-none">Claude a répondu : ${text.slice(0, 20)}</h3>
    <div class="flex min-w-0 flex-col gap-5"><div class="reply-text">${text ? `<div class="_46504"><div class="prose _4650z"><div class="_blocks_sx7fr standard-markdown"><p>${text}</p></div></div></div>` : ""}</div>
      <div class="_h8w0n"><div class="_h8w0v"><span></span></div></div></div>
    <div class="cds-message-actions-outset"><div data-testid="message-actions" role="toolbar" aria-label="Message actions">
      <button data-testid="action-bar-copy" aria-label="Copy"><span>${icon}</span></button>
      <button data-testid="action-bar-read-aloud" aria-label="Read aloud"><span>${icon}</span></button><span></span>
      <button aria-label="Good response"><span>${icon}</span></button><button aria-label="Bad response"><span>${icon}</span></button>
      <button data-testid="action-bar-retry" aria-label="Retry"><span>${icon}</span></button>
      <span><time><span>18 déc. 11:37</span><span>Claude</span></time></span></div></div></div>
  <div class="_h8w0i"><div class="_h8w0m"><span></span></div></div></article></div>`;
const claudePage = (turns, title = "") => `<!doctype html><title>Claude</title><h1 class="sr-only">Claude</h1>
<main data-testid="chat-column"><div></div><h1 class="sr-only">Claude</h1><h2 class="sr-only">${title}</h2>
  ${title ? `<header data-testid="chat-header" role="toolbar" aria-label="Page tools"><h2 role="presentation"><button aria-label="${title}, rename session"><span>${title}</span></button></h2>
    <button data-testid="chat-title-menu" aria-label="More options for ${title}"><span>${icon}</span></button>
    <button data-testid="wiggle-controls-actions-share"><span>${icon}</span><span>Share</span></button></header>` : ""}
  <div data-testid="transcript-list" role="feed" aria-label="Chat messages"><p class="sr-only">Début de la conversation avec Claude</p><div>
    ${turns.map(([role, text]) => role === "user" ? userTurn(text) : replyTurn(text)).join("")}</div>
    <div data-testid="transcript-trailing"></div></div>
  <fieldset><div data-testid="chat-input" role="textbox" aria-label="Write your prompt to Claude" contenteditable="true" class="tiptap ProseMirror"></div>
    <button data-testid="chat-input-attach" aria-label="Add files, connectors, and more"><span>${icon}</span></button>
    <button data-testid="chat-input-send" aria-label="Send message" disabled><span>${icon}</span></button>
    <button data-testid="model-selector-dropdown" aria-label="Model: Opus 5.5 High"><span>Opus 5.5 High</span></button></fieldset>
  <div data-testid="response-status-announcer" role="status" class="sr-only"></div></main>`;

function actLikeClaude(window, reply) {
  const doc = window.document;
  const composer = doc.querySelector("[data-testid='chat-input']");
  const send = doc.querySelector("[data-testid='chat-input-send']");
  const pasted = [];
  composer.addEventListener("paste", event => {
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    pasted.push(text);
    composer.textContent = text;
    send.disabled = false;
  });
  send.addEventListener("click", () => {
    if (window.location.pathname === "/new") window.history.pushState(null, "", "/chat/new-1");
    const feed = doc.querySelector("[data-testid='transcript-list'] > div");
    const question = doc.createElement("div");
    question.innerHTML = userTurn("");
    question.querySelector("[data-testid='user-message'] p").textContent = composer.textContent;
    feed.append(question.firstElementChild);
    composer.textContent = "";
    send.disabled = true;
    // The reply's turn comes first, empty and streaming; its text then grows word by word.
    const answer = doc.createElement("div");
    answer.innerHTML = replyTurn("", true);
    feed.append(answer.firstElementChild);
    const message = feed.lastElementChild.querySelector("[data-testid='assistant-message']");
    const words = reply.split(" ");
    let shown = 0;
    const step = () => {
      shown++;
      const box = message.querySelector(".reply-text");
      if (!box.firstElementChild) box.innerHTML = `<div class="_46504"><div class="prose _4650z"><div class="_blocks_sx7fr standard-markdown"><p></p></div></div></div>`;
      box.querySelector(".standard-markdown p").textContent = words.slice(0, shown).join(" ");
      if (shown < words.length) window.setTimeout(step, 500); // slow enough to be seen word by word on a busy machine
      else message.setAttribute("data-is-streaming", "false");
    };
    window.setTimeout(step, 300);
  });
  return pasted;
}


/**
 * ChatGPT and Gemini as the extension reads their threads (see chatgpt-thread.ts and the Gemini
 * adapter); their composers and buttons as relay.ts expects them, to be checked on the sites.
 */
const chatgptTurn = (key, question, reply, state = "complete") => `<div data-turn-key="${key}"><div data-talvt-turn-state="${state}" class="group flex flex-col">
  <div><h4 class="sr-only">You said:</h4><div data-chatgpt-search-unit-key="${key}:0:user" data-chatgpt-search-message-ids="${key}-u">
    <div data-user-message-bubble="true"><div class="text-size-chat whitespace-pre-wrap"></div><span class="contents"><button class="no-drag"></button></span></div></div></div>
  <div><span data-chatgpt-agent-turn-start></span><div data-chatgpt-search-unit-key="${key}:2:assistant" data-chatgpt-search-message-ids="${key}-a">
    <h4 class="sr-only">ChatGPT said:</h4><div><div data-markdown-text-style="assistant-message">${reply ? `<p>${reply}</p>` : ""}</div></div></div></div>
</div></div>`;
const chatgptPage = turns => `<!doctype html><title>Test</title><main><div data-app-action-timeline-scroll role="region"></div>
  <form><button aria-label="Switch mode, current mode: ChatGPT" aria-haspopup="menu" data-state="closed"><span class="sr-only">ChatGPT</span></button>
    <button data-testid="model-switcher-dropdown-button" aria-label="Select effort" aria-haspopup="menu" data-state="closed"><span>Select effort</span></button>
    <button aria-label="Select ChatGPT model" aria-haspopup="menu" data-state="closed"><span class="min-w-0 truncate"><span class="text-default"></span><span class="text-secondary">High</span></span></button>
    <div id="prompt-textarea" class="ProseMirror" contenteditable="true"></div>
    <button id="composer-submit-button" data-testid="send-button" aria-label="Send prompt" disabled>↑</button></form></main>`;
const geminiTurn = (n, question, reply) => `<div class="conversation-container" id="c${n}"><user-query><p class="query-text"></p></user-query>
  <model-response><message-content>${reply}</message-content></model-response></div>`;
const geminiPage = () => `<!doctype html><title>Test</title><infinite-scroller class="chat-history"></infinite-scroller>
  <bard-mode-switcher><div class="pill-ui-logo-container gem-menu-redesign"><button data-test-id="bard-mode-menu-button" aria-haspopup="true" aria-expanded="false"
    aria-disabled="false" class="mdc-button input-area-switch"><span class="mdc-button__label"><span class="picker-secondary-text"></span>
    <gem-icon><mat-icon role="img">keyboard_arrow_down</mat-icon></gem-icon></span></button></div></bard-mode-switcher>
  <input-area-v2><rich-textarea><div class="ql-editor" contenteditable="true" role="textbox" aria-label="Enter a prompt here"></div></rich-textarea>
    <button class="send-button" aria-label="Send message" aria-disabled="true">↑</button></input-area-v2>`;

/** A site that takes the pasted text, sends it, and writes a reply word by word. */
function actLike(window, { composer, send, feed, ask, write, sending, sent, start, chat }, reply) {
  const doc = window.document;
  const field = doc.querySelector(composer);
  const button = doc.querySelector(send);
  const pasted = [];
  field.addEventListener("paste", event => {
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    pasted.push(text);
    field.textContent = text;
    button.disabled = false;
    button.removeAttribute("aria-disabled");
  });
  button.addEventListener("click", () => {
    if (button.disabled || sending(button, true) === "stop") return;
    if (window.location.pathname === start) window.history.pushState(null, "", chat);
    const answer = ask(doc.querySelector(feed), field.textContent);
    field.textContent = "";
    const words = reply.split(" ");
    let shown = 0;
    const step = () => {
      shown++;
      write(answer, words.slice(0, shown).join(" "));
      if (shown < words.length) window.setTimeout(step, 500); // slow enough to be seen word by word on a busy machine
      else sending(button, false);
    };
    window.setTimeout(step, 300);
  });
  return pasted;
}

/**
 * A site's model picker, built after the real menus of December 2026: a button showing the model,
 * and a menu of radio items with their power control.
 * - Claude opens on pointerdown; its menu has the model, an « Effort » group of levels, and a
 *   « More models » group.
 * - ChatGPT toggles on pointerdown and on click, so a full press would close it again. Its menu opens
 *   on a « Select model » header and a « Power » slider (named only by its announcement, « High, 3 of
 *   5. »), then the models, folded under aria-hidden="true" in a narrow window, and an « Older
 *   models » submenu.
 * - Gemini's is a gem-menu where every item says aria-haspopup="false", with an Ultra offer and a
 *   « Niveau de réflexion » entry that opens its levels in a menu of their own. On a new conversation
 *   its picker sits in the input area (bard-mode-menu-button), named « actuellement Neon ».
 */
function addModelPicker(window, { picker, models, details = [], style = "radix", levels = [], level = 0 }) {
  const doc = window.document;
  const button = doc.querySelector(picker);
  let current = models[0];
  const show = () => {
    const at = models.indexOf(current);
    if (style === "gemini") {
      button.setAttribute("aria-label", "Ouvrir le sélecteur de mode, actuellement " + details[at].replace(/^4 /, ""));
      button.querySelector(".picker-secondary-text").textContent = details[at].replace(/^4 /, "");
    } else if (/^Model:/.test(button.getAttribute("aria-label") ?? "")) button.setAttribute("aria-label", "Model: " + current + " " + levels[level]);
    else button.querySelector(".text-default").textContent = current;
  };
  show();
  const close = () => doc.querySelectorAll("[role='menu']").forEach(menu => (menu.closest(".cdk-overlay-pane") ?? menu).remove());
  const radio = (tag, name, checked, choose) => {
    const item = doc.createElement(tag);
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", String(checked));
    if (style === "gemini") {
      item.setAttribute("aria-haspopup", "false");
      item.innerHTML = '<div class="label-container"><span class="label"></span><div class="sublabel"></div></div>';
      item.querySelector(".label").textContent = name;
    } else if (style === "chatgpt") {
      item.innerHTML = '<div class="flex"><span class="flex-1 min-w-0 truncate"></span></div>';
      item.querySelector(".truncate").textContent = name;
    } else {
      item.innerHTML = '<span class="cds-menu-label-line"><span class="min-w-0 flex-1 truncate"><span class="flex"><span class="truncate"></span></span></span></span>';
      item.querySelector(".truncate .truncate").textContent = name;
    }
    item.addEventListener("click", () => { choose(); show(); close(); });
    return item;
  };
  const modelItems = tag => models.map((model, at) => {
    const item = radio(tag, model, model === current, () => { current = model; });
    if (style === "gemini") {
      item.setAttribute("data-test-id", "bard-mode-option-" + at);
      item.querySelector(".sublabel").textContent = details[at];
    }
    return item;
  });
  const toggle = () => {
    if (doc.querySelector("[role='menu']")) return close();
    const menu = doc.createElement(style === "gemini" ? "gem-menu" : "div");
    menu.setAttribute("role", "menu");
    menu.dataset.state = "open";
    if (style === "gemini") {
      menu.append(...modelItems("gem-menu-item"));
      menu.insertAdjacentHTML("beforeend", `<gem-menu-item role="menuitemradio" data-test-id="bard-mode-option-upsell_MODE_CATEGORY_ULTRA" aria-haspopup="false" aria-checked="false">
          <div class="label-container"><span class="label">Code et tâches complexes</span><div class="sublabel">4 Carbon</div></div></gem-menu-item>
        <mat-divider role="separator"></mat-divider>
        <gem-menu-item role="menuitem" aria-haspopup="true" aria-expanded="false"><div class="label-container"><span class="label">Niveau de réflexion</span></div></gem-menu-item>`);
      // Its levels in a menu of their own, beside it.
      const opener = menu.lastElementChild;
      opener.addEventListener("click", () => {
        if (opener.getAttribute("aria-expanded") === "true") return;
        opener.setAttribute("aria-expanded", "true");
        const levelMenu = doc.createElement("gem-menu");
        levelMenu.setAttribute("role", "menu");
        levelMenu.append(...levels.map((name, at) => {
          const item = radio("gem-menu-item", name, at === level, () => { level = at; });
          item.querySelector(".sublabel").textContent = ["Rapide et efficace", "Équilibré", "Très poussé"][at] ?? "";
          return item;
        }));
        const levelPane = doc.createElement("div");
        levelPane.className = "cdk-overlay-pane";
        levelPane.append(levelMenu);
        doc.body.append(levelPane);
      });
      const pane = doc.createElement("div");
      pane.className = "cdk-overlay-pane";
      pane.append(menu);
      doc.body.append(pane);
      return;
    }
    if (style === "chatgpt") {
      menu.insertAdjacentHTML("beforeend", `<div role="group"><div><div role="menuitem" aria-label="Select model"><span>6.2 Sol</span><span>High</span></div>
        <span role="status"></span><span>Use Left and Right arrow keys to adjust power</span>
        <div role="menuitem" aria-label="Power"><span role="slider" aria-valuemin="0" aria-valuemax="${levels.length - 1}" aria-orientation="horizontal" tabindex="-1"></span></div></div>
        <div aria-hidden="true"><div class="models"><div>Select model</div><span class="sr-only">Usage limit reached</span></div></div></div>`);
      const slider = menu.querySelector("[role='slider']");
      // The slider moves at once; its announcement follows, late, as on the site.
      const move = () => slider.setAttribute("aria-valuenow", String(level));
      const announce = () => { menu.querySelector("[role='status']").textContent = levels[level] + ", " + (level + 1) + " of " + levels.length + "."; };
      move();
      announce();
      menu.querySelector("[aria-label='Power']").addEventListener("keydown", event => {
        if (event.key === "ArrowRight") level = Math.min(levels.length - 1, level + 1);
        else if (event.key === "ArrowLeft") level = Math.max(0, level - 1);
        else return;
        window.setTimeout(move, 20);
        window.setTimeout(announce, 400);
      });
      const list = menu.querySelector(".models");
      list.append(...modelItems("div"));
      list.insertAdjacentHTML("beforeend", '<div role="menuitem" aria-haspopup="menu" aria-expanded="false" data-state="closed"><span class="truncate">Older models</span></div>');
      doc.body.append(menu);
      return;
    }
    // Claude: the model in use, its « Effort », then « More models ».
    const [first, ...more] = modelItems("div");
    const group = (heading, items) => {
      const element = doc.createElement("div");
      element.setAttribute("role", "group");
      if (heading) element.insertAdjacentHTML("beforeend", `<div class="px-2.5">${heading}</div>`);
      element.append(...items);
      const separator = doc.createElement("div");
      separator.setAttribute("role", "separator");
      menu.append(element, separator);
      return element;
    };
    first.querySelector(".cds-menu-label-line").insertAdjacentHTML("afterend", '<span class="text-footnote">Pour les tâches de tous les jours</span>');
    group("", [first]);
    const effort = group("Effort", levels.map((name, at) => radio("div", name, at === level, () => { level = at; })));
    effort.children[2].querySelector(".flex").insertAdjacentHTML("beforeend", '<span class="cds-badge"><span>Recommended</span></span>');
    group("More models", more);
    menu.insertAdjacentHTML("beforeend", '<a role="menuitem" href="https://support.claude.com/fable">Fable is included in Max plans. Learn more</a><div role="menuitem" aria-label="Close">Close</div>');
    doc.body.append(menu);
  };
  if (style === "gemini") button.addEventListener("click", toggle);
  else button.addEventListener("pointerdown", toggle);
  if (style === "chatgpt") {
    button.addEventListener("click", toggle);
    // The compact picker, before the real one: only the power, no models.
    doc.querySelector("[data-testid='model-switcher-dropdown-button']").addEventListener("pointerdown", () => {
      if (doc.querySelector("[role='menu']")) return close();
      doc.body.insertAdjacentHTML("beforeend", `<div role="menu" data-state="open"><div role="menuitem" aria-label="Power">
        <span role="slider" aria-valuemin="0" aria-valuemax="${levels.length - 1}" aria-valuenow="${level}"></span></div></div>`);
    });
  }
  doc.addEventListener("keydown", event => { if (event.key === "Escape") close(); });
  return { model: () => current, power: () => levels[level] };
}

const sites = {
  claude: {
    name: "Claude", origin: "https://claude.ai", start: "/new", chat: "/chat/new-1", newUrl: "https://claude.ai/new",
    url: id => "https://claude.ai/chat/" + id,
    page: (turns, title) => claudePage(turns, title),
    models: ["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"],
    details: ["Pour les tâches de tous les jours", "", ""],
    levels: ["Low", "Medium", "High", "Extra", "Max"],
    act(window, reply) {
      Object.assign(window, addModelPicker(window, { picker: "[data-testid='model-selector-dropdown']", models: this.models, levels: this.levels, level: 2 }));
      return actLikeClaude(window, reply);
    }
  },
  chatgpt: {
    name: "ChatGPT", origin: "https://chatgpt.com", start: "/", chat: "/c/new-1", newUrl: "https://chatgpt.com/",
    url: id => "https://chatgpt.com/c/" + id,
    page: turns => chatgptPage(turns),
    models: ["Default", "GPT-6.3 Astra", "GPT-6.2 Sol"],
    levels: ["Light", "Standard", "High", "Extended", "Heavy"],
    act(window, reply, turns) {
      const doc = window.document;
      Object.assign(window, addModelPicker(window, { picker: "button[aria-label='Select ChatGPT model']", models: this.models, style: "chatgpt", levels: this.levels, level: 2 }));
      const panel = doc.querySelector("[data-app-action-timeline-scroll]");
      for (let i = 0; i < turns.length; i += 2) {
        panel.insertAdjacentHTML("beforeend", chatgptTurn("t" + i, "", turns[i + 1]?.[1] ?? ""));
        panel.lastElementChild.querySelector(".whitespace-pre-wrap").textContent = turns[i][1];
      }
      Object.defineProperties(panel, { clientHeight: { value: 400 }, scrollHeight: { get: () => 400 } });
      panel.scrollTo = () => { panel.scrollTop = 0; };
      let n = turns.length;
      return actLike(window, {
        composer: "#prompt-textarea", send: "#composer-submit-button", feed: "[data-app-action-timeline-scroll]",
        start: "/", chat: "/c/new-1",
        ask(feed, question) {
          feed.insertAdjacentHTML("beforeend", chatgptTurn("t" + (n += 2), "", "", "streaming"));
          feed.lastElementChild.querySelector(".whitespace-pre-wrap").textContent = question;
          return feed.lastElementChild;
        },
        write: (turn, text) => { turn.querySelector("[data-markdown-text-style]").innerHTML = "<p></p>"; turn.querySelector("[data-markdown-text-style] p").textContent = text; },
        sending(button, on) {
          if (on && button.dataset.testid === "stop-button") return "stop";
          button.dataset.testid = on ? "stop-button" : "send-button";
          button.setAttribute("aria-label", on ? "Stop streaming" : "Send prompt");
          button.disabled = !on;
          if (!on) doc.querySelectorAll("[data-talvt-turn-state='streaming']").forEach(turn => turn.dataset.talvtTurnState = "complete");
        }
      }, reply);
    }
  },
  gemini: {
    name: "Gemini", origin: "https://gemini.google.com", start: "/app", chat: "/app/new1", newUrl: "https://gemini.google.com/app",
    url: id => "https://gemini.google.com/app/" + id,
    page: () => geminiPage(),
    models: ["Auto", "Aide au quotidien", "Analyse plus approfondie"],
    details: ["S’adapte à vos besoins", "4 Hydrogen", "4 Neon"],
    levels: ["Bas", "Moyen", "Élevé"],
    act(window, reply, turns) {
      const doc = window.document;
      Object.assign(window, addModelPicker(window, { picker: "button[data-test-id='bard-mode-menu-button']", models: this.models, details: this.details, style: "gemini", levels: this.levels }));
      const panel = doc.querySelector("infinite-scroller");
      for (let i = 0; i < turns.length; i += 2) {
        panel.insertAdjacentHTML("beforeend", geminiTurn(i, "", turns[i + 1]?.[1] ?? ""));
        panel.lastElementChild.querySelector(".query-text").textContent = turns[i][1];
      }
      Object.defineProperties(panel, { clientHeight: { value: 100 }, scrollHeight: { value: 400 } });
      panel.scrollTo = ({ top }) => { panel.scrollTop = Math.max(0, Math.min(top, 300)); };
      let n = turns.length;
      return actLike(window, {
        composer: ".ql-editor", send: "button.send-button", feed: "infinite-scroller",
        start: "/app", chat: "/app/new1",
        ask(feed, question) {
          feed.insertAdjacentHTML("beforeend", geminiTurn(n += 2, "", ""));
          feed.lastElementChild.querySelector(".query-text").textContent = question;
          return feed.lastElementChild;
        },
        write: (turn, text) => { turn.querySelector("message-content").innerHTML = "<p></p>"; turn.querySelector("message-content p").textContent = text; },
        sending(button, on) {
          if (on && button.classList.contains("stop")) return "stop";
          button.classList.toggle("stop", on);
          button.setAttribute("aria-label", on ? "Stop response" : "Send message");
          if (!on) button.setAttribute("aria-disabled", "true");
        }
      }, reply);
    }
  }
};

const archiveOptions = { destination: "library", mode: "fast", formats: [], includeImages: false, includeAttachments: false, includeSources: true, includeArtifacts: true };

/** The service worker, Claude's tabs, and the archives page with the windows it opens. */
function setUp(t, { turns, reply, address = "", title = "", site = "claude" }) {
  const fake = sites[site];
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, AbortSignal, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);

  const tabs = new Map();
  let nextTab = 1;
  const openTab = (url, id = nextTab++) => {
    tabs.get(id)?.window.close();
    const fresh = new URL(url).pathname === fake.start;
    const window = new JSDOM(fake.page(fresh ? [] : turns, title), { url, runScripts: "outside-only" }).window;
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 100);
    window.DataTransfer = class { #data = {}; setData(type, value) { this.#data[type] = value; } getData(type) { return this.#data[type] ?? ""; } };
    window.ClipboardEvent = class extends window.Event { constructor(type, init = {}) { super(type, init); this.clipboardData = init.clipboardData; } };
    window.scrollTo = () => {};
    Object.assign(window, { Blob, TextEncoder, AbortSignal });
    const entry = { window, listener: undefined, connect: undefined, beats: 0, pasted: fake.act(window, reply, fresh ? [] : turns) };
    window.document.addEventListener("archivist-beat", () => { entry.beats++; });
    const sender = { id: "archivist", origin: new URL(url).origin, tab: { id } };
    window.chrome = {
      runtime: {
        onMessage: { addListener(fn) { entry.listener = fn; } },
        onConnect: { addListener(fn) { entry.connect = fn; } },
        sendMessage: message => new Promise(resolve => {
          for (const fn of listeners) if (fn(message, sender, resolve) === true) return;
          resolve(undefined);
        })
      }
    };
    window.eval(bundles["capture/page-visible"]);
    window.eval(bundles["capture/content-script"]);
    tabs.set(id, entry);
    return id;
  };
  t.after(() => tabs.forEach(entry => entry.window.close()));
  const toTab = (id, message) => new Promise((resolve, reject) => {
    const entry = tabs.get(id);
    if (!entry?.listener) return reject(new Error("Could not establish connection. Receiving end does not exist."));
    entry.listener(message, {}, resolve);
  });
  const toWorker = message => new Promise(resolve => {
    for (const fn of listeners) if (fn(message, { id: "archivist", origin: fake.origin }, resolve) === true) return;
  });

  const windows = [];
  const open = () => {
    const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html" + address, runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
    page.chrome = {
      runtime: { id: "archivist" },
      windows: {
        create: async ({ url, focused }) => {
          assert.equal(focused, false, "opens behind");
          const tab = openTab(url);
          windows.push({ id: 100 + tab, tab, url, open: true, focused: false });
          return { id: 100 + tab, tabs: [{ id: tab }] };
        },
        update: async (id, change) => Object.assign(windows.find(item => item.id === id), change),
        remove: async id => { windows.find(item => item.id === id).open = false; tabs.get(id - 100)?.window.close(); tabs.delete(id - 100); }
      },
      tabs: {
        get: async id => { if (!tabs.has(id)) throw new Error("No tab"); return { id }; },
        update: async (id, { url }) => ({ id: openTab(url, id) }),
        sendMessage: toTab,
        // A port to the tab's content script, as the browser gives it: the beats go through it.
        connect: (id, { name }) => {
          const heard = [], gone = [];
          const port = { name, postMessage: message => heard.forEach(fn => fn(message)), onMessage: { addListener: fn => heard.push(fn) }, onDisconnect: { addListener: fn => gone.push(fn) }, disconnect() {} };
          const entry = tabs.get(id);
          if (entry?.connect) entry.connect(port);
          else queueMicrotask(() => gone.forEach(fn => fn()));
          return { name, postMessage: port.postMessage, onDisconnect: { addListener: fn => gone.push(fn) }, disconnect() {} };
        }
      }
    };
    const schedule = page.setTimeout.bind(page);
    page.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 20);
    // Files saved to the downloads.
    page.saved = [];
    page.URL.createObjectURL = blob => { page.saved.push(blob); return "blob:archivist/" + page.saved.length; };
    page.URL.revokeObjectURL = () => {};
    page.eval(bundles["views/library/library"]);
    return page;
  };
  return { tabs, windows, openTab, toTab, toWorker, open };
}

/**
 * A local server on Ollama's port is asked by Ollama's own API (/api/chat, one JSON object a line):
 * the same fake answers it, its OpenAI-compatible stream turned into Ollama's.
 */
const speaksOllama = fetch => async (url, init) => {
  const response = await fetch(url, init);
  if (!String(url).endsWith("/api/chat")) return response;
  const parts = (await response.text()).split("\n").filter(line => line.startsWith("data:") && !line.includes("[DONE]"))
    .map(line => JSON.parse(line.slice(5))).map(event => ({ model: event.model ?? "m", message: { role: "assistant", content: event.choices?.[0]?.delta?.content ?? "" }, done: false }));
  return new Response([...parts, { done: true }].map(event => JSON.stringify(event)).join("\n") + "\n", { status: response.status });
};

const until = async (check, label) => {
  const deadline = Date.now() + 10000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

/** An element of the page, or of the reader's shadow root, where the « Répondre » field goes. */
const byId = (doc, id) => doc.getElementById(id) ?? doc.getElementById("reader-content").shadowRoot?.getElementById(id);

/** On the first question's page: another moteur for its voice (« Changer de moteur… »), or one more (« ＋ Ajouter »). */
async function pickEngine(root, engineId, add = false) {
  if (add) root.querySelector(".compose-add").click();
  else {
    root.querySelector(".compose-voice").click();
    [...root.querySelectorAll("#relay-who .who-foot-links button")].find(button => button.textContent === "Changer de moteur…").click();
  }
  await until(() => root.querySelector(`#engine-search:not([hidden]) .engine-row[data-engine="${engineId}"]`), "the moteur offered: " + engineId);
  root.querySelector(`#engine-search .engine-row[data-engine="${engineId}"]`).click();
}
const press = (page, field) => field.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

for (const site of Object.keys(sites)) test("« Répondre » sends a message into the real " + sites[site].name + " conversation, shows the reply as it comes, then archives it", async t => {
  const { name } = sites[site];
  const key = site + ":relay-1";
  const url = sites[site].url("relay-1");
  const setup = setUp(t, { site, turns: [["user", "Bonjour"], ["assistant", "Salut, que puis-je faire ?"]], reply: "Voici trois idées de titres pour ton manifeste.", address: "?key=" + encodeURIComponent(key), title: "Test" });
  const { tabs, windows, openTab, toTab } = setup;

  // Archived once from the page, as the popup does.
  const first = openTab(url);
  const archived = await toTab(first, { type: "ARCHIVIST_EXPORT", options: archiveOptions });
  assert.equal(archived.error, undefined);
  assert.equal(archived.library.summary.key, key);
  assert.equal(archived.library.summary.messageCount, 2);
  assert.equal(archived.library.summary.title, "Test", "the conversation's title, not the site's name");
  const stored = (await setup.toWorker({ type: "ARCHIVIST_LIBRARY_READ", key })).archive;
  assert.deepEqual(stored.messages.map(message => [message.role, message.text, message.warnings.length]), [["user", "Bonjour", 0], ["assistant", "Salut, que puis-je faire ?", 0]],
    "each turn's text alone: no toolbar, icon, time or screen-reader heading");
  tabs.get(first).window.close();
  tabs.delete(first);

  const page = setup.open();
  const doc = page.document;
  const status = () => byId(doc, "relay-status")?.textContent ?? ""; // absent a moment while the reader is drawn again
  const field = () => byId(doc, "relay-text");

  // The reader of an archive offers to answer, at the end of the conversation's column;
  // nothing opens before a message is sent.
  const form = byId(doc, "relay");
  await until(() => !form.hidden, "relay offered");
  const root = doc.getElementById("reader-content").shadowRoot;
  assert.equal(form.parentElement, root.querySelector(".thread"), "in the column, after its messages");
  assert.ok(root.querySelector("style.relay"), "with its styles inside the reader");
  assert.equal(field().placeholder, "Répondre à " + name + "…");
  assert.equal(windows.length, 0);

  // Optional: folded to a button by default; opened, it stays so next time; Escape folds it back.
  const open = byId(doc, "relay-open");
  assert.ok(form.classList.contains("collapsed"), "folded by default");
  assert.equal(open.textContent, "Répondre à " + name);
  assert.equal(open.getAttribute("aria-expanded"), "false");
  open.click();
  assert.ok(!form.classList.contains("collapsed"));
  assert.equal(open.getAttribute("aria-expanded"), "true");
  assert.equal(page.localStorage.getItem("archivist.relay.open"), "true");
  field().dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.ok(form.classList.contains("collapsed"), "Escape in the empty field folds it");
  assert.equal(page.localStorage.getItem("archivist.relay.open"), "false");
  open.click();
  byId(doc, "relay-close").click();
  assert.ok(form.classList.contains("collapsed"), "« Réduire » folds it");
  open.click();

  // The model and its power: read from the site's menu (its window opens for it), then chosen there.
  const { models, levels } = sites[site];
  const start = site === "gemini" ? 0 : 2;
  const chip = byId(doc, "relay-model");
  assert.equal(chip.textContent, "Modèle du site ▾");
  assert.ok(chip.querySelector(".relay-model-icon svg, .relay-model-icon img"), "the site's logo on the chip");
  chip.click();
  // « Qui répond », on the site's own conversation: its models and power read there as it opens.
  const who = byId(doc, "relay-who");
  assert.equal(who.hidden, false);
  const entries = kind => [...who.querySelectorAll(`button[data-kind="${kind}"]`)];
  const names = kind => entries(kind).map(item => (item.querySelector(".who-option-name") ?? item).textContent);
  await until(() => entries("model").length > 1 && entries("level").length, () => "models listed: " + who.textContent);
  assert.equal(windows.length, 1, "the window opened to read them");
  assert.deepEqual(names("model"), models, "models only: no header, plan links, offers, submenus or power levels");
  assert.deepEqual(names("level"), levels, "the power levels, each by its name");
  assert.equal(who.querySelector(".who-once"), null, "a site's own conversation: no « Pour ce message seulement »");
  if (sites[site].details) {
    assert.deepEqual(entries("model").map(item => item.querySelector(".who-option-detail")?.textContent ?? ""), sites[site].details);
  }
  assert.equal(who.querySelectorAll('[data-kind="model"][aria-checked="true"]').length, 1);
  assert.equal(who.querySelector('[data-kind="model"][aria-checked="true"] .who-option-name').textContent, models[0]);
  assert.equal(who.querySelector('[data-kind="level"][aria-checked="true"]').textContent, levels[start]);
  assert.equal(chip.textContent, models[0] + " · " + levels[start] + " ▾");
  const siteWindow = tabs.get(windows[0].tab).window;
  assert.equal(siteWindow.document.querySelector("[role='menu']"), null, "the site's menu closed again");
  assert.equal(siteWindow.power(), levels[start], "reading the levels left the site's power where it was");
  entries("model")[1].click();
  assert.equal(siteWindow.model(), models[0], "nothing set before « Utiliser »");
  who.querySelector('[data-kind="use"]').click();
  assert.equal(who.hidden, true);
  await until(() => /^Modèle : /.test(status()), () => "model chosen: " + status());
  assert.equal(siteWindow.model(), models[1], "chosen in the site's own menu");
  assert.equal(chip.textContent, models[1] + " · " + levels[start] + " ▾");
  chip.click();
  // The last level: set on the site on « Utiliser », the model left as it is.
  entries("level").at(-1).click();
  assert.equal(who.querySelector('[data-kind="level"][aria-checked="true"]').textContent, levels.at(-1));
  assert.equal(siteWindow.power(), levels[start], "not set before « Utiliser »");
  who.querySelector('[data-kind="use"]').click();
  await until(() => /^Puissance : /.test(status()), () => "power chosen: " + status());
  assert.equal(siteWindow.power(), levels.at(-1), "set on the site");
  assert.equal(siteWindow.model(), models[1]);
  assert.equal(siteWindow.document.querySelector("[role='menu']"), null, "and its menu closed");
  assert.equal(chip.textContent, models[1] + " · " + levels.at(-1) + " ▾");
  chip.click();
  who.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(who.hidden, true);

  // « Diagnostiquer le site… »: what the extension finds there, into a file, without the conversation's words.
  chip.click();
  await until(() => who.querySelector(".diagnose"), "diagnose offered");
  who.querySelector(".diagnose").click();
  await until(() => /^Diagnostic enregistré/.test(status()), () => "diagnosed: " + status());
  const report = await page.saved.at(-1).text();
  assert.match(report, new RegExp("Diagnostic Brinfolio — " + site));
  assert.match(report, /== Commandes/);
  assert.match(report, /ouverte par l’extension/);
  assert.match(report, /== Boutons autour du champ\n  (button|div)/, "the buttons by the composer, where send and stop are");
  for (const name of models) assert.ok(report.includes(name), "the menu's models: " + name);
  assert.match(report, new RegExp("Niveaux lus : .*" + levels.at(-1)), "the power levels as read");
  if (site === "chatgpt") assert.match(report, /cran 1 : atteint, valeur 0, texte «\s*», annonce « Light, 1 of 5\. » → Light/, "what the slider said at each notch");
  assert.match(report, new RegExp("Lu par l’extension : modèles \\[[^\\]]*" + models[1].replace(/[.]/g, "\\.")));
  for (const words of ["Bonjour", "Salut, que puis-je faire ?"]) assert.ok(!report.includes(words), "no words of the conversation: " + words);
  assert.equal(siteWindow.document.querySelector("[role='menu']"), null, "the site's menus closed again");
  assert.equal(siteWindow.model(), models[1], "nothing chosen");
  assert.equal(siteWindow.power(), levels.at(-1));

  // Sent: the question joins the thread at once, and the reply grows under it as the site writes it.
  const replies = [];
  new page.MutationObserver(() => {
    const reply = root.querySelector(".message.live.assistant section");
    if (reply) replies.push(reply.innerHTML);
  }).observe(root, { childList: true, characterData: true, subtree: true });
  field().value = "Propose des titres\npour le manifeste";
  press(page, field());
  assert.equal(field().value, "", "taken from the field");
  const asked = root.querySelector(".message.live.user");
  assert.equal(asked.querySelector("section").textContent, "Propose des titres\npour le manifeste");
  assert.equal(asked.querySelector("header span").textContent, "№ 3");
  assert.equal(asked.previousElementSibling, root.querySelectorAll("article.message:not(.live)")[1], "after the archived messages");
  assert.equal(root.querySelector(".message.live.assistant header strong").textContent, name);
  // Folded while the reply comes: the button says how it is going.
  byId(doc, "relay-close").click();
  await until(() => /écrit/.test(open.textContent), () => "button says: " + open.textContent);
  open.click();
  await until(() => /Réponse ajoutée/.test(status()), () => "answered: " + status());
  assert.equal(open.textContent, "Répondre à " + name);
  assert.deepEqual(tabs.get(windows[0].tab).pasted, ["Propose des titres\npour le manifeste"]);
  // Written bit by bit, the words just written in ink.
  const partial = replies.map(html => html.replace(/<span class="live-ink"[^>]*>([^<]*)<\/span>/g, "$1")).filter(html => /^<p>Voi.*<\/p>$/.test(html) && !html.includes("manifeste"));
  assert.ok(partial.length, "the reply was shown as it came, formatted: " + replies);

  // Archived: the saved messages take the place of the turn under way, and the field stays below them.
  await until(() => root.querySelectorAll("main article").length === 4, () => "reader: " + root.querySelectorAll("main article").length);
  assert.match(root.querySelectorAll("main article")[3].textContent, /trois idées de titres/);
  const updated = (await setup.toWorker({ type: "ARCHIVIST_LIBRARY_READ", key })).archive;
  assert.deepEqual(updated.messages.map(message => message.text), ["Bonjour", "Salut, que puis-je faire ?", "Propose des titres\npour le manifeste", "Voici trois idées de titres pour ton manifeste."]);
  assert.ok(!replies.some(text => /Opus|Share/.test(text)), "never the model picker or the header: " + replies);
  assert.equal(root.querySelectorAll(".message.live").length, 0);
  assert.equal(form.parentElement, root.querySelector(".thread"));
  assert.equal(windows[0].open, true);
  assert.equal(byId(doc, "relay-send").disabled, false);

  // Closed with the reader.
  doc.getElementById("back").click();
  await until(() => !windows[0].open, "window closed with the reader");
  assert.equal(form.hidden, true);
});

for (const site of Object.keys(sites)) test("a new " + sites[site].name + " conversation starts from the archives page, is archived with its first reply, and goes on in the reader", async t => {
  const { name } = sites[site];
  const key = site + ":" + sites[site].chat.split("/").pop();
  const setup = setUp(t, { site, turns: [], reply: "Bonne idée : commençons par le plan.", address: "?tag=" + encodeURIComponent("idées") });
  const { tabs, windows, toWorker } = setup;
  const page = setup.open();
  const doc = page.document;
  const status = () => byId(doc, "relay-status")?.textContent ?? ""; // absent a moment while the reader is drawn again
  const field = () => byId(doc, "relay-text");
  await until(() => !doc.getElementById("list-view").hidden, "list shown");

  // Started from a list filtered by a tag: the conversation will carry it.
  // Straight to the page for the first question (on the first site, nothing used yet), where the site is chosen.
  doc.getElementById("new-conversation").click();
  assert.equal(page.location.search, "?new=chatgpt&tag=id%C3%A9es");
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing"), "composer shown");
  const root = doc.getElementById("reader-content").shadowRoot;
  if (site !== "chatgpt") {
    await pickEngine(root, "relay:" + site);
    await until(() => root.querySelector(".heading h1").textContent.includes(name), "site switched");
  }
  assert.equal(page.location.search, "?new=" + site + "&tag=id%C3%A9es");
  assert.equal(doc.getElementById("list-view").hidden, true);
  assert.equal(root.querySelector(".heading h1").textContent, "Que voulez-vous demander à " + name + " ?");
  assert.deepEqual([...root.querySelectorAll(".compose-voice")].map(chip => chip.textContent), [name], "one chip: who answers");
  assert.equal(doc.getElementById("consultations"), null, "one button in the list");
  root.querySelector(".compose-add").click();
  await until(() => root.querySelector("#engine-search:not([hidden]) .engine-row"), "the moteurs offered");
  assert.deepEqual([...root.querySelectorAll("#engine-search .engine-row-name")].map(row => row.textContent), ["ChatGPT", "Claude", "Gemini", "DeepSeek", "Perplexity", "Mistral"]);
  root.querySelector("#engine-search input").dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(root.querySelector("#engine-search").hidden, true);
  assert.equal(root.querySelector(".compose-place select").value, "", "no folder shown: none");
  assert.equal(root.querySelector(".compose-place input").value, "idées", "the tag shown in the list");
  assert.equal(byId(doc, "relay").hidden, false);
  assert.equal(byId(doc, "relay").parentElement, root.querySelector(".thread"));
  assert.equal(field().placeholder, "Écrire à " + name + "…");
  assert.ok(!byId(doc, "relay").classList.contains("collapsed"), "a new conversation opens with its field");
  assert.equal(windows.length, 0);

  field().value = "Aide-moi à écrire un article";
  press(page, field());
  assert.equal(root.querySelector(".message.live.user header span").textContent, "№ 1", "the first message, under the heading");
  assert.equal(root.querySelector("main.composing"), null, "a thread now");
  assert.equal(root.querySelector(".heading h1").textContent, "Aide-moi à écrire un article");
  await until(() => windows.length === 1, "window opened");
  assert.equal(windows[0].url, sites[site].newUrl + "#archivist-relay", "marked, to be drawn behind the others");
  assert.equal(tabs.get(windows[0].tab).window.location.hash, "", "the mark taken off before the site reads its address");
  await until(() => /Conversation archivée/.test(status()), () => "archived: " + status());
  assert.deepEqual(tabs.get(windows[0].tab).pasted, ["Aide-moi à écrire un article"]);

  // Now an archive like the others: its reader, its tag, and the same window for what follows.
  assert.equal(page.location.search, "?key=" + encodeURIComponent(key));
  await until(() => !root.querySelector("main.composing") && root.querySelectorAll("main article").length === 2,
    () => "reader shows the first turn: " + [...root.querySelectorAll("main article")].map(item => item.className + " " + item.textContent.replace(/\s+/g, " ").slice(0, 60)).join(" | "));
  const stored = (await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key })).archive;
  assert.deepEqual(stored.tags, ["idées"]);
  assert.equal(stored.conversation.url, sites[site].origin + sites[site].chat);
  assert.equal(field().placeholder, "Répondre à " + name + "…");
  assert.ok(!byId(doc, "relay").classList.contains("collapsed"), "still open once archived: the talk goes on");

  field().value = "Continue";
  press(page, field());
  await until(() => /Réponse ajoutée/.test(status()), () => "second answer: " + status());
  assert.equal(windows.length, 1, "the same window");
  await until(() => root.querySelectorAll("main article").length === 4, "four messages");
});

test("a reply goes on being followed and archived once its reader is left, and the page warns before it is closed", async t => {
  const setup = setUp(t, { site: "gemini", turns: [], reply: "Voici ma réponse.", address: "?new=gemini&tag=" + encodeURIComponent("idées") });
  const { windows } = setup;
  const page = setup.open();
  const doc = page.document;
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing"), "composer shown");
  byId(doc, "relay-text").value = "Une question";
  press(page, byId(doc, "relay-text"));
  await until(() => windows.length === 1, "window opened");
  const leaving = new page.Event("beforeunload", { cancelable: true });
  page.dispatchEvent(leaving);
  assert.equal(leaving.defaultPrevented, true, "closing the page while a reply is followed is asked first");

  // Back to the list before the reply came: it is archived all the same, where it was meant to go.
  doc.getElementById("back").click();
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  // Listed at once, before it is saved: its line says how it goes.
  await until(() => doc.querySelector(".archive.starting"), "the new conversation is listed while under way");
  const line = doc.querySelector(".archive.starting");
  assert.equal(line.querySelector(".title").textContent, "Une question");
  assert.match(line.querySelector(".refresh-status").textContent, /Gemini|Envoi|Ouverture|Enregistrement/);
  assert.equal(doc.getElementById("empty").hidden, true, "not « no archives » while one is under way");
  await until(() => /Réponse de Gemini archivée/.test(doc.getElementById("status").textContent), () => "archived behind: " + doc.getElementById("status").textContent);
  await until(() => !doc.querySelector(".archive.starting") && doc.querySelectorAll(".archive").length === 1, "the archive in place of its line under way");
  const key = "gemini:" + sites.gemini.chat.split("/").pop();
  const stored = (await setup.toWorker({ type: "ARCHIVIST_LIBRARY_READ", key })).archive;
  assert.equal(stored.messages.length, 2);
  assert.deepEqual(stored.tags, ["idées"], "filed as chosen");
  await until(() => !windows[0].open, "its window closed once done");
  const later = new page.Event("beforeunload", { cancelable: true });
  page.dispatchEvent(later);
  assert.equal(later.defaultPrevented, false, "nothing followed: the page closes freely");
});

test("a fresh Gemini answer can arrive before the query is readable, with a hidden send control", async t => {
  const setup = setUp(t, { site: "gemini", turns: [], reply: "Deux", address: "?new=gemini" });
  const page = setup.open();
  const doc = page.document;
  const send = page.chrome.tabs.sendMessage;
  let sends = 0;
  page.chrome.tabs.sendMessage = async (id, message) => {
    if (message.type === "ARCHIVIST_RELAY_SEND") {
      sends++;
      const tab = setup.tabs.get(id).window.document;
      tab.body.insertAdjacentHTML("afterbegin", '<button class="send-button" hidden></button>');
      const result = await send(id, message);
      tab.querySelector("user-query").remove();
      return result;
    }
    return send(id, message);
  };
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing"), "composer shown");
  byId(doc, "relay-text").value = "1 + 1";
  press(page, byId(doc, "relay-text"));
  await until(() => setup.windows.length === 1, "window opened");
  doc.getElementById("back").click();
  await until(() => /Réponse de Gemini archivée/.test(doc.getElementById("status").textContent), "reply detected");
  assert.equal(sends, 1);
});

test("a new conversation with the person's engine: its model, then its power, set on the site before the first message", async t => {
  const setup = setUp(t, { site: "claude", turns: [], reply: "Bien sûr.", address: "?tag=x" });
  // The engine, made in « Paramètres → Moteurs » of another page of the same browser.
  const other = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => other.close());
  const page = setup.open();
  Object.assign(other, { indexedDB: page.indexedDB, IDBKeyRange, structuredClone });
  other.navigator.locks = { request: (_, options, callback) => callback({}) };
  const store = other.eval(bundles["data/engines"] + ";engines");
  const engine = await store.saveEngine({ name: "Opus · High", kind: "relay", site: "claude", model: "Opus", power: "High" });
  const doc = page.document;
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  const send = page.chrome.tabs.sendMessage;
  const asked = [];
  let model = "Sonnet", power = "Low";
  page.chrome.tabs.sendMessage = async (id, message) => {
    if (message.type === "ARCHIVIST_RELAY_MODEL") { asked.push("model " + message.label); model = message.label; return { current: model }; }
    if (message.type === "ARCHIVIST_RELAY_POWER") { asked.push("power " + message.label + " " + message.index); power = message.label; return { current: power }; }
    if (message.type === "ARCHIVIST_RELAY_MODELS") return { current: model, models: [{ label: "Sonnet", selected: model === "Sonnet" }, { label: "Opus", selected: model === "Opus" }],
      power: { current: power, levels: [{ label: "Low", selected: power === "Low" }, { label: "High", selected: power === "High" }] } };
    if (message.type === "ARCHIVIST_RELAY_SEND") asked.push("send");
    return send(id, message);
  };
  doc.getElementById("new-conversation").click();
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing .compose-voice"), "composer shown");
  const root = doc.getElementById("reader-content").shadowRoot;
  await pickEngine(root, engine.id);
  await until(() => root.querySelector(".heading h1")?.textContent === "Que voulez-vous demander à Opus · High ?", "engine chosen");
  assert.equal(page.location.search, "?new=" + encodeURIComponent(engine.id) + "&tag=x");
  assert.match(root.querySelector(".heading p").textContent, /claude\.ai avec Opus · High/);
  byId(doc, "relay-text").value = "Bonjour";
  press(page, byId(doc, "relay-text"));
  await until(() => asked.includes("send"), "sent");
  assert.deepEqual(asked, ["model Opus", "power High 1", "send"]);
  await until(() => /Conversation archivée/.test(byId(doc, "relay-status")?.textContent ?? ""), "archived");
  assert.equal(page.localStorage.getItem("archivist.relay.site"), engine.id, "chosen again next time");
});

test("a new conversation with a local moteur: held here, the whole conversation given at each message, the moteur chosen for each", async t => {
  const setup = setUp(t, { site: "claude", turns: [], reply: "", address: "?tag=x" });
  const other = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => other.close());
  const page = setup.open();
  Object.assign(other, { indexedDB: page.indexedDB, IDBKeyRange, structuredClone });
  other.navigator.locks = { request: (_, options, callback) => callback({}) };
  const store = other.eval(bundles["data/engines"] + ";engines");
  const home = await store.saveEngine({ name: "Maison", kind: "openai", url: "http://localhost:11434/v1", model: "llama" });
  await store.saveEngine({ name: "Atelier", kind: "openai", url: "http://127.0.0.1:1234/v1" });
  // Two OpenAI-compatible servers, as Ollama and LM Studio answer: what each was sent is noted.
  const sent = [];
  const stream = (...parts) => new Response(parts.map(part => "data: " + JSON.stringify({ model: "m", choices: [{ delta: { content: part } }] }) + "\n\n").join("") + "data: [DONE]\n\n");
  Object.assign(page, { TextDecoder, fetch: speaksOllama(async (url, init) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "llama" }, { id: "qwen" }] });
    const body = JSON.parse(init.body);
    sent.push({ url, body });
    return url.startsWith("http://localhost") ? stream("Deux", ", **bien sûr**.") : stream("Quatre.");
  }) });
  const doc = page.document;
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  doc.getElementById("new-conversation").click();
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing .compose-voice"), "composer shown");
  const root = doc.getElementById("reader-content").shadowRoot;
  await pickEngine(root, home.id);
  await until(() => root.querySelector(".heading h1")?.textContent === "Que voulez-vous demander à Maison ?", "moteur chosen");
  assert.match(root.querySelector(".heading p").textContent, /tenue ici, dans Brinfolio : Maison répond sur cette machine avec llama/);
  byId(doc, "relay-text").value = "1 + 1 ?";
  press(page, byId(doc, "relay-text"));
  await until(() => /Conversation gardée ici/.test(byId(doc, "relay-status")?.textContent ?? ""), () => "kept: " + byId(doc, "relay-status")?.textContent);
  assert.equal(setup.windows.length, 0, "no site opened");
  assert.deepEqual(sent[0].body.messages, [{ role: "user", content: "1 + 1 ?" }]);
  assert.equal(sent[0].body.model, "llama");
  assert.match(page.location.search, /^\?key=brinfolio%3A/);
  const key = decodeURIComponent(page.location.search.slice(5));
  let archive = await other.eval(bundles["data/store"] + ";store").readArchive(key);
  assert.equal(archive.provider, "brinfolio");
  assert.deepEqual(archive.tags, ["x"], "filed where the list was");
  assert.equal(archive.messages[1].markdown, "Deux, **bien sûr**.");
  assert.equal(archive.messages[1].engine.name, "Maison");
  assert.match(root.querySelector("article.message.assistant").textContent, /Deux, bien sûr/);

  // The next message to the other moteur, its model chosen: it is given the whole conversation.
  assert.match(byId(doc, "relay-model").textContent, /^Maison · llama/, "the chip says who answers");
  assert.equal(byId(doc, "relay-model").dataset.tone, "local", "its dot: on this machine");
  // « Qui répond »: the moteurs by where they answer, the chosen one's models; nothing changes before « Utiliser ».
  byId(doc, "relay-model").click();
  const who = byId(doc, "relay-who");
  await until(() => who.querySelector(`[data-kind="engine"]`), "the moteurs offered");
  assert.match(who.querySelector(".who-engines").textContent, /^Sur cette machine/);
  [...who.querySelectorAll(`[data-kind="engine"]`)].find(item => /Atelier/.test(item.textContent)).click();
  assert.match(byId(doc, "relay-model").textContent, /^Maison/, "not before « Utiliser »");
  await until(() => [...who.querySelectorAll(`[data-kind="model"]`)].length === 2, "its models read");
  [...who.querySelectorAll(`[data-kind="model"]`)].find(item => /qwen/.test(item.textContent)).click();
  // A local model's power too: sent with the question.
  [...who.querySelectorAll(`[data-kind="level"]`)].find(item => item.textContent === "Haute").click();
  assert.equal(who.querySelector(`[data-kind="level"][aria-checked="true"]`).textContent, "Haute");
  await until(() => /Reçoit toute la conversation/.test(who.querySelector(".who-sends")?.textContent ?? ""), "what will leave, said");
  who.querySelector(`[data-kind="use"]`).click();
  assert.equal(who.hidden, true);
  assert.match(byId(doc, "relay-model").textContent, /^Atelier · qwen · Haute/);
  byId(doc, "relay-text").value = "Et 2 + 2 ?";
  press(page, byId(doc, "relay-text"));
  await until(() => /Réponse ajoutée/.test(byId(doc, "relay-status")?.textContent ?? ""), () => "added: " + byId(doc, "relay-status")?.textContent);
  assert.equal(sent[1].url, "http://127.0.0.1:1234/v1/chat/completions");
  assert.equal(sent[1].body.model, "qwen");
  assert.equal(sent[1].body.reasoning_effort, "high");
  assert.deepEqual(sent[1].body.messages.map(each => each.role + ": " + each.content),
    ["user: 1 + 1 ?", "assistant: Deux, **bien sûr**.", "user: Et 2 + 2 ?"]);
  archive = await other.eval(bundles["data/store"] + ";store").readArchive(key);
  assert.deepEqual(archive.messages.map(each => each.engine?.name ?? "Vous"), ["Vous", "Maison", "Vous", "Atelier"]);
  assert.deepEqual(archive.tags, ["x"], "kept on the second reply");
});

test("the first question's page makes a consultation of several voices: one moteur twice, each its model", async t => {
  const setup = setUp(t, { site: "claude", turns: [], reply: "", address: "?tag=x" });
  const other = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => other.close());
  const page = setup.open();
  page.navigator.locks = { request: (_, options, callback) => (callback ?? options)({}) };
  Object.assign(other, { indexedDB: page.indexedDB, IDBKeyRange, structuredClone });
  other.navigator.locks = { request: (_, options, callback) => callback({}) };
  const store = other.eval(bundles["data/engines"] + ";engines");
  const home = await store.saveEngine({ name: "Maison", kind: "openai", url: "http://localhost:11434/v1", model: "llama" });
  const sent = [];
  const stream = text => new Response("data: " + JSON.stringify({ model: "m", choices: [{ delta: { content: text } }] }) + "\n\ndata: [DONE]\n\n");
  Object.assign(page, { TextDecoder, fetch: speaksOllama(async (url, init) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "llama" }, { id: "qwen" }] });
    const body = JSON.parse(init.body);
    sent.push(body.model);
    return stream("Réponse de " + body.model);
  }) });
  const doc = page.document;
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  doc.getElementById("new-conversation").click();
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing .compose-voice"), "composer shown");
  const root = doc.getElementById("reader-content").shadowRoot;
  await pickEngine(root, home.id);
  await until(() => root.querySelector(".heading h1")?.textContent === "Que voulez-vous demander à Maison ?", "one moteur: a conversation");
  // The same moteur once more: its panel opens at once, alone, to set it otherwise.
  await pickEngine(root, home.id, true);
  await until(() => root.querySelectorAll(".compose-voice").length === 2, "two voices: a consultation");
  assert.equal(root.querySelector(".compose-eyebrow").textContent, "Nouvelle consultation");
  assert.match(page.location.search, new RegExp("^\\?new=" + encodeURIComponent(home.id + "," + home.id) + "&tag=x$"));
  const who = byId(doc, "relay-who");
  await until(() => !who.hidden && [...who.querySelectorAll(`[data-kind="model"]`)].length === 2, "its models read");
  assert.ok(who.classList.contains("single") && !who.querySelector(".who-engines"), "one moteur: no column to choose it from");
  [...who.querySelectorAll(`[data-kind="model"]`)].find(item => /qwen/.test(item.textContent)).click();
  who.querySelector(`[data-kind="use"]`).click();
  await until(() => root.querySelector(".heading h1")?.textContent === "Que voulez-vous demander à Maison · llama et Maison · qwen ?", "set");
  byId(doc, "relay-text").value = "Une question";
  press(page, byId(doc, "relay-text"));
  await until(() => doc.querySelectorAll("#consultation-view .compare-body").length === 2 && sent.length === 2, "sent to both");
  assert.deepEqual(sent.sort(), ["llama", "qwen"]);
  await until(() => [...doc.querySelectorAll("#consultation-view .compare-body")].every(body => /Réponse de/.test(body.textContent)), "both answered");
  // « + Nouvelle consultation »: the page of the first question again, with the same moteurs.
  const picker = doc.querySelector("#consultation-view select");
  picker.value = "";
  picker.onchange();
  await until(() => !doc.getElementById("consultation-view") && root.querySelectorAll("main.composing .compose-voice").length === 2, "the first question's page");
  assert.match(page.location.search, new RegExp("^\\?new=" + encodeURIComponent(home.id + "," + home.id)));
});

test("an archived conversation goes on with a local moteur in a suite held here: the original unchanged, given to the moteur", async t => {
  const key = "claude:relay-1";
  const setup = setUp(t, { site: "claude", turns: [["user", "Bonjour"], ["assistant", "Salut, que puis-je faire ?"]], reply: "D’accord avec Maison.", title: "Test" });
  const first = setup.openTab(sites.claude.url("relay-1"));
  assert.equal((await setup.toTab(first, { type: "ARCHIVIST_EXPORT", options: archiveOptions })).error, undefined);
  const page = setup.open();
  const other = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => other.close());
  Object.assign(other, { indexedDB: page.indexedDB, IDBKeyRange, structuredClone });
  other.navigator.locks = { request: (_, options, callback) => callback({}) };
  await other.eval(bundles["data/engines"] + ";engines").saveEngine({ name: "Maison", kind: "openai", url: "http://localhost:11434/v1", model: "llama" });
  const store = other.eval(bundles["data/store"] + ";store");
  const original = await store.readArchive(key);
  const sent = [];
  Object.assign(page, { TextDecoder, fetch: speaksOllama(async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "Une suite." } }] }) + "\n\ndata: [DONE]\n\n");
  }) });
  const doc = page.document;
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  page.history.pushState(null, "", "?key=" + encodeURIComponent(key));
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => !byId(doc, "relay").hidden && byId(doc, "relay-text").placeholder === "Répondre à Claude…", "relay offered");
  assert.equal(doc.getElementById("relay-suite"), null, "no button of its own: the moteurs are in the model menu");
  byId(doc, "relay-text").value = "Et ensuite ?";
  byId(doc, "relay-model").click();
  const panel = byId(doc, "relay-who");
  await until(() => [...panel.querySelectorAll('[data-kind="model"]')].some(item => /Opus/.test(item.textContent)), "the site's models read");
  assert.match(panel.querySelector(".who-engines").textContent, /Sur cette machine.*Maison/, "and the other moteurs, for a suite");
  const engineRows = () => [...panel.querySelectorAll('[data-kind="engine"]')];
  for (const name of ["Claude", "Gemini", "ChatGPT"]) assert.equal(engineRows().filter(item => item.querySelector(".who-option-name").textContent === name).length, 1);
  engineRows().find(item => /Gemini/.test(item.textContent)).click();
  panel.querySelector('[data-kind="use"]').click();
  assert.equal(byId(doc, "relay-text").value, "Et ensuite ?");
  assert.equal(byId(doc, "relay-text").placeholder, "Continuer avec Gemini…");
  byId(doc, "relay-model").click();
  assert.ok(engineRows().some(item => /ChatGPT/.test(item.textContent)), "another site is available before the first send too");
  [...panel.querySelectorAll('[data-kind="engine"]')].find(item => /Maison/.test(item.textContent)).click();
  await until(() => /Maison/.test(panel.querySelector('[data-kind="use"]').textContent), "local engine selected");
  panel.querySelector('[data-kind="use"]').click();
  assert.equal(byId(doc, "relay-text").placeholder, "Continuer avec Maison…");
  assert.equal(byId(doc, "relay-text").value, "Et ensuite ?", "the draft kept");
  press(page, byId(doc, "relay-text"));
  await until(() => /Suite gardée ici/.test(byId(doc, "relay-status")?.textContent ?? ""), () => "kept: " + byId(doc, "relay-status")?.textContent);
  await until(() => setup.windows.every(each => !each.open), "the window opened to read the models closed");
  assert.deepEqual(sent[0].messages.map(each => each.role + ": " + each.content),
    ["user: Bonjour", "assistant: Salut, que puis-je faire ?", "user: Et ensuite ?"]);
  const suiteKey = decodeURIComponent(new URLSearchParams(page.location.search).get("key"));
  assert.match(suiteKey, /^brinfolio:/);
  const kept = await store.readArchive(suiteKey);
  assert.equal(kept.conversation.title, "Suite : Test");
  assert.deepEqual(kept.conversation.continues, { key, messageId: original.messages[1].id });
  assert.equal(kept.messages.length, 2, "only its own exchanges");
  assert.deepEqual(await store.readArchive(key), original, "the original unchanged");
  const root = doc.getElementById("reader-content").shadowRoot;
  await until(() => root.querySelector(".heading .continues a"), "the original named");
  assert.equal(root.querySelector(".heading .continues").textContent, "Suite de « Test » (Claude)");

  // The next question of the suite: the original still given first.
  byId(doc, "relay-text").value = "Encore ?";
  press(page, byId(doc, "relay-text"));
  await until(() => sent.length === 2 && /Réponse ajoutée/.test(byId(doc, "relay-status")?.textContent ?? ""), "second reply kept");
  assert.equal(sent[1].messages.length, 5);

  // Back to Claude, in its own conversation: given first what it has not seen, then the question (docs/moteurs.md, step 8).
  const who = byId(doc, "relay-who");
  const windowsBefore = setup.windows.length;
  byId(doc, "relay-model").click();
  await until(() => [...who.querySelectorAll('[data-kind="engine"]')].some(item => /^Claude/.test(item.textContent)), "the sites offered");
  [...who.querySelectorAll('[data-kind="engine"]')].find(item => /^Claude/.test(item.textContent)).click();
  assert.equal(who.querySelector('.who-engines [data-kind="diagnose"]')?.textContent, "Diagnostiquer Claude…", "a site can be diagnosed from here too");
  // Its models and power as last read on the site (when the suite began), chosen without opening it.
  const pick = (kind, name) => [...who.querySelectorAll(`[data-kind="${kind}"]`)].find(item => item.textContent.startsWith(name)).click();
  await until(() => who.querySelector('[data-kind="level"]'), "the site's models and levels as last read");
  pick("model", "Sonnet 5.5");
  pick("level", "Max");
  await until(() => /Déjà vu jusqu’au message 2\./.test(who.querySelector(".who-sends")?.textContent ?? ""), () => "what will leave: " + who.querySelector(".who-sends")?.textContent);
  assert.match(who.querySelector(".who-sends").textContent, /Les 4 messages suivants partiront avant votre question/);
  who.querySelector('[data-kind="use"]').click();
  assert.equal(setup.windows.length, windowsBefore, "no window opened to choose");
  assert.match(byId(doc, "relay-model").textContent, /^Claude · Sonnet 5\.5 · Max/);
  await until(() => !byId(doc, "relay-note").hidden, "the line under the field");
  assert.equal(byId(doc, "relay-note").querySelector("span").textContent.trim(), "Claude n’a pas vu 4 messages : ils partiront avant votre question.");
  byId(doc, "relay-note").querySelector("button").click();
  assert.match(byId(doc, "relay-note").querySelector("pre").textContent, /^\[Brinfolio · contexte\]/, "« Voir »: exactly what leaves");
  byId(doc, "relay-text").value = "Ton avis, Claude ?";
  const opened = setup.windows.length;
  press(page, byId(doc, "relay-text"));
  await until(() => setup.windows.length > opened && setup.tabs.get(setup.windows[setup.windows.length - 1].tab)?.pasted.length, "pasted in Claude's window");
  // Read now: the window closes once the reply is kept.
  const pasted = setup.tabs.get(setup.windows[setup.windows.length - 1].tab).pasted;
  const claudePage = setup.tabs.get(setup.windows[setup.windows.length - 1].tab).window;
  assert.deepEqual([claudePage.model(), claudePage.power()], ["Sonnet 5.5", "Max"], "set on the site before the message went");
  await until(() => !byId(doc, "relay").classList.contains("busy") && /Réponse ajoutée à la conversation\./.test(byId(doc, "relay-status")?.textContent ?? ""), () => "added: " + byId(doc, "relay-status")?.textContent);
  const claudeWindow = setup.windows[setup.windows.length - 1];
  assert.equal(claudeWindow.url.split("#")[0], sites.claude.url("relay-1"), "its own conversation, the one the suite goes on from");
  assert.equal(pasted.length, 1);
  assert.match(pasted[0], /^\[Brinfolio · contexte\]\nDepuis votre dernière réponse/);
  assert.doesNotMatch(pasted[0], /Bonjour/, "not what it has seen");
  assert.match(pasted[0], /<message auteur="Vous">\nEt ensuite \?\n<\/message>\n<message auteur="Maison">\nUne suite\.\n<\/message>/);
  assert.match(pasted[0], /\[Brinfolio · fin du contexte\]\n\nTon avis, Claude \?$/);
  const withClaude = await store.readArchive(suiteKey);
  assert.deepEqual(withClaude.messages.map(each => each.engine?.name ?? "Vous"), ["Vous", "Maison", "Vous", "Maison", "Vous", "Claude"]);
  assert.equal(withClaude.messages[4].markdown, "Ton avis, Claude ?", "the question alone, kept here");
  assert.equal(withClaude.messages[5].markdown, "D’accord avec Maison.");
  assert.equal(withClaude.messages[5].model, "Sonnet 5.5");
  assert.deepEqual(withClaude.conversation.threads["relay:claude"], { key, url: sites.claude.url("relay-1"), seen: withClaude.messages[5].id });
  root.querySelector(".heading .continues a").click();
  await until(() => page.location.search.includes("claude%3Arelay-1") && byId(doc, "relay-text")?.placeholder === "Répondre à Claude…", "back to the original");
});

test("the first question's page switches site without losing what was typed or where it goes", async t => {
  const setup = setUp(t, { site: "claude", turns: [], reply: "Bien sûr.", address: "?new=claude&tag=" + encodeURIComponent("idées") });
  const page = setup.open();
  const doc = page.document;
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing .compose-voice"), "composer shown");
  const root = doc.getElementById("reader-content").shadowRoot;
  byId(doc, "relay-text").value = "Un brouillon";
  root.querySelector(".compose-place input").value = "projets";
  // The list never shows in between, not even for a moment.
  let flashed = false;
  new page.MutationObserver(() => { if (!doc.getElementById("list-view").hidden) flashed = true; })
    .observe(doc.getElementById("list-view"), { attributes: true, attributeFilter: ["hidden"] });
  await pickEngine(root, "relay:gemini");
  await until(() => root.querySelector(".heading h1")?.textContent === "Que voulez-vous demander à Gemini ?", "switched");
  assert.equal(flashed, false, "the archive list flashed by while switching");
  assert.equal(page.location.search, "?new=gemini&tag=projets");
  assert.equal(root.querySelector(".compose-voice").textContent, "Gemini");
  assert.equal(byId(doc, "relay-text").value, "Un brouillon", "the draft stays");
  assert.equal(byId(doc, "relay-text").placeholder, "Écrire à Gemini…");
  assert.equal(root.querySelector(".compose-place input").value, "projets");
  assert.match(root.querySelector(".heading p").textContent, /gemini\.google\.com/);

  // « + Nouvelle conversation » comes back to the site used last.
  doc.getElementById("back").click();
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  doc.getElementById("new-conversation").click();
  await until(() => root.querySelector(".heading h1")?.textContent === "Que voulez-vous demander à Gemini ?", "last site");
});

test("« Répondre » says why a message could not go, keeps it, and offers to show the conversation", async t => {
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, AbortSignal, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const archive = {
    schemaVersion: "1.0.0", provider: "claude", key: "claude:relay-2", createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
    conversation: { title: "Sans composer", url: "https://claude.ai/chat/relay-2", exportedAt: "2026-12-18T10:00:00.000Z" },
    messages: [{ id: "u1", index: 0, role: "user", text: "Bonjour", markdown: "Bonjour", html: "<p>Bonjour</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] },
      { id: "a1", index: 1, role: "assistant", text: "Salut", markdown: "Salut", html: "<p>Salut</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }],
    sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "complete", provider: "claude", messageCount: 2, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
  };
  const saved = await new Promise(resolve => { for (const fn of listeners) if (fn({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] }, { id: "archivist", origin: "https://claude.ai" }, resolve) === true) return; });
  assert.equal(saved.error, undefined);

  // The site's page without a composer: signed out, or changed.
  let tab;
  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html?key=claude%3Arelay-2", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => { page.close(); tab?.window.close(); });
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  const shown = [];
  page.chrome = {
    runtime: { id: "archivist" },
    windows: {
      create: async ({ url }) => {
        const window = new JSDOM(`<main><div data-testid="user-message"><p data-testid="message-content">Bonjour</p></div><div data-testid="assistant-message"><p data-testid="message-content">Salut</p></div></main>`, { url, runScripts: "outside-only" }).window;
        Object.assign(window, { Blob, TextEncoder, AbortSignal });
        tab = { window };
        window.chrome = { runtime: { onMessage: { addListener(fn) { tab.listener = fn; } }, onConnect: { addListener() {} }, sendMessage: async () => ({ archived: true, unarchived: 0 }) } };
        window.eval(bundles["capture/content-script"]);
        return { id: 7, tabs: [{ id: 1 }] };
      },
      update: async (id, change) => { shown.push([id, change]); },
      remove: async () => {}
    },
    tabs: {
      get: async id => ({ id }),
      sendMessage: (id, message) => new Promise(resolve => tab.listener(message, {}, resolve))
    }
  };
  const schedule = page.setTimeout.bind(page);
  page.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 20);
  page.eval(bundles["views/library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 10000;
    while (!check()) {
      assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  await until(() => !byId(doc, "relay").hidden, "relay offered");
  byId(doc, "relay-text").value = "Encore une question";
  byId(doc, "relay-send").click();
  await until(() => /^Échec/.test(byId(doc, "relay-status").textContent), () => "failed: " + byId(doc, "relay-status").textContent);
  assert.match(byId(doc, "relay-status").textContent, /Zone de saisie introuvable/);
  assert.equal(byId(doc, "relay-text").value, "Encore une question", "kept to send again");
  assert.equal(doc.getElementById("reader-content").shadowRoot.querySelectorAll(".message.live").length, 0, "nothing sent: the turn is taken back");
  assert.equal(byId(doc, "relay-show").hidden, false);
  byId(doc, "relay-show").click();
  await until(() => shown.length === 1, "window shown");
  assert.equal(JSON.stringify(shown[0]), JSON.stringify([7, { focused: true, state: "normal" }]));
});

test("a page the extension opens behind acts as seen, and the person's own tabs are left alone", async () => {
  const open = (url, hidden) => {
    const window = new JSDOM("<!doctype html><title>Site</title>", { url, runScripts: "outside-only" }).window;
    // A window wholly covered: hidden, and never drawn.
    Object.defineProperty(window.Document.prototype, "visibilityState", { configurable: true, get: () => hidden ? "hidden" : "visible" });
    Object.defineProperty(window.Document.prototype, "hidden", { configurable: true, get: () => hidden });
    window.requestAnimationFrame = () => 1;
    window.cancelAnimationFrame = () => {};
    // No idle time in a page not drawn for ten seconds.
    window.requestIdleCallback = () => 1;
    window.cancelIdleCallback = () => {};
    // The browser's observer, silent as in a page it does not draw.
    window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.eval(bundles["capture/page-visible"]);
    return window;
  };
  const behind = open("https://chatgpt.com/c/abc#archivist-relay", true);
  assert.equal(behind.location.href, "https://chatgpt.com/c/abc", "the mark is taken off at once");
  assert.equal(behind.sessionStorage.getItem("archivist-relay"), "1", "and kept for the tab");
  assert.equal(behind.document.visibilityState, "visible");
  assert.equal(behind.document.hidden, false);
  assert.equal(behind.document.hasFocus(), true);
  let heard = false;
  behind.document.addEventListener("visibilitychange", () => { heard = true; });
  behind.document.dispatchEvent(new behind.Event("visibilitychange"));
  assert.equal(heard, false, "the site never hears it was hidden");
  const frame = await new Promise(resolve => { behind.requestAnimationFrame(resolve); setTimeout(() => resolve("never"), 1000); });
  assert.equal(typeof frame, "number", "animation frames still come, on a timer");
  let cancelled = true;
  behind.cancelAnimationFrame(behind.requestAnimationFrame(() => { cancelled = false; }));
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(cancelled, true);
  // A part built once the page is idle (Angular's deferred parts): it comes all the same.
  const idle = await new Promise(resolve => { behind.requestIdleCallback(resolve); setTimeout(() => resolve("never"), 1000); });
  assert.equal(typeof idle.timeRemaining(), "number", "idle work still comes, on a timer");
  let idleCancelled = true;
  behind.cancelIdleCallback(behind.requestIdleCallback(() => { idleCancelled = false; }));
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(idleCancelled, true);
  // The diagnosis hears from it.
  let said;
  behind.document.addEventListener("archivist-diagnose-reply", event => { said = event.detail; });
  behind.document.dispatchEvent(new behind.CustomEvent("archivist-diagnose"));
  assert.match(said ?? "", /^actif, page non dessinée.*1 moment\(s\) d’inactivité simulés, 0 battement\(s\) reçus$/);
  // The archives page's beats: the frames asked for and the timers due run at once, not a second later.
  const ran = [];
  behind.requestAnimationFrame(time => ran.push(typeof time));
  behind.document.dispatchEvent(new behind.CustomEvent("archivist-beat"));
  behind.document.dispatchEvent(new behind.CustomEvent("archivist-beat"));
  assert.deepEqual(ran, ["number"], "the frame asked for runs on the beat, once");
  // A part built once it shows (Gemini's model picker): its observer is told all the same.
  const told = [];
  const watcher = new behind.IntersectionObserver(entries => told.push(...entries.map(entry => entry.isIntersecting)));
  const spot = behind.document.body.appendChild(behind.document.createElement("div"));
  watcher.observe(spot);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(told, [true], "on screen, said once");
  watcher.disconnect();
  behind.close();

  const own = open("https://chatgpt.com/c/abc", true);
  assert.equal(own.document.visibilityState, "hidden", "the person's own tab is left as it is");
  assert.equal(own.IntersectionObserver.name, "", "its observer the browser's own");
  assert.equal(own.sessionStorage.getItem("archivist-relay"), null);
  own.close();
});

test("in the hidden window it opened, the site's timers are no chain the browser would wake once a minute", async () => {
  const window = new JSDOM("<!doctype html><title>Site</title>", { url: "https://gemini.google.com/app#archivist-relay", runScripts: "outside-only" }).window;
  Object.defineProperty(window.Document.prototype, "visibilityState", { configurable: true, get: () => "hidden" });
  Object.defineProperty(window.Document.prototype, "hidden", { configurable: true, get: () => true });
  window.requestAnimationFrame = () => 1;
  window.cancelAnimationFrame = () => {};
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.MessageChannel = class extends MessageChannel {
    constructor() {
      super();
      const port = this.port1;
      Object.defineProperty(port, "onmessage", { set(listener) { port.on("message", listener); port.unref(); } });
      this.port2.unref();
    }
  };
  // The browser's timers, noting whether each was set from inside another: a chain.
  let inTimer = false;
  const chained = [];
  window.setTimeout = (fn, ms) => {
    chained.push(inTimer);
    return setTimeout(() => { inTimer = true; try { fn(); } finally { inTimer = false; } }, ms);
  };
  window.clearTimeout = id => clearTimeout(id);
  window.eval(bundles["capture/page-visible"]);

  const done = await new Promise(resolve => window.setTimeout(() => window.setTimeout(() => resolve("second"), 5), 5));
  assert.equal(done, "second");
  let ticks = 0;
  await new Promise(resolve => {
    const id = window.setInterval(() => { if (++ticks === 3) { window.clearInterval(id); resolve(); } }, 5);
  });
  assert.ok(chained.length >= 5 && chained.every(each => !each), "each set from a posted message, never from the timer before it");
  let ran = false;
  window.clearTimeout(window.setTimeout(() => { ran = true; }, 5));
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(ran, false, "cancelled, even before the browser's timer is set");
  // A beat from the archives page runs the timers due at once, each once, and not those to come.
  const beaten = [];
  window.setTimeout(() => beaten.push("due"), 0);
  window.setTimeout(() => beaten.push("later"), 60_000);
  window.document.dispatchEvent(new window.CustomEvent("archivist-beat"));
  assert.deepEqual(beaten, ["due"]);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(beaten, ["due"], "not again when its own timer would have come");
  window.close();
});

test("the extension's waits keep their pace in the hidden window it opened, as ordinary timers elsewhere", async () => {
  const open = (url, hidden) => {
    const window = new JSDOM("<!doctype html><title>Site</title>", { url, runScripts: "outside-only" }).window;
    Object.defineProperty(window.Document.prototype, "visibilityState", { configurable: true, get: () => hidden ? "hidden" : "visible" });
    const timers = [];
    // The browser's timers, held back as in a hidden page.
    window.setTimeout = (fn, ms) => { timers.push(ms); return timers.length; };
    window.clearTimeout = () => {};
    // As in the browser: the page script's world apart, its mark kept for the tab; posted messages as the browser's.
    if (url.endsWith("#archivist-relay")) window.sessionStorage.setItem("archivist-relay", "1");
    window.MessageChannel = class extends MessageChannel {
      constructor() {
        super();
        // Node's ports would keep the test run alive, a page's do not: let go of them once listened to.
        const port = this.port1;
        Object.defineProperty(port, "onmessage", { set(listener) { port.on("message", listener); port.unref(); } });
        this.port2.unref();
      }
    };
    window.eval(bundles["shared/clock"]);
    return { window, timers };
  };
  const behind = open("https://chatgpt.com/#archivist-relay", true);
  const started = Date.now();
  const slept = await Promise.race([behind.window.clock.sleep(80).then(() => "woke"), new Promise(resolve => setTimeout(() => resolve("held"), 1000))]);
  assert.equal(slept, "woke", "on posted messages, not on the held-back timers");
  assert.ok(Date.now() - started >= 75, "and not before its time");
  assert.deepEqual(behind.timers, []);
  let ran = false;
  behind.window.clock.later(30, () => { ran = true; })();
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(ran, false, "cancelled");
  behind.window.close();

  for (const [url, hidden] of [["https://chatgpt.com/", true], ["https://chatgpt.com/#archivist-relay", false]]) {
    const page = open(url, hidden);
    void page.window.clock.sleep(80);
    assert.deepEqual(page.timers, [80], "an ordinary timer: " + url + (hidden ? ", hidden" : ", seen"));
    page.window.close();
  }
});

test("a held conversation too long for its local moteur: the cut asked with its reason, the memory sent, then kept up to date by passes", async t => {
  const setup = setUp(t, { site: "claude", turns: [], reply: "" });
  const other = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => other.close());
  const page = setup.open();
  const dialogs = page.HTMLDialogElement.prototype;
  dialogs.showModal = function () { this.setAttribute("open", ""); this.open = true; };
  dialogs.close = function () { if (!this.open) return; this.open = false; this.removeAttribute("open"); this.dispatchEvent(new page.Event("close")); };
  const asked = [];
  answerQuestions(page, question => { asked.push(question); return true; });
  Object.assign(other, { indexedDB: page.indexedDB, IDBKeyRange, structuredClone });
  other.navigator.locks = { request: (_, options, callback) => callback({}) };
  // A small local model: about 450 tokens before its answer.
  const home = await other.eval(bundles["data/engines"] + ";engines").saveEngine({ name: "Maison", kind: "openai", url: "http://localhost:11434/v1", model: "llama", contextTokens: 600 });
  const store = other.eval(bundles["data/store"] + ";store");
  const at = "2026-12-22T10:00:00.000Z";
  const messages = Array.from({ length: 20 }, (_, index) => {
    const text = index === 0 ? "Nous choisissons Postgres pour la base. " + "a".repeat(300) : (index % 2 ? "Réponse " : "Question ") + (index + 1) + " " + "b".repeat(300);
    return { id: "m" + (index + 1), index, role: index % 2 ? "assistant" : "user", text, markdown: text, html: "<p>" + text + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [],
      ...(index % 2 ? { engine: { id: home.id, name: "Maison", kind: "openai" } } : {}) };
  });
  const key = "brinfolio:memoire";
  await store.saveArchive({
    schemaVersion: "2.0.0", provider: "brinfolio", key, createdAt: at, updatedAt: at, revisions: [],
    conversation: { id: "memoire", title: "Base", url: "", createdAt: at, updatedAt: at, exportedAt: at },
    messages, sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "complete", provider: "brinfolio", messageCount: 20, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
    memory: { items: [{ id: "i1", kind: "contrainte", text: "Rester sous 10 € par mois", state: "active", sources: [], by: "person", createdAt: at, updatedAt: at }], proposals: [], updatedAt: at }
  });
  const sent = [];
  const stream = text => new Response("data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\ndata: [DONE]\n\n");
  Object.assign(page, { TextDecoder, fetch: speaksOllama(async (url, init) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "llama" }] });
    const body = JSON.parse(init.body);
    sent.push(body);
    if (/^Tu vérifies/.test(body.messages.at(-1).content)) return stream(faithful(body.messages.at(-1).content));
    if (/Tu tiens la mémoire/.test(body.messages.at(-1).content)) return stream(
      "<ou-on-en-est><ligne messages=\"1\">La base est choisie : Postgres.</ligne></ou-on-en-est>" +
      "<operation op=\"ajouter\" nature=\"decision\" porte=\"decide\"><texte>Base : Postgres</texte><citation message=\"1\">Nous choisissons Postgres pour la base.</citation></operation>" +
      "<operation op=\"invalider\" element=\"E1\"><raison>Le budget ne compte plus.</raison><citation message=\"1\">Nous choisissons Postgres</citation></operation>" +
      "<operation op=\"ajouter\" nature=\"question\"><texte>Inventée</texte><citation message=\"2\">Rien de tel</citation></operation>");
    return stream("D’accord.");
  }) });
  const doc = page.document;
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  page.history.pushState(null, "", "?key=" + encodeURIComponent(key));
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => !byId(doc, "relay").hidden && /Maison/.test(byId(doc, "relay-model").textContent), () => "Maison answers: " + byId(doc, "relay-model")?.textContent);

  byId(doc, "relay-text").value = "Quelle base avions-nous choisie avec Postgres ?";
  press(page, byId(doc, "relay-text"));
  await until(() => /Réponse ajoutée/.test(byId(doc, "relay-status")?.textContent ?? ""), () => "added: " + byId(doc, "relay-status")?.textContent);
  assert.equal(asked.length, 1, "the cut asked once");
  assert.match(asked[0], /dépasse ce que « Maison » peut lire/);
  assert.match(asked[0], /Recommandé : envoyer les \d+ derniers messages tels quels, avec la mémoire/);
  const answer = sent[0].messages;
  assert.equal(answer[0].role, "system");
  assert.match(answer[0].content, /^\[Brinfolio · mémoire de cette conversation\][\s\S]*Contrainte : Rester sous 10 € par mois/);
  assert.ok(answer.some(each => each.role === "system" && /^\[Brinfolio · passages rappelés\][\s\S]*\(message 1\) Nous choisissons Postgres/.test(each.content)),
    "the old passage recalled for this question, in its own block");
  assert.ok(answer.length < 22, "not the whole conversation");
  assert.equal(answer.at(-1).content, "Quelle base avions-nous choisie avec Postgres ?");
  assert.equal(answer.at(-2).content, messages.at(-1).text);

  // The memory's moteur read the conversation in the background, by passes, each checked: what stands
  // on its passages is applied without asking; what has no passage found word for word is not.
  let archive;
  await until(async () => { archive = await store.readArchive(key); return archive.memory?.distilledUpTo === archive.messages.at(-1).id; }, "the memory covers the conversation");
  assert.deepEqual(archive.memory.items.map(item => [item.kind, item.text, item.by, item.state]),
    [["contrainte", "Rester sous 10 € par mois", "person", "active"], ["decision", "Base : Postgres", "engine", "active"]]);
  assert.ok(sent.some(body => /^Tu vérifies/.test(body.messages.at(-1).content)), "checked before applied");
  doc.querySelector(".reader-memory-open").click();
  const panel = doc.getElementById("reader-memory");
  // The person's note is pinned: the pass that would set it aside waits for them, alone in « À examiner ».
  await until(() => panel.querySelector(".memory-proposal"), () => "contradiction waiting: " + panel.textContent);
  assert.equal(panel.querySelectorAll(".memory-proposal").length, 1);
  const card = panel.querySelector(".memory-proposal");
  assert.equal(card.querySelector(".memory-change").textContent, "Le message 1 semble contredire votre note « Rester sous 10 € par mois » : elle serait dépassée.");
  assert.match(card.querySelector(".memory-quote").textContent, /Nous choisissons Postgres/);
  assert.equal(card.querySelector(".memory-accept").textContent, "Mettre de côté");
  const rows = () => [...panel.querySelectorAll(".memory-items .memory-item")];
  assert.deepEqual(rows().map(row => row.querySelector(".memory-by")?.textContent), ["épinglé", "lu par la machine"]);
  assert.equal(rows()[1].querySelector(".memory-holder").textContent, "décidé");
  assert.match(panel.querySelector(".memory-now").textContent, /Où on en estLa base est choisie : Postgres\. message 1/);
  card.querySelector(".memory-refuse").click();
  await until(() => !panel.querySelector(".memory-proposal"), "the note kept");
  archive = await store.readArchive(key);
  assert.equal(archive.memory.items[0].state, "active");
  assert.equal(archive.memory.proposals[0].state, "refused");
  // The first pass, undone: what it added goes; the note stays as the person wrote it.
  const first = [...panel.querySelectorAll(".memory-pass")].at(-1);
  assert.match(first.querySelector(".memory-text").textContent, /^1 ajouté, « Où on en est » réécrit ; écartés : 1 sans passage retrouvé mot pour mot/);
  first.querySelector(".memory-pass-undo").click();
  await until(async () => (await store.readArchive(key)).memory.items.filter(item => !item.deleted).length === 1, "undone");
  archive = await store.readArchive(key);
  assert.equal(archive.memory.items[0].text, "Rester sous 10 € par mois");
});

/** A check of a pass answered: every statement faithful. */
function faithful(request) {
  return [...request.matchAll(/^V(\d+) : /gm)].map(match => "V" + match[1] + " : FIDELE").join("\n");
}

/** A conversation held here, two messages, and a local moteur « Maison » whose requests are noted. */
async function analystSetUp(t, replies = ["Analyse : solide."], memoryReply = () => "") {
  const setup = setUp(t, { site: "claude", turns: [], reply: "" });
  const other = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => other.close());
  const page = setup.open();
  Object.assign(other, { indexedDB: page.indexedDB, IDBKeyRange, structuredClone });
  other.navigator.locks = { request: (_, options, callback) => callback({}) };
  const engines = other.eval(bundles["data/engines"] + ";engines");
  const home = await engines.saveEngine({ name: "Maison", kind: "openai", url: "http://localhost:11434/v1", model: "llama" });
  const workshop = await engines.saveEngine({ name: "Atelier", kind: "openai", url: "http://localhost:1234/v1", model: "mistral" });
  const store = other.eval(bundles["data/store"] + ";store");
  const at = "2026-12-22T10:00:00.000Z";
  const message = (id, index, role, text) => ({ id, index, role, text, markdown: text, html: "<p>" + text + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [],
    ...(role === "assistant" ? { engine: { id: home.id, name: "Maison", kind: "openai" } } : {}) });
  const key = "brinfolio:analyse";
  const archive = {
    schemaVersion: "2.0.0", provider: "brinfolio", key, createdAt: at, updatedAt: at, revisions: [],
    conversation: { id: "analyse", title: "Hébergement", url: "", createdAt: at, updatedAt: at, exportedAt: at },
    messages: [message("u1", 0, "user", "Quelle offre ?"), message("a1", 1, "assistant", "L’offre Pro limite à 1 To par mois.")],
    sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "complete", provider: "brinfolio", messageCount: 2, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
  };
  await store.saveArchive(archive);
  const sent = [];
  const stream = text => new Response("data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\ndata: [DONE]\n\n");
  let next = 0;
  Object.assign(page, { TextDecoder, fetch: speaksOllama(async (url, init) => {
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "llama" }, { id: "mistral" }] });
    const body = JSON.parse(init.body);
    Object.defineProperty(body, "to", { value: url.includes(":1234") ? "Atelier" : "Maison" });
    sent.push(body);
    const last = body.messages.at(-1).content;
    if (/^Tu vérifies/.test(last)) return stream(faithful(last));
    if (/Tu tiens la mémoire/.test(last)) {
      const said = memoryReply(last);
      return said instanceof Response ? said : stream(said);
    }
    return stream(replies[Math.min(next++, replies.length - 1)]);
  }) });
  page.localStorage.setItem("archivist.analyst.choice", JSON.stringify({ engineId: home.id }));
  const doc = page.document;
  await until(() => !doc.getElementById("list-view").hidden, "list shown");
  page.history.pushState(null, "", "?key=" + encodeURIComponent(key));
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => doc.querySelector(".reader-analyst-open:not([hidden])"), "« ✧ Analyste » offered");
  const panel = doc.getElementById("reader-analyst");
  const open = async () => {
    doc.querySelector(".reader-analyst-open").click();
    await until(() => !panel.hidden && /Maison/.test(panel.querySelector(".analyst-who")?.textContent ?? ""), () => "panel open, Maison chosen: " + panel.querySelector(".analyst-who")?.textContent);
  };
  const ask = async (question, join = []) => {
    for (const id of join) {
      panel.querySelector(".analyst-attach").click();
      panel.querySelector(`.analyst-attach-menu [data-context="${id}"]`).click();
    }
    const field = panel.querySelector(".analyst-field textarea");
    field.value = question;
    field.dispatchEvent(new page.Event("input"));
    const count = panel.querySelectorAll(".compare-body").length;
    panel.querySelector("form").requestSubmit();
    await until(() => panel.querySelectorAll(".compare-body").length > count && !panel.querySelector("[data-stop]:not([hidden])"), "answered");
  };
  return { page, doc, panel, store, archive, home, workshop, sent, open, ask };
}

test("the Analyste of a conversation keeps each turn's blocks apart, and what the conversation was", async t => {
  const { doc, panel, sent, open, ask } = await analystSetUp(t);
  await open();
  await ask("Qu’en penses-tu ?", ["conversation"]);
  // What left: the block, then the question, as one message.
  const question = sent.at(-1).messages.at(-1).content;
  assert.match(question, /<conversation>[\s\S]*L’offre Pro limite[\s\S]*<\/conversation>\n*\n\nQu’en penses-tu \?$/);
  // Shown: the person's words in their bubble, the block as a chip that opens on its text.
  const asked = panel.querySelector(".analyst-asked");
  assert.equal(asked.querySelector("p").textContent, "Qu’en penses-tu ?");
  assert.equal(asked.querySelector(".analyst-asked-block summary span").textContent, "Toute la conversation");
  assert.match(asked.querySelector(".analyst-asked-block pre").textContent, /^---\ntitre: "Hébergement"/);
  // Read again from what was kept.
  panel.querySelector("[data-dismiss]").click();
  await until(() => panel.hidden, "closed");
  await open();
  const again = panel.querySelector(".analyst-asked");
  assert.equal(again.querySelector("p").textContent, "Qu’en penses-tu ?");
  assert.equal(again.querySelector(".analyst-asked-block summary span").textContent, "Toute la conversation");
  assert.equal(doc.querySelectorAll("#reader-analyst .analyst-asked").length, 1);
});

test("the Analyste is dated: each turn says what it was about, and the conversation that went on since", async t => {
  const { page, doc, panel, store, archive, open, ask } = await analystSetUp(t);
  await open();
  await ask("Qu’en penses-tu ?", ["conversation"]);
  assert.equal(panel.querySelector(".analyst-scope").textContent, "Sur les messages 1 à 2");
  assert.equal(panel.querySelector(".analyst-moved").hidden, true, "nothing new yet");
  // Two more messages in the conversation; the reader shows it again.
  const more = (id, index, role, text) => ({ ...archive.messages[index % 2], id, index, role, text, markdown: text, html: "<p>" + text + "</p>" });
  await store.saveArchive({ ...archive, updatedAt: "2026-12-22T11:00:00.000Z",
    messages: [...archive.messages, more("u2", 2, "user", "Et les sauvegardes ?"), more("a2", 3, "assistant", "Quotidiennes, incluses.")] });
  panel.querySelector("[data-dismiss]").click();
  await until(() => panel.hidden, "closed");
  const before = doc.querySelector(".reader-analyst-open");
  page.history.pushState(null, "", "?");
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => !doc.getElementById("list-view").hidden, "list again");
  page.history.pushState(null, "", "?key=" + encodeURIComponent(archive.key));
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => doc.getElementById("reader-content").shadowRoot?.getElementById("a2"), "the new messages shown");
  await until(() => doc.querySelector(".reader-analyst-open") !== before, "the reader's bar drawn again");
  await open();
  const moved = panel.querySelector(".analyst-moved");
  assert.equal(moved.hidden, false);
  assert.match(moved.textContent, /La conversation a 2 messages de plus depuis cette analyse \(messages 3 à 4\)\./);
  moved.querySelector(".analyst-moved-join").click();
  const blocks = [...panel.querySelectorAll(".analyst-block-name")].map(name => name.textContent);
  assert.deepEqual(blocks, ["Messages 3 et 4"]);
  await ask("Et maintenant ?");
  assert.equal([...panel.querySelectorAll(".analyst-scope")].at(-1).textContent, "Sur les messages 1 à 4");
  assert.equal(panel.querySelector(".analyst-moved").hidden, true, "up to date again");
});

test("the Analyste keeps its own memory: read from its exchanges by passes, dated, apart from the conversation's", async t => {
  const proposal = '<operation op="ajouter" nature="fait"><texte>Le plafond de 1 To est le vrai risque.</texte>' +
    '<citation message="4">Le plafond de 1 To est le vrai risque.</citation></operation>' +
    '<operation op="relier" fil="F1"><raison>Même sujet.</raison><citation message="4">Le plafond</citation></operation>';
  const asked = [];
  const { page, doc, panel, store, archive, sent, open, ask } = await analystSetUp(t,
    ["Analyse : solide.", "Le plafond de 1 To est le vrai risque.", "Oui, à vérifier."],
    request => { asked.push(request); return /dialogue d’analyse/.test(request) ? proposal : ""; });
  await open();
  await ask("Qu’en penses-tu ?");
  await ask("Et le plafond ?");
  const tab = () => panel.querySelector('.analyst-views [data-view="memory"]');
  assert.equal(asked.length, 0, "two exchanges: nothing read yet");
  await ask("À vérifier ?");
  // Three exchanges: the Analyste's memory reads them, in the background, and keeps what stands.
  await until(() => asked.some(each => /dialogue d’analyse/.test(each)), "the dialogue read");
  const request = asked.find(each => /dialogue d’analyse/.test(each));
  assert.match(request, /La conversation en compte 2 aujourd’hui/);
  assert.match(request, /\[Sur les messages 1 à 2 de la conversation\]\nEt le plafond \?/);
  assert.equal(doc.querySelector(".reader-memory-open .reader-memory-count"), null, "nothing waits in the conversation's memory");
  // In the Analyste's window: its memory in place of the dialogue.
  tab().click();
  const memory = panel.querySelector(".analyst-memory-view");
  await until(() => !memory.hidden && memory.querySelector(".memory-analyst .memory-items .memory-item"), "its memory, in its window");
  assert.equal(panel.querySelector("form").hidden, true);
  assert.equal(doc.getElementById("reader-memory").hidden, true, "the conversation's memory stays apart");
  const items = memory.querySelectorAll(".memory-analyst .memory-items .memory-item");
  assert.equal(items.length, 1, "no fil from the Analyste's memory");
  assert.equal(memory.querySelector(".memory-analyst .memory-proposal"), null, "nothing waits");
  assert.equal(tab().querySelector(".panel-tab-count"), null);
  const item = items[0];
  assert.equal(item.querySelector(".memory-text").textContent, "Le plafond de 1 To est le vrai risque.");
  assert.equal(item.querySelector(".memory-sources").textContent, "échange 2");
  assert.equal(item.querySelector(".memory-anchor").textContent, "sur les messages 1 à 2");
  assert.equal(item.querySelector(".memory-anchor-old"), null);
  // The conversation's memory is not the Analyste's: nothing written in it.
  assert.equal((await store.readArchive(archive.key)).memory, undefined);
  panel.querySelector('.analyst-views [data-view="dialogue"]').click();
  await until(() => !panel.querySelector("form").hidden && /Maison/.test(panel.querySelector(".analyst-who")?.textContent ?? ""), "the dialogue again, Maison chosen");
  // Back in the Analyste: its memory can be joined, dated.
  panel.querySelector(".analyst-attach").click();
  panel.querySelector('.analyst-attach-menu [data-context="analyst-memory"]').click();
  const block = [...panel.querySelectorAll(".analyst-block")].at(-1);
  assert.match(block.querySelector(".analyst-block-name").textContent, /Mémoire de l’Analyste/);
  const before = sent.length;
  await ask("Et maintenant ?");
  assert.match(sent.slice(before).map(body => body.messages.at(-1).content).join("\n"), /Mémoire de l’Analyste\n- Fait établi \(sur les messages 1 à 2\) : Le plafond de 1 To est le vrai risque\./);
  void page;
});

test("the Analyste changes moteur in a dialogue begun: what the new one did not see, shown and confirmed, then sent", async t => {
  const { doc, panel, sent, open, ask } = await analystSetUp(t, ["Maison : solide.", "Maison : encore.", "Atelier : un doute.", "Maison : vu."]);
  // The questions only: the memory's review, in the background, is not the dialogue.
  const asked = () => sent.filter(body => !/Tu tiens la mémoire|^Tu vérifies/.test(body.messages.at(-1).content));
  await open();
  await ask("Qu’en penses-tu ?", ["conversation"]);
  const choose = async name => {
    panel.querySelector(".analyst-who").click();
    panel.querySelector(".analyst-change-engine").click();
    [...panel.querySelectorAll(".analyst-engine-search .engine-row")].find(row => row.querySelector(".engine-row-name").textContent.startsWith(name)).click();
    await until(() => new RegExp(name).test(panel.querySelector(".analyst-who").textContent), name + " chosen");
  };
  const write = text => {
    const field = panel.querySelector(".analyst-field textarea");
    field.value = text;
    field.dispatchEvent(new field.ownerDocument.defaultView.Event("input"));
  };
  // « Changer de moteur… » stays in a dialogue begun; « Envoyer » first shows what the new one receives.
  await choose("Atelier");
  write("Et toi ?");
  const before = sent.length;
  panel.querySelector("form").requestSubmit();
  const box = panel.querySelector(".analyst-catchup");
  assert.equal(box.hidden, false);
  assert.equal(sent.length, before, "nothing sent before « Continuer »");
  assert.match(box.querySelector(".analyst-catchup-title").textContent, /Passer à « Atelier »/);
  const names = () => [...box.querySelectorAll(".analyst-catchup-name")].map(name => name.textContent);
  assert.deepEqual(names(), ["L’échange 1 du dialogue"], "no memory yet: only the exchange");
  assert.match(box.querySelector(".analyst-catchup-note").textContent, /telle qu’elle est aujourd’hui \(2 messages\)/);
  assert.ok([...box.querySelectorAll("input")].every(input => input.checked && input.disabled), "all of it, until « Modifier »");
  box.querySelector(".analyst-catchup-modify").click();
  assert.ok(box.classList.contains("editing"));
  assert.ok([...box.querySelectorAll("input")].every(input => !input.disabled));
  // « Rester »: back to the moteur that answered, the draft kept.
  box.querySelector(".analyst-catchup-stay").click();
  assert.equal(box.hidden, true);
  assert.match(panel.querySelector(".analyst-who").textContent, /Maison/);
  assert.equal(panel.querySelector(".analyst-field textarea").value, "Et toi ?");
  await ask("Et toi ?");
  assert.equal(asked().at(-1).to, "Maison");
  // Atelier, confirmed: its own conversation, the exchanges first, each block's text once.
  await choose("Atelier");
  write("Ton avis ?");
  panel.querySelector("form").requestSubmit();
  assert.deepEqual(names(), ["Les échanges 1 à 2 du dialogue"]);
  const count = panel.querySelectorAll(".compare-body").length;
  box.querySelector(".analyst-catchup-go").click();
  await until(() => panel.querySelectorAll(".compare-body").length > count && !panel.querySelector("[data-stop]:not([hidden])"), "Atelier answered");
  const atelier = asked().at(-1);
  assert.equal(atelier.to, "Atelier");
  assert.equal(atelier.messages.filter(message => message.role === "assistant").length, 0, "nothing of Maison's conversation as its own");
  const said = atelier.messages.at(-1).content;
  assert.match(said, /Échanges précédents de ce dialogue d’analyse/);
  assert.match(said, /Échange 1 \(sur les messages 1 à 2\)\nQuestion :\n\[Joint : Toute la conversation\]\n/);
  assert.match(said, /Réponse de Maison :\nMaison : solide\./);
  assert.match(said, /Ton avis \?$/);
  assert.equal(said.match(/L’offre Pro limite à 1 To par mois/g).length, 1, "the conversation joined once");
  assert.deepEqual([...panel.querySelectorAll(".analyst-switched")].map(line => line.textContent), ["Suite avec Atelier"]);
  // The joined parts read back folded, as any block.
  assert.equal([...panel.querySelectorAll(".analyst-asked")].at(-1).querySelector(".analyst-asked-block summary span").textContent, "Les échanges 1 à 2 du dialogue");
  // Back to Maison: its conversation goes on, and only what it did not see is offered.
  await choose("Maison");
  write("Alors ?");
  panel.querySelector("form").requestSubmit();
  assert.deepEqual(names(), ["L’échange 3 du dialogue"]);
  box.querySelector(".analyst-catchup-go").click();
  await until(() => asked().at(-1).to === "Maison" && !panel.querySelector("[data-stop]:not([hidden])"), "Maison again");
  const home = asked().at(-1);
  assert.equal(home.messages.filter(message => message.role === "assistant").length, 2, "its own two answers, as its conversation");
  assert.match(home.messages.at(-1).content, /Échange 3 \(sur les messages 1 à 2\)[\s\S]*Réponse de Atelier :\nAtelier : un doute\./);
  assert.doesNotMatch(home.messages.at(-1).content, /Échange 1/);
  assert.deepEqual([...panel.querySelectorAll(".analyst-switched")].map(line => line.textContent), ["Suite avec Atelier", "Suite avec Maison"]);
  void doc;
});

test("« Reprendre dans la conversation »: a question prepared under it, quoting the Analyste, nothing sent", async t => {
  const { doc, panel, sent, open, ask } = await analystSetUp(t, ["Le plafond de 1 To est le vrai risque.\nÀ vérifier avant de signer."]);
  await open();
  await ask("Qu’en penses-tu ?");
  const field = () => doc.getElementById("reader-content").shadowRoot.getElementById("relay-text");
  field().value = "Mon brouillon.";
  const before = sent.length;
  const resume = panel.querySelector(".analyst-resume");
  assert.ok(resume, "offered under the answer");
  resume.click();
  assert.equal(field().value, "Mon brouillon.\n\nUne remarque sur notre échange, venue d’une relecture à part :\n\n" +
    "> Le plafond de 1 To est le vrai risque.\n> À vérifier avant de signer.\n\nQu’en penses-tu ?");
  assert.equal(field().value.slice(field().selectionStart, field().selectionEnd), "Qu’en penses-tu ?", "the question to replace, selected");
  assert.equal(doc.getElementById("reader-content").shadowRoot.getElementById("relay").classList.contains("collapsed"), false, "the field unfolded");
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(sent.filter(body => !/Tu tiens la mémoire|^Tu vérifies/.test(body.messages.at(-1).content)).length, before, "nothing sent");
});

test("« Mettre à jour la mémoire »: a conversation held before the memory, read by passes on this machine, resumed where it stopped, a pass undone", async t => {
  const memoryAsked = [];
  let failSecond = true;
  const { page, doc, store, archive } = await analystSetUp(t, ["—"], request => {
    if (/dialogue d’analyse/.test(request)) return "";
    memoryAsked.push(request);
    const second = /<message n="30"/.test(request);
    if (second && failSecond) { failSecond = false; return new Response("indisponible", { status: 503 }); }
    return second
      ? '<operation op="ajouter" nature="decision"><texte>Garder la sauvegarde quotidienne.</texte><citation message="29">Question 29</citation></operation>'
      : '<operation op="ajouter" nature="contrainte"><texte>Rester sous 10 € par mois.</texte><citation message="3">Question 3</citation></operation>';
  });
  // Thirty messages, held before the memory existed: never read.
  const messages = Array.from({ length: 30 }, (_, index) => ({ ...archive.messages[index % 2], id: "m" + (index + 1), index,
    text: (index % 2 ? "Réponse " : "Question ") + (index + 1), markdown: (index % 2 ? "Réponse " : "Question ") + (index + 1), html: "<p>x</p>" }));
  await store.saveArchive({ ...archive, updatedAt: "2026-12-22T11:00:00.000Z", messages });
  page.history.pushState(null, "", "?");
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => !doc.getElementById("list-view").hidden, "list");
  page.history.pushState(null, "", "?key=" + encodeURIComponent(archive.key));
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => doc.querySelector(".reader-memory-open")?.dataset.key === archive.key &&
    doc.getElementById("reader-content").shadowRoot?.getElementById("m30"), "the reader, thirty messages");
  doc.querySelector(".reader-memory-open").click();
  const memory = doc.getElementById("reader-memory");
  await until(() => memory.querySelector(".memory-reread-open"), "« Mettre à jour la mémoire » offered");
  assert.equal(memory.querySelector(".memory-reread-open").textContent, "Mettre à jour la mémoire");
  // On this machine: nothing to pay, it starts at once, without a confirmation.
  memory.querySelector(".memory-reread-open").click();
  assert.equal(memory.querySelector(".memory-reread-confirm"), null);
  const note = () => memory.querySelector(".memory-reread-note")?.textContent ?? "";
  // The second tranche fails: the first one is applied, and the next update goes on from there.
  await until(() => /reprendra là/.test(note()), () => "stopped: " + memory.textContent.slice(0, 300));
  assert.match(note(), /^Lue jusqu’au message 24 : 1 ajouté./);
  assert.equal(memoryAsked.length, 2);
  assert.match(memoryAsked[0], /<message n="24"/);
  assert.doesNotMatch(memoryAsked[0], /<message n="25"/);
  assert.match(memoryAsked[1], /<message n="23"/, "two messages before, for the thread");
  assert.match(memoryAsked[1], /E1 \(Contrainte\) : Rester sous 10 € par mois\./, "the memory as the first pass left it");
  let kept = (await store.readArchive(archive.key)).memory;
  assert.deepEqual(kept.items.map(item => [item.kind, item.text, item.sources, item.by]), [["contrainte", "Rester sous 10 € par mois.", ["m3"], "engine"]]);
  assert.equal(kept.distilledUpTo, "m24");
  assert.equal(kept.proposals.length, 0, "nothing waits for the person");
  memory.querySelector(".memory-reread-open").click();
  await until(() => /^Lue jusqu’au message 30 : 1 ajouté\.\s*$/.test(note()), () => "finished: " + note());
  assert.equal(memoryAsked.length, 3, "only the tranche left");
  assert.match(memoryAsked[2], /<message n="30"/);
  assert.doesNotMatch(memoryAsked[2], /<message n="1"/);
  assert.equal(memory.querySelector(".memory-reread-open").disabled, true, "all covered");
  kept = (await store.readArchive(archive.key)).memory;
  assert.deepEqual(kept.items.map(item => item.text), ["Rester sous 10 € par mois.", "Garder la sauvegarde quotidienne."]);
  assert.equal(kept.distilledUpTo, "m30");
  assert.equal(kept.reviewedUpTo, "m30");
  // Each pass, the last first, and « Annuler »: what it added goes, and the memory covers what it did before.
  const passes = () => [...memory.querySelectorAll(".memory-pass")];
  assert.deepEqual(passes().map(row => row.querySelector(".memory-kind").textContent), ["Messages 25 à 30", "Messages 1 à 24"]);
  assert.equal(passes()[0].querySelector(".memory-text").textContent, "1 ajouté");
  passes()[0].querySelector(".memory-pass-undo").click();
  await until(async () => (await store.readArchive(archive.key)).memory.distilledUpTo === "m24", "undone");
  kept = (await store.readArchive(archive.key)).memory;
  assert.deepEqual(kept.items.filter(item => !item.deleted).map(item => item.text), ["Rester sous 10 € par mois."]);
  await until(() => passes()[0]?.dataset.state === "undone" && !passes()[0].querySelector(".memory-pass-undo"), "said undone");
  assert.equal(memory.querySelector(".memory-reread-open").disabled, false, "messages 25 to 30 to read again");
});

test("« Mettre à jour la mémoire » in the Analyste's memory: its dialogue read, in its window", async t => {
  const { panel, open, ask } = await analystSetUp(t, ["Le plafond est le risque.", "À vérifier."], request => /dialogue d’analyse/.test(request)
    ? '<operation op="ajouter" nature="fait"><texte>Le plafond est le risque.</texte><citation message="2">Le plafond est le risque.</citation></operation>' : "");
  await open();
  await ask("Qu’en penses-tu ?");
  await ask("Et ensuite ?");
  panel.querySelector('.analyst-views [data-view="memory"]').click();
  const view = panel.querySelector(".analyst-memory-view");
  await until(() => view.querySelector(".memory-reread-open"), "offered in its window");
  view.querySelector(".memory-reread-open").click();
  assert.equal(view.querySelector(".memory-reread-confirm"), null, "on this machine: at once");
  await until(() => view.querySelector(".memory-items .memory-item .memory-anchor"), "kept, dated");
  assert.equal(view.querySelector(".memory-items .memory-item .memory-anchor").textContent, "sur les messages 1 à 2");
  await until(() => view.querySelector(".memory-pass"), "the pass");
  assert.equal(view.querySelector(".memory-pass .memory-kind").textContent, "Messages du dialogue 1 à 4");
});
