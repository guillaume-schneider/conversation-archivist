# Conversation Archivist

Conversation Archivist est une extension Chromium Manifest V3 locale pour exporter la conversation actuellement ouverte et chargee sur `https://chatgpt.com/*`, `https://claude.ai/*` ou `https://gemini.google.com/*`.

Elle ne contacte aucun serveur d'archivage, ne contient pas de telemetrie, ne charge pas de script distant et n'utilise pas d'API privee ChatGPT, Claude ou Gemini. L'extraction se fait depuis le DOM visible ou charge dans l'onglet.

## Installation

```bash
npm install
npm run build
```

Puis ouvrir `chrome://extensions`, activer le mode developpeur, choisir "Load unpacked" et selectionner le dossier `dist/`.

## Utilisation

1. Ouvrir une conversation ChatGPT, Claude ou Gemini.
2. Ouvrir le popup "Conversation Archivist".
3. Vérifier le titre et le nombre de messages détectés automatiquement. Le bouton « Analyser à nouveau » actualise ces informations.
4. Choisir le mode de capture. Ouvrir « Options d’export » pour modifier les formats ou les ressources.
5. Cliquer sur « Exporter en ZIP » ou sur le bouton correspondant aux formats sélectionnés.

Le mode `Rapide` exporte le DOM deja charge. Le mode `Complet` tente de faire defiler la page pour monter davantage de messages dans le DOM, sans boucle infinie et sans appel reseau applicatif.

Le rapport indique le nombre de messages exportés et signale quand le début de l’historique reste non vérifié. Le ZIP est présélectionné et contient les trois formats de lecture. Les cases Images et Fichiers joints contrôlent séparément les références ajoutées à l’inventaire des ressources.

Pendant un export complet, le compteur suit la collecte. « Arrêter et exporter » termine le parcours et génère les formats choisis avec les messages recueillis. Vous pouvez fermer la fenêtre de l’extension et la rouvrir sur le même onglet pour retrouver la progression ou le résultat. Le résumé affiche le premier et le dernier message exportés ainsi que la raison de l’arrêt. L’onglet conserve ce suivi en mémoire jusqu’au prochain export ou au rechargement de la page.

Les fichiers sont enregistres par l'onglet lui-meme, dans le dossier de telechargement de Chrome : le popup peut etre ferme pendant l'export. Au premier export de plusieurs formats, Chrome demande d'autoriser le site a "telecharger plusieurs fichiers" ; si cette autorisation a ete refusee, seul le premier fichier arrive (reglage dans `chrome://settings/content/automaticDownloads`).

## Archives et base centrale

« Enregistrer dans les archives » garde la conversation dans l’extension et la met à jour aux visites suivantes ; la page « Archives » permet de les consulter, exporter et supprimer.

Sur une conversation archivée, l’icône de l’extension affiche le nombre de messages chargés que l’archive n’a pas encore (nouveaux ou modifiés), et le bouton du popup devient « Mettre à jour l’archive (+N) ». La vérification a lieu quand la page ne bouge plus depuis 3 secondes, jamais pendant un export.

« Mettre à jour » (sur une archive) ou « Tout mettre à jour » (page « Archives ») ouvre chaque conversation dans une fenêtre à part, avec votre session, la met à jour comme le bouton du popup, puis referme la fenêtre. Laissez-la ouverte, même derrière les autres : réduite, les sites ne chargent plus les messages. « Vérifier les nouveaux messages » fait de même sans rien enregistrer : chaque conversation est ouverte, ses messages chargés (les plus récents) sont comparés à l’archive, et chaque ligne indique combien manquent. « Mettre à jour celles qui ont du nouveau » ne met ensuite à jour que celles-là. Une conversation qui ne s’affiche pas en 45 secondes (connexion requise, conversation supprimée) est signalée en échec, sans rien modifier.

En lecture (page « Archives » ou fichier HTML exporté), le sommaire se règle en tirant son bord droit (double-clic : largeur par défaut ; plus étroit que 120 px, il se replie) et se replie avec le bouton de son en-tête. Les trois icônes en haut de la conversation choisissent la longueur des lignes : étroite, normale ou large. Ces réglages sont gardés d'une visite à l'autre.

Le crayon à côté d’un titre le renomme ; les mises à jour depuis le site gardent ce titre, et un titre vide rétablit celui du site. Le bouton en haut à droite choisit le thème : automatique (celui du système), clair ou sombre.

Les dossiers, dans la colonne de gauche, rangent les archives : un nom et une couleur chacun, une archive par dossier, un seul niveau. « + Nouveau dossier » en crée un ; « Ranger » sur une archive (ou dans la lecture) la met dans un dossier, ou glissez l’archive sur le dossier. Un dossier choisi n’affiche que ses archives : la recherche, « Vérifier les nouveaux messages » et « Tout mettre à jour » ne portent alors que sur elles, et « Exporter le dossier » les réunit dans un seul ZIP. « ⋯ » ou « Modifier » renomme un dossier, change sa couleur ou le supprime : ses archives restent, dans « Sans dossier ». Le popup propose aussi de choisir le dossier en archivant. Les dossiers se partagent avec la base centrale et la sauvegarde (`folders.json`), et un ZIP emporte le sien : réimporté ailleurs, l’archive retrouve son dossier.

Les tags complètent les dossiers : une archive peut en porter plusieurs. « + Tag » sous le titre en ajoute (Entrée ou virgule pour enchaîner ; les tags déjà utilisés sont proposés et gardent leur écriture, « YAML » et « yaml » étant le même tag). Un clic sur un tag filtre la liste, en plus du dossier affiché ; la colonne de gauche les liste avec leur nombre d’archives, et permet de les renommer ou de les retirer de toutes les archives à la fois. Les tags suivent l’archive dans la sauvegarde, la base centrale et les ZIP, figurent dans l’export Markdown, et la recherche les trouve (« #yaml »).

Le « Format IA » donne une conversation sous la forme qu’un modèle lit le mieux : un court en-tête YAML (titre, plateforme, dates, tags), puis chaque message entre balises `<message n="…" role="…">`, avec ses sources et ses artifacts à l’intérieur, et les images par leur seul nom. « Format IA, copier » le met dans le presse-papier, prêt à coller dans ChatGPT, Claude ou Gemini ; « Format IA (.md) » l’enregistre. Les deux indiquent sa taille approximative en tokens.

Le lecteur propose « Répondre » pour les archives ChatGPT, Claude et Gemini : replié en un bouton par défaut (le choix est retenu), il envoie le message dans la vraie conversation, ouverte dans une fenêtre en arrière-plan comme pour « Mettre à jour ». La question rejoint le fil aussitôt, la réponse s’y écrit avec la mise en forme du site, puis l’archive enregistrée la remplace sur place. La fenêtre reste ouverte pour le message suivant et se ferme avec le lecteur. Un message à la fois, toujours envoyé par vous ; si le site demande quelque chose (connexion, vérification), « Montrer la conversation » amène sa fenêtre au premier plan. « + Nouvelle conversation » ouvre une page où poser la première question, sur le dernier site utilisé : on y change de site sans perdre ce qui est écrit, et on choisit le dossier et le tag de la future archive. La conversation est archivée dès la première réponse, puis se poursuit dans le lecteur. La fenêtre ouverte en arrière-plan se comporte comme si elle était regardée, même recouverte par d’autres : un petit script, actif dans cette seule fenêtre, l’indique au site. Si un site change et que quelque chose ne marche plus, « Diagnostiquer le site » (en bas du menu des modèles, ou sous un échec) relève ce que l’extension trouve sur sa page (commandes, menus des modèles et de la puissance), sans le texte de la conversation, dans un fichier des téléchargements. La pastille du modèle lit le menu du site (sa fenêtre s’ouvre pour cela) et y choisit le modèle et sa puissance (« Effort » de Claude, curseur « Power » de ChatGPT, « Niveau de réflexion » de Gemini) : la liste est toujours celle que le site propose à votre compte.

La recherche de la page « Archives » parcourt les titres et le texte de tous les messages, sans tenir compte des accents ni des majuscules ; tous les mots doivent figurer dans la conversation. Chaque résultat montre ses passages ; un clic ouvre la lecture sur ce message, la recherche déjà remplie.

Pour partager ces archives entre Chrome, Edge, Brave et Vivaldi, installez la base centrale (Windows, Node.js requis). Elle place un sous-dossier par conversation dans `Documents\Conversation Archivist`, que chaque navigateur lit et met à jour :

```powershell
powershell -ExecutionPolicy Bypass -File host\install.ps1 -ExtensionId <identifiant>
```

L’identifiant et la commande complète s’affichent dans la page « Archives ». Une extension non empaquetée peut avoir un identifiant par navigateur : relancez la commande avec chacun (les précédents restent autorisés). `-Root <dossier>` choisit un autre emplacement. Relancez aussi le script après une mise à jour de `host/`. `host\uninstall.ps1` retire l’inscription sans toucher aux archives.

Synchronisation : en arrière-plan, après chaque archivage, avant chaque mise à jour (la conversation part de la dernière version connue de la base), au démarrage du navigateur, toutes les 30 minutes et à l’ouverture de la page « Archives ». Fermer le popup ne l’interrompt pas. Une archive modifiée dans deux navigateurs entre deux synchronisations est fusionnée comme une mise à jour : les messages des deux versions sont gardés, une réponse modifiée garde son ancien texte dans l’historique. Si les deux versions n’ont aucun message en commun, la plus récente l’emporte et l’autre est conservée dans `conflicts/` de son sous-dossier. Une suppression se propage aux autres navigateurs. Sans base centrale, la copie va dans le dossier choisi ou, sous Brave, dans `Téléchargements/Conversation Archivist`.

## Formats

- JSON canonique versionne.
- Markdown genere depuis le JSON normalise.
- HTML autonome avec styles integres.
- ZIP contenant `conversation.json`, `conversation.md`, `conversation.html`, les rapports, les listes de sources/fichiers/artifacts et les fragments HTML bruts.

## Limites connues

Les interfaces ChatGPT, Claude et Gemini changent souvent. Les selecteurs fournis sont des strategies robustes mais non confirmes par des fixtures DOM reelles dans ce depot. Une extraction partielle est signalee par `diagnostics.status = "partial"` et par des avertissements explicites.

Pour consulter les fichiers hors ligne, sélectionnez ZIP, puis cochez « Inclure les fichiers accessibles dans le ZIP ». Cette option désactivée par défaut demande les ressources sélectionnées à leurs hébergeurs. Après extraction du ZIP, ouvrez `conversation.html` à côté du dossier `assets/`. Les fichiers indisponibles sont signalés dans la liste des ressources et le rapport. Les copies sont limitées à 100 Mio au total et à 15 secondes par requête.

## Verification manuelle

1. Construire l'extension avec `npm run build`.
2. Installer `dist/` en mode developpeur.
3. Tester sur une conversation ChatGPT courte avec texte, code, tableau et source.
4. Tester sur une conversation Claude avec un artifact visible.
5. Comparer le nombre de messages affiche dans le popup au DOM visible.
6. Ouvrir le ZIP et verifier les fichiers `conversation.*` et `extraction-report.*`.
7. Tester une image générée par Gemini avec la copie hors ligne activée. Après extraction du ZIP, ouvrir `conversation.html` hors connexion et vérifier que l’image apparaît dans la réponse.

## Confidentialite

L’extension utilise `activeTab` pour identifier l’onglet et `scripting` pour y charger son lecteur si la conversation était déjà ouverte. Les permissions d’hôte couvrent ChatGPT, Claude, Gemini et les hébergeurs d’images de Google (`lh3.googleusercontent.com`, `lh3.google.com`). Si la copie hors ligne d’une image Gemini échoue dans l’onglet, le service worker réessaie sur cet hébergeur avec la session Google disponible, dans la limite de 32 Mio par image.

Les conversations archivées sont conservées dans la base IndexedDB de l’extension, sur cet ordinateur ; chaque site n’accède qu’à ses propres archives. Selon le réglage, une copie va dans le dossier choisi, dans `Téléchargements/Conversation Archivist` (`downloads`) ou dans la base centrale (`nativeMessaging`, `offscreen`, `alarms`). La base centrale est un programme local installé par `host/install.ps1` : il ne lit et n’écrit que sous son dossier, n’accepte que les extensions dont l’identifiant a été donné à l’installation, et ne communique avec aucun serveur. Rien n’est envoyé ailleurs que sur ce disque.
