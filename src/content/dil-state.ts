/**
 * Runs in ChatGPT's page itself, where its React state can be read: the content script cannot.
 *
 * A reply laid out by ChatGPT (a diagram, a simulator with sliders) is drawn from a description
 * the model wrote: its source, the values its sliders hold now, and the sources its pills cite.
 * None of it is in the page's markup. On the content script's request (the « brinfolio:dil »
 * event, delivered at once), each such reply's container gets them in a data-brinfolio-dil
 * attribute, which the capture reads with the rest of the reply.
 *
 * Nothing is run here or later: the source is read as text, and only its slider bounds and
 * arithmetic formulas are kept (see normalizeWidgets). No network call. If ChatGPT stores this
 * elsewhere one day, nothing is written, and the capture shows the values as they were.
 */
const ATTRIBUTE = "data-brinfolio-dil";

interface DilReference {
  model_dil_v2?: {
    code?: unknown;
    constants?: Record<string, unknown>;
    appData?: { opGenui?: { componentResults?: Record<string, { state?: { items?: unknown } }> } };
  };
  view_state?: Record<string, unknown>;
}

function reference(element: Element): DilReference | undefined {
  const key = Object.keys(element).find((name) => name.startsWith("__reactFiber"));
  let fiber = key ? (element as unknown as Record<string, { memoizedProps?: Record<string, unknown>; return?: unknown }>)[key] : undefined;
  for (let depth = 0; fiber && depth < 40; depth++) {
    const props = fiber.memoizedProps;
    if (props && typeof props.widgetRefId === "string" && props.reference && typeof props.reference === "object") {
      return props.reference as DilReference;
    }
    fiber = fiber.return as typeof fiber;
  }
  return undefined;
}

/** The values the sliders hold now, by their state key. */
function viewState(view: Record<string, unknown> | undefined): Record<string, number> {
  const state: Record<string, number> = {};
  for (const scope of Object.values(view ?? {})) {
    if (!scope || typeof scope !== "object") continue;
    for (const [name, value] of Object.entries(scope)) if (typeof value === "number" && Number.isFinite(value)) state[name] = value;
  }
  return state;
}

/** The sources of each Cite in the source, in its order. */
type Source = { url: string; title: string; label: string; date?: string };

function cites(code: string, model: NonNullable<DilReference["model_dil_v2"]>): Source[][] {
  const results = model.appData?.opGenui?.componentResults ?? {};
  const list: Source[][] = [];
  for (const match of code.matchAll(/__dil\.jsx\(Cite,\{[^}]*?"__resolutionId":(?:__dilConstants\["(\d+)"\]|"([^"]+)")/g)) {
    const id = match[1] !== undefined ? model.constants?.[match[1]] : match[2];
    const items = typeof id === "string" ? results[id]?.state?.items : undefined;
    list.push((Array.isArray(items) ? items : []).flatMap((item: Record<string, unknown>) =>
      typeof item?.url === "string" && /^https?:\/\//.test(item.url)
        ? [{
            url: item.url, title: String(item.title ?? ""), label: String(item.source_label ?? ""),
            // What ChatGPT shows under it: « July 15, 2026 ».
            ...(typeof item.metadata_label === "string" && item.metadata_label ? { date: item.metadata_label } : {})
          }]
        : []));
  }
  return list;
}

// Loaded by the manifest, and again by the popup in a tab opened before the extension was
// reloaded: the last one loaded answers, so that a newer version replaces the one in the tab.
const LOADED = "__brinfolioDilState";
const scope = window as unknown as Record<string, unknown>;
const previous = scope[LOADED];
if (typeof previous === "function") document.removeEventListener("brinfolio:dil", previous as EventListener);
scope[LOADED] = annotate;
document.addEventListener("brinfolio:dil", annotate);

/**
 * Marks the replies shown as their Markdown fallback while their layout loads: they sit under
 * the same description as the drawn layout, but without its container. The capture waits for
 * them to be drawn (chatgpt-thread.ts, layoutsDrawn) rather than archive the fallback.
 */
const LOADING = "data-brinfolio-dil-loading";

function markLoading(): void {
  for (const marked of Array.from(document.querySelectorAll("[" + LOADING + "]"))) marked.removeAttribute(LOADING);
  const seen = new Set<Element>();
  for (const paragraph of Array.from(document.querySelectorAll(".markdown-prose-text"))) {
    const root = paragraph.parentElement;
    if (!root || seen.has(root) || root.closest("[data-dil-source-message-id]")) continue;
    seen.add(root);
    try {
      if (typeof reference(root)?.model_dil_v2?.code === "string") root.setAttribute(LOADING, "");
    } catch {
      // Not a reply's fallback after all: left alone.
    }
  }
}

function annotate(): void {
  markLoading();
  for (const container of Array.from(document.querySelectorAll("[data-dil-source-message-id]"))) {
    try {
      const found = reference(container);
      const model = found?.model_dil_v2;
      if (!model || typeof model.code !== "string") continue;
      container.setAttribute(ATTRIBUTE, JSON.stringify({
        code: model.code,
        state: viewState(found.view_state),
        cites: cites(model.code, model)
      }));
    } catch {
      // A reply whose description cannot be read keeps the values it shows.
    }
  }
}
