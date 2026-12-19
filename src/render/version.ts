/**
 * The rendering's version (docs/architecture.md): raise it when a translator, the document's
 * schema (the sanitizer) or a component changes what it makes. Apart from render.ts, so that
 * what only needs the number (the store, the service worker) does not load the rendering.
 */
export const RENDER_VERSION = 1;
