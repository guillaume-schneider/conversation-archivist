import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

test("i18n defaults to French, translates to English cleanly, and restores French losslessly", async () => {
  const i18n = await loadModule("shared/i18n");
  const dom = new JSDOM(`<!doctype html><html lang="fr"><head><title>Mes archives · Brinfolio</title></head><body>
    <h1 id="title">Paramètres</h1>
    <button id="btn" title="Ouvrir mes archives">Importer un Pack ou un Thème</button>
    <input id="search" placeholder="Rechercher dans toutes les archives" aria-label="Rechercher dans toutes les archives" />
    <p id="count">1 plugin · 1 actif</p>
    <textarea id="composer" placeholder="Écrire à Ollama…"></textarea>
    <div id="reader-content"><article class="message"><p>Paramètres</p></article></div>
  </body></html>`, { url: "https://archivist.test/" });

  const prev = { localStorage: globalThis.localStorage, document: globalThis.document, navigator: globalThis.navigator };
  globalThis.localStorage = dom.window.localStorage;
  globalThis.document = dom.window.document;
  try {
    // Default is French even though JSDOM navigator.language is en-US.
    assert.equal(i18n.savedLanguage(), "fr");
    assert.equal(i18n.currentLocale(), "fr");

    // Switch to English.
    i18n.saveLanguage("en", dom.window.document);
    assert.equal(dom.window.document.documentElement.lang, "en");
    assert.equal(dom.window.document.getElementById("title").textContent, "Settings");
    assert.equal(dom.window.document.getElementById("btn").textContent, "Import a Pack or Theme");
    assert.equal(dom.window.document.getElementById("btn").getAttribute("title"), "Open my archives");
    assert.equal(dom.window.document.getElementById("search").getAttribute("placeholder"), "Search all archives");
    assert.equal(dom.window.document.getElementById("composer").getAttribute("placeholder"), "Write to Ollama…");
    assert.equal(dom.window.document.getElementById("count").textContent, "1 plugin · 1 active");
    // Archived conversation content inside article.message is never altered.
    assert.equal(dom.window.document.querySelector("#reader-content article.message p").textContent, "Paramètres");

    // Composer strings & Shadow DOM translation.
    assert.equal(i18n.translateText("Que voulez-vous demander à Ollama ?", "en"), "What would you like to ask Ollama?");
    assert.equal(
      i18n.translateText("La conversation est tenue ici, dans Brinfolio : Ollama répond sur cette machine avec qwen3:8b, et chaque réponse est gardée telle qu’il l’a écrite.", "en"),
      "This conversation is held here in Brinfolio: Ollama answers locally on this machine with qwen3:8b, and each reply is saved as written."
    );
    assert.equal(i18n.translateText("20 archives · 20 Mo", "en"), "20 archives · 20 MB");

    // Dynamic patterns & live DOM observer.
    assert.equal(i18n.translateText("« Relais web (navigateur) » désactivé.", "en"), "“Relais web (navigateur)” disabled.");
    assert.equal(i18n.translateText("3 moteurs", "en"), "3 engines");
    assert.equal(i18n.intlLocale("en"), "en-US");
    assert.equal(i18n.intlLocale("fr"), "fr-FR");

    i18n.observeTranslations(dom.window.document);
    const dynamic = dom.window.document.createElement("span");
    dynamic.textContent = "Nouveau moteur";
    dom.window.document.body.append(dynamic);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(dynamic.textContent, "New engine");

    // Switch back to French: exact original strings restored.
    i18n.saveLanguage("fr", dom.window.document);
    assert.equal(dom.window.document.documentElement.lang, "fr");
    assert.equal(dom.window.document.getElementById("title").textContent, "Paramètres");
    assert.equal(dom.window.document.getElementById("btn").textContent, "Importer un Pack ou un Thème");
    assert.equal(dom.window.document.getElementById("search").getAttribute("placeholder"), "Rechercher dans toutes les archives");
    assert.equal(dom.window.document.getElementById("count").textContent, "1 plugin · 1 actif");
  } finally {
    globalThis.localStorage = prev.localStorage;
    globalThis.document = prev.document;
    dom.window.close();
  }
});
