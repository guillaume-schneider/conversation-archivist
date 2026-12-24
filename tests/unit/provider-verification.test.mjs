import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

const { relayConnection } = await loadModule("plugins/web-relay/content/relay.ts");
const { RelaySession } = await loadModule("plugins/web-relay/library/relay-session.ts");
const { providerStatus } = await loadModule("views/library/provider-status");
const { connectionRedirect } = await loadModule("shared/provider-connection");

function withPage(t, url, html) {
  const w = new JSDOM(html, { url }).window;
  const original = { document: globalThis.document, location: globalThis.location, NodeFilter: globalThis.NodeFilter,
    getComputedStyle: globalThis.getComputedStyle, localStorage: globalThis.localStorage };
  Object.assign(globalThis, { document: w.document, location: w.location, NodeFilter: w.NodeFilter,
    getComputedStyle: w.getComputedStyle.bind(w), localStorage: w.localStorage });
  t.after(() => { Object.assign(globalThis, original); w.close(); });
  return w;
}

test("DeepSeek's visible profile and saved thread links identify the account", t => {
  const w = withPage(t, "https://chat.deepseek.com/", '<textarea id="chat-input"></textarea>');
  const input = w.document.body.innerHTML;
  assert.equal(relayConnection("deepseek").ready, true);
  w.document.body.innerHTML = input + '<div role="button"><span>My Profile</span></div>';
  assert.equal(relayConnection("deepseek").status, "connected");
  w.document.body.innerHTML = input + '<a href="/a/chat/s/abc">Conversation privée</a>';
  assert.equal(relayConnection("deepseek").status, "connected");
  w.document.body.innerHTML = input + '<div class="ds-markdown"><a href="/a/chat/s/abc">Citation</a></div>';
  assert.equal(relayConnection("deepseek").status, "unknown", "a link in an answer is not proof of a signed-in account");
  w.document.body.innerHTML = input + '<div role="button">Sign In</div>';
  assert.equal(relayConnection("deepseek").status, "login");
  assert.equal(connectionRedirect("https://chat.deepseek.com/sign_in").status, "login");
});

test("Perplexity's composer alone is distinguishable from an authenticated session", t => {
  const w = withPage(t, "https://www.perplexity.ai/", '<div id="ask-input" contenteditable="true"></div>');
  assert.equal(relayConnection("perplexity").status, "unknown");
  assert.equal(relayConnection("perplexity").ready, true);
  w.document.body.insertAdjacentHTML("beforeend", '<div><button>Sign In</button></div>');
  assert.equal(relayConnection("perplexity").status, "login", "a sign-in button in a div sidebar still counts");
  w.document.body.innerHTML = '<div id="ask-input" contenteditable="true"></div><a href="/account/details">My Account</a>';
  assert.equal(relayConnection("perplexity").status, "connected");
  w.document.body.innerHTML = '<div id="ask-input" contenteditable="true"></div><div class="prose"><a href="/account/details">My Account</a></div>';
  assert.equal(relayConnection("perplexity").status, "unknown");
});

test("private Perplexity settings supply account evidence without needing or reading personal field values", t => {
  const w = withPage(t, "https://www.perplexity.ai/account/details", '<h1>Account</h1><label>Email address</label><label>Username</label>');
  const result = relayConnection("perplexity");
  assert.equal(result.account, true);
  assert.equal(result.ready, false);
  assert.equal(result.status, "unknown", "the settings page alone does not prove the composer works");
  w.document.body.innerHTML = '<button>Sign In</button>';
  assert.equal(relayConnection("perplexity").status, "login");
});

test("Perplexity combines an existing composer with account evidence using only its own verification window", async t => {
  const previous = globalThis.chrome;
  const windows = [];
  const removed = [];
  const read = [];
  globalThis.chrome = {
    tabs: {
      query: async () => [{ id: 5, url: "https://www.perplexity.ai/" }],
      get: async id => ({ id, url: "https://www.perplexity.ai/account/details" }),
      sendMessage: async (id, request) => {
        assert.equal(request.type, "ARCHIVIST_RELAY_CONNECTION");
        read.push(id);
        return id === 5 ? { status: "unknown", detail: "Saisie", ready: true }
          : { status: "unknown", detail: "Compte", ready: false, account: true };
      }
    },
    windows: {
      create: async options => {
        windows.push(options);
        return { id: 10, tabs: [{ id: 11 }] };
      },
      remove: async id => removed.push(id)
    }
  };
  t.after(() => { globalThis.chrome = previous; });
  const session = RelaySession.fresh("perplexity");
  try {
    const result = await session.checkConnection();
    assert.equal(result.status, "connected");
    assert.equal(result.ready, true);
    assert.deepEqual(read, [5, 11]);
    assert.equal(windows.length, 1);
    assert.equal(new URL(windows[0].url).pathname, "/account/details");
    assert.equal(windows[0].focused, false);
  } finally { await session.end(); }
  assert.deepEqual(removed, [10]);
});

test("a completed check showing a composer has a distinct status from an unverified site", t => {
  withPage(t, "https://archivist.test/", "");
  assert.equal(providerStatus("deepseek").label, "Non vérifié");
  localStorage.setItem("archivist.providerConnection.deepseek", JSON.stringify({
    status: "unknown", detail: "Compte non confirmé", ready: true, checkedAt: Date.now()
  }));
  assert.equal(providerStatus("deepseek").status, "available");
  assert.match(providerStatus("deepseek").label, /Saisie disponible/);
  localStorage.setItem("archivist.providerConnection.deepseek", JSON.stringify({
    status: "unknown", detail: "Compte non confirmé", ready: true, checkedAt: Date.now() - 7200000
  }));
  assert.equal(providerStatus("deepseek").label, "Non vérifié");
});
