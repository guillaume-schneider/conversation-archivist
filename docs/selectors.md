# Strategies de detection

## ChatGPT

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
