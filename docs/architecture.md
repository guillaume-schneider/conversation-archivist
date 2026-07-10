# Architecture

Le JSON est la representation canonique. Les exporteurs Markdown, HTML et ZIP partent de `ConversationArchive`.

## Modules

- `src/adapters`: detection de plateforme et strategies DOM specifiques.
- `src/extraction`: extraction generique des messages, sources, fichiers, images, artifacts et metadonnees.
- `src/normalization`: sanitisation HTML, conversion Markdown, code, tables et mathematiques.
- `src/export`: generation JSON, Markdown, HTML, ZIP et noms de fichiers.
- `src/diagnostics`: rapport machine et rapport Markdown.
- `src/content`: orchestration dans la page active.
- `src/popup`: interface utilisateur minimale.

## Decisions

- Aucun script distant et aucune dependance runtime.
- ZIP stocke sans compression pour eviter une bibliotheque lourde.
- Les selecteurs CSS propres aux plateformes restent dans les adaptateurs.
- Les donnees incertaines restent absentes ou accompagnees d'un avertissement.
