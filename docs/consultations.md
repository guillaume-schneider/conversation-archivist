# Consultations multi-IA

Le lecteur se lance depuis **Mes archives → Nouvelle consultation** ou depuis le titre d’une consultation existante. Voir aussi la [vision produit et les maquettes](produit/consultations.md).

L’Analyste est affiché par défaut. Pour le masquer, décochez **Paramètres → Analyste → Proposer l’Analyste à côté des conversations et des consultations** : ce réglage vaut pour les deux lecteurs. Le panneau propose aussi « Désactiver l’Analyste » à son pied, et à la première ouverture, comme à côté d’une conversation : c’est le même panneau ([analyst-panel.ts](../src/views/library/analyst-panel.ts)). La [cible produit](produit/analyste.md) explique dès la première ouverture comment le désactiver et l’étend aux conversations individuelles. Elle le rattache à la consultation plutôt qu’à un tour, ajoute un bilan de fin de tour et un contexte commun transmis à tous les modèles. Le bilan de fin de tour existe dans sa première version : une présélection de passages, faite sans clic par un moteur sans fenêtre, sous chaque tour (voir [moteurs.md](moteurs.md#étape-6--usages-automatiques)). Le contexte commun n’est pas encore développé.

## Réutiliser le lecteur de conversations

Toute évolution commune aux conversations et aux consultations se fait dans le lecteur partagé. Les réponses et l’Analyste passent par [activateContent](../src/views/export/reader.ts) pour les outils de copie et de sélection. Il faut relier le message à son archive avec [bindAnswerBrins](../src/views/library/brin-reader.ts) avant de monter ces outils. Le lecteur gère le double-clic, la sélection, la touche R, le surlignage et l’éditeur. Pour ajouter le passage à un folio, utiliser la même plage de texte via `messagePassage`. Une nouvelle action spécifique à la comparaison se place à côté de la barre commune.

Les [styles de défilement](../src/views/export/reader-scroll.css) sont partagés entre la bibliothèque et les exports autonomes.

## Une entrée dans la bibliothèque

La [liste](../src/views/library/consultation-list.ts) regroupe les clés d’archive de tous les tours, y compris les apartés et les dialogues de l’Analyste. La consultation se classe avec les autres archives selon le tri choisi. Sa date tient compte du dernier tour et des mises à jour des conversations. Les anciens enregistrements bénéficient du regroupement sans conversion.

- **Comparer** ouvre le lecteur à l’adresse locale `?consultation=<id>`. Renommer la consultation conserve les titres des sources. Le navigateur permet de revenir à la liste.
- **Conversations sources** déplie les archives individuelles pour les ranger, les lire, les actualiser ou les exporter. Le mode de sélection collective expose les sources sur lesquelles les actions vont porter. Un filtre de dossier ou de tag montre la consultation si au moins une conversation correspond. La liste dépliée respecte le filtre. Ouvrir la consultation affiche l’ensemble de la comparaison.
- La recherche regroupe les correspondances des sources. Elle parcourt également les questions, les copies de réponses et les décisions. Une consultation sans capture réussie reste accessible dans Toutes les archives.
- **Dissocier** efface le regroupement, les décisions et les copies locales de la consultation, y compris les réponses dont l’archivage a échoué. Les conversations archivées redeviennent indépendantes. Cette action demande confirmation.

## Sauvegarde et restauration

**Exporter ZIP** dans le lecteur inclut un fichier `consultations.json` version 1, les archives sources disponibles (analyste compris), leurs fichiers enregistrés, leurs brins et les dossiers concernés. Si une source manque, le lecteur demande confirmation avant de continuer avec les copies des réponses. L’export collectif depuis la liste reste une sélection de conversations.

L’export est brut par défaut : il ne garde que les questions et les réponses des sites, et le brouillon de composition. Quand la consultation contient un dialogue avec l’Analyste ou des décisions, la case **avec l’Analyste** apparaît à côté du bouton. Cochée, l’export ajoute ces dialogues, leurs conversations archivées et les décisions. Un export brut porte la marque `analystOmitted` : le restaurer là où la consultation existe déjà conserve l’Analyste présent.

**Paramètres → Analyste → Inclure l’Analyste dans les sauvegardes et synchronisations**, cochée par défaut, s’applique aux copies automatiques. Décochée, `consultations.json` est écrit sans l’Analyste, avec la même marque, et ses conversations archivées ne sont plus copiées. Une sauvegarde dans un dossier retire ceux qu’elle contenait. La base centrale et Google Drive les ignorent : ils ne sont ni envoyés, ni reçus, ni supprimés. À la fusion, une consultation reçue sans l’Analyste garde le dialogue local sur les tours identiques, ainsi que les décisions locales. Une conversation qui contient aussi la réponse d’un site reste copiée.

Utiliser **Importer une archive** pour restaurer le ZIP. Les conversations sont restaurées avant le regroupement. Une seconde importation ignore les versions déjà présentes. Une restauration explicite peut rétablir une consultation dissociée. Elle n’applique jamais les suppressions d’un autre appareil.

La synchronisation complète échange le manifeste avec la base et la sauvegarde configurées. La dernière modification datée de chaque consultation l’emporte, y compris pour le brouillon. Une suppression l’emporte à date égale. Les modifications simultanées d’une même consultation ne sont pas fusionnées par bloc. La sauvegarde via Téléchargements fonctionne en écriture seule.

## Audit technique

- Le lecteur de la bibliothèque gère un relais actif pour une conversation. Le dialogue de comparaison possède ses propres sessions et laisse ce lecteur disponible pour ouvrir chaque archive source.
- [RelaySession](../src/views/library/relay.ts) envoie une question, suit la rédaction et demande une capture. Une réponse est tenue pour finie quand le site n’affiche plus de bouton d’arrêt et que son texte reste immobile pendant 3 secondes. Un agent comme ChatGPT écrit parfois une phrase (« Je vais chercher… »), puis travaille sans bouton d’arrêt visible entre deux étapes : un délai plus court archivait cette phrase à la place de la réponse. [RefreshSession](../src/views/library/refresh.ts) gère une fenêtre par session. Les tâches de capture sont suivies dans les onglets concernés. Deux fournisseurs distincts peuvent donc travailler en parallèle au niveau de l’extension. Le comportement des sites reste à vérifier avec des comptes réels.
- Le stockage IndexedDB associe une clé à chaque conversation. Une consultation regroupe plusieurs clés. Le prototype utilise les transactions de [store.ts](../src/data/store.ts) pour les comparaisons locales et conserve le format des archives compatible avec le lecteur existant.

## Contrat du prototype

[Consultation](../src/data/consultations.ts) possède un identifiant aléatoire et une suite de tours. Un tour fixe la question, la date et les destinataires. Chaque réponse porte le site, son état, le texte Markdown reçu et, si disponible, la clé et l’URL de la conversation. Une clé héritée indique la conversation précédente quand la nouvelle capture échoue. Le lien ouvre cette conversation et ne garantit alors pas que le dernier message y figure.

1. Un verrou Web Locks réserve le dialogue à un seul onglet de la bibliothèque. L’utilisateur choisit au moins deux sites au premier tour. Les tours suivants acceptent un seul site. Les cases indiquent les nouvelles conversations.
2. Chaque site reprend sa dernière conversation connue, même après un tour auquel il n’a pas participé. Seule la question courante part vers les sites cochés. Les réponses et apartés des autres sites restent privés.
3. Avant tout envoi, une transaction inscrit le tour en attente. Un échec initial interdit l’envoi. Chaque session publie sa progression indépendamment. Le [rendu Markdown](../src/shared/markdown-render.ts) reconstruit les éléments du document sans injecter le HTML des sites.
4. Chaque fin de session enregistre un instantané. Les états distinguent archive mise à jour, échec de capture, échec du relais et suivi arrêté. Arrêter le suivi ne rappelle pas un message envoyé. Une fermeture brutale peut laisser des fenêtres ouvertes et des tours en attente. À la réouverture, ces tours indiquent une interruption. Vérifier le site avant toute relance manuelle. Aucun renvoi automatique.
5. Au premier accès, une transaction migre les données de `consultations-v1` dans les magasins IndexedDB `consultations` et `consultationTurns`. Une réponse met à jour son tour et la fiche. Une modification de titre, de décision ou de brouillon écrit seulement la fiche. L’épinglage et la hauteur restent temporaires.

Quand la capture identifie la dernière réponse, elle conserve son identifiant, son numéro de révision et la date de capture. **Voir le message** ouvre la conversation à cet emplacement. Une version différente ou absente laisse la copie Markdown lisible. Pour les anciennes réponses sans identifiant, seul un texte unique dans la conversation permet le rattachement.

## Utiliser le lecteur

La consultation s’ouvre en pleine page. Le sélecteur en haut permet de rouvrir une comparaison ou de démarrer une nouvelle consultation. Le sommaire rétractable recherche dans les questions et les réponses. Sélectionner un résultat affiche la réponse correspondante dans le duo. Sur petit écran, les réponses se suivent verticalement.

La première réponse sert de référence. Cliquer sur le nom d’un fournisseur pour changer la réponse affichée dans cette colonne, ou sur **Épingler** pour déplacer la référence. **Voir les 3 réponses** affiche tout le tour. **Hauteur** règle chaque tour indépendamment. Quand une réponse déborde, une barre indique la progression et **Lire en grand** ouvre le texte dans un lecteur individuel.

Le sommaire et les boutons de largeur reprennent les réglages des conversations classiques. Quand le sommaire est réduit, la loupe permet de le rouvrir directement sur la recherche.

**Répondre** ouvre la zone de saisie. Sous le texte, cocher un site pour l’ajouter aux destinataires. Le bouton sous une réponse sélectionne uniquement son auteur. **Tous** réactive les trois sites, y compris ceux qui n’ont pas encore de conversation. Vérifier les destinataires avant l’envoi. Le raccourci Ctrl ou Cmd + Entrée envoie la question.

- **Par défaut** utilise le modèle actif sur le site. Cliquer sur ce libellé ou sur le nom du modèle sélectionné pour charger les choix du fournisseur. La saisie reste disponible. **Actualiser** relit la liste et Échap ferme le menu. Pour un choix explicite, le relais sélectionne le modèle puis relit le menu avant d’envoyer. En l’absence de confirmation, seul cet envoi est bloqué. Le site peut mémoriser le changement de modèle.
- **Préparer une relance** remet le texte de la question dans le brouillon et sélectionne uniquement le site concerné. Vérifier le site avant d’envoyer, surtout après une interruption. La relance crée un nouveau tour. Une réponse sans clé d’archive repart dans une nouvelle conversation.
- Le **marque-page** conserve le passage sélectionné ou la réponse complète. Le [rattachement à la source](../src/views/library/consultation-brins.ts) exige une correspondance unique dans l’archive. Si le texte a changé, si le passage se répète ou si la mise en forme empêche de le retrouver, ouvrir la conversation pour y créer le brin. **+ Folio** retient le passage et propose les folios existants ou la création d’un nouveau folio.
- **Composer** ouvre un panneau redimensionnable. L’onglet Brins rassemble les passages des conversations sources, y compris les échanges archivés avec l’Analyste. Insérer un passage dans le brouillon ou l’ajouter à la composition. Réordonner les passages puis copier le texte ou donner un titre et créer le folio. Le titre, les notes, les sections, les références aux brins et leur ordre sont enregistrés automatiquement. Un brin manquant reste signalé jusqu’à restauration ou retrait du bloc.
- **Analyste** prépare localement une question et les réponses terminées du tour dans un brouillon modifiable. Cocher les réponses à inclure ou utiliser ✧ sous une réponse pour examiner un passage sélectionné. Relire le brouillon avant de choisir un site et d’envoyer. Le [dialogue de l’Analyste](../src/views/library/consultation-analyst.ts) utilise le modèle par défaut dans une conversation distincte, même avec un site déjà consulté. Le suivi reste lié au tour, dans son champ analysis. **Discuter du bilan** reprend cette conversation lorsqu’elle a été archivée. Aucune décision ne passe automatiquement à une autre question. Pour l’instant, aucune commande ne joint ce travail à la question envoyée aux modèles : il faut le copier dans la saisie.

La composition accepte des notes et titres de section. **Aperçu** rend le Markdown avant la création du folio. Dans le panneau de l’Analyste, **Décisions** permet d’enregistrer, modifier et oublier les choix de la consultation. **+ Contexte** ajoute au brouillon de l’Analyste les décisions, la composition ou le tour courant. Les raccourcis de conseil et de présélection préparent une demande à relire avant envoi. Ils ne valident aucun brin automatiquement.

## Vérification dans Chromium

Charger dist après compilation. Se connecter aux trois sites et utiliser une question sans données sensibles. Vérifier trois envois uniques, les statuts indépendants, la fermeture des fenêtres et les trois archives. Épingler une réponse longue, changer de hauteur et vérifier le défilement. Relancer Claude seul, puis les trois sites. Contrôler que chaque site conserve sa conversation et que l’aparté reste chez Claude. Fermer puis rouvrir le dialogue, sélectionner la consultation et vérifier chaque lien. Refaire avec un site déconnecté puis tester l’arrêt et la suppression.

Les [tests automatisés](../tests/unit/consultations.test.mjs) simulent les sites et IndexedDB. Ils ne valident ni la connexion ni les sélecteurs des interfaces distantes.

## Suite

- Mesurer le temps d’ouverture et la mémoire du lecteur sur des consultations longues. La liste et la synchronisation chargent encore tous les tours.
- Donner un identifiant stable à chaque participant pour permettre plusieurs modèles du même site.
- Tester les conflits de modification simultanée sur deux appareils et proposer une résolution manuelle.
