# Strategies de detection

## ChatGPT (balisage 2026-10)

Depuis fin septembre / octobre 2026, aucun element ne porte plus `data-message-author-role`, `data-message-id`, `conversation-turn-*` ni `.markdown`. Detail dans `src/adapters/chatgpt-thread.ts`, fixture dans `tests/fixtures/chatgpt-2026-10.html`.

Messages:

- `[data-chatgpt-search-unit-key]` (ou `[data-content-search-unit-key]`), role = suffixe de la cle (`:user`, `:assistant`), id = premier jeton de `data-chatgpt-search-message-ids`
- reponses d'agent sans unite : le bloc parent de `[data-chatgpt-agent-turn-start]`, id = `<data-turn-key>:reply-<n>`

Contenu:

- utilisateur : `[data-user-message-bubble] .whitespace-pre-wrap`
- assistant : toutes les racines `[data-markdown-text-style]`, hors lignes d'activite `[class*='activity-header']`
- code : racine `[data-code-block]`, langue lue dans la ligne d'en-tete qui porte `[data-code-block-controls]`, code dans `[data-code-block-source]` ou `pre`
- code en ligne : `[class*='InlineCode-']`

Defilement (mode Complet) : la conversation defile dans `[data-app-action-timeline-scroll]` (en `column-reverse`), pas dans la fenetre, et les tours eloignes sont demontes. Le mode Complet balaie ce conteneur du plus recent au plus ancien et capture les messages a chaque pas.

## ChatGPT (ancien balisage, repli)

Utilise seulement si aucun message du balisage 2026-10 n'est trouve.

Messages:

- `[data-message-id]`
- `[data-testid^='conversation-turn']`
- `main article`
- `main [role='article']`

Contenu:

- `.markdown`
- `[data-message-author-role]`
- `[data-testid='message-content']`

Sources:

- ancres ou boutons contenant `citation`, `source` ou des labels accessibles similaires

## Claude

Messages:

- `[data-testid*='message']`
- `[data-is-streaming]`
- `main article`
- `.font-claude-message`

Artifacts:

- `[data-testid*='artifact']`
- `[data-artifact-id]`
- classes ou labels contenant `artifact`

## Hypotheses

Ces strategies privilegient les attributs semantiques et `data-*`, puis retombent sur `article` et `role='article'`. Elles doivent etre ajustees avec des fixtures DOM anonymisees lorsque les interfaces changent.
## Gemini

Sur `gemini.google.com`, l'adaptateur lit les elements `user-query` et `model-response` dans l'ordre de la conversation. Les invites proviennent de `.query-text` et les reponses de `message-content`. Le jeu d'essai synthetique se trouve dans `tests/fixtures/simple-gemini.html`.

Le mode Complet remonte le panneau qui fait défiler les messages. Il conserve une copie des échanges à chaque étape, y compris leurs liens et pièces jointes, avant que Gemini puisse les retirer de la page. Au sommet, il attend jusqu’à huit secondes le chargement d’une page précédente. Le parcours est limité à quatre minutes. Le rapport signale la limite atteinte ou un début d’historique non vérifié.
