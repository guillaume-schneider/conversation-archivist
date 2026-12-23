# À faire

## Relais (parler aux sites depuis les archives)

- [x] **Retenir le modèle et la puissance par site.** « + Nouvelle question » reprend, pour chaque moteur ajouté, ses derniers réglages ; « Qui répond » garde les quatre derniers choix. Un moteur créé fixe un modèle et une puissance (« Opus · High sur Claude »).
- [ ] **Interrompre la réponse sur le site.** Aujourd'hui, « Arrêter » cesse seulement de suivre la réponse ; le site, lui, continue d'écrire. Un vrai « Arrêter la réponse » cliquerait le bouton stop du site.
- [x] **Prévenir quand la réponse est arrivée**, quand on est sur un autre onglet : le titre de l’onglet affiche « ● Réponse reçue · … » tant qu’il reste en arrière-plan, puis se rétablit au retour.
- [ ] **Joindre une image ou un fichier à une question.** Le champ n'accepte que du texte ; le relais pourrait coller une image dans le site comme il y colle le texte.

## Moteurs (relais, modèles locaux, API)

- [x] **Moteurs nommés, choisis partout où l'on choisit un site**, conversations comprises : relais, local par le programme local, API à clé. [Plan](docs/moteurs.md)
- [x] **Une seule page pour la première question** : un moteur fait une conversation, plusieurs une consultation ; le même moteur plusieurs fois, avec d'autres réglages.
- [x] **Paramètres en volets** : Moteurs, Sauvegarde, Analyste, Affichage.
- [ ] **Essais avec de vrais modèles** : les dix essais de l'étape 7 et l'aller-retour de l'étape 8e. [Plan](docs/moteurs.md#étape-7--essais)
- [x] **Mémoire d'une conversation** : ce que Brinfolio sait d'elle, qui évolue (distiller, mettre à jour, mettre de côté, relier, consolider en fil, séparer, rappeler), chaque changement proposé avec sa raison et confirmé. [Plan](docs/memoire.md)
- [ ] Mémoire : relier d'autres conversations ; proposer un fil quand un élément revient dans plusieurs conversations.
- [ ] Mémoire : l'essayer avec un vrai modèle local (qualité des propositions, citations retrouvées).
- [ ] **Redemander à…** sous une réponse : la même question à un autre moteur.
- [ ] **Garder une réponse arrêtée** en cours de route, dans une conversation tenue ici.
- [ ] **Le coût sous chaque réponse** et dans la ligne « ≈ N tokens » de l'Analyste ; un compte commun à tous les navigateurs.
- [ ] **Sortie JSON imposée pour « Tirer les fils »** avec un moteur qui l'accepte.

## Brins et folios

Plan et avancement : [docs/brins.md](docs/brins.md). Fait : modèle, stockage, synchronisation, retenir dans le lecteur, vue « Brins », insérer un brin dans le relais, folio et Format IA de plusieurs conversations, brins dans les exports.

- [x] **Retenir dans le lecteur** : sélection, note, étiquettes, surlignage, repère en marge.
- [x] **Essayer dans Chrome** sur de vraies archives : fait le 18 décembre 2026, tout fonctionne.
- [x] **Vue « Brins »** d'un dossier, filtrable par étiquette.
- [x] **Insérer un brin** dans « Répondre » et « Nouvelle conversation ».
- [x] **Folio d'un dossier** : aperçu, Format IA, .md, nouvelle conversation avec le folio.
- [x] **Folios gardés** (`folios.json`) : ordre choisi, texte libre, plusieurs dossiers.
- [x] **Fils** : ce que l'on tient pour établi, avec un statut et les brins qui l'appuient ; onglet « Fils », contexte du dossier. [Plan](docs/fils.md)
- [x] **Relations entre fils et file « À revoir »** (étape 2 des [fils](docs/fils.md)).
- [x] **Export Markdown des fils** : un fichier par fil, liens `[[…]]` entre eux, réimportable (étape 3).
- [x] **Propositions d’une IA** : fils tirés d’une conversation par le relais, contradictions signalées (étape 4 des [fils](docs/fils.md)).
- [x] **Fils lisibles par d’autres outils** : serveur MCP du programme local (étape 5).
- [ ] **Mot anglais pour « fil »** (*thread* exclu).
- [x] **Brins dans les exports** Markdown et HTML : une section « Brins » après les messages.
- [ ] **Surligner les brins dans la page HTML exportée**, pas seulement les lister à la fin.

## Archives

- [x] **Format IA d'un dossier ou d'un tag entier.** « Format IA » dans l’en-tête du dossier, sur la ligne du tag, ou au-dessus de la liste pour toutes : ses conversations en un seul texte, à copier, enregistrer ou donner à une nouvelle conversation.
- [x] **Reprendre une conversation archivée sur un autre site.** On ouvrirait une nouvelle conversation (par exemple sur Claude) avec l'archive (par exemple ChatGPT) en Format IA comme premier message, pour continuer ailleurs avec tout le contexte. « Reprendre ailleurs » dans le lecteur : la page de première question sur un autre site, avec la conversation au format IA sous une phrase d'introduction à modifier, rangée dans le même dossier.

## Nouvelles sources

- [ ] **Importer les sessions d'agents en ligne de commande.** Claude Code (`~/.claude/projects/…`) et Codex CLI (`~/.codex/sessions/…`) gardent leurs sessions en JSONL sur le disque. Le programme local de la base centrale pourrait les lire et les importer, sans dépendre d'une page web. Le lecteur replierait les appels d'outils, diffs et sorties de commandes pour laisser voir la demande, les décisions et le résultat. Claude Code : import d’un fichier `.jsonl` ou d’un dossier, et « Archiver mes sessions Claude Code » par le programme local, faits ([plan](docs/agents.md)) ; restent Codex CLI et la mise en forme dans le lecteur.
- [ ] **Agents dans le navigateur.** Un adaptateur de plus pour Codex sur chatgpt.com et les agents du même genre, sur le modèle de ChatGPT, Claude et Gemini.
- [ ] **Plus tard : conversations entre humains, par les exports officiels.** Importer l'export de discussion WhatsApp ou les données téléchargées de TikTok et Discord, plutôt que lire leurs pages : ces sites combattent le scraping, et les messages des autres personnes posent une question de vie privée (à refléter dans PRIVACY.md).

Priorité : essayer les fils dans Chrome (étapes 1 à 4), dont « Tirer les fils » sur les trois sites, et l’import d’une session Claude Code.

## Identité

- [ ] **Redessiner le logo en SVG.** Courbes propres, une seule boucle au lieu de deux, puis icônes régénérées depuis ce fichier. Détails et défauts relevés dans [docs/produit/identite.md](docs/produit/identite.md).
- [ ] **Variante 16 px de l'icône.** En petit, le logo actuel ressemble à une flamme et le fil disparaît.
- [ ] **Vérifier les marques et réserver les domaines.** INPI, EUIPO et USPTO en classe 9 ; brinfolio.com et .app étaient libres le 18 décembre 2026.
- [ ] **Renommer les dossiers de copie en Brinfolio**, avec une migration : retrouver ou déplacer l'ancien dossier « Conversation Archivist », et sur Drive chercher la base sans dépendre de son nom.
