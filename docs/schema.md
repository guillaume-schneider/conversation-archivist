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
