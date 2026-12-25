import "./integrity-dialog.css";
import { auditArchive, compareWithSite, repairArchiveFromSite, type LocalAuditReport, type SiteComparison } from "../../data/integrity";
import type { ArchiveSummary, ConversationArchive, StoredArchive } from "../../data/schema";
import { providerIcon } from "../../shared/provider-icons";
import { providerNames } from "../export/ai-exporter";
import { RefreshSession, held, type InspectOutcome } from "./refresh";

export interface IntegrityDialogDeps {
  summaries: ArchiveSummary[];
  readArchive: (key: string) => Promise<StoredArchive | undefined>;
  saveArchive: (archive: StoredArchive) => Promise<ArchiveSummary>;
  createSession?: () => Pick<RefreshSession, "inspect" | "stop" | "close">;
  onRepaired: (count: number) => Promise<void> | void;
}

interface RowState {
  summary: ArchiveSummary;
  localArchive?: StoredArchive;
  local: LocalAuditReport;
  online: boolean;
  siteComparison?: SiteComparison;
  siteCapture?: ConversationArchive;
  siteError?: string;
  selected: boolean;
  repaired: boolean;
}

const isOnline = (summary: ArchiveSummary) => !held(summary) && summary.provider !== "claude-code";

function severityRank(row: RowState): number {
  if (row.repaired) return 4;
  if (row.siteComparison?.status === "diverged") return 0;
  if (row.local.status === "corrupted" || row.siteComparison?.status === "unsafe" || row.siteError) return 1;
  if (row.local.status === "warning") return 2;
  return 3;
}

/**
 * Opens the integrity audit & report-before-repair dialog:
 * 1. Immediate offline audit of all given archives.
 * 2. Optional live verification against each site (non-destructive complete capture).
 * 3. Explicit user confirmation to repair only selected, safely repairable archives.
 */
export async function openIntegrityDialog(dialog: HTMLDialogElement, deps: IntegrityDialogDeps): Promise<void> {
  const rows: RowState[] = [];
  for (const summary of deps.summaries) {
    const archive = await deps.readArchive(summary.key);
    if (!archive) continue;
    rows.push({
      summary,
      localArchive: archive,
      local: auditArchive(archive),
      online: isOnline(summary),
      selected: false,
      repaired: false
    });
  }

  let runningSession: Pick<RefreshSession, "inspect" | "stop" | "close"> | undefined;
  let repairing = false;
  let onlyIssues = false;
  let progressText = "";

  const single = rows.length === 1;
  const singleRow = single ? rows[0] : undefined;
  const checkLabel = singleRow && singleRow.online
    ? "Vérifier sur " + providerNames[singleRow.summary.provider]
    : single ? "Vérifier sur le site" : "Vérifier sur les sites";

  dialog.className = "integrity-dialog";
  dialog.innerHTML = `
    <div class="integrity-head">
      <h2 id="integrity-title">${single ? "Intégrité de l’archive" : "Intégrité des archives"}</h2>
      <button type="button" class="integrity-close" aria-label="Fermer">×</button>
    </div>
    <p class="integrity-summary" aria-live="polite"></p>
    <div class="integrity-controls">
      <button type="button" class="integrity-check-site">${checkLabel}</button>
      <button type="button" class="integrity-stop" hidden>Arrêter</button>
      <label class="integrity-only-issues"><input type="checkbox" /> Uniquement celles à vérifier</label>
      <span class="integrity-progress" aria-live="polite"></span>
    </div>
    <ul class="integrity-list"></ul>
    <div class="integrity-foot">
      <p class="integrity-note">La réparation remplace les messages par ceux du site en conservant dossiers, tags, titre renommé, brins, mémoire et images déjà enregistrées.</p>
      <button type="button" class="integrity-cancel">Fermer</button>
      <button type="button" class="integrity-repair" disabled>${single ? "Réparer l’archive" : "Réparer la sélection"}</button>
    </div>
  `;
  dialog.setAttribute("aria-labelledby", "integrity-title");

  const summaryEl = dialog.querySelector<HTMLElement>(".integrity-summary")!;
  const checkBtn = dialog.querySelector<HTMLButtonElement>(".integrity-check-site")!;
  const stopBtn = dialog.querySelector<HTMLButtonElement>(".integrity-stop")!;
  const onlyIssuesBox = dialog.querySelector<HTMLInputElement>(".integrity-only-issues input")!;
  const onlyIssuesWrap = dialog.querySelector<HTMLElement>(".integrity-only-issues")!;
  const progressEl = dialog.querySelector<HTMLElement>(".integrity-progress")!;
  const listEl = dialog.querySelector<HTMLUListElement>(".integrity-list")!;
  const repairBtn = dialog.querySelector<HTMLButtonElement>(".integrity-repair")!;
  const closeBtn = dialog.querySelector<HTMLButtonElement>(".integrity-close")!;
  const cancelBtn = dialog.querySelector<HTMLButtonElement>(".integrity-cancel")!;

  const render = (): void => {
    const sorted = [...rows].sort((a, b) => severityRank(a) - severityRank(b));
    const okCount = rows.filter(r => r.local.status === "ok" && !r.siteComparison).length;
    const issueCount = rows.filter(r => r.local.status !== "ok").length;
    const divergedCount = rows.filter(r => r.siteComparison?.status === "diverged" && !r.repaired).length;
    const repairedCount = rows.filter(r => r.repaired).length;
    const selectedCount = rows.filter(r => r.selected && !r.repaired && r.siteComparison?.safeToRepair).length;
    const onlineCount = rows.filter(r => r.online).length;

    const parts = [`${rows.length} archive${rows.length > 1 ? "s" : ""} analysée${rows.length > 1 ? "s" : ""}`];
    if (issueCount) parts.push(`${issueCount} à vérifier en local`);
    else if (okCount === rows.length) parts.push("aucune anomalie locale");
    if (divergedCount) parts.push(`${divergedCount} différente${divergedCount > 1 ? "s" : ""} du site`);
    if (repairedCount) parts.push(`${repairedCount} réparée${repairedCount > 1 ? "s" : ""}`);
    summaryEl.textContent = parts.join(" · ");

    onlyIssuesWrap.hidden = single || issueCount === 0;
    checkBtn.disabled = !!runningSession || repairing || onlineCount === 0;
    stopBtn.hidden = !runningSession;
    progressEl.textContent = progressText;
    repairBtn.disabled = !!runningSession || repairing || selectedCount === 0;
    repairBtn.textContent = single
      ? "Réparer l’archive"
      : selectedCount ? `Réparer la sélection (${selectedCount})` : "Réparer la sélection";

    const items = sorted.map(row => {
      const li = document.createElement("li");
      li.className = "integrity-row";
      li.dataset.key = row.summary.key;

      const canRepair = !row.repaired && !!row.siteComparison?.safeToRepair && !!row.siteCapture;
      if (canRepair && !single) {
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = row.selected;
        box.disabled = !!runningSession || repairing;
        box.setAttribute("aria-label", "Réparer « " + row.summary.title + " »");
        box.addEventListener("change", () => {
          row.selected = box.checked;
          render();
        });
        li.append(box);
      }

      const body = document.createElement("div");
      body.className = "integrity-row-body";

      const top = document.createElement("div");
      top.className = "integrity-row-top";
      top.insertAdjacentHTML("beforeend", providerIcon(row.summary.provider));
      const title = document.createElement("span");
      title.className = "integrity-row-title";
      title.textContent = row.summary.title;
      top.append(title);

      const badge = document.createElement("span");
      badge.className = "integrity-badge";
      if (row.repaired) {
        badge.dataset.kind = "ok";
        badge.textContent = "Réparée";
      } else if (row.siteComparison) {
        if (row.siteComparison.status === "ok") {
          badge.dataset.kind = "ok";
          badge.textContent = "Conforme au site";
        } else if (row.siteComparison.status === "diverged") {
          badge.dataset.kind = "error";
          badge.textContent = "Différences avec le site";
        } else {
          badge.dataset.kind = "warning";
          badge.textContent = "Capture site incomplète";
        }
      } else if (row.siteError) {
        badge.dataset.kind = "warning";
        badge.textContent = "Site inaccessible";
      } else if (row.local.status === "corrupted") {
        badge.dataset.kind = "error";
        badge.textContent = "Corrompue (local)";
      } else if (row.local.status === "warning") {
        badge.dataset.kind = "warning";
        badge.textContent = "À vérifier (local)";
      } else {
        badge.dataset.kind = "ok";
        badge.textContent = "Saine (local)";
      }
      top.append(badge);
      body.append(top);

      const details: string[] = [];
      if (row.local.issues.length) details.push("Local : " + row.local.issues.map(i => i.label).join(", "));
      if (row.siteComparison && row.siteComparison.status !== "ok") {
        details.push(`Site (${row.siteComparison.localCount} local / ${row.siteComparison.siteCount} sur le site) : ${row.siteComparison.summary}`);
      } else if (row.siteError) {
        details.push("Vérification site : " + row.siteError);
      } else if (!row.online) {
        details.push(providerNames[row.summary.provider] + " : archive locale uniquement (pas de site distant)");
      }
      if (details.length) {
        const p = document.createElement("p");
        p.className = "integrity-detail";
        p.textContent = details.join(" · ");
        body.append(p);
      }

      li.append(body);
      return li;
    });

    listEl.replaceChildren(...items);
  };

  onlyIssuesBox.addEventListener("change", () => {
    onlyIssues = onlyIssuesBox.checked;
  });

  checkBtn.addEventListener("click", async () => {
    const targets = rows.filter(r => r.online && !r.repaired && (single || !onlyIssues || r.local.status !== "ok"));
    if (!targets.length) {
      progressText = single ? "Cette archive n’a pas de site distant à vérifier." : "Aucune archive en ligne à vérifier.";
      render();
      return;
    }
    const session = deps.createSession ? deps.createSession() : new RefreshSession();
    runningSession = session;
    progressText = single ? "Connexion au site…" : `0 / ${targets.length} vérifiées…`;
    render();
    let done = 0;
    try {
      for (const row of targets) {
        if (!runningSession) break;
        const outcome: InspectOutcome = await session.inspect(row.summary, step => {
          progressText = single ? step : `${done + 1} / ${targets.length} · ${row.summary.title} — ${step}`;
          progressEl.textContent = progressText;
        });
        if (outcome.status === "stopped") {
          progressText = single ? "Vérification arrêtée." : `Vérification arrêtée (${done} / ${targets.length}).`;
          break;
        }
        done++;
        if (outcome.status === "failed") {
          row.siteError = outcome.reason;
          delete row.siteComparison;
          delete row.siteCapture;
          row.selected = false;
        } else {
          row.siteCapture = outcome.archive;
          row.siteComparison = compareWithSite(row.localArchive!, outcome.archive);
          delete row.siteError;
          row.selected = row.siteComparison.safeToRepair;
        }
        progressText = single ? "Vérification terminée." : `${done} / ${targets.length} vérifiées`;
        render();
      }
    } finally {
      await session.close();
      runningSession = undefined;
      render();
    }
  });

  stopBtn.addEventListener("click", () => {
    runningSession?.stop();
  });

  repairBtn.addEventListener("click", async () => {
    const chosen = rows.filter(r => r.selected && !r.repaired && r.siteComparison?.safeToRepair && r.siteCapture && r.localArchive);
    if (!chosen.length) return;
    repairing = true;
    let repaired = 0;
    render();
    try {
      for (const row of chosen) {
        const next = repairArchiveFromSite(row.localArchive!, row.siteCapture!);
        await deps.saveArchive(next);
        row.localArchive = next;
        row.local = auditArchive(next);
        row.repaired = true;
        row.selected = false;
        repaired++;
        progressText = single ? "Réparation…" : `${repaired} / ${chosen.length} réparées…`;
        render();
      }
      progressText = single ? "Archive réparée." : `${repaired} archive${repaired > 1 ? "s réparées" : " réparée"}.`;
      await deps.onRepaired(repaired);
    } finally {
      repairing = false;
      render();
    }
  });

  const close = () => {
    runningSession?.stop();
    if (dialog.open) dialog.close();
  };
  closeBtn.addEventListener("click", close);
  cancelBtn.addEventListener("click", close);
  dialog.addEventListener("close", () => runningSession?.stop(), { once: true });

  render();
  dialog.showModal();
}
