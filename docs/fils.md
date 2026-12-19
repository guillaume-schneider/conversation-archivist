# Fils — plan de mise en œuvre

Un fil est ce que la personne tient pour établi, dans ses mots, avec un statut et les brins qui l’appuient. Le pourquoi est dans [connaissance.md](produit/connaissance.md#de-linformation-à-la-connaissance) ; ce document dit comment les construire, dans quel ordre, et où en est chaque étape. Les brins et les folios sont décrits dans [brins.md](brins.md).

| Étape | Contenu | État |
|---|---|---|
| 1 | Fils, onglet « Fils », contexte du dossier | Fait |
| 2 | Relations entre fils, file « À revoir » | À faire |
| 3 | Export Markdown (un fichier par fil, liens entre eux) | À faire |
| 4 | Propositions d’une IA, par le relais : fils tirés d’une conversation, contradictions | À faire |
| 5 | Fils lisibles par d’autres outils (serveur MCP du programme local) | À faire |

## Étape 1 — Fils, onglet « Fils », contexte du dossier

**Le modèle** ([fils.ts](../src/library/fils.ts)). Un fil (`Fil`) a un `statement` (l’énoncé, 2 000 caractères au plus), un `status`, des `labels` libres comme les brins, un `folderId` (le dossier du projet, aucun pour « Sans dossier »), et ses `sources` : des brins désignés par `{ archiveKey, brinId }`, sans copie. Un fil sans source reste possible : on peut écrire ce qu’on sait sans l’avoir lu dans une conversation.

Les statuts sont fixes, parce que le logiciel agit dessus :

| Valeur | Libellé | Dans le contexte du dossier |
|---|---|---|
| `validated` | Validé | Oui, comme établi |
| `to-check` | À vérifier | Oui, signalé comme à confirmer |
| `proposed` | Proposé | Non : en attente de la personne (les propositions d’une IA, à l’étape 4) |
| `replaced` | Remplacé | Non |
| `dropped` | Abandonné | Non |

**Stockage et synchro.** Comme les folios : une liste dans les réglages, partagée par `fils.json` en haut de la base centrale et du dossier de sauvegarde ([list-file.ts](../src/library/list-file.ts)). Un fil change en entier : la version la plus récente gagne, une suppression en cas d’égalité, et un fil supprimé reste comme pierre tombale. Format : [schéma](schema.md#fils).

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

« Remplace », « contredit », « précise », « dépend de », « répond à », posées d’un fil à un autre. Un fil remplacé prend le statut « Remplacé » et sort du contexte ; l’ancien et le nouveau se montrent l’un l’autre. La file « À revoir » réunit les fils dont un brin a changé ou disparu, les fils contredits par un fil validé, ceux sans source depuis longtemps et les propositions en attente.

## Étape 3 — Export Markdown

Un dossier de fichiers, un par fil : l’énoncé, un en-tête YAML (statut, étiquettes, dates), les passages des sources en citation avec leur origine, et les relations en liens `[[…]]`. Lisible dans Obsidian ou Logseq, et réimportable.

## Étape 4 — Propositions d’une IA

Par le relais, avec les comptes de la personne : « Tirer les fils de cette conversation » propose des fils, chacun avec les brins qu’il cite ; retenir un brin qui contredit un fil validé le signale. Tout arrive en « Proposé », dans la file « À revoir ».

## Étape 5 — Fils lisibles par d’autres outils

Le programme local de la base centrale peut exposer les fils d’un dossier en lecture, par un serveur MCP : Claude Code ou un autre agent lit le contexte du projet sans copier-coller.
