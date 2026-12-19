import assert from "node:assert/strict";
import { before, test } from "node:test";
import { JSDOM } from "jsdom";
import { build } from "vite";

let modules;
let expressions;
before(async () => {
  const dom = new JSDOM("");
  Object.assign(globalThis, { document: dom.window.document, Node: dom.window.Node, location: new URL("https://chatgpt.com/c/1") });
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/views/export/html-exporter.ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  modules = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
  const shared = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/render/chatgpt/dil-expression.ts", preserveEntrySignatures: "strict", output: { format: "es" } } }
  });
  expressions = await import("data:text/javascript;base64," + Buffer.from(shared.output.find(entry => entry.type === "chunk").code).toString("base64"));
});

const arrow = '<svg width="1em" height="1em" viewBox="0 0 24 24" fill="currentColor" data-d-component="icon" style="color: var(--color-text-secondary)" onload="alert(1)"><path d="M12 18 6 12"></path><use href="https://example.com/i.svg#x"></use></svg>';
// As ChatGPT renders a diagram, a source pill and a slider (2026-12), hashed classes and all.
const raw = '<p class="Ab12" data-d-component="text">Voir <span data-d-component="popover-trigger" data-d-inline=""><span data-d-component="box" data-d-direction="col" data-d-inline=""><div class="x9" data-d-component="badge"><span><div data-d-component="favicon"><img src="https://www.google.com/s2/favicons?domain=a.io&amp;sz=32"></div></span><span>a.io</span></div></span></span> ici.</p>'
  + '<div class="q1" data-d-component="box" data-d-direction="col" data-d-has-border="" style="border: 1px solid">'
  + '<div data-d-component="grid" style="grid-template-columns: repeat(3, minmax(0px, 1fr));"><div data-d-component="grid-item"><p data-d-component="text" data-d-text-align="center">Documents</p></div></div>'
  + '<div data-d-component="box" data-d-align="center">' + arrow + '</div>'
  + '<div data-d-component="divider"></div>'
  + '<div data-d-component="row" data-d-direction="row"><svg class="evil"><path d="M0 0"></path></svg><div data-d-component="box" style="flex: 1 1 0%;"><p data-d-component="text" data-d-text-flow=""><strong>Souveraineté</strong>\nL’utilisateur possède ses connaissances.</p></div></div>'
  + '<div data-d-component="box" style="--smoothing-background-color: #DCE8DE; background-color: rgb(220, 232, 222); padding-block: calc(var(--spacing, 0.25rem) * 3);"><p data-d-component="text">Vision</p></div>'
  + '<div data-d-component="box" style="--smoothing-background-color: var(--color-surface-secondary);"><p data-d-component="text">Fils</p></div>'
  + '<div data-d-component="slider"><span role="slider" aria-valuemin="10" aria-valuemax="1000" aria-valuenow="100"></span></div>'
  + '</div>';

test("a ChatGPT layout archived flat is rebuilt from the page's markup, as the reader styles it", () => {
  const html = modules.messageHtml({ id: "m", index: 0, role: "assistant", text: "", markdown: "", html: "<p>Voir</p>", rawHtml: raw, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
  const page = new JSDOM("<body>" + html + "</body>").window.document;
  // The pill stays in its sentence, with its site's icon (copied into the page when captured).
  const paragraph = page.querySelector("p");
  assert.match(paragraph.textContent, /^Voir a\.io ici\.$/);
  assert.ok(paragraph.querySelector("span.bf-badge"));
  assert.equal(paragraph.querySelector(".bf-badge img.bf-favicon:not(.bf-favicon-lg)").getAttribute("src"), "https://www.google.com/s2/favicons?domain=a.io&sz=32");
  assert.ok(page.querySelector("div.bf-box.bf-border > div.bf-grid.bf-cols-3 > div.bf-grid-item > p.bf-text-center"));
  assert.ok(page.querySelector(".bf-box.bf-align-center > svg.bf-icon.bf-tone-secondary > path[d]"));
  assert.ok(page.querySelector("hr.bf-divider"));
  assert.ok(page.querySelector(".bf-row > .bf-box.bf-grow p strong + br"));
  const meter = page.querySelector("meter.bf-slider");
  assert.deepEqual([meter.getAttribute("min"), meter.getAttribute("max"), meter.getAttribute("value")], ["10", "1000", "100"]);
  // A pastel box keeps its colour, with a dark text; a theme surface becomes the reader's.
  const pastel = page.querySelector(".bf-bg-custom");
  assert.equal(pastel.getAttribute("style"), "background-color: #dce8de");
  assert.ok(pastel.classList.contains("bf-on-light") && pastel.classList.contains("bf-padb-3"));
  assert.ok(page.querySelector(".bf-bg-secondary"));
  // A slider's values are those of the capture, and the reader says so.
  assert.ok(meter.parentElement.classList.contains("bf-frozen"));
  // Only the layout classes and the icon's drawing remain.
  assert.doesNotMatch(html, /onload|<use|style="(?!background-color: #dce8de")|data-d-|class="(?:Ab12|x9|q1|evil)/);
  assert.equal(page.querySelectorAll("svg").length, 1);
});

test("a numbered tile keeps its size and spacing, and a connector drawn across the width stretches to it", () => {
  const connector = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 36"><path d="M50 0V36M150 0V36" stroke="currentColor"/></svg>');
  const venn = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><circle cx="60" cy="50" r="40"/><text x="60" y="50">PKM</text></svg>');
  const rawTiles = '<div data-d-component="row" style="gap: calc(var(--spacing, 0.25rem) * 3);">'
    + '<div data-d-component="box" data-d-has-width="" data-d-has-height="" data-d-align="center" style="width: 44px; height: 44px; --smoothing-background-color: var(--color-surface-secondary);">'
    + '<svg data-d-component="icon" viewBox="0 0 24 24" style="font-size: 20px"><path d="M0 0"></path></svg></div>'
    + '<div data-d-component="box" style="flex: 1 1 0%; gap: calc(var(--spacing, 0.25rem) * 1);"><p data-d-component="text">Souveraineté</p></div></div>'
    + `<img data-d-component="svg" src="${connector}" style="height: 36px; width: 100%;">`
    + `<img data-d-component="svg" src="${venn}" style="height: 160px; width: 100%;">`;
  const html = modules.messageHtml({ id: "t", index: 0, role: "assistant", text: "", markdown: "", html: "<p>x</p>", rawHtml: rawTiles, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
  const page = new JSDOM("<body>" + html + "</body>").window.document;
  assert.ok(page.querySelector(".bf-row.bf-gap-3 > .bf-box.bf-tile.bf-tile-44.bf-bg-secondary > svg.bf-icon.bf-icon-md"));
  assert.ok(page.querySelector(".bf-box.bf-grow.bf-gap-1"));
  const [line, diagram] = page.querySelectorAll("svg.bf-figure");
  assert.ok(line.classList.contains("bf-figure-stretch"));
  assert.equal(line.getAttribute("preserveAspectRatio"), "none");
  assert.equal(line.getAttribute("height"), "36");
  assert.equal(line.querySelector("path").getAttribute("vector-effect"), "non-scaling-stroke");
  // A drawing with words keeps its proportions, centred.
  assert.ok(!diagram.classList.contains("bf-figure-stretch") && !diagram.hasAttribute("preserveAspectRatio"));
});

test("a reply captured with its layouts, or with none, is shown as archived", () => {
  const plain = { id: "m", index: 0, role: "assistant", text: "", markdown: "", html: "<p>Bonjour</p>", rawHtml: "<p>Bonjour</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] };
  assert.equal(modules.messageHtml(plain), "<p>Bonjour</p>");
  const kept = { ...plain, html: '<div class="bf-box">x</div>', rawHtml: raw };
  assert.equal(modules.messageHtml(kept), kept.html);
});

// As ChatGPT's source for a simulator reads (2026-12), cut to what it computes.
const simulator = 'DIL.render(__dil.jsx(()=>{const [clients,setClients]=DIL.useState(100,{key:"clients"})\nconst [price,setPrice]=DIL.useState(49,{key:"price"})\n'
  + 'return __dil.jsx(__dil.Fragment,null,__dil.jsx("text",null,__dilConstants["34"],__dilSafe(()=>(__dil.jsx(Cite,{"refs":__dilConstants["35"],"__resolutionId":__dilConstants["36"]})),null)),'
  + '__dil.jsx("title",{"size":"2xl"},__dilSafe(()=>((clients*price).toLocaleString("fr-FR")),null),__dilConstants["51"]),'
  + '__dil.jsx("text",null,__dilSafe(()=>(__dil.jsx("bold",null,clients)),null)),'
  + '__dilSafe(()=>(__dil.jsx("slider",{"min":10,"max":1000,"step":10,"value":clients,"onChange":setClients})),null));},{"key":"body:2"}));';
const sliderMarkup = value => '<div data-d-component="slider"><span role="slider" aria-valuemin="10" aria-valuemax="1000" aria-valuenow="' + value + '"></span></div>';
const simulatorRaw = (state, shown) => '<div data-brinfolio-dil="' + JSON.stringify({
  code: simulator, state,
  cites: [[{ url: "https://www.getguru.com/pricing", title: "Pricing", label: "Guru" }, { url: "https://www.getguru.com/blog/akb", title: "The Agentic Knowledge Base", label: "Guru", date: "July 15, 2026" }]]
}).replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '" data-dil-source-message-id="m1">'
  + '<p data-d-component="text">Guru vérifie. <span data-d-component="popover-trigger"><div data-d-component="badge"><span>Guru</span></div></span></p>'
  + '<div data-d-component="card"><h1 data-d-component="title" data-d-size="2xl"><strong>' + shown.monthly + '</strong><strong> €</strong></h1>'
  + '<div data-d-component="row"><p data-d-component="text"><span><strong>' + shown.clients + '</strong></span></p></div>' + sliderMarkup(shown.clients) + '</div></div>';
const archived = rawHtml => ({ id: "m", index: 0, role: "assistant", text: "", markdown: "", html: "<p>Guru</p>", rawHtml, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });

test("a simulator archived with its source keeps its formulas, sliders and state, and its pills link their sources", () => {
  const html = modules.messageHtml(archived(simulatorRaw({ clients: 160, price: 49 }, { monthly: "7\u202f840", clients: "160" })));
  const page = new JSDOM("<body>" + html + "</body>").window.document;
  const scope = page.querySelector(".bf-live");
  assert.deepEqual(JSON.parse(scope.getAttribute("data-bf-state")), { clients: 160, price: 49 });
  assert.deepEqual(Array.from(scope.querySelectorAll("[data-bf-expr]"), e => [e.getAttribute("data-bf-expr"), e.textContent]),
    [['(clients*price).toLocaleString("fr-FR")', "7\u202f840"], ["clients", "160"]]);
  const meter = scope.querySelector("meter");
  assert.deepEqual(["data-bf-var", "min", "max", "data-bf-step", "value"].map(a => meter.getAttribute(a)), ["clients", "10", "1000", "10", "160"]);
  assert.ok(!scope.querySelector(".bf-frozen"));
  const link = scope.querySelector("p a");
  assert.equal(link.getAttribute("href"), "https://www.getguru.com/pricing");
  // Its sources, for the card the reader shows: each with its site's icon, fetched when captured.
  assert.deepEqual(JSON.parse(link.getAttribute("data-bf-cites")), [
    { url: "https://www.getguru.com/pricing", title: "Pricing", label: "Guru", icon: "https://www.google.com/s2/favicons?domain=https%3A%2F%2Fwww.getguru.com&sz=32" },
    { url: "https://www.getguru.com/blog/akb", title: "The Agentic Knowledge Base", label: "Guru", date: "July 15, 2026", icon: "https://www.google.com/s2/favicons?domain=https%3A%2F%2Fwww.getguru.com&sz=32" }
  ]);
  assert.doesNotMatch(html, /data-brinfolio-dil|DIL\.render/);
});

test("a simulator whose shown values are not those of its state stays as archived", () => {
  const html = modules.messageHtml(archived(simulatorRaw({ clients: 160, price: 49 }, { monthly: "4\u202f900", clients: "100" })));
  const page = new JSDOM("<body>" + html + "</body>").window.document;
  assert.equal(page.querySelector(".bf-live, [data-bf-expr], meter[data-bf-var]"), null);
  assert.ok(page.querySelector(".bf-frozen"));
});

test("a formula is computed from the state alone, and anything but arithmetic is refused", () => {
  const { evaluateDilExpression: evaluate } = expressions;
  const state = { clients: 160, price: 49 };
  assert.equal(evaluate('(clients*price*12).toLocaleString("fr-FR")', state), (94080).toLocaleString("fr-FR"));
  assert.equal(evaluate("Math.round(price / 3) + 1", state), 17);
  assert.equal(evaluate('clients > 100 ? "beaucoup" : "peu"', state), "beaucoup");
  assert.equal(evaluate("(price * 1.2).toFixed(2)", state), "58.80");
  for (const refused of ["alert(1)", "clients.constructor", "price.toString.call(1)", "window", "`${price}`", "[1][0]", "this", "unknown * 2", "Math.random()", "price = 1"]) {
    assert.equal(evaluate(refused, state), undefined, refused);
  }
});

test("the sanitizer keeps a live simulator's attributes only in their expected shape", () => {
  const html = modules.messageHtml(archived('<div class="bf-live" data-bf-state="{&quot;a&quot;:alert(1)}" data-d-component="box">'
    + '<span data-bf-expr="a;alert(1)">1</span><span data-bf-expr="a*2">2</span><span data-bf-var="a" data-bf-step="1">3</span></div>'));
  assert.doesNotMatch(html, /alert|data-bf-state|data-bf-var|data-bf-step/);
  assert.match(html, /data-bf-expr="a\*2"/);
  const cites = (list, tag = "a") => modules.messageHtml(archived(`<p data-d-component="text"><${tag} href="https://a.io" data-bf-cites="${JSON.stringify(list).replace(/"/g, "&quot;")}">a</${tag}></p>`));
  assert.match(cites([{ url: "https://a.io", title: "A", icon: "data:image/png;base64,iVBO" }]), /data-bf-cites/);
  for (const refused of [
    [{ url: "javascript:alert(1)", title: "A" }],
    [{ url: "https://a.io", icon: "https://evil.example/x.png" }],
    [{ url: "https://a.io", icon: "data:image/svg+xml;base64,PHN2Zz4=" }],
    [{ url: "https://a.io", onclick: "x" }],
    [{ url: "https://a.io", title: { html: "<b>" } }]
  ]) assert.doesNotMatch(cites(refused), /data-bf-cites/, JSON.stringify(refused));
  assert.match(cites([{ title: "IMG_1.png", label: "PNG" }], "span"), /data-bf-cites/, "a source without address, on a pill that is no link");
  assert.doesNotMatch(cites([{ label: "PNG" }], "span"), /data-bf-cites/, "without an address, a title at least");
  assert.doesNotMatch(cites([{ url: "https://a.io" }], "em"), /data-bf-cites/, "on a pill only");
});

test("the sweep keeps a reply drawn with its layout over its longer Markdown fallback", async () => {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/capture/thread-capture.ts", preserveEntrySignatures: "strict", output: { format: "es" } } }
  });
  const { ThreadCapture } = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
  const element = html => Object.assign(document.createElement("div"), { innerHTML: html });
  const drawn = element('<div data-dil-source-message-id="a1"><h1>4 900 €</h1></div>');
  const fallback = element("<p>Revenu €</p><blockquote>Slider Current value unavailable. Range: 10 to 1000</blockquote>");
  for (const order of [[drawn, fallback], [fallback, drawn]]) {
    const capture = new ThreadCapture();
    for (const copy of order) capture.add([{ element: copy, key: "a1", role: "assistant" }]);
    assert.ok(capture.messages()[0].element.querySelector("[data-dil-source-message-id]"), "drawn kept whatever came first");
  }
});

test("a site icon is copied into the reply when captured, and left out where it would load remotely", async () => {
  const shared = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/capture/favicons.ts", preserveEntrySignatures: "strict", output: { format: "es" } } }
  });
  const { inlineFavicons } = await import("data:text/javascript;base64," + Buffer.from(shared.output.find(entry => entry.type === "chunk").code).toString("base64"));
  const asked = [];
  globalThis.chrome = { runtime: { sendMessage: async (request) => {
    asked.push(request);
    return request.url.includes("a.io") ? { base64: "iVBORw0KGgo=", mime: "image/png" } : {};
  } } };
  const icon = (domain) => `<img class="bf-favicon" src="https://www.google.com/s2/favicons?domain=${domain}&amp;sz=32" alt="">`;
  const messages = [
    { html: "<p>" + icon("a.io") + icon("a.io") + "</p>" },
    { html: "<p>" + icon("b.io") + "b</p>" }
  ];
  try {
    await inlineFavicons(messages);
  } finally {
    delete globalThis.chrome;
  }
  assert.deepEqual(asked.map(request => [request.type, request.url]), [
    ["ARCHIVIST_FAVICON", "https://www.google.com/s2/favicons?domain=a.io&sz=32"],
    ["ARCHIVIST_FAVICON", "https://www.google.com/s2/favicons?domain=b.io&sz=32"]
  ], "each icon is asked for once");
  assert.equal(messages[0].html, '<p><img class="bf-favicon" src="data:image/png;base64,iVBORw0KGgo=" alt=""><img class="bf-favicon" src="data:image/png;base64,iVBORw0KGgo=" alt=""></p>');
  assert.equal(messages[1].html, "<p>b</p>", "one that cannot be had is left out");
  // Archived before the icons were copied: the reader shows none rather than load it.
  const archive = { schemaVersion: 1, provider: "chatgpt", conversation: { title: "T", url: "https://chatgpt.com/c/1", exportedAt: "2026-12-19T00:00:00.000Z" }, sources: [], artifacts: [], diagnostics: { status: "complete", provider: "chatgpt", messageCount: 1, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }, attachments: [], messages: [{ id: "m", index: 0, role: "assistant", text: "", markdown: "", html: '<div class="bf-row">' + icon("c.io") + messages[0].html + "</div>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }] };
  const offline = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/views/export/offline-assets.ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  const { offlineHtml } = await import("data:text/javascript;base64," + Buffer.from(offline.output.find(entry => entry.type === "chunk").code).toString("base64"));
  const page = offlineHtml(archive);
  assert.doesNotMatch(page, /google\.com\/s2/);
  assert.equal(page.match(/src="data:image\/png;base64,iVBORw0KGgo="/g).length, 2);
});

test("the thread's messages come in the order shown, though the page mounts its turns out of order", async () => {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/capture/chatgpt/thread.ts", preserveEntrySignatures: "strict", output: { format: "es" } } }
  });
  const { findThreadMessages } = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
  const turn = (id, reply) => `<div data-virtualized-turn><div data-turn-key="${id}">`
    + `<div data-chatgpt-search-unit-key="${id}:0:user" data-chatgpt-search-message-ids="${id}"><div data-user-message-bubble><div class="whitespace-pre-wrap">Q ${id}</div></div></div>`
    + `<div data-chatgpt-search-unit-key="${id}:2:assistant" data-chatgpt-search-message-ids="${reply}"><div data-markdown-text-style="assistant-message">R ${reply}</div></div></div></div>`;
  const root = document.createElement("div");
  // As seen on chatgpt.com: the turn of question 12 mounted ahead of question 6's.
  root.innerHTML = turn("q12", "r13") + turn("q6", "r7");
  document.body.append(root);
  const box = (element, top) => { element.getBoundingClientRect = () => ({ top, left: 0, width: 600, height: 300 }); };
  const [late, early] = root.querySelectorAll("[data-virtualized-turn]");
  box(late.firstElementChild, 900);
  // Question 6's turn has no box of its own (display: contents): its slot's tells its place.
  box(early, 100);
  try {
    assert.deepEqual(findThreadMessages(root).map(message => message.key), ["q6", "r7", "q12", "r13"]);
  } finally {
    root.remove();
  }
});

test("a reply archived with the first names of the components (dw-*) is read under Brinfolio's (bf-*)", () => {
  const legacy = '<div class="dw-box dw-live" data-dw-state="{&quot;n&quot;:2}"><meter class="dw-slider" min="0" max="9" value="2" data-dw-var="n" data-dw-step="1"></meter>'
    + '<span data-dw-expr="n*2">4</span><a href="https://a.io" data-dw-cites="[{&quot;url&quot;:&quot;https://a.io&quot;}]"><span class="dw-badge">a.io</span></a>'
    + '<span class="dw-x" data-dw-var="n">évaluée comme toute autre</span></div>';
  const html = modules.messageHtml({ id: "m", index: 0, role: "assistant", text: "", markdown: "", html: legacy, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
  assert.doesNotMatch(html, /dw-/);
  const page = new JSDOM("<body>" + html + "</body>").window.document;
  const live = page.querySelector("div.bf-box.bf-live");
  assert.equal(live.getAttribute("data-bf-state"), '{"n":2}');
  assert.deepEqual(["data-bf-var", "data-bf-step"].map(name => page.querySelector("meter.bf-slider").getAttribute(name)), ["n", "1"]);
  assert.equal(page.querySelector("[data-bf-expr]").getAttribute("data-bf-expr"), "n*2");
  assert.ok(page.querySelector("a[data-bf-cites] > span.bf-badge"));
  // Renamed, then checked: a variable is still only kept on a slider.
  assert.equal(page.querySelector("span.bf-x").getAttribute("data-bf-var"), null);
});

test("Gemini's chips stay in their paragraph, files cited apart from pages, its closing question kept with its answers folded", async () => {
  const load = async (input) => {
    const result = await build({ configFile: false, logLevel: "silent", build: { write: false, minify: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format: "es" } } } });
    return import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
  };
  const { normalizeGeminiWidgets } = await load("src/render/gemini/widgets.ts");
  const { sanitizeHtml } = await load("src/render/html-sanitizer.ts");
  // As Angular builds it: a block inside the paragraph, which HTML parsing could not give.
  const chip = (title, count, label) => {
    const element = document.createElement("source-inline-chip");
    element.innerHTML = `<div class="source-inline-chip-container"><button aria-label="${label}"><div class="source-label-container"><span class="source-title">${title}</span><span class="source-count">${count}</span></div></button></div>`;
    return element;
  };
  const root = document.createElement("div");
  const paragraph = document.createElement("p");
  paragraph.append("Vu sur vos captures", chip("IMG_3422.png", "+\u00a01", "Afficher les détails de la source pour les citations de PNG: IMG_3422.png et PNG: IMG_3421.png. Appuyer sur Entrée pour ouvrir la boîte de dialogue des sources."),
    document.createElement("source-footnote"), " et sur le web", chip("Le Monde", "+\u00a01", "Afficher les détails de la source pour les citations de Le Monde: Article A et Wikipédia: Page B. Appuyer sur Entrée."), ".");
  paragraph.querySelector("source-footnote").innerHTML = '<sup class="superscript"></sup>';
  root.append(paragraph);
  root.insertAdjacentHTML("beforeend", '<follow-up><div class="follow-up-container"><div class="follow-up-text">Voulez-vous un exercice ?</div><div><button class="follow-up-button"><span>Oui</span></button><button class="follow-up-button"><span>Plus tard</span></button></div></div></follow-up>');
  normalizeGeminiWidgets(root);
  const page = new JSDOM("<body>" + sanitizeHtml(root.innerHTML) + "</body>").window.document;
  const [first] = page.querySelectorAll("p");
  assert.equal(first.textContent, "Vu sur vos capturesIMG_3422.png+ 1 et sur le webLe Monde+ 1.", "one paragraph, nothing left out of it");
  assert.equal(first.querySelector("sup"), null, "an empty footnote is left out");
  // Files: the export links them to their archived copies, from the title and the count.
  assert.deepEqual(Array.from(first.querySelectorAll(".bf-file-ref > span"), span => span.textContent), ["IMG_3422.png", "+ 1"]);
  // Pages: a pill showing its sources in a card.
  const pill = first.querySelector("span[data-bf-cites]");
  assert.deepEqual(JSON.parse(pill.getAttribute("data-bf-cites")), [{ title: "Article A", label: "Le Monde" }, { title: "Page B", label: "Wikipédia" }]);
  assert.ok(pill.querySelector(".bf-badge"));
  assert.equal(page.querySelectorAll("p")[1].textContent, "Voulez-vous un exercice ?");
  assert.equal(page.querySelector("details.bf-followups > summary").textContent, "Réponses proposées par Gemini");
  assert.deepEqual(Array.from(page.querySelectorAll("details.bf-followups li"), item => item.textContent), ["Oui", "Plus tard"]);
});

test("Claude's citations become pills with their card and site icon, its icon font's glyphs left out", async () => {
  const load = async (input) => {
    const result = await build({ configFile: false, logLevel: "silent", build: { write: false, minify: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format: "es" } } } });
    return import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
  };
  const { normalizeClaudeWidgets } = await load("src/render/claude/widgets.ts");
  const { sanitizeHtml } = await load("src/render/html-sanitizer.ts");
  const pill = (href, name, more = "") => `<span data-not-prose="" data-citations=""><span data-copy-unwrap="" style="display: contents;"><span class="inline-flex"><a href="${href}" target="_blank" class="group/tag"><span class="flex min-w-0"><span class="truncate">${name}</span><span class="relative shrink-0 whitespace-pre">${more}<span class="_arrow_xulzc"><span data-cds="Icon" aria-hidden="true">\ue015</span></span></span></span></a></span></span></span>`;
  const root = document.createElement("div");
  root.innerHTML = "<ul><li>Bon prix. " + pill("https://kimex.com/fr-fr/ecrans/ecran-motoris%C3%A9-220", "kimex.com") + "</li>"
    + "<li>Trop cher. " + pill("https://www.son-video.com/article/embassy?page=6", "Soldes d'été : jusqu'à -50 %", " +3") + "</li>"
    + "<li>Trop large. " + pill("https://www.officedepot.com/a/products/964627/Elite-Screens-Spectrum-Tab-Tension-100/", "officedepot") + "</li></ul>";
  normalizeClaudeWidgets(root);
  const html = sanitizeHtml(root.innerHTML);
  assert.doesNotMatch(html, /\ue015/, "no private glyph left");
  const page = new JSDOM("<body>" + html + "</body>").window.document;
  const [kimex, sale, office] = Array.from(page.querySelectorAll("a[data-bf-cites]"));
  const icon = origin => "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(origin) + "&sz=32";
  // Named after its site: the card says which page it leads to.
  assert.deepEqual(JSON.parse(kimex.getAttribute("data-bf-cites")), [{ url: "https://kimex.com/fr-fr/ecrans/ecran-motoris%C3%A9-220", title: "ecran motorisé 220", label: "kimex.com", icon: icon("https://kimex.com") }]);
  assert.equal(kimex.querySelector(".bf-badge > img.bf-favicon").getAttribute("src"), icon("https://kimex.com"));
  assert.equal(kimex.querySelector(".bf-badge > .bf-truncate").textContent, "kimex.com");
  // « +3 »: the others are listed by Claude only, in a card it loads on hover.
  assert.deepEqual(JSON.parse(sale.getAttribute("data-bf-cites")).map(source => source.title), ["Soldes d'été : jusqu'à -50 %", "3 autres sources, listées par Claude seulement"]);
  assert.equal(sale.querySelector(".bf-badge > .bf-tone-tertiary").textContent, "+3");
  assert.equal(JSON.parse(office.getAttribute("data-bf-cites"))[0].title, "Elite Screens Spectrum Tab Tension 100", "a site's bare name is a site's name");
  assert.equal(page.querySelector("li").textContent, "Bon prix. kimex.com", "the pill stays in its sentence");
});

test("a capture keeps the page's tree as XHTML, rendered again with its icons kept", async () => {
  const bundle = async (input) => {
    const out = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
    });
    return import("data:text/javascript;base64," + Buffer.from(out.output.find(entry => entry.type === "chunk").code).toString("base64"));
  };
  const render = await bundle("src/render/render.ts");
  // A pill the page put inside a paragraph: read back as HTML, it would break the paragraph.
  const content = document.createElement("div");
  const paragraph = document.createElement("p");
  paragraph.setAttribute("data-d-component", "text");
  const badge = document.createElement("div");
  badge.setAttribute("data-d-component", "badge");
  badge.innerHTML = '<span><div data-d-component="favicon"><img src="https://www.google.com/s2/favicons?domain=a.io&amp;sz=32"></div></span><span>a.io</span>';
  paragraph.append("Voir ", badge, " ici\u0001.");
  paragraph.setAttribute("@click", "x");
  content.append(paragraph);
  const { markup, page: none } = render.captureMarkup([content]);
  assert.equal(none, undefined);
  assert.doesNotMatch(markup, /@click|\u0001/, "what XML cannot hold is left out");
  const plain = render.renderMarkup(markup);
  const page = new JSDOM("<body>" + plain.html + "</body>").window.document;
  assert.equal(page.querySelectorAll("p").length, 1);
  assert.ok(page.querySelector("p .bf-badge img.bf-favicon"), "the pill stays in its sentence");
  assert.equal(plain.text.replace(/\s+/g, " ").trim(), "Voir a.io ici.");
  assert.deepEqual(render.iconAddresses(plain.html), ["https://www.google.com/s2/favicons?domain=a.io&sz=32"]);
  assert.equal(render.renderMarkup("<p>non <b>fermé</p>"), undefined);

  // Captured: the icon kept beside the capture, and the reply rendered with it.
  const { inlineFavicons } = await bundle("src/capture/favicons.ts");
  globalThis.chrome = { runtime: { sendMessage: async () => ({ base64: "iVBORw0KGgo=", mime: "image/png" }) } };
  const message = { id: "m", markup: "xhtml", render: render.RENDER_VERSION, rawHtml: markup, ...plain };
  let icons;
  try {
    icons = await inlineFavicons([message]);
  } finally {
    delete globalThis.chrome;
  }
  assert.equal(message.icons, undefined, "kept once, for the archive");
  assert.deepEqual(icons, { "https://www.google.com/s2/favicons?domain=a.io&sz=32": "data:image/png;base64,iVBORw0KGgo=" });
  assert.match(message.html, /src="data:image\/png;base64,iVBORw0KGgo="/);
  // Shown after the rendering changed: rendered again from the capture, the icon still there.
  const shown = render.renderMessage({ ...message, html: "<p>ancien</p>", render: 0 }, icons);
  assert.doesNotMatch(render.renderMessage({ ...message, render: 0 }, { [Object.keys(icons)[0]]: "javascript:alert(1)" }).html, /javascript:/, "an icon read from a folder is checked");
  assert.match(shown.html, /<p[^>]*>Voir .*bf-badge.*data:image\/png/s);
  assert.equal(render.renderMessage({ ...message, html: "<p>tel quel</p>" }).html, "<p>tel quel</p>", "the current rendering is used as stored");

  // A simulator's description, written into the page by dil-state.ts, is kept as data beside the markup.
  const simulator = new JSDOM("<body>" + simulatorRaw({ clients: 250, price: 49 }, { monthly: "12 250", clients: "250" }) + "</body>").window.document.body.firstElementChild;
  simulator.setAttribute("data-brinfolio-dil-loading", "");
  const captured = render.captureMarkup([simulator]);
  assert.doesNotMatch(captured.markup, /data-brinfolio-dil/);
  assert.equal(captured.page.layouts.m1.state.clients, 250);
  const live = render.renderMarkup(captured.markup, { page: captured.page });
  assert.match(live.html, /data-bf-expr=/, "the simulator is live from the data kept");
  assert.doesNotMatch(render.renderMarkup(captured.markup).html, /data-bf-expr=/, "without it, it shows the values it had");
});

test("a file's digest tells it apart, whatever its address or name", async () => {
  const out = await build({ configFile: false, logLevel: "silent", build: { write: false, minify: false, rollupOptions: { input: "src/shared/utils.ts", preserveEntrySignatures: "strict", output: { format: "es" } } } });
  const { sha256Hex } = await import("data:text/javascript;base64," + Buffer.from(out.output.find(entry => entry.type === "chunk").code).toString("base64"));
  assert.equal(await sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("an archive is read in the schema it was written with: an older one brought up to date, a newer one refused", async () => {
  const out = await build({ configFile: false, logLevel: "silent", build: { write: false, minify: false, rollupOptions: { input: "src/data/migrate.ts", preserveEntrySignatures: "strict", output: { format: "es" } } } });
  const { migrateArchive } = await import("data:text/javascript;base64," + Buffer.from(out.output.find(entry => entry.type === "chunk").code).toString("base64"));
  const older = { schemaVersion: "1.0.0", messages: [{ id: "a", icons: { x: "data:image/png;base64,QQ==" } }, { id: "b", icons: { x: "data:image/png;base64,Qg==", y: "data:image/png;base64,Qw==" } }] };
  migrateArchive(older);
  assert.equal(older.schemaVersion, "2.0.0");
  assert.deepEqual(older.icons, { x: "data:image/png;base64,QQ==", y: "data:image/png;base64,Qw==" });
  assert.ok(older.messages.every(message => !("icons" in message)));
  assert.throws(() => migrateArchive({ schemaVersion: "3.0.0", messages: [] }), /plus récente/);
});

test("the rendering kept with an archive is brought up to date, and its summary says when it is", async () => {
  const bundle = async (input) => {
    const out = await build({ configFile: false, logLevel: "silent", build: { write: false, minify: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } } });
    return import("data:text/javascript;base64," + Buffer.from(out.output.find(entry => entry.type === "chunk").code).toString("base64"));
  };
  const { refreshDerived } = await bundle("src/render/derived.ts");
  const { summarize } = await bundle("src/data/store.ts");
  const { RENDER_VERSION } = await bundle("src/render/version.ts");
  const archive = {
    key: "chatgpt:abc", provider: "chatgpt", conversation: { title: "T", url: "u" }, createdAt: "x", updatedAt: "y", attachments: [],
    messages: [
      { id: "a", markup: "xhtml", render: RENDER_VERSION - 1, rawHtml: "<p xmlns=\"http://www.w3.org/1999/xhtml\">Nouveau <b>rendu</b></p>", html: "<p>ancien</p>", text: "ancien", markdown: "ancien" },
      { id: "b", html: "<p>tel quel</p>", text: "tel quel", markdown: "tel quel" }
    ]
  };
  assert.equal(summarize(archive).render, undefined, "not yet");
  assert.equal(refreshDerived(archive), true);
  assert.equal(archive.messages[0].text, "Nouveau rendu");
  assert.equal(archive.messages[0].render, RENDER_VERSION);
  assert.equal(archive.messages[1].html, "<p>tel quel</p>", "an older capture is kept as stored");
  assert.equal(summarize(archive).render, RENDER_VERSION);
  assert.equal(refreshDerived(archive), false);
});

test("a table is read in a box that keeps a wide one's header in view; each block has its tools", async () => {
  const row = (cells, tag = "td") => "<tr>" + cells.map(cell => `<${tag}>${cell}</${tag}>`).join("") + "</tr>";
  const wide = "<table><thead>" + row(["Fonction", "A", "B", "C", "D | E"], "th") + "</thead><tbody>" + row(["Multisource", "Oui", "Oui", "Partiel", 'Dit "oui"; ou pas']) + "</tbody></table>";
  const small = "<table><thead>" + row(["Niveau", "Fonction"], "th") + "</thead><tbody>" + row(["Collecte", "Retenir"]) + "</tbody></table>";
  const text = "<p>Un <strong>paragraphe</strong>.</p><ul><li><p>un</p></li><li>deux</li></ul>";
  const archive = { schemaVersion: "2.0.0", provider: "chatgpt", conversation: { title: "T", url: "https://chatgpt.com/c/1", exportedAt: "2026-12-19T00:00:00.000Z" }, sources: [], artifacts: [], attachments: [],
    diagnostics: { status: "complete", provider: "chatgpt", messageCount: 1, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
    messages: [{ id: "m", index: 0, role: "assistant", text: "x", markdown: "", html: text + small + wide, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }] };
  const page = new JSDOM(modules.exportHtml(archive), { runScripts: "dangerously", pretendToBeVisual: true }).window;
  const copied = [];
  Object.defineProperty(page.navigator, "clipboard", { value: { writeText: async value => { copied.push(value); } } });
  page.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  const doc = page.document;
  const boxes = doc.querySelectorAll("article .bf-table");
  assert.equal(boxes.length, 2);
  assert.ok(!boxes[0].classList.contains("bf-table-wide"));
  assert.ok(boxes[1].classList.contains("bf-table-wide"));
  const point = element => element.dispatchEvent(new page.MouseEvent("mouseover", { bubbles: true }));
  const tools = () => Array.from(doc.querySelectorAll(".bf-block-tools:not([hidden]) button"), button => button.getAttribute("aria-label"));
  const click = async label => {
    doc.querySelector(`.bf-block-tools button[aria-label="${label}"]`).click();
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  // A paragraph: copied, its formatting kept (plain text here, without ClipboardItem).
  point(doc.querySelector("article section strong"));
  assert.deepEqual(tools(), ["Copier"], "no « Retenir » outside the Archives page");
  await click("Copier");
  assert.equal(copied.pop(), "Un paragraphe.");
  // A paragraph in a list item goes with its list.
  point(doc.querySelector("article li p"));
  await click("Copier");
  assert.equal(copied.pop(), "• un\n• deux");
  // A table: copied as cells, as Markdown; a wide one enlarged.
  point(boxes[1].querySelector("td"));
  assert.deepEqual(tools(), ["Copier le tableau (Word, tableur)", "Copier en Markdown", "Enregistrer en CSV", "Afficher en grand"]);
  await click("Copier le tableau (Word, tableur)");
  assert.equal(copied.pop(), 'Fonction\tA\tB\tC\tD | E\r\nMultisource\tOui\tOui\tPartiel\t"Dit ""oui""; ou pas"');
  await click("Copier en Markdown");
  assert.equal(copied.pop(), '| Fonction | A | B | C | D \\| E |\n| --- | --- | --- | --- | --- |\n| Multisource | Oui | Oui | Partiel | Dit "oui"; ou pas |');
  await click("Afficher en grand");
  assert.ok(doc.querySelector("dialog .bf-table-enlarged table"));
  point(boxes[0].querySelector("td"));
  assert.ok(!tools().includes("Afficher en grand"), "a small table is not enlarged");
  // Under the reply: the whole of it, as text (no Markdown nor « Retenir » outside the Archives page).
  const under = doc.querySelector("article > .bf-message-tools");
  assert.deepEqual(Array.from(under.querySelectorAll("button"), button => button.getAttribute("aria-label")), ["Copier la réponse"]);
  under.querySelector("button").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.match(copied.pop(), /^Un paragraphe\.\n\n• un\n• deux\n\nNiveau\tFonction\r\nCollecte\tRetenir\n\nFonction\tA/);
  page.close();
});

test("a question typed in Markdown is shown formatted, copied as typed, and shown as typed on demand", async () => {
  const typed = "Qu'est ce que tu en penses ?\n\n# Passages\n\n**Direction.** Voir [la page](preparation.md) <img src=x onerror=alert(1)>\n\n| Étape | Rôle |\n|---|---|\n| Entrée | Recueillir |";
  const message = (id, role, text) => ({ id, index: 0, role, text, markdown: text, html: `<div>${text.replace(/</g, "&lt;")}</div>`, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
  const archive = { schemaVersion: "2.0.0", provider: "chatgpt", conversation: { title: "T", url: "https://chatgpt.com/c/1", exportedAt: "2026-12-19T00:00:00.000Z" }, sources: [], artifacts: [], attachments: [],
    diagnostics: { status: "complete", provider: "chatgpt", messageCount: 2, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
    messages: [message("q", "user", typed), message("p", "user", "1. une question * simple\nsur deux lignes")] };
  const page = new JSDOM(modules.exportHtml(archive), { runScripts: "dangerously", pretendToBeVisual: true }).window;
  const copied = [];
  Object.defineProperty(page.navigator, "clipboard", { value: { writeText: async value => { copied.push(value); } } });
  const [question, plain] = page.document.querySelectorAll("article.user");
  const box = question.querySelector("section > .bf-typed");
  assert.ok(box.querySelector("h3") && box.querySelector("strong") && box.querySelector("table th"));
  // A link that leads nowhere outside the user's files keeps its words; nothing typed is markup.
  assert.equal(box.querySelector("a"), null);
  assert.match(box.textContent, /Voir la page <img src=x onerror=alert\(1\)>/);
  assert.equal(box.querySelector("img"), null);
  // A question without Markdown's structure stays as captured.
  assert.equal(plain.querySelector(".bf-typed"), null);
  const buttons = question.querySelectorAll(":scope > .bf-message-tools button");
  const byLabel = label => Array.from(buttons).find(button => button.getAttribute("aria-label") === label);
  byLabel("Copier la question").click();
  byLabel("Copier en Markdown").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(copied, [typed, typed]);
  const toggle = byLabel("Afficher le texte d'origine");
  toggle.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(box.classList.contains("bf-typed-raw"));
  assert.equal(box.textContent, typed);
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  toggle.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(!box.classList.contains("bf-typed-raw") && box.querySelector("table"));
});
