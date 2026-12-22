# Mémoire d'une conversation — plan

Avant ce plan, un moteur sans mémoire (un modèle local, une API) recevait tout l'historique de la conversation à chaque question, même quand il dépassait ce que le moteur accepte. Ce document propose de donner à chaque conversation une **mémoire** : ce que Brinfolio sait d'elle, et qui évolue avec elle. La distillation n'en est qu'une opération parmi d'autres.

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

Elle est gardée avec la conversation (`memory`, à côté de ses brins), synchronisée avec elle, lisible et corrigeable dans le lecteur : un encart « Mémoire » dit ce que le moteur recevra, et jusqu'à quel message l'historique est repris tel quel.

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

## Relire depuis le début

Une conversation archivée avant la mémoire n'a jamais été lue : « Examiner » l'enverrait entière en une demande, que bien des modèles locaux ne tiennent pas, et une seule passe sur 80 messages survole. « Relire depuis le début », dans « À examiner » de chaque mémoire (la conversation, et l'Analyste dans « Sa mémoire »), la fait relire par tranches.

- **Avant de lancer**, ce qu'il en coûte : le moteur, le nombre de tranches et leur taille, les tokens envoyés en tout (consignes et mémoire comprises), et si cela part hors de la machine. Puis « Lancer » ou « Annuler » ; rien ne part avant.
- **Les tranches** tiennent dans ce que lit le moteur, et ne dépassent pas 24 messages, pour lire de près. Chacune reçoit les deux messages d'avant, la mémoire telle qu'elle est, les propositions déjà en attente et ce qui a été refusé : rien n'est proposé deux fois.
- **La progression** se voit (« Relecture : tranche 2 sur 5… », « Arrêter ») ; arrêtée ou en échec, elle reprend à la tranche suivante (« Reprendre la relecture »).
- **Rien n'est effacé ni appliqué.** Les propositions attendent, par tranche (« Messages 1 à 24 · 4 propositions »), chacune avec sa case : « Accepter la sélection » et « Refuser la sélection » ne font que ce qui est coché, et chacune garde aussi ses propres boutons. Celles qui demandent plus que la mémoire (un fil, une nouvelle conversation) restent à accepter une par une.

À venir : la proposer depuis la liste, pour toutes les conversations qui n'ont jamais eu de mémoire, avec un modèle local, en arrière-plan.

## Deux mémoires : la conversation et l'Analyste

La mémoire d'une conversation est **sa version essentielle** : ce qui s'y est établi, quels que soient les moteurs qui y ont répondu (Claude, puis un modèle local, puis ChatGPT…). L'Analyste, lui, ne prolonge pas la conversation : il y **répond**, à côté, sur une version donnée d'elle, et ce qu'il dit est un avis, pas une étape. Ses remarques peuvent devenir fausses quand la conversation avance. Mêler les deux ferait d'un avis un fait, ferait dépendre la mémoire de la conversation d'un dialogue qui peut ne pas la suivre (« l'Analyste dans les copies » coupé), et ferait tourner en rond ce que l'une renvoie à l'autre.

Il y a donc deux mémoires, chacune avec un seul rôle :

| | Mémoire de la conversation | Mémoire de l'Analyste |
|---|---|---|
| Ce qu'elle retient | L'essentiel de la conversation, tous moteurs confondus | L'essentiel du dialogue d'analyse, tous moteurs de l'Analyste confondus : réserves, pistes, questions qu'il soulève |
| Ses sources | Les messages de la conversation | Les échanges de l'Analyste |
| Sa date | — | Chaque élément dit sur quels messages de la conversation il portait (« messages 1 à 12 »), et le dit dépassé quand elle a avancé |
| Qui la lit | Les moteurs de la conversation, et l'Analyste | Les moteurs de l'Analyste |
| Où elle vit | Avec l'archive : base centrale, sauvegarde, autres navigateurs | Avec le dialogue de l'Analyste : base centrale et sauvegarde, sauf si « l'Analyste dans les copies » est coupé |

Les règles qui les tiennent séparées :
- **L'Analyste lit la mémoire de la conversation, sans jamais y écrire.** Il reçoit les deux : où en est la conversation, où en est l'analyse.
- **Le passage d'une couche à l'autre est un geste de la personne** : « Reprendre dans la conversation », sur une réponse de l'Analyste, prépare une question dans la conversation qui cite la remarque. Ce qui s'y dit ensuite entre dans la mémoire de la conversation comme le reste, à sa date et à sa place.
- **La mémoire de l'Analyste naît quand elle sert** : au premier changement de moteur, quand le dialogue dépasse la taille du moteur, ou quand la personne y écrit. La plupart des dialogues d'analyse sont courts et n'en ont pas besoin.
- **Elle suit les mêmes règles** que celle de la conversation : propositions avec leur raison et leurs citations dans « À examiner », un refus retenu, le bilan qui ne lit que ce qui est nouveau.

### Changer le moteur de l'Analyste en cours de dialogue

Le dialogue de l'Analyste n'est plus attaché à son premier moteur. Celui qui le reprend n'a rien vu : avant la question, il reçoit, après une confirmation qui détaille chaque partie et son poids (« Continuer », « Modifier », « Rester ») :
1. la mémoire de la conversation, en lecture ;
2. la mémoire de l'Analyste, s'il en a une ;
3. les derniers échanges de l'Analyste, tels quels, chaque contexte joint une seule fois (les blocs sont gardés à part de la question dans chaque échange) ;
4. une ligne qui situe l'analyse (« Ces échanges portaient sur la conversation jusqu'au message 12 ; elle en compte 20 aujourd'hui »).

Revenir à un moteur déjà utilisé reprend sa conversation, et ne lui envoie que ce qu'il n'a pas vu.

### Plan

| Étape | Contenu | État |
|---|---|---|
| A1 | Les blocs gardés à part dans chaque échange de l'Analyste, avec la version de la conversation | Fait : chaque échange garde le nom et la longueur de ses blocs (`context`, leur texte reste en tête de la question, une seule fois) et le nombre de messages de la conversation (`archiveMessages`) ; il s'affiche en question seule, ses blocs en puces qui s'ouvrent |
| A2 | L'Analyste daté : « Sur les messages 1 à 12 », et la conversation qui a avancé depuis | Fait : chaque échange dit sur quels messages il portait ; quand la conversation en a de nouveaux, un bandeau le dit en haut du champ et « Joindre ces messages » en fait un bloc |
| A3 | La mémoire généralisée à un dialogue ; celle de l'Analyste, éléments ancrés | Fait : la mémoire de l'Analyste vit avec son dialogue (`analysis.memory`, synchronisée avec lui) ; un moteur relit les nouveaux échanges (seul après trois échanges, ou sur « Examiner ») et propose distiller, mettre à jour, mettre de côté, ouvrir, clore, jamais relier ni consolider ; chaque élément dit « sur les messages 1 à N » et le signale quand la conversation a avancé ; elle peut être jointe depuis « Contexte » |
| A4 | Chaque mémoire à sa place | Fait : la mémoire de l'Analyste est dans sa fenêtre, vue « Sa mémoire » à côté du dialogue, avec ce qui y attend ; celle de la conversation s'ouvre par « Mémoire » dans la barre du lecteur, qui compte ses propositions, sans onglets entre les deux |
| A5 | Changer le moteur de l'Analyste en cours de dialogue, avec rattrapage et confirmation | Fait : « Changer de moteur… » reste offert ; à l'envoi, ce que le moteur n'a pas vu est montré partie par partie avec son poids (mémoire de la conversation, mémoire de l'Analyste, échanges manqués avec la ligne de version), puis Continuer, Modifier ou Rester ; ces parties partent en blocs marqués, jamais redonnés ; chaque moteur garde son propre fil dans le dialogue, et « Suite avec … » le dit dans l'historique |
| A6 | « Reprendre dans la conversation » sur une réponse de l'Analyste | Fait : sous chaque réponse, il prépare dans le champ de réponse de la conversation une question qui cite la remarque (ou la partie sélectionnée), « Qu'en penses-tu ? » sélectionné pour être remplacé ; ce qui y était écrit reste, rien ne part |

## Étapes

| Étape | Contenu | État |
|---|---|---|
| 1 | Le budget : calculer ce qui tient ; au-delà, l'envoi s'arrête et propose de couper les échanges les plus anciens, avec la raison. | Fait |
| 2 | La mémoire comme objet : brins d'office, éléments ajoutés à la main, encart « Mémoire » dans le lecteur. | Fait |
| 3 | « À examiner » : distiller, mettre à jour, mettre de côté, questions ouvertes, proposés par le moteur et confirmés. | Fait |
| 4 | Relier et consolider : fils du dossier (relier un fil, faire d'un élément un fil validé). Les autres conversations : à faire. | En partie |
| 5 | Séparer, et rappeler. | Fait |

Vocabulaire : un **brin** est un passage retenu, un **fil** est du savoir établi (jamais une conversation), un **folio** un assemblage. La mémoire d'une conversation est à elle ; ce qui devient établi monte en fil.

## Ce qui est fait

- **Le budget** (`src/data/memory.ts`, `planSend`). La taille d'un moteur est celle de sa fiche ; sans elle, 8 192 tokens pour un modèle local, 200 000 pour Anthropic, 128 000 pour une autre API. Un quart est gardé pour la réponse, 8 192 tokens au plus. Les échanges partent entiers, des plus récents aux plus anciens, tant qu'ils tiennent avec la mémoire. Couper ce que la mémoire ne couvre pas est demandé une fois par conversation, avec la raison et la recommandation ; ce qu'elle couvre (`distilledUpTo`) part ou non sans question. La ligne sous le champ le dit avant l'envoi.
- **Ce qui part.** La mémoire est un message « system » placé avant l'historique : éléments actifs, brins des messages coupés, fils reliés, passages rappelés. Elle ne change que quand un élément change : le début de la requête reste stable pour le cache des API.
- **Rappeler** : les paragraphes des messages coupés qui partagent le plus de mots (quatre lettres et plus) avec la question, trois au plus, mot pour mot.
- **L'encart « Mémoire »** (`memory-panel.ts`), « Mémoire de la conversation », ouvert par « Mémoire » dans la barre du lecteur, à la place de l'Analyste dans la même colonne : ce qui part pour le moteur choisi (avec la place prise), « À examiner », les éléments (« + Ajouter », modifier, mettre de côté, remettre, supprimer, en faire un fil), les brins et les fils reliés repliés, « Ouvrir une conversation avec cette mémoire ». Les décisions confirmées dans l'Analyste d'une conversation y sont reprises une fois, et l'Analyste les joint par « + Contexte → Mémoire de la conversation ».
- **Les propositions** (`memory-review.ts`) : le moteur du bilan, même quand le bilan est coupé, lit ce qui est nouveau après une réponse gardée (huit messages, ou deux quand la conversation ne tient plus) si l'Analyste est actif, ou sur « Examiner ». Quand la conversation ne tient plus, il relit depuis ce que la mémoire ne couvre pas encore (`distilledUpTo`), sauf si des distillations attendent déjà la personne. Ce qu'il lit part par tranches qui tiennent dans son moteur (24 messages au plus), chacune avec la mémoire telle qu'elle est et ce qui attend : jamais la conversation entière d'un coup. Une proposition sans citation retrouvée mot pour mot est écartée ; une proposition refusée n'est plus faite.
- **Synchronisation** : la mémoire est fusionnée élément par élément (le plus récent gagne), à l'enregistrement, dans la base centrale, la sauvegarde et la restauration.

Reste : relier d'autres conversations, et consolider à partir d'un élément qui revient dans plusieurs d'entre elles.

