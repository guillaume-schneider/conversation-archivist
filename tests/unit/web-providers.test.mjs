import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

const { getAdapter } = await loadModule("capture/adapter-registry");
const { conversationKey } = await loadModule("data/conversation-key");
const { readMenu, pickers, relayConnection, relaySend, relayModels, relayChoosePower } = await loadModule("plugins/web-relay/content/relay.ts");
const { validTurn } = await loadModule("sync/consultations");

const cases = [
  ["deepseek", "https://chat.deepseek.com/a/chat/s/abc", '<div item-key="1" class="fbb737a4"><div class="ds-collapsible-text">Question</div></div><div item-key="2"><div class="ds-think-content"><div class="ds-markdown">Raisonnement</div></div><div class="ds-markdown"><p>Réponse <a class="citation" href="https://example.org/article">[1]</a></p></div></div>', '<textarea id="chat-input"></textarea>'],
  ["perplexity", "https://www.perplexity.ai/search/abc", '<div data-testid="query"><div class="whitespace-pre-line text-pretty break-words">Question</div></div><div data-testid="answer"><div class="prose text-pretty dark:prose-invert"><p>Réponse <a class="citation" href="https://example.org/article">[1]</a></p></div></div>', '<div id="ask-input" contenteditable="true"></div>'],
  ["mistral", "https://chat.mistral.ai/chat/abc", '<div data-message-author-role="user"><div class="markdown">Question</div></div><div data-message-author-role="assistant"><div class="markdown"><p>Réponse <a class="citation" href="https://example.org/article">[1]</a></p></div></div>', '<div class="ProseMirror" contenteditable="true"></div>']
];

function page(t, url, html) {
  const w = new JSDOM('<main>' + html + '</main>', { url }).window;
  const names = ["window", "document", "location", "Node", "NodeFilter", "Element", "HTMLElement", "HTMLAnchorElement", "HTMLTextAreaElement", "HTMLInputElement", "XMLSerializer", "DOMParser", "InputEvent", "KeyboardEvent", "MouseEvent"];
  const original = new Map(names.map(name => [name, globalThis[name]]));
  for (const name of names) globalThis[name] = name === "window" ? w : w[name];
  const style = globalThis.getComputedStyle;
  globalThis.getComputedStyle = w.getComputedStyle.bind(w);
  t.after(() => { for (const [name, value] of original) globalThis[name] = value; globalThis.getComputedStyle = style; w.close(); });
  return w;
}

test("provider menus distinguish models, effort and subscription offers", t => {
  const w = page(t, "https://chat.mistral.ai/", '<div role="menu"></div>');
  const menu = w.document.querySelector('[role=menu]');
  menu.innerHTML = ["Fast", "Think", "Upgrade", "Mistral 5 Flash"].map(name => '<button role="menuitem">' + name + '</button>').join("");
  const read = readMenu(menu, "mistral");
  assert.deepEqual(read.models.map(item => item.textContent), ["Mistral 5 Flash"]);
  assert.deepEqual(read.power.items.map(item => item.textContent), ["Fast", "Think"]);
  menu.innerHTML = '<button role="menuitem">Access the top AI models</button>';
  assert.equal(readMenu(menu, "perplexity").defaultOnly, true);
  menu.outerHTML = '<div role="button">DeepSeek V4 Flash</div>';
  assert.equal(pickers("deepseek")[0].textContent, "DeepSeek V4 Flash");
});

test("DeepSeek reads a custom dropdown and closes it after reading", async t => {
  const w = page(t, "https://chat.deepseek.com/", '<textarea id="chat-input"></textarea><div role="button">DeepSeek V4 Flash</div>');
  w.document.querySelector('[role=button]').addEventListener("pointerdown", () => {
    const menu = w.document.createElement("div");
    menu.className = "ds-dropdown-menu";
    menu.innerHTML = '<div class="ds-dropdown-menu-option">DeepSeek V4 Flash</div><div class="ds-dropdown-menu-option">DeepSeek V4 Pro</div>';
    menu.onkeydown = event => { if (event.key === "Escape") menu.remove(); };
    w.document.body.append(menu);
  });
  const choices = await relayModels("deepseek");
  assert.deepEqual(choices.models.map(item => item.label), ["DeepSeek V4 Flash", "DeepSeek V4 Pro"]);
  assert.equal(choices.current, "DeepSeek V4 Flash");
  assert.equal(w.document.querySelector(".ds-dropdown-menu"), null);
});

for (const [provider, url, turns, composer] of cases) {
  test(provider + " captures its questions, formatted answers and citations, and verifies the account", async t => {
    const w = page(t, url, turns + composer + '<button data-testid="user-menu">Compte</button>');
    const adapter = getAdapter(w.location, w.document);
    assert.equal(adapter.provider, provider);
    assert.equal(conversationKey(provider, url), provider + ":abc");
    const messages = await adapter.extractMessages();
    assert.deepEqual(messages.map(m => m.role), ["user", "assistant"]);
    assert.equal(messages[0].text, "Question");
    assert.match(messages[1].markdown, /Réponse/);
    assert.ok(messages[1].rawHtml.includes("Réponse"));
    assert.doesNotMatch(messages[1].text, /Raisonnement/);
    const sources = await adapter.extractSources(messages);
    assert.deepEqual(sources.map(source => source.url), ["https://example.org/article"]);
    const prepared = await adapter.preparePage("complete", { signal: new AbortController().signal, progress() {} });
    assert.equal(prepared.completed, true);
    assert.deepEqual(prepared.messages.map(m => m.id), messages.map(m => m.id), "complete and fast capture agree on identifiers");
    assert.equal(relayConnection(provider).status, "connected");
    w.document.querySelector("[data-testid=user-menu]").remove();
    assert.equal(relayConnection(provider).status, "unknown");
    w.document.body.insertAdjacentHTML("afterbegin", '<button data-testid="login-button">Connexion</button>');
    assert.equal(relayConnection(provider).status, "login");
    const turn = { question: "Question", createdAt: "2026-12-23T12:00:00.000Z",
      answers: [{ site: provider, state: "saved", markdown: "Réponse", source: { key: provider + ":abc", url } }] };
    assert.equal(validTurn(turn), true);
    turn.answers[0].source.url = "https://example.org/chat/abc";
    assert.equal(validTurn(turn), false);
  });
}

test("DeepSeek textarea input and its DeepThink control are verified without private API calls", async t => {
  const w = page(t, "https://chat.deepseek.com/", '<textarea id="chat-input"></textarea><button aria-label="Send message">Envoyer</button><button aria-pressed="false">DeepThink (R1)</button>');
  const oldTransfer = globalThis.DataTransfer;
  const oldClipboard = globalThis.ClipboardEvent;
  globalThis.DataTransfer = class { setData() {} };
  globalThis.ClipboardEvent = class extends w.Event { constructor(type, init) { super(type, init); } };
  t.after(() => { globalThis.DataTransfer = oldTransfer; globalThis.ClipboardEvent = oldClipboard; });
  const composer = w.document.querySelector("textarea");
  let pasteCount = 0;
  composer.onpaste = () => { pasteCount++; };
  let sent = "";
  w.document.querySelector('[aria-label="Send message"]').onclick = () => { sent = composer.value; composer.value = ""; };
  const thinking = w.document.querySelector("[aria-pressed]");
  thinking.onclick = () => thinking.setAttribute("aria-pressed", String(thinking.getAttribute("aria-pressed") !== "true"));
  assert.equal((await relayModels("deepseek")).power.current, "Standard");
  assert.equal(await relayChoosePower("deepseek", "DeepThink (R1)", 1), "DeepThink (R1)");
  assert.equal((await relayModels("deepseek")).power.current, "DeepThink (R1)");
  assert.equal((await relaySend("deepseek", "Une question", async () => 0)).before, 0);
  assert.equal(sent, "Une question");
  assert.equal(pasteCount, 0);
});
