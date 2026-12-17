# Conversation Archivist

Conversation Archivist est une extension Chromium Manifest V3 locale pour exporter la conversation actuellement ouverte et chargee sur `https://chatgpt.com/*` ou `https://claude.ai/*`.

Elle ne contacte aucun serveur d'archivage, ne contient pas de telemetrie, ne charge pas de script distant et n'utilise pas d'API privee ChatGPT ou Claude. L'extraction se fait depuis le DOM visible ou charge dans l'onglet.

## Installation

```bash
npm install
npm run build
```

Puis ouvrir `chrome://extensions`, activer le mode developpeur, choisir "Load unpacked" et selectionner le dossier `dist/`.

## Utilisation

1. Ouvrir une conversation ChatGPT ou Claude.
2. Ouvrir le popup "Conversation Archivist".
3. Cliquer sur `Analyser`.
4. Choisir le mode et les formats.
5. Cliquer sur `Exporter`.

Le mode `Rapide` exporte le DOM deja charge. Le mode `Complet` tente de faire defiler la page pour monter davantage de messages dans le DOM, sans boucle infinie et sans appel reseau applicatif.

Les fichiers sont enregistres par l'onglet lui-meme, dans le dossier de telechargement de Chrome : le popup peut etre ferme pendant l'export. Au premier export de plusieurs formats, Chrome demande d'autoriser le site a "telecharger plusieurs fichiers" ; si cette autorisation a ete refusee, seul le premier fichier arrive (reglage dans `chrome://settings/content/automaticDownloads`).

## Formats

- JSON canonique versionne.
- Markdown genere depuis le JSON normalise.
- HTML autonome avec styles integres.
- ZIP contenant `conversation.json`, `conversation.md`, `conversation.html`, les rapports, les listes de sources/fichiers/artifacts et les fragments HTML bruts.

## Limites connues

Les interfaces ChatGPT et Claude changent souvent. Les selecteurs fournis sont des strategies robustes mais non confirmes par des fixtures DOM reelles dans ce depot. Une extraction partielle est signalee par `diagnostics.status = "partial"` et par des avertissements explicites.

Les images et fichiers joints sont detectes et references. Cette premiere version ne force pas encore leur telechargement binaire dans `assets/`; elle conserve les URL et statuts detectables sans appeler d'endpoints internes.

## Verification manuelle

1. Construire l'extension avec `npm run build`.
2. Installer `dist/` en mode developpeur.
3. Tester sur une conversation ChatGPT courte avec texte, code, tableau et source.
4. Tester sur une conversation Claude avec un artifact visible.
5. Comparer le nombre de messages affiche dans le popup au DOM visible.
6. Ouvrir le ZIP et verifier les fichiers `conversation.*` et `extraction-report.*`.
7. Confirmer dans DevTools reseau qu'aucune requete tierce n'est emise par l'extension.

## Confidentialite

L'extension utilise seulement `activeTab`, plus les permissions d'hote limitees a ChatGPT et Claude. Elle ne persiste pas le contenu des conversations dans `storage`.
