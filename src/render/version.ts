/**
 * The rendering's version (docs/architecture.md): raise it when a translator, the document's
 * schema (the sanitizer) or a component changes what it makes. Apart from render.ts, so that
 * what only needs the number (the store, the service worker) does not load the rendering.
 */
// 2: tiles and gaps of ChatGPT's layouts, connector lines stretched to their boxes, icon sizes.
// 3: a question typed in Markdown is shown formatted, its typed text kept for its copies.
export const RENDER_VERSION = 3;
