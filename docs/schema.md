# Schema JSON

Version actuelle: `1.0.0`.

`ConversationArchive` contient:

- `schemaVersion`
- `provider`: `chatgpt`, `claude` ou `gemini`
- `conversation`: titre, URL, date d'export, langue si disponible
- `messages`: messages ordonnes
- `sources`: citations et sources rattachees aux messages
- `attachments`: images et fichiers detectes
- `artifacts`: Claude Artifacts detectables
- `diagnostics`: statut et avertissements

Chaque message conserve simultanement:

- `text`
- `markdown`
- `html`
- `rawHtml` si disponible
- references vers sources, fichiers et artifacts
- avertissements locaux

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

`fils.json`, au même endroit : `{ "fils": [...] }`, trié par `id`. Chaque fil (`Fil`) a `id`, `statement` (l’énoncé, 2 000 caractères au plus), `status` (`validated`, `to-check`, `proposed`, `replaced` ou `dropped`), `labels` facultatives, `folderId` facultatif (aucun : « Sans dossier »), `sources` (jusqu’à 100 brins désignés par `{ "archiveKey", "brinId" }`, sans copie), `createdAt` et `updatedAt`. Même fusion que les folios ; un fil supprimé reste comme pierre tombale (`deleted: true`, sans énoncé ni sources). [Plan des fils](fils.md)
