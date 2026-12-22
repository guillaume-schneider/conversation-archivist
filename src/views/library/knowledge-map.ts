import { statusLabels, type Fil } from "../../data/fils";
import type { ArchiveSummary } from "../../data/schema";
import { plural } from "../../shared/format";
import { providerNames } from "../export/ai-exporter";
import type { BrinRow } from "./brin-list";

/**
 * « Carte », in « Connaissances »: the fils, the brins they rest on, and the conversations those
 * come from, drawn as a map. Laid out once by a small force simulation (no library), then moved
 * by hand: the map dragged, zoomed with the wheel, a node dragged; pointed at, a node and its
 * neighbours stand out; clicked (or Entrée), it opens where it is worked on.
 *
 * Drawn as a living graph: the nodes drift into place, follow a node dragged and settle again;
 * small points sized by their links, the fils haloed, thin links, a dotted paper behind; the names
 * of the brins and the conversations come with the zoom. Without motion, it is drawn settled.
 */

export interface KnowledgeMap {
  brins: BrinRow[];
  fils: Fil[];
  openFil(id: string): void;
  openBrin(row: BrinRow): void;
  openArchive(key: string): void;
}

type Kind = "fil" | "brin" | "conversation";

interface MapNode {
  id: string;
  kind: Kind;
  label: string;
  detail: string;
  status?: string;
  provider?: string;
  open(): void;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Held under the pointer: the simulation leaves it there. */
  held?: boolean;
}

interface MapEdge { from: MapNode; to: MapNode; kind: "source" | "origin" | "relation" }

const SVG = "http://www.w3.org/2000/svg";
const CHARGE: Record<Kind, number> = { fil: 3.4, brin: 1.1, conversation: 1.8 };
const LENGTH: Record<MapEdge["kind"], number> = { source: 90, origin: 56, relation: 180 };
const SHOWN_KEY = "archivist.map.conversations";

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}

/** The nodes and the links between them: the fils, their brins, every brin's conversation. */
export function mapGraph(map: KnowledgeMap, conversations = true): { nodes: MapNode[]; edges: MapEdge[] } {
  const nodes = new Map<string, MapNode>();
  const edges: MapEdge[] = [];
  const add = (node: Omit<MapNode, "x" | "y" | "vx" | "vy">) => {
    const known = nodes.get(node.id);
    if (known) return known;
    const made = { ...node, x: 0, y: 0, vx: 0, vy: 0 };
    nodes.set(node.id, made);
    return made;
  };
  const brinNode = new Map<string, MapNode>();
  for (const row of map.brins) {
    const id = row.summary.key + "/" + row.brin.id;
    const node = add({
      id: "b:" + id, kind: "brin", label: shorten(row.brin.quote.exact, 60),
      detail: "Brin · « " + shorten(row.brin.quote.exact, 160) + " »" + (row.brin.note ? " — " + shorten(row.brin.note, 100) : ""),
      open: () => map.openBrin(row)
    });
    brinNode.set(id, node);
    if (conversations) edges.push({ from: node, to: conversationNode(row.summary), kind: "origin" });
  }
  function conversationNode(summary: ArchiveSummary): MapNode {
    return add({
      id: "c:" + summary.key, kind: "conversation", label: shorten(summary.title, 40),
      detail: "Conversation · " + summary.title + " (" + (providerNames[summary.provider] ?? summary.provider) + ")",
      provider: summary.provider, open: () => map.openArchive(summary.key)
    });
  }
  const filNode = new Map<string, MapNode>();
  for (const fil of map.fils) {
    if (fil.status === "replaced" || fil.status === "dropped") continue;
    filNode.set(fil.id, add({
      id: "f:" + fil.id, kind: "fil", label: shorten(fil.statement, 48), status: fil.status,
      detail: "Fil " + statusLabels[fil.status].toLowerCase() + " · " + shorten(fil.statement, 200) + " · " + plural(fil.sources.length, "brin"),
      open: () => map.openFil(fil.id)
    }));
  }
  for (const fil of map.fils) {
    const node = filNode.get(fil.id);
    if (!node) continue;
    for (const source of fil.sources) {
      const brin = brinNode.get(source.archiveKey + "/" + source.brinId);
      if (brin) edges.push({ from: node, to: brin, kind: "source" });
    }
    for (const relation of fil.relations ?? []) {
      const other = filNode.get(relation.filId);
      if (other) edges.push({ from: node, to: other, kind: "relation" });
    }
  }
  return { nodes: [...nodes.values()], edges };
}

/** Where the nodes start: around a spiral, the fils in the middle (the same map each time). */
function seed(nodes: MapNode[]): void {
  const order: Kind[] = ["fil", "conversation", "brin"];
  const sorted = [...nodes].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  sorted.forEach((node, index) => {
    const angle = index * 2.399963; // the golden angle: evenly spread, never on a line
    const distance = 30 * Math.sqrt(index + 1);
    node.x = Math.cos(angle) * distance;
    node.y = Math.sin(angle) * distance;
    node.vx = node.vy = 0;
  });
}

/** One step of the simulation: the nodes pushed apart, pulled along their links and towards the
 *  middle; `heat`, from 1 down to 0, bounds how far a node may go in a step. */
function step(nodes: MapNode[], edges: MapEdge[], heat: number): void {
  const count = nodes.length;
  for (let i = 0; i < count; i++) {
    const a = nodes[i]!;
    for (let j = i + 1; j < count; j++) {
      const b = nodes[j]!;
      let dx = a.x - b.x, dy = a.y - b.y;
      let distance2 = dx * dx + dy * dy;
      if (distance2 < 0.01) { dx = (i - j) * 0.1; dy = 0.1; distance2 = dx * dx + dy * dy; }
      if (distance2 > 250000) continue;
      const force = 900 * CHARGE[a.kind] * CHARGE[b.kind] / distance2;
      const distance = Math.sqrt(distance2);
      const fx = dx / distance * force, fy = dy / distance * force;
      a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
    }
  }
  for (const edge of edges) {
    const dx = edge.to.x - edge.from.x, dy = edge.to.y - edge.from.y;
    const distance = Math.sqrt(dx * dx + dy * dy) || 1;
    const pull = (distance - LENGTH[edge.kind]) * 0.06;
    const fx = dx / distance * pull, fy = dy / distance * pull;
    edge.from.vx += fx; edge.from.vy += fy; edge.to.vx -= fx; edge.to.vy -= fy;
  }
  const limit = 40 * heat + 2;
  for (const node of nodes) {
    if (node.held) { node.vx = node.vy = 0; continue; }
    node.vx -= node.x * 0.012;
    node.vy -= node.y * 0.012;
    const speed = Math.hypot(node.vx, node.vy);
    if (speed > limit) { node.vx *= limit / speed; node.vy *= limit / speed; }
    node.x += node.vx;
    node.y += node.vy;
    node.vx *= 0.6;
    node.vy *= 0.6;
  }
}

/** How many steps the layout takes: fewer as the map grows, each step costing the square of its nodes. */
function stepsFor(count: number): number {
  return Math.max(60, Math.min(400, Math.floor(3e7 / (count * count))));
}

/** Lays the nodes out at once: seeded, then stepped until they settle. */
export function layout(nodes: MapNode[], edges: MapEdge[]): void {
  seed(nodes);
  if (nodes.length < 2) return;
  const ticks = stepsFor(nodes.length);
  for (let tick = 0; tick < ticks; tick++) step(nodes, edges, 1 - tick / ticks);
}

export function renderKnowledgeMap(box: HTMLElement, map: KnowledgeMap): void {
  let conversations = true;
  try { conversations = localStorage.getItem(SHOWN_KEY) !== "off"; } catch { /* shown */ }
  let stop = () => {};
  const draw = () => {
    stop();
    const { nodes, edges } = mapGraph(map, conversations);
    const frame = document.createElement("div");
    frame.className = "map-frame";
    if (nodes.length) {
      const drawn = canvas(nodes, edges);
      stop = drawn.stop;
      frame.append(drawn.root, counts(nodes));
    } else frame.append(empty());
    box.replaceChildren(bar(), frame);
  };
  const bar = () => {
    const head = document.createElement("div");
    head.className = "map-bar";
    const legend = document.createElement("span");
    legend.className = "map-legend";
    legend.innerHTML = '<span class="map-key fil"></span>Fil <span class="map-key brin"></span>Brin <span class="map-key conversation"></span>Conversation <span class="map-key relation"></span>Relation entre fils';
    const shown = document.createElement("label");
    shown.className = "map-shown";
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = conversations;
    check.addEventListener("change", () => {
      conversations = check.checked;
      try { localStorage.setItem(SHOWN_KEY, conversations ? "on" : "off"); } catch { /* for this time */ }
      draw();
    });
    shown.append(check, " Conversations");
    const center = document.createElement("button");
    center.type = "button";
    center.className = "map-center";
    center.textContent = "Recentrer";
    center.addEventListener("click", () => box.querySelector<SVGSVGElement>(".map-canvas")?.dispatchEvent(new Event("map-fit")));
    const hint = document.createElement("span");
    hint.className = "map-hint";
    hint.textContent = "Glisser pour déplacer · molette pour zoomer · clic pour ouvrir";
    head.append(legend, shown, center, hint);
    return head;
  };
  const counts = (nodes: MapNode[]) => {
    const line = document.createElement("p");
    line.className = "map-counts";
    const of = (kind: Kind) => nodes.filter(node => node.kind === kind).length;
    line.textContent = [plural(of("fil"), "fil"), plural(of("brin"), "brin"), conversations ? plural(of("conversation"), "conversation") : ""].filter(Boolean).join(" · ");
    return line;
  };
  const empty = () => {
    const text = document.createElement("p");
    text.className = "home-empty";
    text.textContent = "Rien à cartographier ici. Retenez des brins dans vos conversations, puis faites-en des fils : la carte montre les fils, les brins qui les appuient et les conversations d’où ils viennent.";
    return text;
  };
  draw();
}

/** A node's size: the fils largest, every node growing with its links. */
function radius(node: MapNode, degree: number): number {
  if (node.kind === "fil") return 7 + 2.4 * Math.sqrt(degree);
  if (node.kind === "conversation") return 4.5 + 1.1 * Math.sqrt(degree);
  return 3.4;
}

function canvas(nodes: MapNode[], edges: MapEdge[]): { root: SVGSVGElement; stop(): void } {
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = svg("svg", { class: "map-canvas", role: "group", "aria-label": "Carte des connaissances" });
  // The paper: dots on a grid, and a light in the middle.
  const defs = svg("defs");
  const dots = svg("pattern", { id: "map-dots", width: 22, height: 22, patternUnits: "userSpaceOnUse" });
  dots.append(svg("circle", { cx: 11, cy: 11, r: 0.9, class: "map-dot" }));
  const light = svg("radialGradient", { id: "map-light", cx: "50%", cy: "45%", r: "65%" });
  light.append(svg("stop", { offset: "0%", class: "map-light-in" }), svg("stop", { offset: "100%", class: "map-light-out" }));
  defs.append(dots, light);
  const paper = svg("rect", { class: "map-paper", x: "-50%", y: "-50%", width: "100%", height: "100%", fill: "url(#map-light)" });
  const grid = svg("rect", { class: "map-grid", x: "-50%", y: "-50%", width: "100%", height: "100%", fill: "url(#map-dots)" });
  const view = svg("g", { class: "map-view" });
  root.append(defs, paper, grid, view);

  // The view box in screen pixels, its origin in the middle: a pixel is a unit at zoom 1.
  let width = 1000, height = 600;
  const size = () => {
    width = root.clientWidth || width;
    height = root.clientHeight || height;
    root.setAttribute("viewBox", [-width / 2, -height / 2, width, height].join(" "));
    for (const rect of [paper, grid]) {
      rect.setAttribute("x", String(-width / 2)); rect.setAttribute("y", String(-height / 2));
      rect.setAttribute("width", String(width)); rect.setAttribute("height", String(height));
    }
  };
  size();
  let zoom = 1, panX = 0, panY = 0;
  // The names of the brins and conversations come once zoomed in well past the whole map's view.
  let overview = 1;
  const place = () => {
    view.setAttribute("transform", "translate(" + panX.toFixed(1) + " " + panY.toFixed(1) + ") scale(" + zoom.toFixed(3) + ")");
    view.style.setProperty("--z", zoom.toFixed(3));
    root.classList.toggle("near-zoom", zoom >= Math.max(1.2, overview * 1.7));
    grid.setAttribute("transform", "translate(" + (panX % 22).toFixed(1) + " " + (panY % 22).toFixed(1) + ")");
  };

  const degree = new Map<MapNode, number>(nodes.map(node => [node, 0]));
  for (const edge of edges) { degree.set(edge.from, degree.get(edge.from)! + 1); degree.set(edge.to, degree.get(edge.to)! + 1); }
  const lines = edges.map(edge => {
    const line = svg("line", { class: "map-edge " + edge.kind });
    view.append(line);
    return line;
  });
  const neighbours = new Map<MapNode, Set<MapNode>>(nodes.map(node => [node, new Set([node])]));
  for (const edge of edges) { neighbours.get(edge.from)!.add(edge.to); neighbours.get(edge.to)!.add(edge.from); }
  const groups = new Map<MapNode, SVGGElement>();
  let pointed: MapNode | undefined;
  const focus = (node?: MapNode) => {
    pointed = node;
    root.classList.toggle("focused", Boolean(node));
    const near = node ? neighbours.get(node)! : undefined;
    for (const [each, group] of groups) {
      group.classList.toggle("near", Boolean(near?.has(each)));
      group.classList.toggle("pointed", each === node);
    }
    edges.forEach((edge, index) => lines[index]!.classList.toggle("near", Boolean(node && (edge.from === node || edge.to === node))));
  };

  // Settled first, out of sight, to fit the view to the map; then, with motion, played from the seed.
  layout(nodes, edges);
  const extent = () => {
    const xs = nodes.map(node => node.x), ys = nodes.map(node => node.y);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  };
  const settled = extent();
  const fitted = (box = extent()) => {
    const spanX = box.maxX - box.minX + 160, spanY = box.maxY - box.minY + 120;
    const scale = Math.min(2, Math.max(0.3, Math.min(width / spanX, height / spanY)));
    overview = scale;
    return { zoom: scale, panX: -(box.maxX + box.minX) / 2 * scale, panY: -(box.maxY + box.minY) / 2 * scale };
  };
  ({ zoom, panX, panY } = fitted(settled));
  place();

  for (const node of nodes) {
    const r = radius(node, degree.get(node)!);
    const group = svg("g", { class: "map-node " + node.kind, tabindex: 0, role: "button", "aria-label": node.detail });
    group.dataset.node = node.id;
    if (node.status) group.dataset.status = node.status;
    if (node.provider) group.dataset.provider = node.provider;
    const title = svg("title");
    title.textContent = node.detail;
    group.append(title);
    if (node.kind === "fil") group.append(svg("circle", { class: "map-halo", r: (r * 2.3).toFixed(1) }));
    group.append(svg("circle", { class: "map-dot-node", r: r.toFixed(1) }));
    const text = svg("text", { class: "map-label", "text-anchor": "middle", dy: (r + 4).toFixed(1) });
    text.textContent = node.label;
    group.append(text);
    group.addEventListener("pointerenter", () => focus(node));
    group.addEventListener("pointerleave", () => { if (!node.held) focus(); });
    group.addEventListener("focus", () => focus(node));
    group.addEventListener("blur", () => focus());
    group.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); node.open(); }
    });
    // A press: dragged, the node follows and its neighbours with it; let go where pressed, it opens.
    group.addEventListener("pointerdown", event => {
      event.stopPropagation();
      const start = { x: event.clientX, y: event.clientY, nx: node.x, ny: node.y };
      let moved = false;
      group.setPointerCapture?.(event.pointerId);
      const drag = (next: PointerEvent) => {
        const dx = next.clientX - start.x, dy = next.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        node.held = true;
        root.classList.add("dragging");
        node.x = start.nx + dx / zoom;
        node.y = start.ny + dy / zoom;
        wake(0.35);
      };
      const drop = () => {
        group.removeEventListener("pointermove", drag);
        group.removeEventListener("pointerup", drop);
        group.removeEventListener("pointercancel", drop);
        root.classList.remove("dragging");
        if (!moved) return node.open();
        node.held = false;
        wake(0.25);
        if (pointed !== node) focus();
      };
      group.addEventListener("pointermove", drag);
      group.addEventListener("pointerup", drop);
      group.addEventListener("pointercancel", drop);
    });
    groups.set(node, group);
    view.append(group);
  }

  const render = () => {
    edges.forEach((edge, index) => {
      const line = lines[index]!;
      line.setAttribute("x1", edge.from.x.toFixed(1)); line.setAttribute("y1", edge.from.y.toFixed(1));
      line.setAttribute("x2", edge.to.x.toFixed(1)); line.setAttribute("y2", edge.to.y.toFixed(1));
    });
    for (const [node, group] of groups) group.setAttribute("transform", "translate(" + node.x.toFixed(1) + " " + node.y.toFixed(1) + ")");
  };

  // The simulation runs as long as it has heat, a few steps a frame, then rests.
  let heat = 0, frame = 0, stopped = false;
  const total = stepsFor(nodes.length);
  const tick = () => {
    frame = 0;
    if (stopped || !root.isConnected) return;
    for (let n = 0; n < 3 && heat > 0.02; n++) { step(nodes, edges, heat); heat -= 1 / total; }
    render();
    if (heat > 0.02) frame = requestAnimationFrame(tick);
  };
  const wake = (to: number) => {
    heat = Math.max(heat, to);
    if (still) { while (heat > 0.02) { step(nodes, edges, heat); heat -= 1 / total; } render(); return; }
    if (!frame && typeof requestAnimationFrame === "function") frame = requestAnimationFrame(tick);
    else if (typeof requestAnimationFrame !== "function") render();
  };
  if (still || typeof requestAnimationFrame !== "function") render();
  else {
    seed(nodes);
    render();
    root.classList.add("arriving");
    heat = 1;
    frame = requestAnimationFrame(tick);
  }

  // The map dragged by its background, zoomed by the wheel around the pointer, fitted again on demand.
  root.addEventListener("pointerdown", event => {
    const start = { x: event.clientX, y: event.clientY, panX, panY };
    root.setPointerCapture?.(event.pointerId);
    root.classList.add("panning");
    const drag = (next: PointerEvent) => {
      panX = start.panX + next.clientX - start.x;
      panY = start.panY + next.clientY - start.y;
      place();
    };
    const drop = () => {
      root.classList.remove("panning");
      root.removeEventListener("pointermove", drag);
      root.removeEventListener("pointerup", drop);
      root.removeEventListener("pointercancel", drop);
    };
    root.addEventListener("pointermove", drag);
    root.addEventListener("pointerup", drop);
    root.addEventListener("pointercancel", drop);
  });
  root.addEventListener("wheel", event => {
    event.preventDefault();
    const rect = root.getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2, y = event.clientY - rect.top - rect.height / 2;
    const next = Math.min(5, Math.max(0.2, zoom * Math.exp(-event.deltaY * 0.0015)));
    // The point under the pointer stays under it.
    panX = x - (x - panX) * next / zoom;
    panY = y - (y - panY) * next / zoom;
    zoom = next;
    place();
  }, { passive: false });
  root.addEventListener("map-fit", () => {
    const target = fitted();
    if (still || typeof requestAnimationFrame !== "function") { ({ zoom, panX, panY } = target); return place(); }
    const from = { zoom, panX, panY };
    const began = performance.now();
    const glide = (now: number) => {
      const t = Math.min(1, (now - began) / 380);
      const ease = 1 - Math.pow(1 - t, 3);
      zoom = from.zoom + (target.zoom - from.zoom) * ease;
      panX = from.panX + (target.panX - from.panX) * ease;
      panY = from.panY + (target.panY - from.panY) * ease;
      place();
      if (t < 1) requestAnimationFrame(glide);
    };
    requestAnimationFrame(glide);
  });
  if (typeof ResizeObserver === "function") {
    // Its real size known once in the page: fitted to it the first time, kept as moved after.
    let first = true;
    const watch = new ResizeObserver(() => {
      size();
      if (first && root.clientWidth) { first = false; ({ zoom, panX, panY } = fitted(heat > 0.02 ? settled : extent())); }
      place();
    });
    queueMicrotask(() => watch.observe(root));
  }
  return { root, stop: () => { stopped = true; if (frame) cancelAnimationFrame(frame); } };
}
