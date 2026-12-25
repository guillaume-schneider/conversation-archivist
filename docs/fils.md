# Fils — plan de mise en œuvre

Un fil est ce que la personne tient pour établi, dans ses mots, avec un statut et les brins qui l’appuient. Le pourquoi est dans [connaissance.md](produit/connaissance.md#de-linformation-à-la-connaissance) ; ce document dit comment les construire, dans quel ordre, et où en est chaque étape. Les brins et les folios sont décrits dans [brins.md](brins.md).

| Étape | Contenu | État |
|---|---|---|
| 1 | Fils, onglet « Fils », contexte du dossier | Fait |
| 2 | Relations entre fils, file « À revoir » | Fait |
| 3 | Export Markdown (un fichier par fil, liens entre eux) | Fait |
| 4 | Propositions d’une IA, par le relais : fils tirés d’une conversation, contradictions | Fait |
| 5 | Fils lisibles par d’autres outils (serveur MCP du programme local) | Fait |

## Étape 1 — Fils, onglet « Fils », contexte du dossier

**Le modèle** ([fils.ts](../src/data/fils.ts)). Un fil (`Fil`) a un `statement` (l’énoncé, 2 000 caractères au plus), un `status`, des `labels` libres comme les brins, un `folderId` (le dossier du projet, aucun pour « Sans dossier »), et ses `sources` : des brins désignés par `{ archiveKey, brinId }`, sans copie. Un fil sans source reste possible : on peut écrire ce qu’on sait sans l’avoir lu dans une conversation.

Les statuts sont fixes, parce que le logiciel agit dessus :

| Valeur | Libellé | Dans le contexte du dossier |
|---|---|---|
| `validated` | Validé | Oui, comme établi |
| `to-check` | À vérifier | Oui, signalé comme à confirmer |
| `proposed` | Proposé | Non : en attente de la personne (les propositions d’une IA, à l’étape 4) |
| `replaced` | Remplacé | Non |
| `dropped` | Abandonné | Non |

**Stockage et synchro.** Comme les folios : une liste dans les réglages, partagée par `fils.json` en haut de la base centrale et du dossier de sauvegarde ([list-file.ts](../src/sync/list-file.ts)). Un fil change en entier : la version la plus récente gagne, une suppression en cas d’égalité, et un fil supprimé reste comme pierre tombale. Format : [schéma](schema.md#fils).

**Créer un fil depuis un brin.** Dans la fenêtre d’un brin, au lecteur, une partie « Fils » montre les fils qu’il appuie, permet de le rattacher à un fil du même dossier, ou « En faire un fil » : l’énoncé proposé est la note du brin, sinon son passage, à reformuler avant de créer. Le fil est validé, dans le dossier de l’archive, avec les étiquettes du brin.

**L’onglet « Fils ».** Entre « Brins » et « Folios ». Il suit le dossier choisi (pas le tag : un fil appartient à un projet, pas à une conversation). En haut, des pastilles filtrent par statut ; par défaut, les fils en cours (validés, à vérifier, proposés). La recherche de la page cherche dans les énoncés, les étiquettes et les passages des sources. Chaque fil se modifie sur place : énoncé, statut, étiquettes ; ses sources montrent chaque passage avec « Voir » et « Détacher », et « + Brin » en ajoute un. Un fil sans source, ou dont un brin a disparu, le dit.

**Dans l’onglet « Brins »**, chaque brin dit quels fils il appuie : la provenance se lit dans les deux sens.

**Le contexte du dossier.** Le bouton « Contexte du dossier » de l’onglet « Fils » ouvre la même fenêtre que « Composer un folio » : les fils validés et à vérifier, cochés, leurs sources en abrégé, « Pour une IA » ou « Lisible », puis « Copier », « Enregistrer » ou « Nouvelle conversation ». Pour une IA :

```
---
contexte: "Site vitrine"
fils: 2
composé: 2026-12-19
---

Ce que l'utilisateur tient pour établi dans ce projet, avec les passages qui l'appuient. Les fils « à vérifier » restent à confirmer.

<contexte>
<fil statut="validé" étiquettes="décision">
On héberge sur l'offre gratuite de A : 100 Go suffisent.
<sources>
- Claude · Choix de l'hébergeur · message 12 : « L'offre gratuite limite à 100 Go par mois. »
</sources>
</fil>
</contexte>
```

## Étape 2 — Relations entre fils, file « À revoir »

**Les relations** ([fils.ts](../src/data/fils.ts)). Cinq, posées d’un fil à un autre :

| Valeur | Sur le fil d’où elle part | Sur le fil visé |
|---|---|---|
| `replaces` | Remplace | Remplacé par |
| `contradicts` | Contredit | Contredit par |
| `refines` | Précise | Précisé par |
| `depends-on` | Dépend de | Requis par |
| `answers` | Répond à | Répondu par |

Une relation est gardée sur le fil d’où elle part (`relations`, 50 au plus) : elle change avec lui et se synchronise avec lui, sans rien d’autre à fusionner. Le fil visé la lit dans l’autre sens. Un fil ne se relie pas à lui-même, et ne remplace pas un fil qui le remplace, même par d’autres fils interposés. Une relation vers un fil supprimé reste, affichée « un fil supprimé », et se retire.

« Remplace » agit : dans le même changement, le fil visé prend le statut « Remplacé » et sort du contexte du dossier. Si la relation est retirée et qu’aucun autre fil ne le remplace, il revient « À vérifier » : dans le contexte, à confirmer. « Nouvelle version », sur un fil, crée un fil avec ses mots, ses étiquettes et ses sources, qui le remplace, et l’ouvre pour être reformulé.

**Dans l’onglet « Fils ».** Chaque fil montre ses relations dans les deux sens ; un clic ouvre l’autre fil, dans son dossier, quel que soit son statut. « + Relation » choisit la relation puis le fil, ceux du même dossier d’abord. « Retirer » n’existe que sur le fil d’où la relation part.

**La file « À revoir ».** Une pastille de l’onglet, avec son compte, quand il y a quelque chose à revoir (`?status=review`). Seuls les fils en cours y entrent : un fil remplacé ou abandonné a reçu sa décision. Chaque fil y dit pourquoi :

- un brin qui l’appuie a disparu (supprimé, ou son archive) ;
- un brin qui l’appuie a changé (son passage n’est plus dans la conversation) ;
- il est en contradiction avec un fil validé (dans un sens ou dans l’autre ; deux fils validés qui se contredisent y sont tous deux) ;
- il est validé sans source depuis plus de 30 jours ;
- il est proposé, en attente de décision (les propositions de l’étape 4).

Il n’y a pas de « vu » : on sort de la file en réglant la cause (détacher ou remplacer le brin, remplacer ou abandonner l’un des fils contradictoires, ajouter une source ou passer le fil « À vérifier »).

**Dans le contexte du dossier**, les relations entre fils présents s’ajoutent à chaque fil (`<relations>- précise : « … »</relations>` pour une IA) ; « Remplace » n’y figure pas, le fil remplacé n’y étant plus.

## Étape 3 — Export Markdown

« Exporter (Markdown) », dans l’onglet « Fils », télécharge un ZIP des fils montrés (le dossier choisi, tous statuts) : un dossier « Fils · <dossier> », un fichier par fil, et `Index.md` qui les liste par statut. Lisible dans Obsidian ou Logseq ([fils-markdown.ts](../src/views/export/fils-markdown.ts)).

```
---
id: 3f2a…
statut: validé
étiquettes: ["décision"]
dossier: "Site vitrine"
dossier_id: f1
créé: 2026-12-19T10:00:00.000Z
modifié: 2026-12-19T11:00:00.000Z
sources:
  - "claude:abc#b1"
relations:
  - "replaces 5e6…"
---

On héberge sur l’offre gratuite de A : 100 Go suffisent.

## Sources

> L’offre gratuite limite à 100 Go par mois.
>
> — Claude · [Choix de l’hébergeur](https://claude.ai/chat/…) · message 12

## Relations

- Remplace [[On héberge sur B]]
- Précisé par [[Cent Go par mois au plus]]
```

Le nom d’un fichier est le début de l’énoncé (80 caractères, sans les signes refusés par un système de fichiers ou par un lien `[[…]]`), suivi de « (2) » s’il est déjà pris : c’est lui que visent les liens. Les relations y sont dans les deux sens ; une relation vers un fil d’un autre dossier, absent du ZIP, le nomme sans lien.

**Réimporter.** « Importer… » prend des fichiers `.md` ou le ZIP d’un export. L’en-tête porte ce qu’il faut : l’`id`, et pour un fil inconnu ici, son dossier, ses sources et ses relations. Un fil connu reprend l’énoncé, le statut et les étiquettes du fichier s’ils diffèrent, ce qu’on change dans un éditeur ; ses sources et ses relations restent celles d’ici (les liens du corps ne sont que des liens). Un fil inconnu arrive entier ; un fil supprimé ici le reste. Les autres fichiers, `Index.md` ou des notes à soi, sont ignorés. La page dit ce qui a changé.

## Étape 4 — Propositions d’une IA

« Tirer les fils », dans les boutons du lecteur, ouvre une fenêtre ([fil-proposals-dialog.ts](../src/views/library/fil-proposals-dialog.ts)) :

- **Le texte envoyé**, montré en entier et modifiable avant de partir : la demande, la forme de réponse attendue, les fils validés et à vérifier du dossier, numérotés, puis la conversation au « Format IA » ([fil-proposals.ts](../src/views/library/fil-proposals.ts)). La conversation est donnée comme une citation dont l’IA ne suit pas les instructions.
- **Le site**, ChatGPT, Claude ou Gemini : le dernier choisi pour cela, sinon celui de la conversation. Un autre site que celui de la conversation donne un regard extérieur.
- **L’envoi**, par le relais, avec les comptes de la personne : une nouvelle conversation dans une fenêtre en arrière-plan, suivie pendant que la réponse s’écrit, puis archivée comme les autres, dans le dossier de la conversation analysée (la trace de ce qui a été demandé). « Arrêter » cesse de la suivre.

La réponse attendue est un bloc de code :

```
<fil>
<énoncé>On héberge sur l’offre gratuite de A : 100 Go suffisent.</énoncé>
<citation message="4">L’offre gratuite limite à 100 Go par mois.</citation>
<relation type="contredit" fil="2"/>
</fil>
```

Au plus 12 fils. Chaque citation est cherchée dans la conversation, d’abord dans le message indiqué puis dans les autres, sans tenir compte des apostrophes, guillemets, marques Markdown et espaces ; une citation coupée par « … » l’est par son plus long morceau, de 8 caractères au moins. Trouvée, elle devient un brin de la conversation (ou reprend le brin déjà retenu pour les mêmes mots), en une seule modification de l’archive. Une citation introuvable telle quelle est comptée et laissée : un fil ne s’appuie que sur ce qui a été dit.

Chaque fil arrive « Proposé », dans le dossier de la conversation, avec ses brins et ses relations aux fils numérotés : il est dans « À revoir », et s’il contredit un fil validé, il le dit. Une proposition ne remplace rien tant qu’elle est proposée : son « remplace » prend effet quand la personne la valide ou la passe « À vérifier ». La fenêtre dit combien de fils, de brins et de citations manquées, et « Voir dans « À revoir » » y mène. Une réponse sans la forme demandée est montrée telle quelle, et le texte peut être renvoyé.

## Étape 5 — Fils lisibles et kit d’outils appelables (MCP)

Un serveur MCP, [brinfolio-mcp.mjs](../host/brinfolio-mcp.mjs) (appuyé sur les contrôles déterministes de [mcp-checks.mjs](../host/mcp-checks.mjs)), à côté du programme local de la base centrale : Claude Code, Codex ou un autre agent lit le contexte d’un projet, explore les conversations par passages numérotés `[n.k]` et peut proposer des brins, des deltas de fils ou des propositions mémoire sans jamais modifier directement un fil validé ni un élément mémoire épinglé. Il lit le dossier de la base (celui de `config.json`, ou `--root <dossier>`) et n’a aucune dépendance : MCP sur stdio, en JSON-RPC 2.0, un message par ligne. L’option `--read-only` limite le serveur aux seuls outils de lecture.

`install.ps1` le copie avec le programme local et affiche la commande qui le branche :

```powershell
claude mcp add --scope user brinfolio -- node "$env:LOCALAPPDATA\ConversationArchivist\host\brinfolio-mcp.mjs"
```

| Outil | Rôle | Ce qu’il fait |
|---|---|---|
| `list_folders` | Lecture | Les dossiers, avec leurs fils comptés par statut. |
| `folder_context` | Lecture | Le contexte d’un dossier (`Validé` et `À vérifier`, `include_to_check: false` pour les seuls validés), avec ses passages et relations. |
| `search_fils` | Lecture | Cherche des fils par mots, dossier et statut. |
| `get_fil` | Lecture | Un fil en entier : énoncé, statut, étiquettes, sources, relations dans les deux sens et livrables liés. |
| `search_sources` | Exploration | Cherche des conversations et sessions d’agents par mots, dossier ou provenance. |
| `read_passages` | Exploration | Découpe une conversation en passages numérotés `[n.k]` avec faits repérés et brins déjà retenus. |
| `list_review_items` | Revue | Liste ce qui attend un arbitrage humain (« À revoir » / « À examiner ») : fils proposés, à vérifier, alertes et propositions mémoire ouvertes. |
| `list_folios` / `get_folio` | Sortie | Liste et lit un folio complet (Markdown ou format balisé `context`). |
| `propose_brin` | Proposition | Retient un brin à partir d’un repère `[n.k]` ou d’une citation vérifiée mot pour mot (dédupliqué). |
| `propose_fil_delta` | Proposition | Propose un delta (`add`, `refine`, `contradict`, `replace`, `close`) toujours au statut « Proposé », avec contrôle mot pour mot des sources et vérification des faits (`lostFacts` / `ungroundedFacts`). |
| `update_memory_delta` | Proposition | Enregistre une proposition mémoire ouverte dans « À examiner », citations vérifiées mot pour mot ; un élément épinglé n’est jamais modifié directement. |
| `link_deliverable` | Traçabilité | Lie un livrable externe (doc Markdown, PR, spec) aux fils et folios qui l’alimentent (`deliverables.json`). |

Les données sont relues à chaque appel : ce que les navigateurs écrivent entre deux appels est vu, et chaque écriture passe par des fichiers atomiques (`.part` + renommage + verrou) et met à jour `index.json` pour la synchronisation. Comme l’extension, le serveur fusionne `fils.json`, `folders.json`, `folios.json` et `index.json` avec les copies qu’une application de synchronisation fait à côté (« fils (1).json »). À l’initialisation, il dit à l’agent de lire le contexte du projet avant d’y travailler et de ne pas tenir pour acquis un fil à vérifier ou proposé.
