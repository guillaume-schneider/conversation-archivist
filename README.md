# Brinfolio

La [documentation produit](docs/produit/README.md) rassemble la vision, les usages proposés, le positionnement et les expériences à mener.

Brinfolio est une extension Chromium Manifest V3 locale pour exporter la conversation actuellement ouverte et chargee sur `https://chatgpt.com/*`, `https://claude.ai/*` ou `https://gemini.google.com/*`.

Brinfolio s’appelait auparavant Conversation Archivist. Les dossiers de copie (`Documents\Conversation Archivist`, `Téléchargements/Conversation Archivist`, le dossier de Google Drive) gardent ce nom, pour que les archives déjà copiées restent au même endroit.

Elle ne contacte aucun serveur d'archivage, ne contient pas de telemetrie, ne charge pas de script distant et n'utilise pas d'API privee ChatGPT, Claude ou Gemini. L'extraction se fait depuis le DOM visible ou charge dans l'onglet.

Seule exception : sur ChatGPT, un petit script lu dans la page elle-même (`src/capture/chatgpt/dil-state.ts`) relève, au moment de la capture, la description des réponses mises en page (simulateurs à curseurs, sources des pastilles), que la page garde en mémoire sans l'écrire dans le DOM. Rien de cette description n'est exécuté : seules les bornes des curseurs et des formules arithmétiques sont conservées, puis recalculées par le lecteur quand on bouge un curseur. Si ChatGPT range ces informations ailleurs, les valeurs restent celles de la capture.

Les icônes de sites que ChatGPT affiche à côté d'un produit ou dans une pastille de source viennent du service de favicons de Google, que la page ne peut pas lire. Le service worker les télécharge une fois à la capture, sans cookie (`src/capture/favicons.ts`), et les écrit dans l'archive en `data:` : le lecteur et les exports n'en chargent jamais à distance. Ces requêtes ne portent que les domaines que ChatGPT vient lui-même de demander à Google. Une icône indisponible est simplement omise.

## Installation

```bash
npm install
npm run build
```

Puis ouvrir `chrome://extensions`, activer le mode developpeur, choisir "Load unpacked" et selectionner le dossier `dist/`.

## Utilisation

1. Ouvrir une conversation ChatGPT, Claude ou Gemini.
2. Ouvrir le popup "Brinfolio".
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

Quand l’extension apprend à mieux capturer un type de message (par exemple les mises en page et simulateurs de ChatGPT), les messages archivés avant et concernés sont comptés dans ce « +N » : la mise à jour suivante les recapture, même si leur texte n’a pas changé, en gardant leurs fichiers, leurs brins et leur historique. La liste de ces changements et des messages qu’ils concernent est dans `src/capture/capture-version.ts`.

« Mettre à jour » (sur une archive) ou « Tout mettre à jour » (page « Archives ») ouvre chaque conversation dans une fenêtre à part, avec votre session, la met à jour comme le bouton du popup, puis referme la fenêtre. Laissez-la ouverte, même derrière les autres : réduite, les sites ne chargent plus les messages. « Vérifier les nouveaux messages » fait de même sans rien enregistrer : chaque conversation est ouverte, ses messages chargés (les plus récents) sont comparés à l’archive, et chaque ligne indique combien manquent. « Mettre à jour celles qui ont du nouveau » ne met ensuite à jour que celles-là. Une conversation qui ne s’affiche pas en 45 secondes (connexion requise, conversation supprimée) est signalée en échec, sans rien modifier.

En lecture (page « Archives » ou fichier HTML exporté), le sommaire se règle en tirant son bord droit (double-clic : largeur par défaut ; plus étroit que 120 px, il se replie) et se replie avec le bouton de son en-tête. Les trois icônes en haut de la conversation choisissent la longueur des lignes : étroite, normale ou large. Ces réglages sont gardés d'une visite à l'autre.

Le crayon à côté d’un titre le renomme ; les mises à jour depuis le site gardent ce titre, et un titre vide rétablit celui du site. Le bouton en haut à droite choisit le thème : automatique (celui du système), clair ou sombre.

Les dossiers, dans la colonne de gauche, rangent les archives : un nom et une couleur chacun, une archive par dossier, un seul niveau. « + Nouveau dossier » en crée un ; « Ranger » sur une archive (ou dans la lecture) la met dans un dossier, ou glissez l’archive sur le dossier. Un dossier choisi n’affiche que ses archives : la recherche, « Vérifier les nouveaux messages » et « Tout mettre à jour » ne portent alors que sur elles, et « Exporter le dossier » les réunit dans un seul ZIP. « ⋯ » ou « Modifier » renomme un dossier, change sa couleur ou le supprime : ses archives restent, dans « Sans dossier ». Le popup propose aussi de choisir le dossier en archivant. Les dossiers se partagent avec la base centrale et la sauvegarde (`folders.json`), et un ZIP emporte le sien : réimporté ailleurs, l’archive retrouve son dossier.

Les tags complètent les dossiers : une archive peut en porter plusieurs. « + Tag » sous le titre en ajoute (Entrée ou virgule pour enchaîner ; les tags déjà utilisés sont proposés et gardent leur écriture, « YAML » et « yaml » étant le même tag). Un clic sur un tag filtre la liste, en plus du dossier affiché ; la colonne de gauche les liste avec leur nombre d’archives, et permet de les renommer ou de les retirer de toutes les archives à la fois. Les tags suivent l’archive dans la sauvegarde, la base centrale et les ZIP, figurent dans l’export Markdown, et la recherche les trouve (« #yaml »).

Les brins gardent ce qui compte dans une conversation. Dans la lecture d’une archive, sélectionnez un passage d’un message : « Retenir » apparaît à côté (ou appuyez sur R). L’en-tête de chaque message a aussi son bouton « Retenir », au survol : il retient la sélection faite dans ce message, ou explique le geste et propose de garder le message entier. Une astuce le rappelle en haut de la conversation jusqu’au premier brin retenu (ou jusqu’à « Compris »). Le passage est gardé aussitôt, surligné, et une petite fenêtre propose une note (pourquoi il compte) et des étiquettes libres, séparées par des virgules (« contrainte, à revoir ») ; les étiquettes déjà utilisées sont proposées. « Annuler » le retire. Le repère dans l’en-tête du message compte ses brins et les liste ; un clic sur un passage surligné le rouvre pour le modifier ou le supprimer. Si la réponse a changé depuis, le brin reste lisible par sa copie, avec la mention « Le passage a changé depuis ». Les exports Markdown et HTML les listent dans une section « Brins » après les messages, chacun avec sa note, ses étiquettes et son message. Les brins suivent l’archive dans la sauvegarde, la base centrale, Google Drive et les ZIP ; une mise à jour de la conversation ne les perd pas. Toutes les versions de l’extension qui partagent une base doivent connaître les brins : rechargez-la dans chaque navigateur.

La page « Archives » propose deux onglets : « Conversations » et « Brins ». L’onglet « Brins » montre ceux des archives affichées (le dossier et le tag choisis), les plus récents d’abord, avec leur copie mise en forme, leur note, leurs étiquettes et la conversation d’où ils viennent. Les étiquettes en haut filtrent la liste (un second clic retire le filtre), comme un clic sur l’étiquette d’un brin ; la recherche parcourt les copies, les notes, les étiquettes (« #contrainte ») et les titres. « Voir dans la conversation » ouvre la lecture sur le passage, qui clignote avec l’étiquette « Votre brin » ; si la réponse a changé depuis, la liste des brins du message s’ouvre avec sa copie.

« Insérer un brin », à côté du champ de « Répondre » et de la page « Nouvelle conversation », propose les brins du dossier de la conversation (ou du dossier choisi pour la nouvelle), et d’un clic ceux de tous les dossiers ; la recherche les filtre en tapant, les flèches et Entrée les choisissent. Le brin choisi s’insère là où se trouve le curseur, cité, avec sa note et sa source ; c’est toujours vous qui envoyez. Le bouton n’apparaît qu’une fois un premier brin retenu.

Le « Format IA » donne une conversation sous la forme qu’un modèle lit le mieux : un court en-tête YAML (titre, plateforme, dates, tags), puis chaque message entre balises `<message n="…" role="…">`, avec ses sources et ses artifacts à l’intérieur, et les images par leur seul nom. « Format IA, copier » le met dans le presse-papier, prêt à coller dans ChatGPT, Claude ou Gemini ; « Format IA (.md) » l’enregistre. Les deux indiquent sa taille approximative en tokens.

Dans l’en-tête d’un dossier, à côté de « Exporter le dossier (ZIP) » (ou sur la ligne d’un tag), « Format IA » réunit ses conversations en un seul texte (pour toutes les conversations, il est avec les boutons au-dessus de la liste), chacune entre ses balises `<conversation titre="…">` ; pendant une recherche, seulement celles trouvées. Sous l’onglet « Brins », « Composer un folio », à droite de la recherche, réunit les brins affichés, groupés par leur première étiquette, avec la note et la source de chacun, « Pour une IA » (balisé) ou « Lisible » (Markdown), sous un titre à choisir. Dans les deux cas, une fenêtre montre le texte exact et sa taille en tokens ; on y décoche ce qui ne doit pas y être, puis « Copier », « Enregistrer » ou « Nouvelle conversation », qui ouvre la page de première question avec ce texte, sous une ligne laissée pour la question. Un fil dit ce que vous tenez pour établi, dans vos mots, avec les brins qui l’appuient : « On garde l’offre gratuite, 100 Go suffisent », appuyé par deux passages de deux conversations. Dans la fenêtre d’un brin, au lecteur, « En faire un fil » propose sa note comme énoncé, à reformuler ; un autre brin peut être rattaché à un fil du même dossier. L’onglet « Fils » montre ceux du dossier choisi, filtrés par statut (Validé, À vérifier, Proposé, Remplacé, Abandonné ; par défaut, ceux en cours) et par la recherche ; chacun se modifie sur place, et « + Brin » ou « Détacher » changent ses sources. Un fil sans source le dit. Dans l’onglet « Brins », chaque brin dit quels fils il appuie. « Contexte du dossier » réunit les fils validés et à vérifier, avec leurs passages, en un seul texte pour une IA ou à lire : à copier, enregistrer ou donner à une nouvelle conversation. Les fils se partagent avec la base centrale et la sauvegarde (`fils.json`).

Pour un folio, « Garder ce folio » le garde dans l’onglet « Folios », qui réunit les folios de tous les dossiers ; « + Nouveau folio » en commence un vide. Sur la page d’un folio, on change son titre, l’ordre de ses éléments (↑, ↓), on en retire, on ajoute du texte entre les brins (« + Texte ») et des brins de n’importe quelle conversation (« + Brins ») ; puis « Copier », « Exporter (.md) » ou « Nouvelle conversation ». Un folio cite ses brins sans les recopier : modifiés, il montre leur nouvelle version ; supprimés, il le dit. Les folios se partagent avec la base centrale et la sauvegarde (`folios.json`).

Pour continuer une conversation sur un autre site, « Reprendre ailleurs », dans la lecture, ouvre la page de première question sur un autre site (celui utilisé en dernier, s’il n’est pas le sien), rangée dans le même dossier, avec la conversation au format IA sous une phrase d’introduction que l’on peut changer avant d’envoyer.

Le lecteur propose « Répondre » pour les archives ChatGPT, Claude et Gemini : replié en un bouton par défaut (le choix est retenu), il envoie le message dans la vraie conversation, ouverte dans une fenêtre en arrière-plan comme pour « Mettre à jour ». La question rejoint la conversation aussitôt, la réponse s’y écrit avec la mise en forme du site, puis l’archive enregistrée la remplace sur place. La fenêtre reste ouverte pour le message suivant et se ferme avec le lecteur. Un message à la fois, toujours envoyé par vous ; si le site demande quelque chose (connexion, vérification), « Montrer la conversation » amène sa fenêtre au premier plan. « + Nouvelle conversation » ouvre une page où poser la première question, sur le dernier site utilisé : on y change de site sans perdre ce qui est écrit, et on choisit le dossier et le tag de la future archive. La conversation est archivée dès la première réponse, puis se poursuit dans le lecteur. La fenêtre ouverte en arrière-plan se comporte comme si elle était regardée, même recouverte par d’autres : un petit script, actif dans cette seule fenêtre, l’indique au site. Si un site change et que quelque chose ne marche plus, « Diagnostiquer le site » (en bas du menu des modèles, ou sous un échec) relève ce que l’extension trouve sur sa page (commandes, menus des modèles et de la puissance), sans le texte de la conversation, dans un fichier des téléchargements. La pastille du modèle lit le menu du site (sa fenêtre s’ouvre pour cela) et y choisit le modèle et sa puissance (« Effort » de Claude, curseur « Power » de ChatGPT, « Niveau de réflexion » de Gemini) : la liste est toujours celle que le site propose à votre compte.

La recherche de la page « Archives » parcourt les titres et le texte de tous les messages, sans tenir compte des accents ni des majuscules ; tous les mots doivent figurer dans la conversation. Chaque résultat montre ses passages ; un clic ouvre la lecture sur ce message, la recherche déjà remplie.

Pour partager ces archives entre Chrome, Edge, Brave et Vivaldi, installez la base centrale (Windows, Node.js requis). Elle place un sous-dossier par conversation dans `Documents\Conversation Archivist`, que chaque navigateur lit et met à jour :

```powershell
powershell -ExecutionPolicy Bypass -File host\install.ps1 -ExtensionId <identifiant>
```

L’identifiant et la commande complète s’affichent dans la page « Archives ». Une extension non empaquetée peut avoir un identifiant par navigateur : relancez la commande avec chacun (les précédents restent autorisés). `-Root <dossier>` choisit un autre emplacement ; sinon, une réinstallation garde le dossier choisi depuis l’extension. Relancez aussi le script après une mise à jour de `host/`. `host\uninstall.ps1` retire l’inscription sans toucher aux archives.

Paramètres : le bouton « Paramètres » de la page « Archives » réunit la sauvegarde, la base centrale et la synchronisation ; à côté, un indicateur montre l’état de la copie (« Base centrale connectée », « Sauvegarde à jour », modifications en attente, accès à redonner) et y mène.

Synchronisation : automatique par défaut, en arrière-plan, après chaque archivage, avant chaque mise à jour (la conversation part de la dernière version connue de la base), au démarrage du navigateur, toutes les 30 minutes (15 minutes à 4 heures, au choix dans les Paramètres) et à l’ouverture de la page « Archives ». Désactivée dans les Paramètres, rien n’est copié tant que vous ne cliquez pas « Synchroniser maintenant », qui indique aussi la dernière synchronisation. Fermer le popup ne l’interrompt pas. Une archive modifiée dans deux navigateurs entre deux synchronisations est fusionnée comme une mise à jour : les messages des deux versions sont gardés, une réponse modifiée garde son ancien texte dans l’historique. Si les deux versions n’ont aucun message en commun, la plus récente l’emporte et l’autre est conservée dans `conflicts/` de son sous-dossier. Une suppression se propage aux autres navigateurs : elle est notée dans le dossier `suppressions` de la base (un petit fichier par conversation, à laisser en place). Un sous-dossier de conversation qui manque dans la base sans y être noté, effacé à la main ou perdu, ou dont `conversation.json` a disparu, est récrit depuis le navigateur à la synchronisation suivante, au lieu d’être supprimé partout. Sans base centrale, la copie va dans le dossier choisi ou, sous Brave, dans `Téléchargements/Conversation Archivist`.

Changer de base : dans les Paramètres, ce bouton ouvre une fenêtre avec toutes les options, celle en usage marquée. Base centrale, partagée par les navigateurs de l’ordinateur : Documents et les dossiers des applications de bureau Google Drive, OneDrive et Dropbox trouvés sur l’ordinateur, « Choisir un dossier… » (le sélecteur de Windows) ou « Taper un chemin ». Dans le nuage : Google Drive, sans rien installer (voir ci-dessous). Ce navigateur seulement : un dossier de sauvegarde (Téléchargements sous Brave), ou aucune copie. Un clic suffit ; quitter la base centrale la met de côté dans ce navigateur sans la désinstaller, et un clic sur son dossier la reprend. Une base centrale pas encore installée, ou installée avant cette option, affiche dans la fenêtre la commande d’installation à copier. Pour la base centrale, les archives du navigateur sont copiées dans le dossier choisi et fusionnées avec celles qui s’y trouvent déjà ; le dossier change pour tous les navigateurs de l’ordinateur, et l’ancien reste sur le disque. Dans un dossier Drive, OneDrive ou Dropbox, l’application du service copie la base dans le nuage et sur vos autres ordinateurs, chacun avec sa base centrale installée et pointée sur ce dossier. Quand deux ordinateurs écrivent en même temps, ces applications laissent une copie à côté du fichier (`index (1).json`, `conversation-PC.json`, « conflicted copy ») : la base fusionne les copies de l’index, et la synchronisation fusionne celles d’une conversation dans la version du navigateur, puis les retire.

Google Drive : « Google Drive », dans « Changer de base », ouvre la fenêtre de connexion de Google ; c’est tout. L’extension parle ensuite elle-même à l’API de Drive, sans programme local, et partage la base entre tous les navigateurs et ordinateurs connectés au même compte Google. Elle ne voit que les fichiers qu’elle a créés (accès `drive.file`), dans `Conversation Archivist` en haut de « Mon Drive » ; l’index est porté par chaque sous-dossier, si bien que deux ordinateurs qui écrivent en même temps ne se gênent pas. La connexion se renouvelle seule ; quand Google demande de la refaire, « Se reconnecter à Google Drive » (ou « Synchroniser maintenant ») rouvre sa fenêtre.

Pour l’auteur de l’extension, une seule fois (les utilisateurs n’ont rien à faire ; pas à pas dans [docs/google-drive.md](docs/google-drive.md), règles de confidentialité dans [PRIVACY.md](PRIVACY.md)) : dans Google Cloud, créer un projet, activer l’API Google Drive, configurer l’écran de consentement (« Externe », puis « En production » pour ouvrir la connexion à tous : l’accès `drive.file` ne demande pas de vérification), et créer un ID client OAuth « Application Web » dont les URI de redirection autorisés listent `https://<identifiant de l’extension>.chromiumapp.org/` (un par identifiant : une extension publiée a le même partout). Inscrire l’ID client dans `BUILT_IN_CLIENT_ID` (`src/sync/gdrive.ts`), ou le donner au build (`GOOGLE_CLIENT_ID=… npm run build`). Sans lui, l’option Google Drive est affichée grisée.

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

Les conversations archivées sont conservées dans la base IndexedDB de l’extension, sur cet ordinateur ; chaque site n’accède qu’à ses propres archives. Selon le réglage, une copie va dans le dossier choisi, dans `Téléchargements/Conversation Archivist` (`downloads`) ou dans la base centrale (`nativeMessaging`, `offscreen`, `alarms`). La base centrale est un programme local installé par `host/install.ps1` : il ne lit et n’écrit que sous son dossier, n’accepte que les extensions dont l’identifiant a été donné à l’installation, et ne communique avec aucun serveur. Rien n’est envoyé ailleurs que sur ce disque, sauf si vous choisissez Google Drive comme base : les archives vont alors dans votre Drive (`identity` pour la connexion Google, `www.googleapis.com` pour l’API), et l’extension n’y voit que ses propres fichiers.
