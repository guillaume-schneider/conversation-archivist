import "./agent-settings.css";
import { connectHost, type HostConnection } from "../../sync/central";
import { settingRow, settingSwitch } from "./settings-rows";
import {
  agentPrefs,
  HOST_AGENTS,
  HOST_CODEX,
  lastAgentImport,
  listAgentSessions,
  setAgentPrefs,
  syncOneAgent,
  type AgentKind,
  type AgentResult,
  type AgentSession
} from "../../sync/agent-sessions";

/**
 * « Sessions d’agents » (Claude Code & Codex CLI) in the settings: connected once with a
 * switch, then each sync archives the new sessions and those that went on. The central base's
 * program finds them; without it, or too old, the section says the one thing to do.
 */

export interface AgentSettingsHooks {
  /** The settings' pane the section goes at the end of. */
  view: HTMLElement;
  /** The installer's command, to update the program. */
  installCommand(): string;
  /** The list of archives drawn again, once sessions came in. */
  changed(): Promise<void>;
}

const AGENTS: { kind: AgentKind; title: string; label: string; minVersion: number }[] = [
  { kind: "claude-code", title: "Sessions Claude Code", label: "Archiver mes sessions Claude Code", minVersion: HOST_AGENTS },
  { kind: "codex", title: "Sessions Codex CLI", label: "Archiver mes sessions Codex CLI", minVersion: HOST_CODEX }
];

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const plural = (n: number, one: string, many: string) => n + " " + (n > 1 ? many : one);

/** The project's name: the last folder of its path. */
function projectName(session: AgentSession): string {
  return session.cwd.split(/[\\/]/).filter(Boolean).pop() || session.project;
}

function resultText(result: AgentResult | undefined): string {
  if (!result) return "";
  const parts = [
    result.imported ? plural(result.imported, "session archivée", "sessions archivées") : "",
    result.skipped ? plural(result.skipped, "déjà à jour", "déjà à jour") : "",
    result.failures.length ? plural(result.failures.length, "illisible", "illisibles") : ""
  ].filter(Boolean);
  const when = new Date(result.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
  return "Dernière lecture le " + when + " : " + (parts.length ? parts.join(", ") : "rien de nouveau") + ".";
}

const drawing = new Map<AgentKind, Promise<void>>();

/** Draws the sections again, adding them to the page the first time. */
export async function renderAgentSettings(hooks: AgentSettingsHooks, only?: AgentKind): Promise<void> {
  const host = await connectHost();
  const list = only ? AGENTS.filter(spec => spec.kind === only) : AGENTS;
  await Promise.all(list.map(spec => {
    const active = drawing.get(spec.kind);
    if (active) return active;
    const job = drawAgent(hooks, host, spec).finally(() => { drawing.delete(spec.kind); });
    drawing.set(spec.kind, job);
    return job;
  }));
}

async function drawAgent(
  hooks: AgentSettingsHooks,
  host: HostConnection | undefined,
  spec: { kind: AgentKind; title: string; label: string; minVersion: number }
): Promise<void> {
  const sectionId = spec.kind === "claude-code" ? "agent-settings" : "agent-settings-" + spec.kind;
  let section = hooks.view.querySelector<HTMLElement>("#" + sectionId);
  if (!section) {
    section = make("section", "agent-settings");
    section.id = sectionId;
    section.setAttribute("aria-labelledby", sectionId + "-title");
    const title = make("h4", "pane-sub", spec.title);
    title.id = sectionId + "-title";
    section.append(title, make("div", "setting-list agent-card"));
    hooks.view.append(section);
  }
  const card = section.querySelector<HTMLElement>(".agent-card")!;
  if (!host) {
    card.replaceChildren(settingRow({
      label: spec.label,
      className: "agent-intro",
      hint: "Brinfolio peut les archiver tout seul, à chaque synchronisation. Il lui faut la base centrale : installez-la depuis « Changer de base », plus haut. " +
        "En attendant, « Importer une archive » prend un fichier .jsonl."
    }));
    return;
  }
  if (host.version < spec.minVersion) {
    const command = make("code", "", hooks.installCommand());
    const copy = make("button", "", "Copier la commande");
    copy.type = "button";
    copy.addEventListener("click", () => void navigator.clipboard.writeText(hooks.installCommand()).then(() => { copy.textContent = "Copiée"; }));
    const pre = make("pre");
    pre.append(command);
    const row = settingRow({
      label: spec.label,
      className: "agent-intro",
      hint: "Le programme de la base centrale doit d’abord être mis à jour, une seule fois. Dans le dossier du projet, ouvrez PowerShell, collez cette commande, puis rechargez cette page :"
    });
    row.querySelector(".setting-text")!.append(pre, copy);
    card.replaceChildren(row);
    return;
  }
  const [{ folder, sessions }, prefs, last] = await Promise.all([
    listAgentSessions(host, spec.kind),
    agentPrefs(spec.kind),
    lastAgentImport(spec.kind)
  ]);
  if (!sessions.length) {
    card.replaceChildren(settingRow({
      label: spec.label,
      className: "agent-intro",
      hint: "Aucune session trouvée sur cet ordinateur (" + folder + "). Elles apparaîtront ici dès la première."
    }));
    return;
  }
  const projects = new Map<string, AgentSession[]>();
  for (const session of sessions) projects.set(session.project, [...(projects.get(session.project) ?? []), session]);

  const input = make("input", "agent-on");
  const toggle = settingSwitch(input);
  input.checked = prefs.on;

  const found = make("span", "agent-found",
    plural(sessions.length, "session trouvée", "sessions trouvées") + " dans " + plural(projects.size, "projet", "projets") + ". " +
    (prefs.on
      ? "Chaque synchronisation archive les nouvelles et celles qui ont avancé ; rangez-les et tirez-en des brins comme d’une conversation."
      : "Activé, chaque synchronisation archive les nouvelles et celles qui ont avancé, sans rien avoir à choisir."));
  found.title = folder;

  const state = make("p", "setting-hint agent-state", resultText(last) || "Aucune lecture pour l’instant.");
  state.setAttribute("role", "status");
  const failures = make("details", "agent-failures");
  const fillFailures = (result: AgentResult | undefined) => {
    failures.hidden = !result?.failures.length;
    const list = make("ul");
    for (const failure of result?.failures ?? []) list.append(make("li", "", failure));
    failures.replaceChildren(make("summary", "", "Sessions illisibles"), list);
  };
  fillFailures(last);

  const run = async () => {
    input.disabled = true;
    now.disabled = true;
    state.textContent = "Lecture des sessions…";
    try {
      const result = await syncOneAgent(spec.kind, (done, total) => { state.textContent = "Lecture des sessions… " + done + " / " + total; });
      state.textContent = resultText(result);
      fillFailures(result);
      if (result?.imported) await hooks.changed();
    } catch (error) {
      state.textContent = "Lecture impossible : " + (error instanceof Error ? error.message : String(error));
    } finally {
      input.disabled = false;
      now.disabled = false;
    }
  };

  const now = make("button", "agent-now", "Archiver maintenant");
  now.type = "button";
  now.hidden = !prefs.on;
  now.addEventListener("click", () => void run());

  const list = make("ul", "agent-projects");
  list.hidden = !prefs.on;
  list.setAttribute("aria-label", "Projets suivis");
  for (const [project, items] of [...projects].sort((a, b) => projectName(a[1][0]!).localeCompare(projectName(b[1][0]!)))) {
    const item = make("li");
    const label = make("label", "agent-project");
    const box = make("input");
    box.type = "checkbox";
    box.checked = !prefs.skipped.includes(project);
    box.addEventListener("change", () => void (async () => {
      const current = await agentPrefs(spec.kind);
      const skipped = box.checked ? current.skipped.filter(name => name !== project) : [...new Set([...current.skipped, project])];
      await setAgentPrefs({ skipped }, spec.kind);
      if (box.checked) await run();
    })());
    label.title = items[0]!.cwd || project;
    label.append(box, make("span", "agent-project-name", projectName(items[0]!)), make("span", "agent-project-count", plural(items.length, "session", "sessions")));
    item.append(label);
    list.append(item);
  }

  input.addEventListener("change", () => void (async () => {
    await setAgentPrefs({ on: input.checked }, spec.kind);
    if (input.checked) await run();
    await renderAgentSettings(hooks, spec.kind);
  })());

  const projectsRow = settingRow({ label: "Projets suivis", hint: "Décochez un projet pour ne plus archiver ses sessions.", className: "agent-projects-row" });
  projectsRow.hidden = !prefs.on;
  projectsRow.querySelector(".setting-text")!.append(list);
  const actions = settingRow({ label: "Dernière lecture", control: now, className: "agent-actions" });
  actions.querySelector(".setting-text")!.append(state, failures);
  card.replaceChildren(settingRow({ label: spec.label, hint: found, control: toggle }), projectsRow, actions);
}
