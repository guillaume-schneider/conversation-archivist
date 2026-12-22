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
}

interface MapEdge { from: MapNode; to: MapNode; kind: "source" | "origin" | "relation" }

const SVG = "http://www.w3.org/2000/svg";
const RADIUS: Record<Kind, number> = { fil: 15, brin: 6, conversation: 9 };
const CHARGE: Record<Kind, number> = { fil: 3.2, brin: 0.8, conversation: 1.6 };
const LENGTH: Record<MapEdge["kind"], number> = { source: 80, origin: 46, relation: 170 };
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

/** Lays the nodes out: placed around a spiral (the same map each time), then pushed apart,
 *  pulled along their links and towards the middle until they settle. */
export function layout(nodes: MapNode[], edges: MapEdge[]): void {
  const order: Kind[] = ["fil", "conversation", "brin"];
  const sorted = [...nodes].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  sorted.forEach((node, index) => {
    const angle = index * 2.399963; // the golden angle: evenly spread, never on a line
    const distance = 30 * Math.sqrt(index + 1);
    node.x = Math.cos(angle) * distance;
    node.y = Math.sin(angle) * distance;
  });
  const count = nodes.length;
  if (count < 2) return;
  const ticks = Math.max(60, Math.min(400, Math.floor(3e7 / (count * count))));
  for (let tick = 0; tick < ticks; tick++) {
    const heat = 1 - tick / ticks;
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
    for (const node of nodes) {
      node.vx -= node.x * 0.012;
      node.vy -= node.y * 0.012;
      const speed = Math.hypot(node.vx, node.vy);
      const limit = 40 * heat + 2;
      if (speed > limit) { node.vx *= limit / speed; node.vy *= limit / speed; }
      node.x += node.vx;
      node.y += node.vy;
      node.vx *= 0.6;
      node.vy *= 0.6;
    }
  }
}

export function renderKnowledgeMap(box: HTMLElement, map: KnowledgeMap): void {
  let conversations = true;
  try { conversations = localStorage.getItem(SHOWN_KEY) !== "off"; } catch { /* shown */ }
  const draw = () => {
    const { nodes, edges } = mapGraph(map, conversations);
    box.replaceChildren(bar(), nodes.length ? canvas(nodes, edges) : empty());
  };
  const bar = () => {
    const head = document.createElement("div");
    head.className = "map-bar";
    const legend = document.createElement("span");
    legend.className = "map-legend";
    legend.innerHTML = '<span class="map-key fil"></span>Fil <span class="map-key brin"></span>Brin <span class="map-key conversation"></span>Conversation <span class="map-key relation"></span>Relation entre fils';
    const shown = document.createElement("label");
    shown.className = "map-shown";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = conversations;
    box.addEventListener("change", () => {
      conversations = box.checked;
      try { localStorage.setItem(SHOWN_KEY, conversations ? "on" : "off"); } catch { /* for this time */ }
      draw();
    });
    shown.append(box, " Conversations");
    const center = document.createElement("button");
    center.type = "button";
    center.className = "map-center";
    center.textContent = "Recentrer";
    center.addEventListener("click", () => draw());
    const hint = document.createElement("span");
    hint.className = "map-hint";
    hint.textContent = "Glisser pour déplacer · molette pour zoomer · clic pour ouvrir";
    head.append(legend, shown, center, hint);
    return head;
  };
  const empty = () => {
    const text = document.createElement("p");
    text.className = "home-empty";
    text.textContent = "Rien à cartographier ici. Retenez des brins dans vos conversations, puis faites-en des fils : la carte montre les fils, les brins qui les appuient et les conversations d’où ils viennent.";
    return text;
  };
  draw();
}

function canvas(nodes: MapNode[], edges: MapEdge[]): SVGSVGElement {
  layout(nodes, edges);
  const xs = nodes.map(node => node.x), ys = nodes.map(node => node.y);
  const pad = 60;
  const [minX, maxX, minY, maxY] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...ys) - pad, Math.max(...ys) + pad];
  const root = svg("svg", { class: "map-canvas", viewBox: [minX, minY, maxX - minX, maxY - minY].join(" "), role: "group", "aria-label": "Carte des connaissances" });
  const view = svg("g");
  root.append(view);
  let zoom = 1, panX = 0, panY = 0;
  const place = () => view.setAttribute("transform", "translate(" + panX + " " + panY + ") scale(" + zoom + ")");

  const lines = edges.map(edge => {
    const line = svg("line", { class: "map-edge " + edge.kind });
    view.append(line);
    return line;
  });
  const drawEdges = () => edges.forEach((edge, index) => {
    const line = lines[index]!;
    line.setAttribute("x1", edge.from.x.toFixed(1)); line.setAttribute("y1", edge.from.y.toFixed(1));
    line.setAttribute("x2", edge.to.x.toFixed(1)); line.setAttribute("y2", edge.to.y.toFixed(1));
  });
  drawEdges();

  const neighbours = new Map<MapNode, Set<MapNode>>(nodes.map(node => [node, new Set([node])]));
  for (const edge of edges) { neighbours.get(edge.from)!.add(edge.to); neighbours.get(edge.to)!.add(edge.from); }
  const groups = new Map<MapNode, SVGGElement>();
  const focus = (node?: MapNode) => {
    root.classList.toggle("focused", Boolean(node));
    const near = node ? neighbours.get(node)! : undefined;
    for (const [each, group] of groups) group.classList.toggle("near", Boolean(near?.has(each)));
    edges.forEach((edge, index) => lines[index]!.classList.toggle("near", Boolean(node && (edge.from === node || edge.to === node))));
  };

  for (const node of nodes) {
    const group = svg("g", { class: "map-node " + node.kind, tabindex: 0, role: "button", "aria-label": node.detail });
    group.dataset.node = node.id;
    if (node.status) group.dataset.status = node.status;
    if (node.provider) group.dataset.provider = node.provider;
    const title = svg("title");
    title.textContent = node.detail;
    group.append(title, svg("circle", { r: RADIUS[node.kind] }));
    const text = svg("text", { class: "map-label", y: RADIUS[node.kind] + 13, "text-anchor": "middle" });
    text.textContent = node.label;
    group.append(text);
    const move = () => group.setAttribute("transform", "translate(" + node.x.toFixed(1) + " " + node.y.toFixed(1) + ")");
    move();
    group.addEventListener("pointerenter", () => focus(node));
    group.addEventListener("pointerleave", () => focus());
    group.addEventListener("focus", () => focus(node));
    group.addEventListener("blur", () => focus());
    group.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); node.open(); }
    });
    // A press: dragged, the node follows; let go where it was pressed, it opens.
    group.addEventListener("pointerdown", event => {
      event.stopPropagation();
      const start = { x: event.clientX, y: event.clientY, nx: node.x, ny: node.y };
      const scale = unitsPerPixel(root) / zoom;
      let moved = false;
      group.setPointerCapture?.(event.pointerId);
      const drag = (next: PointerEvent) => {
        const dx = next.clientX - start.x, dy = next.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        node.x = start.nx + dx * scale;
        node.y = start.ny + dy * scale;
        move();
        drawEdges();
      };
      const drop = () => {
        group.removeEventListener("pointermove", drag);
        group.removeEventListener("pointerup", drop);
        group.removeEventListener("pointercancel", drop);
        if (!moved) node.open();
      };
      group.addEventListener("pointermove", drag);
      group.addEventListener("pointerup", drop);
      group.addEventListener("pointercancel", drop);
    });
    groups.set(node, group);
    view.append(group);
  }

  // The map dragged by its background, zoomed by the wheel around the pointer.
  root.addEventListener("pointerdown", event => {
    const start = { x: event.clientX, y: event.clientY, panX, panY };
    const scale = unitsPerPixel(root);
    root.setPointerCapture?.(event.pointerId);
    root.classList.add("panning");
    const drag = (next: PointerEvent) => {
      panX = start.panX + (next.clientX - start.x) * scale;
      panY = start.panY + (next.clientY - start.y) * scale;
      place();
    };
    const drop = () => {
      root.classList.remove("panning");
      root.removeEventListener("pointermove", drag);
      root.removeEventListener("pointerup", drop);
    };
    root.addEventListener("pointermove", drag);
    root.addEventListener("pointerup", drop);
  });
  root.addEventListener("wheel", event => {
    event.preventDefault();
    const point = pointIn(root, event.clientX, event.clientY);
    const next = Math.min(4, Math.max(0.25, zoom * Math.exp(-event.deltaY * 0.0015)));
    // The point under the pointer stays under it.
    panX = point.x - (point.x - panX) * next / zoom;
    panY = point.y - (point.y - panY) * next / zoom;
    zoom = next;
    place();
  }, { passive: false });
  place();
  return root;
}

/** How many map units a screen pixel is worth, at zoom 1. */
function unitsPerPixel(root: SVGSVGElement): number {
  const box = root.viewBox.baseVal;
  const width = root.clientWidth || root.getBoundingClientRect?.().width || 0;
  const height = root.clientHeight || root.getBoundingClientRect?.().height || 0;
  if (!box || !width || !height) return 1;
  return Math.max(box.width / width, box.height / height);
}

/** A screen point, in the map's units (before its pan and zoom). */
function pointIn(root: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number } {
  const box = root.viewBox.baseVal;
  const rect = root.getBoundingClientRect();
  const scale = unitsPerPixel(root);
  // The view box is centred in the element (preserveAspectRatio: xMidYMid meet).
  const x = box.x + (clientX - rect.left - (rect.width - box.width / scale) / 2) * scale;
  const y = box.y + (clientY - rect.top - (rect.height - box.height / scale) / 2) * scale;
  return { x, y };
}
