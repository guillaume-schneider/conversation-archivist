import assert from "node:assert/strict";
import { before, test } from "node:test";
import { JSDOM } from "jsdom";
import { build } from "vite";

let liveWriter;
before(async () => {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/views/library/live-writer.ts", preserveEntrySignatures: "strict", output: { format: "es" } } }
  });
  ({ liveWriter } = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64")));
});

/** A page whose frames are run by hand, its text's end placed where the test says. */
function setUp() {
  const window = new JSDOM("<body><section></section></body>", { pretendToBeVisual: true }).window;
  const section = window.document.querySelector("section");
  const frames = [];
  let time = 0;
  const scrolled = [];
  window.scrollBy = (x, y) => scrolled.push(y);
  let end = 0;
  window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 0, bottom: end, left: 0, right: 0, width: 0, height: end });
  const run = (count, step = 16) => {
    for (let n = 0; n < count && frames.length; n++) {
      time += step;
      frames.shift()(time);
    }
  };
  return { window, section, frames, run, scrolled, setEnd: value => { end = value; } };
}

test("a reply is woven at a steady pace that catches up with what came, its new words in drying ink", () => {
  const { section, frames, run } = setUp();
  const writer = liveWriter(section, { frame: callback => frames.push(callback), instant: false, minRate: 100, catchUp: 1 });
  const text = "Bonjour, voici une réponse assez longue pour être dévoilée en plusieurs images.";
  writer.write(text);
  run(1, 100);
  const first = section.textContent.length;
  assert.ok(first > 0 && first < text.length, "a part of it at the first frame");
  assert.ok(section.classList.contains("live-weaving"), "the thread woven down its margin");
  const inked = section.querySelector("p > .live-ink");
  assert.ok(inked && /^-?\d+ms$/.test(inked.style.animationDelay), "the words just written in ink, drying from when they came");
  run(10, 100);
  const later = section.textContent.length;
  assert.ok(later > first, "more at each frame");
  run(100, 100);
  assert.equal(section.textContent, text, "all of it once caught up");
  const delays = Array.from(section.querySelectorAll(".live-ink"), span => parseInt(span.style.animationDelay, 10));
  assert.ok(delays.length > 1 && delays[0] < delays[delays.length - 1], "the words written first, further into their drying: " + delays);
  assert.equal(frames.length, 0, "no frame asked for once caught up");
  // The rest of the reply comes: formatted as Markdown, shown on from where it stood.
  writer.write(text + "\n\n**Fin.**");
  run(100, 100);
  assert.equal(section.querySelector("strong").textContent, "Fin.");
  writer.finish("<p>Réponse <em>finale</em></p>");
  run(100, 100);
  assert.equal(section.innerHTML, "<p>Réponse <em>finale</em></p>", "the site's own HTML once done");
  assert.ok(section.classList.contains("live-knotted") && !section.classList.contains("live-weaving"), "the thread tied off");
});

test("the page follows the end being written, until the person scrolls up, and again once back at it", () => {
  const { window, section, frames, run, scrolled, setEnd } = setUp();
  const writer = liveWriter(section, { frame: callback => frames.push(callback), instant: false, limit: () => 500 });
  setEnd(800);
  writer.write("Une ligne.");
  run(1);
  assert.ok(scrolled.length === 1 && scrolled[0] > 0 && scrolled[0] < 300, "a part of the way at each frame: eased");
  window.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -40 }));
  scrolled.length = 0;
  writer.write("Une ligne.\n\nUne autre.");
  run(50);
  assert.deepEqual(scrolled, [], "the person reads above: the page stays");
  setEnd(480);
  window.dispatchEvent(new window.Event("scroll"));
  setEnd(700);
  writer.write("Une ligne.\n\nUne autre.\n\nEt une troisième.");
  run(1);
  assert.ok(scrolled.length > 0, "back at the end: followed again");
  writer.stop();
});

test("comparison follows only the current answer and preserves a reader's scroll position", () => {
  const { section, frames, run, scrolled, setEnd } = setUp();
  setEnd(2000);
  Object.defineProperties(section, {
    clientHeight: { value: 100 },
    scrollHeight: { get: () => 100 + section.textContent.length }
  });
  const writer = liveWriter(section, { scrollInside: true, instant: true, frame: cb => frames.push(cb) });
  writer.write("a".repeat(80));
  run(1);
  assert.equal(section.scrollTop, 180);
  section.scrollTop = 10;
  writer.write("a".repeat(120));
  run(1);
  assert.equal(section.scrollTop, 10);
  section.scrollTop = 120;
  writer.write("a".repeat(160));
  run(1);
  assert.equal(section.scrollTop, 260);
  assert.deepEqual(scrolled, []);
  writer.stop();
});
