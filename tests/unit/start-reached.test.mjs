import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

/**
 * An update stops at the archived messages only once the archive is known to hold the thread
 * from its start (StoredArchive.readFromStart): a ChatGPT sweep says so when it stalled at the
 * oldest end, never when it stopped at archived messages.
 */
test("a ChatGPT sweep says it reached the thread's start only when it stalled at its oldest end", async t => {
  const page = new JSDOM(`<div data-app-action-timeline-scroll>
    <div data-turn-key="t1"><div data-chatgpt-search-unit-key="t1:0:user">Q1</div></div>
  </div>`, { url: "https://chatgpt.com/c/test" }).window;
  const saved = Object.fromEntries(["document", "Node", "CustomEvent", "MutationObserver", "getComputedStyle"].map(name => [name, globalThis[name]]));
  Object.assign(globalThis, {
    document: page.document, Node: page.Node, CustomEvent: page.CustomEvent,
    MutationObserver: page.MutationObserver, getComputedStyle: page.getComputedStyle.bind(page)
  });
  t.after(() => { Object.assign(globalThis, saved); page.close(); });
  const { sweepTimeline } = await loadModule("src/capture/chatgpt/thread.ts");

  const scroller = page.document.querySelector("[data-app-action-timeline-scroll]");
  Object.defineProperties(scroller, { clientHeight: { value: 250 }, scrollHeight: { value: 1250 } });
  scroller.scrollTo = ({ top }) => { scroller.scrollTop = Math.max(0, Math.min(1000, top)); };
  const signal = new AbortController().signal;

  const whole = await sweepTimeline(scroller, () => false, signal);
  assert.equal(whole.startReached, true);
  assert.match(whole.reason, /n’a plus avancé/);

  const joined = await sweepTimeline(scroller, () => true, signal);
  assert.equal(joined.startReached, undefined, "stopped at archived messages: the start was not seen");
  assert.match(joined.reason, /Raccordé/);

  const stopped = new AbortController();
  stopped.abort();
  assert.equal((await sweepTimeline(scroller, () => false, stopped.signal)).startReached, undefined);
});
