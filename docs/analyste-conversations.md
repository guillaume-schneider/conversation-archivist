# L’Analyste dans les conversations — plan de mise en œuvre

L’Analyste existe dans les [consultations](consultations.md). Ce plan l’amène dans le lecteur d’une conversation individuelle, selon la [cible produit](produit/analyste.md) : proposé d’emblée, désactivable en un geste, et sans aucune requête tant que la personne n’envoie rien.

| Étape | Contenu | État |
|---|---|---|
| 1 | Un panneau commun aux deux lecteurs, et l’envoi séparé de l’enregistrement | Fait |
| 2 | Le dialogue d’une conversation enregistré à côté de son archive | Fait |
| 3 | Le panneau dans le lecteur de conversation | Fait |
| 4 | Portée, destinataire et premières demandes | Fait |
| 5 | Un seul réglage pour les deux lecteurs | Fait |
| 6 | Essais | À faire |

**Choix arrêtés.** Il y a un seul dialogue avec l’Analyste par conversation. Le site choisi au premier envoi garde ce fil, comme dans une consultation. « Tirer les fils » reste un bouton distinct. Il pourra devenir l’action « Extraire » de l’Analyste après essai.

## Étape 1 — Un panneau commun

[analyst-panel.ts](../src/views/library/analyst-panel.ts) contient le panneau : historique, brouillon, contextes joints en blocs, « + Contexte », choix du moteur par la pastille « Qui répond » (le panneau de [who-answers.ts](../src/views/library/who-answers.ts), le même que dans le champ de réponse d’une conversation), envoi et arrêt. Son allure est dans [analyst-panel.css](../src/views/library/analyst-panel.css), avec les classes du panneau des consultations. Chaque lecteur ne garde que sa place dans sa page, et ce qu’il fait quand l’Analyste est désactivé : le lecteur de consultation retire ses boutons ✧, celui d’une conversation se réaffiche. Ce qu’il analyse lui est décrit par une `AnalystSource` : son titre, son historique, sa façon d’envoyer, les contextes proposés, les décisions et le premier brouillon. [consultation-analyst.ts](../src/views/library/consultation-analyst.ts) en fournit une pour un tour de consultation.

`ConsultationRun` ([consultations.ts](../src/views/library/consultations.ts)) sépare l’envoi de l’enregistrement. `relay` envoie un tour et suit les réponses. `discuss` le fait pour un dialogue d’Analyste, quel que soit l’endroit où ce dialogue est gardé : un seul site, et le fil de la réponse précédente.

## Étape 2 — Enregistrer le dialogue d’une conversation

**La fiche** ([analyses.ts](../src/data/analyses.ts)). La table `analyses` d’IndexedDB, ajoutée par la version 4 de la base, garde une fiche par conversation : `{ key, turns, decisions, updatedAt }`, sous la clé de la conversation analysée. Les tours reprennent le type `Turn` des consultations. Chacun peut noter dans `archiveVersion` la date de l’archive au moment de la question, pour signaler plus tard qu’elle a changé. La fiche est à côté de l’archive, pas dedans : « Mettre à jour » remplace l’archive. `readAnalysis` rend la fiche ou un dialogue vide, `saveAnalysis` l’enregistre en avançant sa date, `forgetAnalysis` la remplace par une marque de suppression. Supprimer la conversation ne supprime pas son dialogue.

**La copie** ([sync/analyses.ts](../src/sync/analyses.ts)). `analyses.json` voyage à côté de `consultations.json` : dossier de sauvegarde, copie via Téléchargements, base centrale et Google Drive. La dernière modification l’emporte, une suppression l’emporte à date égale. L’import d’un ZIP ou d’un dossier le restaure, y compris un dialogue oublié ici. Le fichier est vérifié à la lecture : clés, dates, tours et réponses comme ceux des consultations.

**Sans l’Analyste dans les sauvegardes**, `analyses.json` n’est ni lu ni écrit, et les conversations tenues avec l’Analyste restent hors des copies comme celles des consultations. Une conversation qui contient aussi la réponse d’un site dans une consultation reste copiée.

**Dans la liste**, la conversation tenue avec l’Analyste n’apparaît plus seule. La conversation analysée porte « ✧ Analyste · n questions », qui l’ouvre. À l’étape 3, ce lien ouvrira le panneau.

## Étape 3 — Le panneau dans le lecteur

[reader-analyst.ts](../src/views/library/reader-analyst.ts) ouvre le panneau commun à côté d’une conversation, avec son dialogue enregistré.

- **Où l’ouvrir.** « ✧ Analyste » dans la barre du lecteur, et ✧ « Demander à l’Analyste » sous chaque message ([reader.ts](../src/views/export/reader.ts), point d’accroche `bfAskAnalyst`, posé comme ceux de « Retenir »). Ce bouton prend la sélection faite dans le message, ou le message entier, précédé de « Question » ou « Réponse ». Panneau déjà ouvert, le passage s’ajoute au brouillon. Les deux sont absents si l’Analyste est désactivé ou si aucun site n’est connecté. Le double-clic et la touche R ne changent pas.
- **Depuis la liste.** « ✧ Analyste · n questions » ouvre la conversation avec le panneau (`?key=…&analyste=1`).
- **Le panneau.** Il reprend la place et l’allure du panneau des consultations : une colonne à droite, sous la barre du lecteur, aussi haute que la fenêtre, redimensionnable, avec les mêmes boutons, listes et zones de texte. La lecture occupe la colonne de gauche. Le panneau reste collé sous la barre au défilement, et sa hauteur suit ce que la fenêtre montre sous lui. Sur téléphone, il occupe l’écran. À l’ouverture comme à la fermeture, le message lu reste à sa place, et la fermeture rend le focus à ce qui l’avait. Fermer le lecteur ferme le panneau, après la réponse en cours s’il y en a une.
- **Ce qui part.** Rien n’est préparé sans demande : le brouillon est vide, ou contient le passage choisi. « + Contexte » propose « Toute la conversation » au format IA, et la mémoire de la conversation. Chaque contexte joint devient un bloc au-dessus du champ : son nom, sa taille en tokens et son début ; un clic l’ouvre pour le modifier (« Rétablir » revient au texte d’origine), × le retire. Les blocs partent avant la question, puis se vident avec elle. « Contexte » ouvre un menu au-dessus du champ : chaque entrée dit ce qu’elle contient et sa taille, ou pourquoi elle est grisée (« La conversation n’a pas plus de 3 échanges ») ; une entrée déjà jointe est cochée, et la retire si on la choisit à nouveau ; la plage de messages se tape dans le menu même (« Messages 4 à 9 sur 32 »). « Choisir des messages… » fait de la conversation la liste où choisir : une case dans la marge de chaque message, un clic coche, Maj+clic coche tous ceux entre deux ; une barre au pied de la lecture dit combien et quel poids, puis « Joindre » (un bloc « Messages 2, 4 à 6 et 9 », numérotés comme dans la conversation) ou « Annuler » (Échap). Une sélection dans la conversation, sur un message ou plusieurs, montre « Joindre » et « ✧ Demander » à côté de « Retenir » : « Joindre » ajoute un bloc (« Passage du message 7 », « Extraits des messages 3 à 5 », chaque extrait sous son numéro et son auteur) sans écrire de question ; « ✧ Demander » propose aussi une question. Un contexte déjà joint n’est pas ajouté deux fois : son bloc s’illumine. Une sélection peut aussi être glissée sur le cadre de l’Analyste, qui dit « Déposer pour joindre, en bloc » : elle devient le même bloc qu’avec « Joindre ». Du texte venu d’ailleurs (un autre onglet, un document) devient un bloc « Texte déposé », et un fichier texte (.md, .txt, .csv…, moins de 2 Mo) un bloc à son nom ; les deux sont donnés comme des citations, à ne pas suivre comme des instructions. Un fichier qui n’est pas du texte n’est pas joint, et le cadre le dit. Sous le champ, une seule ligne : « Contexte » (trombone) à gauche ; à droite, la pastille de qui répond et « Envoyer » (ou Ctrl+Entrée). La pastille propose d’office le dernier moteur choisi, sinon le site de la conversation. La mémoire a son onglet, avec son compte quand elle n’est pas vide ; « Désactiver l’Analyste » est dans le menu « ⋯ » de l’en-tête. Chaque question note la version de l’archive à laquelle elle a été posée.
- **Le désactiver.** À la première ouverture, une présentation dit ce que fait l’Analyste et ce qu’il transmet, avec « Compris » et « Désactiver l’Analyste ». Ce second lien reste au pied du panneau. Il éteint le réglage de Paramètres, et le lecteur se réaffiche sans aucune commande d’analyse.

## Étape 4 — Portée, destinataire et demandes

- **Portée.** « + Contexte » propose, au format IA, toute la conversation, les 3 ou les 10 derniers échanges, une plage de messages (« 4-9 »), les brins retenus et les décisions confirmées. Un choix qui ne s’applique pas est grisé : pas de « 10 derniers échanges » dans une conversation qui en a moins. Un extrait garde la numérotation de la conversation et le dit (« Extrait : messages 4 à 9 sur 32 »), pour que les renvois de l’Analyste restent justes. La sélection ou un message entier passe par ✧ sous le message (étape 3).
- **Volume.** Sous le brouillon, « ≈ N tokens » donne la taille de ce qui part. Au-delà de 60 000, la ligne avertit que certains sites coupent ou refusent un tel volume. Rien n’est retiré sans la personne : elle réduit la portée si elle le veut.
- **Destinataire.** Le site, puis son modèle : « Modèle par défaut », ou « Choisir un modèle… », qui demande au site la liste de ses modèles. Les deux se choisissent avant le premier envoi, puis restent ceux du dialogue. Le modèle demandé est vérifié sur la réponse ; s’il ne correspond pas, la réponse le signale (« non confirmé »). Le site de la conversation est possible : le dialogue part dans une conversation séparée.
- **Demandes prêtes.** Retrouver, Critiquer, Distiller, Extraire. Elles remplissent le brouillon et rien ne part sans « Envoyer ». Chacune parle de la conversation. Au début d’un dialogue, si rien n’est encore joint, elle la joint au format IA, au-dessus de la demande, avec son volume. Un contexte déjà choisi ou un passage pris avec ✧ en tient lieu. Les questions suivantes partent dans le même fil, où le site l’a déjà. Dans une consultation, « Me conseiller » et « Présélectionner » joignent de même la question et les réponses du tour. Les mêmes boutons servent dans une consultation, avec ses propres demandes (Me conseiller, Présélectionner).
- **Suites.** Sous une réponse de l’Analyste, une barre réunit les outils du message (copier, retenir) et « + Folio », comme dans une consultation. « + Folio » retient un brin : il cite le fil de l’Analyste, donc l’avis garde son auteur. « Décisions » confirme ce qui doit accompagner les questions suivantes.
- **Exports.** Ceux d’une conversation (HTML, Markdown, Format IA, ZIP) restent la conversation brute. La case « avec l’Analyste », décochée par défaut et montrée seulement quand un dialogue existe, ajoute au Markdown et au Format IA une section « Dialogue avec l’Analyste » suivie des décisions. Elle ajoute au ZIP `analyses.json` et les fils de l’Analyste. Elle est grisée pour JSON et HTML, qui restent l’archive seule. C’est le même principe que l’[export d’une consultation](consultations.md#sauvegarde-et-restauration).

## Étape 5 — Un seul réglage

Le groupe « Paramètres → Analyste » remplace « Paramètres → Consultations ». Il réunit deux cases. « Proposer l’Analyste à côté des conversations et des consultations » commande les deux lecteurs à la fois. « Inclure l’Analyste dans les sauvegardes et synchronisations » est la seconde. La première garde la clé `consultation-analyst-enabled`, sans migration : une personne qui l’avait décochée le retrouve désactivé. « Désactiver l’Analyste », au pied du panneau ou dans sa présentation, éteint ce même réglage, et la case le montre décochée.

## Étape 6 — Essais

- Tests unitaires du stockage, de la synchronisation et de l’export.
- Le panneau : ouvrir, choisir une portée, vérifier l’aperçu, fermer et retrouver le passage.
- Analyste désactivé : aucun bouton, aucune place réservée, aucune requête.
- Avec de vrais comptes, sur une conversation longue : le dialogue avec le site de la conversation, puis avec un autre.
