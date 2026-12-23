# Guide d’ingénierie pour les agents (Brinfolio)

Ce dépôt est développé en parallèle par plusieurs agents et sessions. Ces règles évitent les conflits de fusion, les régressions silencieuses et les copies de travail mélangées.

## 1. Isolation obligatoire : 1 agent = 1 branche = 1 worktree

Ne jamais faire travailler deux agents en même temps dans le même répertoire de travail (même sur des fichiers différents : `git status`, les builds `dist/` et les changements de branche entrent en conflit).

- **Créer un espace isolé pour une feature** :
  ```bash
  npm run wt -- add feat/nom-court
  ```
  Crée une branche `feat/nom-court` et un répertoire frère `../conversation-archivist-wt/feat-nom-court` avec son propre `dist/` et son propre état Git.
- **Lister / supprimer un worktree une fois fusionné** :
  ```bash
  npm run wt -- list
  npm run wt -- remove feat/nom-court
  ```
- **Petites branches courtes** : 1 feature ou 1 fix par branche, fusionnée dès que `npm run check` passe. Ne pas empiler plusieurs sujets non liés dans une même copie de travail.
- **Ne jamais toucher aux fichiers hors périmètre** : si un fichier non lié est modifié dans la copie de travail, ne pas le modifier, le reformater ni le revert.

## 2. Limiter les zones de conflit (hotspots)

Certains fichiers sont très sollicités et génèrent facilement des conflits de fusion :
- `src/views/library/library.ts` (~4 700 lignes)
- `src/views/library/library.css` (~1 300 lignes)
- `src/views/library/library.html`
- `src/data/schema.ts`, `src/data/store.ts`, `src/background/service-worker.ts`

**Règle d’architecture** :
- Placer toute nouvelle logique métier ou composant UI dans un **nouveau module dédié** (`src/views/library/<feature>.ts`, et un CSS dédié si le style dépasse ~30 lignes).
- Garder le câblage dans `library.ts` / `library.html` **minimal** (quelques lignes d’import et d’appel).
- Préférer des fonctions pures testables isolément (comme `list-prefs.ts`, `list-filters.ts`, `brin-list.ts`).

## 3. Vérification obligatoire avant fin de tâche

Avant de considérer une tâche terminée (et avant tout merge/PR) :
```bash
npm run check
```
Cela exécute dans l’ordre :
1. `npm run typecheck` (`tsc --noEmit` avec `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)
2. `npm test` (`node --test tests/unit/*.test.mjs`)
3. `npm run build` (`vite build` + génération de `dist/manifest.json`)

Pour itérer vite sur une zone précise :
```bash
node --test tests/unit/<mon-test>.test.mjs
```

## 4. Conventions du projet

- **Langue** : interface utilisateur et documentation produit en français soigné (guillemets « », apostrophes typographiques ’) ; code, identifiants et commentaires techniques en anglais.
- **TypeScript strict** : respecter `exactOptionalPropertyTypes` et `noUncheckedIndexedAccess` sans contourner avec `any`.
- **Fins de ligne** : LF (`\n`) partout (géré par `.gitattributes` et `.editorconfig`) pour éviter les faux conflits Windows/Unix.
- **Tests** : chaque nouvelle feature ou correction de bug ajoute ou met à jour un test dans `tests/unit/*.test.mjs`. Utiliser le helper mis en cache `tests/unit/bundle.mjs` (`bundleCode`, `loadModule`) au lieu de dupliquer `vite.build()`.
- **Build** : ne jamais committer `dist/`.
