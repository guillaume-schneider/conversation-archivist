# Banc d'essai de la mémoire

Il répond à la question de [docs/memoire.md](../../docs/memoire.md#mesurer-avant-doptimiser) : avec la mémoire, un moteur répond-il aussi bien qu'avec toute la conversation, et pour combien de tokens ? C'est un script de développement, hors de l'extension. Il fait tourner le vrai code de la mémoire (`src/data/memory.ts`) : celui de l'étape faite en dernier (les passes de M3 aujourd'hui).

## Ce qu'il fait

Pour chaque conversation du corpus :
1. **Il construit sa mémoire** avec chaque moteur de la mémoire, comme « Mettre à jour la mémoire » : des passes sur des tranches qui tiennent dans ce moteur, chacune vérifiée par une seconde demande contre ses passages ; ce qui tient est appliqué, les doublons écartés. Une mémoire construite est gardée et reprise au tour suivant (`--refaire` la reconstruit) ; celles de la version 1 ne sont pas reprises.
2. **Il pose chaque question** au moteur de réponse, dans trois conditions :
   - **entière** : toute la conversation, la référence ;
   - **sans mémoire** : ce qui tient dans un petit moteur sans mémoire (les derniers échanges, et les passages rappelés pour la question) ;
   - **mémoire · <moteur>** : ce qui tient dans le même petit moteur, avec la mémoire construite par ce moteur.

   Le moteur de réponse est le même partout ; seule change ce qu'il reçoit. La taille du petit moteur est `smallContext` (8 192 tokens par défaut, comme un modèle local sans fiche).
3. **Un juge** compare chaque réponse à la réponse attendue : JUSTE (1), PARTIEL (0,5) ou FAUX (0).

Le rapport donne, par condition, le score, les tokens envoyés et le score par millier de tokens ; et, pour chaque mémoire, ses tranches, ses propositions, celles écartées parce que leur citation ne se retrouvait pas, les demandes plus longues que le moteur et les éléments actifs. Les éléments faux se relèvent à la main, dans `resultats/<date>/memoires/`.

## Préparer

1. **Le corpus**, dans `bench/memoire/corpus/` : trois à cinq longues conversations exportées depuis Brinfolio. Chacune est soit le `conversation.json` d'un export ZIP, renommé à son nom (`objectif.json`), soit un fichier « Format IA » (`.md`). Plus elles dépassent largement le petit moteur, plus la mesure dit quelque chose : une conversation qui y tient entière n'a pas besoin de mémoire.
2. **Les questions**, à côté de chaque conversation, dans un fichier du même nom en `.questions.json` :

   ```json
   [
     { "question": "Quel budget a été retenu, et pourquoi a-t-il changé ?", "attendu": "8 000 €, après la correction du message 34 (il était de 5 000 €)." },
     { "question": "Quelle piste a été abandonnée pour l'hébergement ?", "attendu": "Les États-Unis, pour la conformité RGPD." }
   ]
   ```

   Une dizaine par conversation, sur ses **premiers** messages : ceux qu'un petit moteur ne voit plus. Mêler les faits simples, une décision corrigée en cours de route, une piste écartée et sa raison, une question restée ouverte. La réponse attendue est courte et vérifiable.
3. **La configuration** : copier `config.example.json` en `config.json`, puis y mettre ses moteurs. `kind` vaut `openai` (OpenAI, Ollama, LM Studio, Mistral… : tout ce qui parle `/chat/completions`) ou `anthropic`. Une clé se lit dans la variable d'environnement nommée par `keyEnv`, jamais dans le fichier. `contextTokens` est ce que lit un moteur de la mémoire.

Le moteur de réponse et le juge doivent lire la conversation entière : une API, ou un modèle local réglé sur une grande taille. **Ollama coupe sans le dire** au-delà de sa taille par défaut : régler `OLLAMA_CONTEXT_LENGTH` (ou `num_ctx` dans le Modelfile) au moins à la taille de la plus longue conversation pour le moteur de réponse, et à `contextTokens` pour un moteur de la mémoire.

`corpus/`, `resultats/` et `config.json` ne sont pas versionnés. Les conversations ne partent que vers les moteurs configurés ; le script nomme au départ ceux qui sont hors de la machine.

## Lancer

```sh
node bench/memoire/run.mjs --essai     # ce qui partirait : tranches et tokens, sans rien envoyer
node bench/memoire/run.mjs             # le banc
node bench/memoire/run.mjs --refaire   # en reconstruisant les mémoires
```

Les résultats vont dans `bench/memoire/resultats/<date>/` : `rapport.md`, `details.json` (chaque réponse et chaque verdict) et `memoires/`.

## Lire le résultat

- **mémoire** proche d'**entière**, et loin devant **sans mémoire** : la mémoire fait son travail.
- **mémoire** proche de **sans mémoire** : elle ne garde pas ce que les questions demandent. Regarder ses éléments dans `memoires/`.
- **Beaucoup de propositions écartées**, ou des demandes trop longues : le moteur de la mémoire suit mal la consigne, ou la mémoire grossit plus vite que ce qu'il lit.
- Comparer les moteurs de la mémoire entre eux : l'écart entre un modèle local et un modèle frontière.

Garder le même corpus et les mêmes questions d'une étape à l'autre : c'est ce qui rend les relevés comparables.
