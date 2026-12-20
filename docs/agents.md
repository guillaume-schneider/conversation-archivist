# Sessions d’agents — plan de mise en œuvre

Les agents en ligne de commande gardent leurs sessions sur le disque, en JSONL : Claude Code dans `~/.claude/projects/<projet>/<session>.jsonl`, Codex CLI dans `~/.codex/sessions/<année>/<mois>/<jour>/rollout-*.jsonl`. Brinfolio les lit comme des archives : ce qui a été demandé, et chaque réponse avec le travail fait pour elle. On y retient des brins, on en tire des fils, on les range et on les exporte comme les autres conversations.

| Étape | Contenu | État |
|---|---|---|
| 1 | Claude Code : importer une session (fichier `.jsonl` ou dossier), la réimporter quand elle a avancé | Fait |
| 2 | Mise à jour sans rien choisir : le programme local liste les sessions et l’extension prend celles qui ont changé | À faire |
| 3 | Codex CLI | À faire |
| 4 | Lecteur : les outils repliés mis en forme, « Masquer le travail » pour ne lire que l’échange | À faire |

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

« Mettre à jour » et « Vérifier les nouveaux messages » n’ouvrent pas de site pour une session : ils disent de la réimporter. « Répondre » n’y est pas proposé. « Format IA », « Tirer les fils », « Reprendre ailleurs », les exports et la synchronisation marchent comme pour les autres conversations.

## Étape 2 — Mise à jour sans rien choisir

Le programme local de la base centrale lit déjà le disque : une opération de plus listerait les sessions de `~/.claude/projects` (chemin, taille, date), et la synchronisation importerait celles qui ont changé depuis la dernière fois, avec un réglage pour choisir les projets. Sans base centrale, l’import à la main reste.

## Étape 3 — Codex CLI

Même chemin pour `~/.codex/sessions` : un lecteur de plus à côté de celui de Claude Code, et la provenance `codex`.

## Étape 4 — Lecteur

Les outils repliés ont aujourd’hui l’allure par défaut du navigateur. Le lecteur les mettrait en forme (le nom de l’outil en pastille, la sortie en code), et « Masquer le travail » ne laisserait voir que les questions et les mots de l’agent.
