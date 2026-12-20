# Schema JSON

Version actuelle : `2.0.0`. Une archive d'un schéma plus ancien est mise à jour à la lecture (`src/data/migrate.ts`) ; une archive d'un schéma plus récent est refusée, pour ne pas la réécrire appauvrie.

`ConversationArchive` contient:

- `schemaVersion`
- `provider`: `chatgpt`, `claude`, `gemini`, ou `claude-code` pour une session importée de son fichier ([sessions d’agents](agents.md))
- `conversation`: titre, URL, date d'export, langue si disponible ; pour une session d’agent, `project` (le nom de son dossier de travail) et `branch` (sa branche git)
- `messages`: messages ordonnes
- `sources`: citations et sources rattachees aux messages
- `attachments`: images et fichiers detectes
- `artifacts`: Claude Artifacts detectables
- `icons` : icônes de sites gardées à la capture, par adresse d'origine (images en données), une seule copie pour tous les messages
- `diagnostics`: statut et avertissements

Chaque message conserve :

- `rawHtml` : la capture brute. Avec `markup: "xhtml"`, c'est le balisage de la page tel qu'il était, relu tel quel ; c'est de lui que l'affichage est rendu ([architecture](architecture.md)).
- `page` : les données que la page tenait hors de son balisage, par exemple `layouts`, les descriptions des réponses mises en page par ChatGPT (code du modèle, lu comme du texte, état des curseurs, sources des pastilles).
- `text`, `markdown`, `html` : le rendu, gardé en cache et marqué de la version qui l'a fait (`render`). Sans `markup`, c'est-à-dire pour une capture antérieure au schéma 2, ils sont affichés tels quels.
- `capture` : la version de capture du site (`src/capture/capture-version.ts`).
- les références vers les sources, fichiers et artifacts
- les avertissements locaux

Chaque fichier (`attachments`) porte son empreinte `sha256` une fois téléchargé.

Les champs inconnus ne sont pas inventes. Les URL non accessibles restent absentes et un avertissement est ajoute.

## Archive de la bibliothèque

Une conversation gardée dans les archives (`StoredArchive`) ajoute à `ConversationArchive` :

- `key`, `createdAt`, `updatedAt`
- `revisions` : textes remplacés (réponse modifiée, branche abandonnée)
- `folderId` et `tags`, choisis par la personne
- `brins` : passages retenus, avec leur source, leur copie exacte, une note et des étiquettes facultatives. Un brin supprimé reste comme pierre tombale (`deleted: true`, sans texte) pour que la synchro le supprime partout. [Brins et folios](brins.md)

## Folios gardés

`folios.json`, en haut de la base centrale et du dossier de sauvegarde, à côté de `folders.json` : `{ "folios": [...] }`, trié par `id`. Chaque folio (`SavedFolio`) a `id`, `title`, `createdAt`, `updatedAt` et `items`, dans l’ordre choisi :

- `{ "kind": "brin", "id", "archiveKey", "brinId" }` : un brin, désigné par son archive et son id, sans copie ;
- `{ "kind": "text", "id", "markdown" }` : le texte de la personne entre les brins.

Un folio change en entier : à la fusion, la version la plus récente gagne, une suppression en cas d’égalité. Un folio supprimé reste comme pierre tombale (`deleted: true`, sans éléments). Limites : titre de 120 caractères, 500 éléments, 20 000 caractères par texte.

## Fils

`fils.json`, au même endroit : `{ "fils": [...] }`, trié par `id`. Chaque fil (`Fil`) a `id`, `statement` (l’énoncé, 2 000 caractères au plus), `status` (`validated`, `to-check`, `proposed`, `replaced` ou `dropped`), `labels` facultatives, `folderId` facultatif (aucun : « Sans dossier »), `sources` (jusqu’à 100 brins désignés par `{ "archiveKey", "brinId" }`, sans copie), `relations` facultatives (jusqu’à 50 `{ "kind", "filId" }`, `kind` parmi `replaces`, `contradicts`, `refines`, `depends-on`, `answers`, gardées sur le fil d’où elles partent ; un `replaces` d’un fil `proposed` ne change son fil visé qu’une fois la proposition acceptée), `createdAt` et `updatedAt`. Même fusion que les folios ; un fil supprimé reste comme pierre tombale (`deleted: true`, sans énoncé ni sources). [Plan des fils](fils.md)
