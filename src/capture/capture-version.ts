import type { ArchivedMessage, Provider } from "../data/schema";

/**
 * What a capture of each site keeps has grown over time. Each change that lets a message be
 * archived better is listed here with the messages it concerns; a message captured before it,
 * and concerned, is outdated: an update captures it again even if its text is unchanged
 * (mergeArchive), and the page counts it as not yet archived until then.
 *
 * Only the capture's own changes belong here: something read in the page that was not before.
 * A better translation of what is kept raises RENDER_VERSION (render/render.ts) instead, and
 * reaches every archive without going back to the sites.
 *
 * To add one: raise the site's version and describe which archived messages it improves,
 * from what they hold (their rawHtml, the page's own markup, their page data), so that only
 * those are captured again.
 */

/** Captured before the page's markup was kept (MARKUP_FORMAT): rendered once, for good. */
const kept = (message: ArchivedMessage) => message.markup !== "xhtml";

const CHANGES: Record<Provider, Array<{ version: number; concerns: (message: ArchivedMessage) => boolean }>> = {
  chatgpt: [
    // 2026-12: a laid out reply read with its description (simulators, sources).
    { version: 2, concerns: (message) => /data-d-component|data-dil-source-message-id/.test(message.rawHtml ?? "") },
    // A reply laid out by ChatGPT, captured without its description (the page script was not in
    // the tab, opened before the extension was reloaded): one more try, with it.
    { version: 3, concerns: (message) => /data-dil-source-message-id/.test(message.rawHtml ?? "") && !/data-brinfolio-dil/.test(message.rawHtml ?? "") && !message.page?.layouts },
    // A reply archived as ChatGPT's Markdown fallback, shown while its layout loads (the
    // LAYOUT_FALLBACK warning marks those known to be): captured again, drawn this time.
    { version: 4, concerns: (message) => message.warnings?.includes("LAYOUT_FALLBACK") ?? false },
    // Versions 5 to 7 were translations, captured again when nothing was rendered twice: their
    // replies are older than 8, which covers them.
    // The page's markup kept as XHTML, with its data apart (message.page): every older capture.
    { version: 8, concerns: kept }
  ],
  claude: [
    // Version 2 was a translation (citation pills). The page's markup kept as XHTML.
    { version: 3, concerns: kept }
  ],
  deepseek: [],
  perplexity: [],
  mistral: [],
  // Read from its session files (capture/agents), never from a page: nothing to capture again.
  "claude-code": [],
  codex: [],
  // Written here from what the moteurs answered: nothing to capture.
  brinfolio: [],
  gemini: [
    // Version 2 was a translation (source chips, follow-ups). The page's markup kept as XHTML.
    { version: 3, concerns: kept }
  ]
};

/**
 * How a new capture of an archived message compares, beyond its text: "better" when it holds
 * what the archived one lacks, "worse" when it lost it. On ChatGPT, a reply drawn with its
 * layout against its Markdown fallback (shown while the layout loads, with « Current value
 * unavailable » for its sliders): the same message either way, never an edit.
 */
export function compareCapture(provider: Provider, archived: ArchivedMessage, captured: ArchivedMessage): "better" | "worse" | undefined {
  if (provider !== "chatgpt" || archived.role !== "assistant") return undefined;
  const drawn = (message: ArchivedMessage) => /data-dil-source-message-id/.test(message.rawHtml ?? "");
  if (drawn(archived) && !drawn(captured)) return "worse";
  if (!drawn(archived) && drawn(captured)) return "better";
  return undefined;
}

/** The version of a capture made now: written on each message captured. */
export function captureVersion(provider: Provider): number {
  return Math.max(1, ...CHANGES[provider].map((change) => change.version));
}

/** Whether a later capture would keep this archived message better than it is. */
export function isOutdated(provider: Provider, message: ArchivedMessage): boolean {
  const captured = message.capture ?? 1;
  return CHANGES[provider].some((change) => change.version > captured && change.concerns(message));
}
