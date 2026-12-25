# Sessions d’agents — plan de mise en œuvre

Les agents en ligne de commande gardent leurs sessions sur le disque, en JSONL : Claude Code dans `~/.claude/projects/<projet>/<session>.jsonl`, Codex CLI dans `~/.codex/sessions/<année>/<mois>/<jour>/rollout-*.jsonl`. Brinfolio les lit comme des archives : ce qui a été demandé, et chaque réponse avec le travail fait pour elle. On y retient des brins, on en tire des fils, on les range et on les exporte comme les autres conversations.

| Étape | Contenu | État |
|---|---|---|
| 1 | Claude Code : importer une session (fichier `.jsonl` ou dossier), la réimporter quand elle a avancé | Fait |
| 2 | « Connecter Claude Code » une fois : le programme local liste et lit les sessions, chaque synchronisation prend celles qui ont changé | Fait |
| 3 | Codex CLI | Fait |
| 4 | Lecteur : les outils repliés mis en forme, « Masquer le travail » pour ne lire que l’échange | Fait |

## Étape 1 — Claude Code

**Lire une session** ([claude-code.ts](../src/capture/agents/claude-code.ts)). Chaque ligne du fichier est un enregistrement ; ceux d’une question ou d’une réponse portent un `uuid` et le `parentUuid` de celui qui les précède (après un compactage, `logicalParentUuid`). Le fil gardé est celui où la session s’est arrêtée : on part du dernier enregistrement et on remonte les parents, en passant par tous les enregistrements qui ont un `uuid` (les pièces jointes en sont des maillons). Une branche laissée par un retour en arrière n’est pas gardée, ni les étapes des sous-agents (`isSidechain`, ou leurs fichiers `agent-*.jsonl` et `subagents/`). Une ligne illisible, celle qu’une session encore en cours n’a pas fini d’écrire, est ignorée.

Une **question** est un message de la personne : son texte, sans ce que Claude Code ajoute autour (`<system-reminder>`, le fichier ouvert dans l’éditeur, sa sélection) ; une commande s’écrit comme tapée (`/review src/app.ts`). Les messages de service (`isMeta`) et le résumé d’un compactage (`isCompactSummary`) n’en sont pas.

Une **réponse** réunit toutes les étapes de l’agent jusqu’à la question suivante, dans l’ordre :

- ses mots, en Markdown ;
- chaque outil appelé, replié (`<details>`) : son nom et ce qu’il a fait en quelques mots (la description d’une commande, le fichier lu ou modifié, le motif cherché, la question posée), puis ce qu’il a reçu (la commande, la modification en `diff`, le contenu écrit, sinon ses champs) et ce qu’il a rendu ; chacun coupé à 2 000 caractères ; « (erreur) » quand l’outil a échoué ;
- sa réflexion, repliée, quand le fichier la contient ;
- « Contexte compacté par Claude Code » là où la session a été compactée.

Le texte d’une réponse, celui que la recherche parcourt et où se retiennent les brins, tient ses mots et une ligne par outil (`[Bash : Run the tests]`) ; le Markdown et le HTML ont tout.

**L’archive.** Clé `claude-code:<id de la session>`, provenance `claude-code` (« Claude Code », une invite de terminal pour icône). Titre : celui que Claude Code a donné à la session, sinon sa première question. L’adresse est celle du dossier de travail (`file:///…`), `project` son nom et `branch` la branche git ([schéma](schema.md)). Les dates sont celles de la première et de la dernière étape.

**Importer** ([agent-import.ts](../src/sync/agent-import.ts)). « Importer une archive (ZIP ou .jsonl) » prend un ou plusieurs fichiers de session ; « Importer un dossier » prend un projet de `~/.claude/projects`, ou le dossier entier (sous Windows, `%USERPROFILE%\.claude\projects` dans la barre d’adresse du sélecteur : le dossier est caché). Une session déjà archivée dont les messages n’ont pas changé est laissée ; si elle a avancé, sa nouvelle lecture la remplace en gardant ce que la personne en a décidé : dossier, tags, titre si elle l’a renommée, brins, date de création. Sa date de mise à jour avance, pour que le changement gagne les copies.

« Mettre à jour » n’ouvre pas de site pour une session : il relit son fichier (étape 2), sinon dit comment faire. « Vérifier les nouveaux messages » non plus : il renvoie à « Mettre à jour ». « Répondre » n’y est pas proposé. « Format IA », « Tirer les fils », « Reprendre ailleurs », les exports et la synchronisation marchent comme pour les autres conversations.

## Étape 2 — Connecter Claude Code

Le but : aussi simple que l’extension sur un site. On branche une fois, puis tout se fait seul.

**Le programme local** ([archivist-host.mjs](../host/archivist-host.mjs), version 3) lit déjà le disque. Deux opérations de plus :

- `agentSessions` liste les sessions de `~/.claude/projects` (`CLAUDE_CONFIG_DIR` s’il est défini) : leur chemin sous ce dossier, leur projet, sa vraie adresse (le premier `cwd` lu dans les 64 premiers Ko d’une de ses sessions), leur taille et leur date. Les sessions des sous-agents sont laissées ;
- `agentRead` lit une session par morceaux de 600 Ko, comme les fichiers de la base. Seul un `.jsonl` de ce dossier peut être lu : tout autre chemin est refusé.

Un programme installé avant cette version les ignore : les paramètres donnent la commande qui le met à jour.

**Les paramètres** ([agent-settings.ts](../src/views/library/agent-settings.ts)) ont une section « Sessions Claude Code » :

- sans base centrale, elle dit qu’il faut l’installer, et que l’import à la main reste ;
- avec la base centrale, elle dit ce qui a été trouvé (« 17 sessions trouvées dans 6 projets »), et propose un interrupteur « Archiver mes sessions Claude Code ».

Activé, l’interrupteur archive tout de suite, puis montre :

- les projets, chacun avec une case : un projet décoché n’est plus suivi, et un projet nouveau l’est d’emblée ;
- « Archiver maintenant » ;
- la dernière lecture (« 2 sessions archivées, 15 déjà à jour ») ;
- les sessions illisibles, repliées.

**À chaque synchronisation complète** ([agent-sessions.ts](../src/sync/agent-sessions.ts)), avant de copier quoi que ce soit, l’extension lit les sessions des projets suivis dont la taille ou la date ont changé depuis leur dernière lecture. Elle les importe comme à l’étape 1, et elles partent vers la base dans la même passe. Une session dont le fichier n’a pas bougé n’est pas relue.

**« Mettre à jour »** sur une session la relit de son fichier, si elle est sur cet ordinateur. Sans programme, ou avec un programme trop ancien, il dit quoi faire.

## Étape 3 — Codex CLI

Même chemin pour `~/.codex/sessions` (`CODEX_HOME` s’il est défini) : le lecteur ([codex.ts](../src/capture/agents/codex.ts)) lit les fichiers `rollout-*.jsonl` (`session_meta`, `response_item`, `event_msg`, `turn_context`), ignore les préambules système/environnement (`<environment_context>`, `# AGENTS.md instructions`), et produit une archive de provenance `codex` (`codex:<id de la session>`). Le programme local ([archivist-host.mjs](../host/archivist-host.mjs), version 8) liste et lit ces sessions via `agentSessions` / `agentRead` (`agent: "codex"`), et les paramètres proposent une section « Sessions Codex CLI » à côté de Claude Code.

## Étape 4 — Lecteur

Les outils repliés (`.agent-tool`) sont mis en forme dans [reader-messages.css](../src/views/export/reader-messages.css) (nom de l’outil en pastille, sortie en bloc code distinct, bordure d’alerte en cas d’erreur). Lorsqu’une conversation contient des appels d’outils, une réflexion ou un compactage, le bouton « Masquer le travail » apparaît dans l’en-tête ([reader-runtime.ts](../src/views/export/reader-runtime.ts)) pour ne laisser voir que les questions et les mots de l’agent (choix retenu dans `localStorage`).
