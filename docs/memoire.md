# Mémoire d'une conversation — plan

Aujourd'hui, un moteur sans mémoire (un modèle local, une API) reçoit tout l'historique de la conversation à chaque question, même quand il dépasse ce que le moteur accepte. Ce document propose de donner à chaque conversation une **mémoire** : ce que Brinfolio sait d'elle, et qui évolue avec elle. La distillation n'en est qu'une opération parmi d'autres.

## La règle : proposer, expliquer, confirmer

Brinfolio ne change jamais la mémoire tout seul. Chaque changement est une **proposition** :
- ce qu'il ferait (« Remplacer la contrainte "budget 5 000 €" par "budget 8 000 €" ») ;
- **pourquoi** (« Vous l'avez corrigée au message 34 ») ;
- les passages qui l'appuient, cités mot pour mot et vérifiés, avec un lien vers leur message ;
- « Accepter », « Modifier » ou « Refuser ».

Un refus est retenu : la même proposition ne revient pas. Les propositions attendent dans « À examiner », comme celles du bilan de fin de tour, sans bloquer l'envoi d'une question.

Seul un calcul mécanique n'est pas demandé : choisir, à chaque envoi, ce qui tient dans la taille du moteur. Il est montré (« Voir ce qui part »), pas confirmé. Quand rien ne tient, l'envoi s'arrête et propose les options, la recommandée en premier avec sa raison.

## Ce que contient la mémoire

Des **éléments**, chacun avec sa nature, son état et ses sources :
- **Nature** : décision, contrainte, fait établi, préférence, question ouverte, résumé d'un passage.
- **État** : actif, remplacé (par quel élément), mis de côté (gardé, mais plus envoyé).
- **Sources** : les messages, ou les brins, d'où il vient.

Les brins retenus dans la conversation en font partie d'office, mot pour mot : c'est la personne qui les a choisis.

Elle est gardée avec la conversation (`conversation.memory`), synchronisée avec elle, lisible et corrigeable dans le lecteur : un encart « Mémoire » dit ce que le moteur recevra, et jusqu'à quel message l'historique est repris tel quel.

## Comment elle évolue

| Opération | Quand elle est proposée | Ce qu'elle fait |
|---|---|---|
| **Distiller** | L'historique approche la taille du moteur | Condense un passage ancien en éléments, sources gardées |
| **Mettre à jour** | Un message corrige ou contredit un élément | Remplace l'ancien ; l'ancien reste visible, marqué « remplacé » |
| **Mettre de côté** | Un élément n'a plus servi depuis longtemps, ou sort du sujet | Ne l'envoie plus ; il reste dans la mémoire |
| **Ouvrir / clore une question** | Une question reste sans réponse, ou trouve sa réponse | Suit les questions ouvertes de la conversation |
| **Relier** | Un fil du dossier, ou une autre conversation, traite du même sujet | Fait entrer le fil (ou ses brins) dans ce qui part |
| **Consolider** | Un élément revient, stable, dans plusieurs conversations | Propose d'en faire un fil du dossier : de la mémoire d'une conversation au savoir établi |
| **Séparer** | La conversation a changé de sujet | Propose une nouvelle conversation, ouverte avec un folio de la mémoire utile |
| **Rappeler** | Une question renvoie à un passage mis de côté ou distillé | Remet ce passage, mot pour mot, dans ce qui part, pour cet envoi |

« Rappeler » est mécanique (une recherche dans la conversation) : il est montré, pas confirmé. Toutes les autres opérations sont des propositions.

## Ce qui part à chaque envoi

Dans cet ordre, jusqu'à la taille du moteur moins la place gardée pour la réponse :
1. Les derniers échanges, tels quels.
2. Les éléments actifs de la mémoire, les brins d'abord.
3. Les fils reliés.
4. Les passages rappelés pour cette question.
5. Le reste de l'historique, tel quel, tant qu'il tient.

Une conversation courte part entière, comme aujourd'hui. Pour un site, la mémoire sert au rattrapage quand il a beaucoup manqué ; une conversation qui reste sur son site garde sa propre mémoire.

Les éléments changent par paliers, pas à chaque message : le début de ce qui part reste stable, et le cache des API reste efficace.

## Qui fait les propositions

Un moteur sans fenêtre, comme pour le bilan : un modèle de cette machine par défaut, une API seulement si on l'autorise (Paramètres → Analyste). Sans moteur disponible, aucune proposition n'est faite ; seul le calcul de ce qui tient continue, et il dit quand il coupe.

## Étapes

| Étape | Contenu | État |
|---|---|---|
| 1 | Le budget : calculer ce qui tient ; au-delà, l'envoi s'arrête et propose de couper les échanges les plus anciens, avec la raison. | À faire |
| 2 | La mémoire comme objet : brins d'office, éléments ajoutés à la main, encart « Mémoire » dans le lecteur. | À faire |
| 3 | « À examiner » : distiller, mettre à jour, mettre de côté, questions ouvertes, proposés par le moteur et confirmés. | À faire |
| 4 | Relier et consolider : fils du dossier, autres conversations. | À faire |
| 5 | Séparer, et rappeler. | À faire |

Vocabulaire : un **brin** est un passage retenu, un **fil** est du savoir établi (jamais une conversation), un **folio** un assemblage. La mémoire d'une conversation est à elle ; ce qui devient établi monte en fil.
