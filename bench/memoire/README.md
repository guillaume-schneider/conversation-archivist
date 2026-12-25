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

Les questions sont posées six à la fois. Les réponses des conditions « entière » et « sans mémoire » sont gardées dans `resultats/reponses.json` et reprises au relevé suivant, tant que la demande envoyée, la réponse attendue et les moteurs sont les mêmes ; supprimer ce fichier les fait reposer.

### L'essai de la synthèse (M6)

```sh
node bench/memoire/run.mjs --synthese --construire --seulement probleme --moteurs qwen   # construire, sans rien demander à l'API
node bench/memoire/run.mjs --synthese --seulement probleme --moteurs qwen                # puis poser les questions
```

- `--synthese` : chaque moteur de la mémoire construit aussi, avec le prototype de [synthese.mjs](synthese.mjs) :
  - **une synthèse par deltas**, selon le partage du travail de [docs/memoire.md](../../docs/memoire.md#le-principe--le-modèle-comprend-le-code-fait-le-reste). Le code numérote les passages, repère les faits, choisit les parties concernées et compte la taille ; le modèle rend une opération par ligne et désigne ses sources `[12.3]` ; le code résout et rattrape les repères, contrôle les pertes, puis une vérification juge le sens ;
  - **une compaction à la façon des fournisseurs** : un résumé réécrit en entier à chaque tranche, sans outil, à la même taille visée.

  Deux conditions de plus pour chaque moteur : « synthèse · moteur » et « compaction · moteur ». Le texte de la mémoire change, le reste de l'envoi est fait comme `planSend` : derniers échanges et passages rappelés.
- `--construire` : les mémoires seulement, sans poser les questions. Rien ne part vers le moteur de réponse ni vers le juge.
- `--seulement mot` : les conversations dont le fichier contient ce mot.
- `--moteurs mot,mot` : les moteurs de la mémoire dont le nom contient l'un de ces mots.
- `--sans-elements` : sans la mémoire par éléments (M5). `--methodes synthese` : la synthèse seulement, sans la compaction.
- `--double-jugement` : chaque vérification de la synthèse est demandée deux fois, sans puis avec réflexion. On compare ainsi les verdicts sur les mêmes opérations. Le rapport ajoute une section « Jugement avec et sans réflexion ».
- `--trace` : garde chaque échange avec le moteur de la mémoire (passe, jugement, resserrage : la demande et la réponse) dans `memoires/<conversation>.<moteur>.synthese.trace.json`, pour lire ce que le modèle a reçu et rendu.
- `--tranches N` : les N premières tranches seulement, pour un diagnostic rapide. Une construction limitée n'est jamais gardée.
- `--reprendre-incomplet` : reprend une mémoire dont une tranche a échoué. Une telle construction est gardée à part (`….incomplet.json`), et une simple relance la refait.
- `--variantes a,b` : pose aussi les questions aux synthèses gardées à part sous `….synthese.a.json`, chacune comme une condition (« synthèse · moteur · a »).
- `--sans-entiere` : sans la condition « entière ». Un petit moteur local met plus de 5 minutes à lire toute une longue conversation, et Node coupe la demande.
- `--resserrage plan` : resserre comme le plan l'a d'abord prévu (réunir, raccourcir) au lieu des chapeaux, pour tous les moteurs ; `"resserrage": "plan"` dans la fiche d'un moteur le fait pour lui seul. Sa synthèse est gardée à part (`….synthese-plan.json`).

Dans la fiche du juge, `grille: true` le fait juger sur grille : il cherche dans la réponse les éléments attendus écrits dans `corpus/<conversation>.grille.json` (un tableau d'éléments par question, dans l'ordre des questions ; les précisions entre parenthèses ne sont pas exigées), et le code en déduit le verdict. Sans ce fichier, il lit l'attendu d'un bloc. Un petit juge local n'est fiable que sur grille (docs/memoire.md, « Un juge local »).

Dans la fiche d'un moteur Ollama, `think: false` coupe la réflexion (Qwen3.5 9B réfléchit sans fin quand elle est active). `thinkVerify: true` la rétablit pour le seul jugement, avec un garde-fou : un jugement sans verdict est redemandé sans réflexion.

Le rapport a une section « Essai de la synthèse ». On y trouve :
- les opérations proposées et appliquées ;
- les verdicts de la vérification ;
- ce que le code a refusé, et les opérations qu'il a requalifiées ;
- les repères désignés, douteux ou calculés ;
- la part de phrases sourcées ;
- la taille à chaque passe, comparée à la cible ;
- l'équilibre des sources entre les quarts de la conversation.

Chaque synthèse se relit dans `memoires/<conversation>.<moteur>.synthese.md`, chaque repère avec son passage. Synthèses et compactions sont reprises au relevé suivant, comme les mémoires.

## Lire le résultat

- **mémoire** proche d'**entière**, et loin devant **sans mémoire** : la mémoire fait son travail.
- **mémoire** proche de **sans mémoire** : elle ne garde pas ce que les questions demandent. Regarder ses éléments dans `memoires/`.
- **Beaucoup de propositions écartées**, ou des demandes trop longues : le moteur de la mémoire suit mal la consigne, ou la mémoire grossit plus vite que ce qu'il lit.
- Comparer les moteurs de la mémoire entre eux : l'écart entre un modèle local et un modèle frontière.

Garder le même corpus et les mêmes questions d'une étape à l'autre : c'est ce qui rend les relevés comparables.
