# L’Analyste dans les conversations — plan de mise en œuvre

L’Analyste existe dans les [consultations](consultations.md). Ce plan l’amène dans le lecteur d’une conversation individuelle, selon la [cible produit](produit/analyste.md) : proposé d’emblée, désactivable en un geste, et sans aucune requête tant que la personne n’envoie rien.

| Étape | Contenu | État |
|---|---|---|
| 1 | Un panneau commun aux deux lecteurs, et l’envoi séparé de l’enregistrement | Fait |
| 2 | Le dialogue d’une conversation enregistré à côté de son archive | Fait |
| 3 | Le panneau dans le lecteur de conversation | Fait |
| 4 | Portée, destinataire et premières demandes | À faire |
| 5 | Un seul réglage pour les deux lecteurs | À faire |
| 6 | Essais | À faire |

**Choix arrêtés.** Il y a un seul dialogue avec l’Analyste par conversation. Le site choisi au premier envoi garde ce fil, comme dans une consultation. « Tirer les fils » reste un bouton distinct. Il pourra devenir l’action « Extraire » de l’Analyste après essai.

## Étape 1 — Un panneau commun

[analyst-panel.ts](../src/views/library/analyst-panel.ts) contient le panneau : historique, brouillon, « + Contexte », décisions, choix du site, envoi et arrêt, ainsi que la présentation de première ouverture et « Désactiver l’Analyste ». Son allure est dans [analyst-panel.css](../src/views/library/analyst-panel.css), avec les classes du panneau des consultations. Chaque lecteur ne garde que sa place dans sa page, et ce qu’il fait quand l’Analyste est désactivé : le lecteur de consultation retire ses boutons ✧, celui d’une conversation se réaffiche. Ce qu’il analyse lui est décrit par une `AnalystSource` : son titre, son historique, sa façon d’envoyer, les contextes proposés, les décisions et le premier brouillon. [consultation-analyst.ts](../src/views/library/consultation-analyst.ts) en fournit une pour un tour de consultation.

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
- **Ce qui part.** Rien n’est préparé sans demande : le brouillon est vide, ou contient le passage choisi. « + Contexte » propose « Toute la conversation » au format IA, et les décisions confirmées. Chaque question note la version de l’archive à laquelle elle a été posée.
- **Le désactiver.** À la première ouverture, une présentation dit ce que fait l’Analyste et ce qu’il transmet, avec « Compris » et « Désactiver l’Analyste ». Ce second lien reste au pied du panneau. Il éteint le réglage de Paramètres, et le lecteur se réaffiche sans aucune commande d’analyse.

## Étape 4 — Portée, destinataire et demandes

- Portée : la sélection, un message, les derniers échanges, une plage, les brins ou toute la conversation. Le texte est préparé au format IA, avec son volume estimé. S’il est trop long, l’aperçu le dit, sans coupure silencieuse.
- Destinataire : le site et son modèle, choisis avant le premier envoi. Le site de la conversation est possible : le dialogue part dans un fil séparé.
- Demandes prêtes : Retrouver, Critiquer, Distiller, Extraire. Elles remplissent le brouillon, rien ne part sans « Envoyer ».
- Suites : retenir un brin dans une réponse de l’Analyste, garder un avis à son nom, confirmer une décision.
- Exports : ceux d’une conversation (HTML, Markdown, Format IA, ZIP) restent la conversation brute. Une case « avec l’Analyste », décochée par défaut, y ajoute son dialogue, comme dans l’[export d’une consultation](consultations.md#sauvegarde-et-restauration).

## Étape 5 — Un seul réglage

« Paramètres → Lecture → Analyste » remplace « Paramètres → Consultations → Afficher l’analyste ». La valeur de `consultation-analyst-enabled` est reprise : une personne qui l’avait décoché le retrouve désactivé.

## Étape 6 — Essais

- Tests unitaires du stockage, de la synchronisation et de l’export.
- Le panneau : ouvrir, choisir une portée, vérifier l’aperçu, fermer et retrouver le passage.
- Analyste désactivé : aucun bouton, aucune place réservée, aucune requête.
- Avec de vrais comptes, sur une conversation longue : le dialogue avec le site de la conversation, puis avec un autre.
