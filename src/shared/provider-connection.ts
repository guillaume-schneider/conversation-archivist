import { siteForOrigin } from "./web-providers";

export type ConnectionStatus = "connected" | "login" | "verification" | "unavailable" | "unknown";

export interface ConnectionResult {
  status: ConnectionStatus;
  detail: string;
  /** Evidence read from the visible page, without retaining account data. */
  ready?: boolean;
  account?: boolean;
}

/** Sign-in redirects can be outside the extension's supported pages. */
export function connectionRedirect(address: string): ConnectionResult | undefined {
  const url = URL.parse(address);
  if (!url) return;
  if ((["accounts.google.com", "auth.openai.com", "auth0.openai.com"].includes(url.hostname) || siteForOrigin(url.origin)) &&
      /\/(?:challenge|captcha|verify|verification)(?:\/|$)/i.test(url.pathname)) {
    return { status: "verification", detail: "Le site demande une vérification de sécurité." };
  }
  if (url.hostname === "accounts.google.com" || url.hostname === "auth.openai.com" || url.hostname === "auth0.openai.com" ||
      (siteForOrigin(url.origin) && /^\/(?:login|signin|sign-in|sign_in|signup|sign-up|sign_up|auth\/login)(?:\/|$)/i.test(url.pathname))) {
    return { status: "login", detail: "Le site demande une connexion au compte." };
  }
  if (url.protocol === "chrome-error:") return { status: "unavailable", detail: "Le navigateur n’a pas pu charger le site." };
}
