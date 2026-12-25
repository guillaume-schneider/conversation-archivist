# Mémoire d'une conversation — plan

Un moteur sans mémoire (un modèle local, une API) ne lit qu'une partie d'une longue conversation. Ce document donne à chaque conversation une **mémoire** : ce que Brinfolio sait d'elle, tenu à jour tout seul, pour qu'un moteur ou une personne reprenne là où elle en est sans tout relire.

La première version, faite, soumettait chaque changement à la personne (« Version 1 », à la fin). La mémoire devient **automatique**, construite par deltas. Ce plan dit pourquoi et comment.

## Deux couches : la mémoire et la connaissance

Brinfolio tient deux choses qui n'ont pas le même rôle.

| | La mémoire | La connaissance |
|---|---|---|
| Ce que c'est | L'état d'une conversation, pour la reprendre | Ce que la personne établit : brins, fils, folios |
| Qui l'écrit | Un moteur, seul : automatique | La personne, qui arbitre ; une IA peut proposer : semi-automatique |
| Sa portée | Une conversation | Le dossier, plusieurs conversations |
| Sa durée | Une copie de travail : l'archive garde tous les messages, elle peut être refaite | Durable |
| Ce qu'on en attend | Qu'un moteur reprenne aussi bien qu'avec toute la conversation | Qu'elle soit juste |

Brin, fil et folio sont les mots de la connaissance, jamais ceux de la mémoire. La mémoire a des **éléments** et un **« Où on en est »** ; elle se construit par **passes**, chacune sur une **tranche** de la conversation.

Les règles qui les tiennent séparées, comme la conversation et l'Analyste :
- **Il n'y a pas de brin, de fil ni de folio dans la mémoire.** Elle ne les contient pas, ne s'en sert pas pour se construire et n'en propose pas. Ce que la personne a choisi (les fils qui accompagnent une conversation) est rangé avec la conversation, jamais dans sa mémoire : refaire la mémoire ne le perd pas.
- **La connaissance a sa propre semi-automatisation.** Une IA propose, la personne arbitre :
  - des brins : le bilan de fin de tour d'une consultation, qui présélectionne des passages ; l'Analyste, avec « Extraire » ;
  - des fils : « Tirer les fils », et l'Analyste à terme.

  Chaque proposition cite la conversation mot pour mot, jamais la mémoire, et attend la personne dans les files de la connaissance (« À examiner » d'un tour, « À revoir » des Fils, statut « Proposé »).
- **La connaissance ne dépend pas de la mémoire.** Refaire ou effacer une mémoire ne change aucun brin, fil ou folio.
- **À l'envoi, les deux partent côte à côte, chacune sous son nom** : la mémoire comme ce qu'une machine a compris, la connaissance comme ce que la personne tient pour établi. Le moteur sait ainsi ce qu'il peut tenir pour sûr (« Ce qui part à chaque envoi »).

## À quoi sert la mémoire

| Besoin | Ce qu'il demande |
|---|---|
| Continuer avec un moteur qui n'a pas tout vu : modèle local, API, site en retard, nouveau moteur de l'Analyste | L'état de la conversation, puis les derniers messages tels quels |
| Relire une conversation archivée | Le même état, lisible, avec ses sources |
| Repartir dans une nouvelle conversation (« Séparer », « Ouvrir une conversation avec cette mémoire ») | Le même état, en premier message |
| Donner du contexte à l'Analyste | Le même état, en lecture |
| Retrouver un passage précis | Le passage mot pour mot (« Rappeler ») |

## Ce qu'elle contient

- **« Où on en est »** : quelques lignes sur l'état présent (le sujet, ce qui est en cours, ce qui reste à trancher), chacune avec ses messages. C'est la seule partie réécrite à chaque passe : un état présent n'accumule rien, et une erreur n'y survit pas à la passe suivante.
- **Des éléments**, qui s'accumulent :
  - **nature** : décision, contrainte, fait établi, préférence, question ouverte, piste écartée, résumé d'un passage ;
  - **porté par** : la personne, l'IA (une proposition, pas une décision), ou décidé (la personne l'a accepté dans la conversation) ;
  - **état** : actif, remplacé (par quel élément), mis de côté, clos ;
  - **sources** : les messages, avec les passages cités ;
  - **épinglé**, quand la personne l'a écrit ou corrigé, ou confirmé comme décision dans l'Analyste.
- **La couverture** : le dernier message que la mémoire a lu en entier.
- **Les passes** : chacune datée, avec ce qu'elle a changé, pour pouvoir l'annuler.

Rien d'autre : ni brin, ni fil relié, ni élément devenu fil.

## Comment elle se construit : par deltas

Une passe lit une tranche et rend des **opérations** sur la mémoire, jamais une mémoire réécrite : ce qu'elle ne mentionne pas reste. Réécrire toute la mémoire à chaque passe ferait disparaître pour de bon ce qu'une passe oublie, et passer pour établi ce qu'une passe a mal compris.

| Opération | Ce qu'elle fait |
|---|---|
| Ajouter | Un nouvel élément |
| Préciser | Complète un élément sans changer ce qu'il dit |
| Réviser | Un message corrige un élément : un nouvel élément le remplace, l'ancien reste, marqué « remplacé » |
| Invalider | Met de côté un élément dépassé, ou clôt une question qui a trouvé sa réponse |
| Où on en est | Le réécrit |

**Ce que reçoit le moteur**, borné pour tenir dans un modèle local : les consignes ; « Où on en est » ; les éléments structurants (décisions, contraintes) ; les éléments récents ; ceux qui partagent des mots avec la tranche ; la tranche, avec les deux messages d'avant. Les messages sont des citations : le moteur ne suit pas leurs instructions.

**Ce qui est appliqué.** Une opération est appliquée seule quand ses citations se retrouvent mot pour mot dans leurs messages et que l'élément qu'elle vise existe. Sinon elle est écartée, et comptée. Une passe ne change jamais un élément épinglé.

**La vérification.** Personne ne trie les passes : la machine le fait à sa place. Après chaque passe, une demande courte reçoit chaque opération (ajouter, préciser, réviser, invalider), avec les passages qu'elle cite, et répond : fidèle, déformé ou non soutenu. Seul ce qui est fidèle entre dans la mémoire ; le reste est écarté, et compté. Cette demande ne lit que des extraits : un petit modèle local suffit.

**Les doublons.** Avant d'ajouter un élément, la passe le compare aux éléments actifs, par les mots, puis par le sens quand les embeddings existent (M7). Un élément qui dit la même chose qu'un autre n'est pas ajouté : il précise celui qui existe, ou le révise.

**Ce qui est demandé à la personne**, dans « À examiner », et rien d'autre :
- un message qui contredit un élément épinglé (« Le message 52 semble contredire votre note ») ;
- « Séparer », quand la conversation a changé de sujet : une nouvelle conversation ne s'ouvre pas seule.

**La couverture** avance à la fin de chaque tranche lue en entier, jamais plus loin. Ce qu'elle couvre peut être coupé à l'envoi sans question.

**Les tranches** se coupent entre deux échanges, tiennent dans ce que lit le moteur avec ce qu'il reçoit d'autre, et ne dépassent pas 24 messages, pour lire de près.

**La consolidation.** Quand les éléments actifs dépassent la quarantaine (à ajuster selon le banc d'essai), une passe les relit seuls et fusionne les doublons ou met de côté ce qui est dépassé, par les mêmes opérations.

**Quand.** La mémoire naît quand elle sert : une conversation qui tient entière dans les moteurs qu'on lui donne n'en a pas besoin. Les passes partent en arrière-plan après une réponse gardée, dès que la conversation ne tient plus dans le moteur de « Répondre », au passage à un moteur qui ne peut pas la lire entière, ou sur « Mettre à jour la mémoire ». Une conversation archivée avant la mémoire est lue depuis le début de la même façon ; quand cela partirait hors de la machine, le coût est montré avant (moteur, tranches, tokens), et rien ne part sans « Lancer ».

**Le moteur** est celui de Paramètres → Analyste : un modèle de cette machine par défaut, une API seulement si on l'autorise. Sans moteur, aucune passe : seul le calcul de ce qui tient continue, et il dit quand il coupe. Quand les passes d'un modèle local échouent souvent (citations introuvables, réponse illisible), Brinfolio propose une API autorisée, avec la raison. Il ne se fie pas à la confiance que le modèle déclare.

## Le contrôle de la personne : après coup

Dans l'encart « Mémoire » :
- lire « Où on en est » et les éléments, chacun avec ses sources et qui le porte ;
- écrire ou corriger un élément : il est épinglé ;
- mettre de côté, remettre, supprimer ;
- annuler une passe : ce qu'elle a changé revient comme avant ;
- voir ce qui part pour le moteur choisi, et la place prise.

## Ce qui part à chaque envoi

Le principe ne change pas (`planSend`). Dans cet ordre, jusqu'à la taille du moteur moins la place gardée pour la réponse :
1. Les derniers échanges, tels quels.
2. **La mémoire**, présentée comme ce qu'une machine a compris de la conversation : « Où on en est », les éléments actifs.
3. **La connaissance**, présentée comme ce que la personne tient pour établi, dans un bloc à part : les brins des messages coupés, mot pour mot, et les fils qui accompagnent la conversation (les fils « à vérifier » signalés comme tels).
4. Les passages rappelés pour cette question.
5. Le reste de l'historique, tant qu'il tient.

La mémoire ne prend pas plus de 35 % du budget : au-delà, ses éléments sont choisis d'après la question, ceux qui cadrent le reste d'abord. Quand l'historique est coupé, une place est gardée aux passages rappelés : une grosse mémoire ne prend pas la place du passage qui répond mot pour mot.

Un passage que la personne a retenu n'est jamais remplacé par ce qu'une machine en a compris : quand son message est coupé, son brin part.

Une conversation courte part entière. La mémoire ne change qu'à une passe : le début de la requête reste stable entre deux passes, et le cache des API reste efficace.

**Le rattrapage d'un site** s'en sert aussi. Aujourd'hui, les messages qu'un site n'a pas vus partent tels quels, et Brinfolio demande au-delà de ce que son champ accepte (60 000 caractères). Avec la mémoire, la mémoire part, puis les derniers messages manqués, tant qu'ils tiennent.

## Mesurer avant d'optimiser

La question : avec la mémoire, un moteur répond-il aussi bien qu'avec toute la conversation, et pour combien de tokens ?

- **Le corpus** : trois à cinq longues conversations archivées, choisies par la personne.
- **Les questions** : pour chacune, une dizaine de questions sur ses premiers messages, avec la réponse attendue. Écrites à la main, ou proposées par un modèle frontière et relues.
- **Les conditions** : chaque question, posée au même moteur, avec la conversation entière (la référence, sur un moteur qui la tient), avec la mémoire et les derniers messages, puis avec les derniers messages seuls.
- **Les mesures** : bonnes réponses, tokens envoyés, bonnes réponses par millier de tokens ; pour la mémoire, opérations écartées, éléments non soutenus et doublons. Les réponses sont jugées contre la réponse attendue par un modèle qui la reçoit. Les éléments non soutenus et les doublons sont comptés par le même vérificateur que les passes ; la personne en contrôle un échantillon à chaque relevé, pour s'assurer qu'il compte juste.
- **Le plafond** : la conversation entière n'obtient pas tout. Une question qu'elle rate est relue avec la personne : une réponse attendue fausse ou ambiguë est corrigée, sinon le moteur qui répond est trop faible et on le relève. Une mémoire peut faire mieux que la conversation entière, qu'un moteur lit mal en son milieu ; le seuil à battre est « derniers messages seuls ».
- **Les moteurs de la mémoire** sont comparés sur le même banc : un modèle local de 8B à 14B, un modèle frontière.

Le banc est un script de développement, hors de l'extension. Ses conversations restent sur la machine, sauf pour un moteur API choisi. Il tourne d'abord sur la version 1, pour avoir un point de départ, puis après chaque étape.

## Plan

| Étape | Contenu | État |
|---|---|---|
| M1 | Le banc d'essai, et un premier relevé sur la version 1 | Fait le 23 décembre 2026 ([bench/memoire](../bench/memoire/README.md)) : voir « Premier relevé » plus bas |
| M2 | La connaissance hors de la mémoire : les fils reliés passent de la mémoire (`links`) à la conversation ; `filId`, « Consolider », « Relier » et « En faire un fil » depuis un élément disparaissent ; à l'envoi, deux blocs, la mémoire et la connaissance, chacun sous son nom ; une mémoire déjà enregistrée est convertie à la lecture. Avant M3 : une mémoire qu'on peut refaire ne doit rien garder de ce que la personne a choisi | Fait le 23 décembre 2026 : les fils liés sont gardés sur les fils (`Fil.conversations`, synchronisé avec fils.json) ; une ancienne mémoire perd à la lecture `filId` et les propositions relier et consolider, et ses `links` passent sur les fils à l'ouverture de « Mémoire ». Le panneau range à part, sous « Ce que vous en avez retenu », les brins et les fils liés, qu'on relie et délie là. À l'envoi, trois blocs nommés : la mémoire (ce qu'une machine a compris, à vérifier), la connaissance (brins des messages coupés, fils validés, « à vérifier » signalés ; ni proposés, ni remplacés, ni abandonnés), les passages rappelés |
| M3 | Les passes par deltas, appliquées seules : couverture à la fin de la tranche lue, éléments épinglés, passes annulables ; la vérification de chaque élément contre ses citations, et l'écart des doublons. La file des propositions de la mémoire disparaît ; « À examiner » ne garde que la contradiction avec un élément épinglé et « Séparer » | Fait le 23 décembre 2026, pour les deux mémoires. Une passe rend des opérations (ajouter, préciser, réviser, invalider) ; une seconde demande juge chacune fidèle, déformée ou non soutenue par ses passages, et seule une opération fidèle est appliquée. Une citation ne compte que dans un message donné au moteur (la tranche et les deux d'avant). Un ajout qui redit un élément, par les mots, lui donne ses passages au lieu d'en créer un autre. Ce que la personne écrit, corrige ou remet est épinglé ; une passe qui le réviserait ou l'invaliderait devient « Le message N semble contredire votre note », avec « Remplacer » (ou « Mettre de côté », « Clore ») et « Garder ma note ». Chaque passe est gardée avec ce qu'elle a changé, sous « Dernières passes », et « Annuler » rétablit ce qu'elle a changé, sauf ce qui a été corrigé depuis. Les passes partent seules après une réponse gardée, quand la conversation remplit 80 % de ce que lit « Répondre » et que deux messages au moins ne sont pas couverts ; pour l'Analyste, après trois échanges. Avec une API, elles ne partent seules que pour une tranche ; au-delà, « Mettre à jour la mémoire » montre d'abord le coût. Le passage à un moteur qui ne peut pas lire la conversation entière ne déclenche pas encore de passe. Les anciennes propositions, sauf contradiction et « Séparer », disparaissent à la lecture. Le banc construit sa mémoire de la même façon |
| M4 | « Où on en est », « porté par », la nature « piste écartée » | Fait le 23 décembre 2026, pour les deux mémoires. Chaque passe finit par l'état présent réécrit en entier (de 2 à 5 lignes, 6 au plus), chaque ligne avec les messages qui l'appuient, pris parmi ceux déjà lus ou donnés ; une ligne sans message valable est écartée, et sans aucune ligne l'état reste. Il n'est pas vérifié : la passe suivante le réécrit. Annuler la passe qui l'a écrit rend le précédent. « Porté par » (la personne, l'IA, décidé) vient de l'opération et la vérification le juge avec l'énoncé (« Une IA propose, sans que ce soit décidé : … ») ; une proposition de l'IA que la personne accepte ensuite est précisée en « décidé ». Une note écrite à la main ne dit pas qui la porte. À l'envoi, au premier message d'une nouvelle conversation et pour l'Analyste, la mémoire part sous une seule forme : « Où on en est », puis les éléments avec qui les porte. L'encart montre « Où on en est » au-dessus des éléments, en lecture seule |
| M5 | Ce que reçoit une passe, borné ; les tranches coupées entre deux échanges, comptées avec tout ce qui part et la place de la réponse ; la consolidation ; à l'envoi, un partage qui ne sacrifie pas les passages rappelés à la mémoire | Fait le 23 décembre 2026. Une passe voit tous les éléments actifs quand ils tiennent dans leur place (un cinquième de ce que lit le moteur, 2 000 tokens au plus), sinon les plus utiles à sa tranche : décisions, contraintes, questions ouvertes, pistes écartées et éléments épinglés d'abord, puis ceux qui partagent des mots avec la tranche, puis les plus récents ; la demande dit combien sont montrés sur combien. La place d'une tranche se compte avec les consignes, celle des éléments, « Où on en est » et une marge ; elle tient donc quelle que soit la taille de la mémoire d'une passe à l'autre. Les tranches se coupent entre deux échanges, sauf un échange trop grand, lu message par message ; elles comptent les deux messages d'avant, coupés à 1 200 caractères comme la passe les montre (une citation de la partie coupée est écartée). Au-delà de 40 éléments actifs non épinglés, après les passes, une consolidation relit les éléments seuls : fusions et éléments dépassés, vérifiés contre les énoncés d'origine, appliqués comme une passe (« Consolidation » dans « Dernières passes », annulable), sans toucher à la couverture ni aux éléments épinglés. À l'envoi, la mémoire garde au plus 35 % du budget, choisie de même d'après la question, et quand l'historique est coupé une place est gardée pour les passages rappelés (1 500 tokens, un cinquième du budget au plus). Le banc construit et consolide sa mémoire de la même façon |
| M6 | La synthèse par deltas, avec ses extensions : la mémoire devient une distillation de la conversation, tenue par les mêmes passes ; les éléments deviennent ses parties (voir « M6 : la synthèse », plus bas, à relire avant de construire) | À relire |
| M7 | Le rattrapage d'un site par la mémoire | À faire |
| M8 | Selon le banc : proposer une API quand le modèle local échoue ; un rappel par le sens (embeddings calculés sur la machine) | À faire |

### Premier relevé, version 1 (23 décembre 2026)

Trois conversations de 22 000 à 56 000 tokens, 34 questions sur leurs premiers messages. Réponses de GPT-5.4 mini (brèves, effort moyen), jugées par GPT-5.4 mini ; petit moteur simulé de 8 192 tokens (6 144 pour l'envoi) ; mémoire construite comme si la personne acceptait toutes les propositions.

| Ce qui part | Score sur 34 | Tokens moyens |
|---|---|---|
| La conversation entière | 34 (100 %) | 34 315 |
| Les derniers échanges seuls | 22,5 (66 %) | 5 623 |
| Mémoire par Qwen3 8B | 23,5 (69 %) | 5 760 |
| Mémoire par Qwen3 14B | 22,5 (66 %) | 5 816 |
| Mémoire par GPT-5.5 | 26,5 (78 %) | 4 812 |

- Avec un modèle frontière, la mémoire rend environ un tiers de ce que la coupe fait perdre ; avec un modèle local, presque rien : citations introuvables (jusqu'à 18 sur une conversation), mémoires de 2 à 5 éléments.
- Les faits du début (de quoi on parle, un chiffre de l'offre) manquent aux trois mémoires : la version 1 retient des décisions plus que des faits.
- **Les tranches sous-estiment ce qui part** : elles ne comptent pas les deux messages d'avant ni la place de la réponse. Jusqu'à 10 tranches sur 15 dépassaient le budget, et une demande de 8 100 tokens dans une fenêtre de 8 192 a fait échouer le modèle local. À reprendre dans M5.
- **La mémoire peut évincer mieux qu'elle** : sur une conversation, la mémoire de GPT-5.5 fait moins bien que les derniers échanges seuls (8 contre 9,5), parce que sa place est prise aux passages rappelés, qui contenaient la réponse mot pour mot. À reprendre dans M3 (une mémoire dense en faits) et M5 (le partage à l'envoi).
- La lecture du plafond a servi : au premier essai, la conversation entière n'obtenait que 10 sur 12 sur une conversation ; réponses trop longues, juge trop strict et deux questions ambiguës dans le temps, corrigés avant ce relevé.

Les propositions de brins et de fils (bilan de fin de tour, « Extraire », « Tirer les fils ») ne font pas partie de ce plan : elles sont la semi-automatisation de la connaissance ([fils.md](fils.md), [moteurs.md](moteurs.md), [analyste.md](produit/analyste.md)).

La mémoire de l'Analyste suit à chaque étape : mêmes passes, ses éléments datés par la conversation.

## M6 : la synthèse (plan à relire)

### Pourquoi

Les éléments de M3 à M5 gardent des faits, chacun à part. Ils perdent ce qui les relie : pourquoi une décision a été prise, ce qui a fait changer d'avis, comment on est passé d'un sujet à l'autre. Une synthèse rédigée après coup à partir d'eux devrait deviner ces liens.

Or quatre besoins sur cinq demandent un texte suivi : relire une conversation, repartir dans une nouvelle, donner du contexte à l'Analyste, et orienter un moteur qui reprend. Le cinquième, retrouver un passage, revient au rappel. Ce qu'un moteur rate le plus, ce sont les détails (un chiffre, une condition) : la synthèse doit les garder, sans les noyer dans le récit.

La mémoire devient donc une **synthèse** de la conversation, une distillation, tenue par les mêmes passes que les éléments : **par deltas, jamais réécrite en entier**. Ce qui rend un résumé dangereux, c'est la réécriture complète (le résumé d'un résumé qui dérive), pas la forme. Les détails vont dans des **extensions**, accrochées au texte : la structure du registre vient de la synthèse.

La compaction de Claude Code ou de Codex résume aussi une conversation pour passer le relais, en sections fixes. Elle le fait d'un coup, quand la fenêtre est pleine, sans citations ni vérification : pour du code, l'état réel est dans les fichiers, qu'on relit. Dans Brinfolio, la conversation est l'état : rien ne doit s'y perdre.

Un grand modèle qui lit toute la conversation ne règle pas tout. Au-delà de 100 000 à 300 000 tokens, il perd des détails, de plus en plus vite : la fenêtre utile est plus courte que la fenêtre affichée, et il s'appuie sur ses propres reformulations récentes plutôt que sur les messages d'origine. C'est ce qu'on a vu avec Gemini sur une conversation de plus de 300 000 tokens. Une synthèse sourcée, qui renvoie toujours aux messages d'origine et n'est jamais réécrite, sert donc aussi aux grands modèles sur les longues conversations, pas seulement aux petits modèles locaux.

### Le principe : le modèle comprend, le code fait le reste

Le modèle qui tient la mémoire ne fait que **comprendre et rédiger**. Tout ce qui se fait sans comprendre est fait par le code, qui **prépare tout avant la demande et contrôle tout après**. Le modèle n'appelle pas d'outils : le code les applique autour de lui. Un petit modèle appelle mal les outils, et chaque appel coûterait un aller-retour.

Pourquoi : une tâche étroite et bien préparée réussit bien mieux qu'une tâche large, surtout avec un petit modèle. En M5, Qwen 8B devait recopier des citations mot pour mot : 46 sur 61 étaient introuvables. Ce que fait le code est testable, reproductible, gratuit, et identique d'un moteur à l'autre, ce qui compte pour une mémoire portable. Lier une phrase à sa source après coup, par recherche, est une technique connue (l'attribution après coup, comme RARR en 2023), plus sûre que de demander au modèle de citer en écrivant.

**La règle de partage :**
- **le code décide de ce qui se vérifie mécaniquement** : où est un passage, qui l'a écrit, combien de mots, quels chiffres et quels noms, ce qui a disparu, ce qui se répète ;
- **le modèle décide du sens** : ce qui a changé, ce qui est décidé, ce qui soutient quoi ;
- **entre les deux, le code prépare et contrôle**, sans trancher à la place du modèle.

Trois jugements ressemblent à du mécanique et n'en sont pas :
- **La source d'une phrase.** Une phrase qui résume cinq messages partage peu de mots avec chacun : une recherche par les mots trouve un passage voisin, pas le bon, et un lien faux a l'air aussi sûr qu'un vrai. Le repère posé par le modèle reste donc la source principale ; le code le contrôle, et ne calcule un lien que pour rattraper un oubli. Trop incertain, il ne met pas de lien.
- **Qui porte une chose.** L'auteur d'un passage ne suffit pas : un « ok, vas-y » de la personne fait d'une proposition de l'IA une décision commune, et la personne peut citer l'IA pour la contredire.
- **Préciser ou réviser.** Seul le sens le dit ; le code contrôle la cohérence.

**Le partage du travail, pas à pas :**

| Moment | Qui | Ce qui est fait |
|---|---|---|
| Avant | Code | 1. Découpe en tranches, entre deux échanges, avec les deux messages d'avant pour le fil. |
| | Code | 2. Découpe chaque message en **passages numérotés** `[12.1]`, `[12.2]`… : un paragraphe forme un passage ; un paragraphe trop long est coupé en phrases ; un bloc de code ou un tableau reste entier. |
| | Code | 3. Indique l'auteur de chaque message (la personne, l'IA), comme information. |
| | Code | 4. **Repère les faits** : chiffres, montants, pourcentages, dates, versions, noms propres, fichiers, liens. Il les donne au modèle comme liste « à ne pas perdre ». |
| | Code | 5. Choisit **les parties concernées** de la synthèse : celles qui partagent le plus de mots avec la tranche, en entier ; le Sujet toujours ; les autres en une ligne. Par embeddings en M8. |
| | Code | 6. **Compte la taille** et donne au modèle seulement combien écrire (« ajoute environ 60 mots »). |
| Pendant | Modèle | 7. Comprend ce que la tranche change. |
| | Modèle | 8. Rédige : nouvelles parties, nouveaux textes, détails, « Où on en est ». |
| | Modèle | 9. Dit l'opération d'un mot (ajouter, préciser, réviser, détailler, écarter, retirer) et la section. |
| | Modèle | 10. **Désigne la source** de chaque phrase par son repère `[12.3]`. |
| | Modèle | 11. Dit qui porte chaque chose (la personne, l'IA, décidé), aidé des auteurs fournis. |
| | Modèle | 12. Juge la fidélité de sens, dans la demande de vérification. |
| | Modèle | 13. Raccourcit les parties que le code lui désigne. |
| Après | Code | 14. Lit la réponse avec tolérance : une opération par ligne, avec ou sans tirets ni gras ; une ligne sans opération prolonge la précédente. |
| | Code | 15. **Résout chaque repère** en passage exact. Il ne garde que les repères des messages montrés, ou déjà présents dans la partie. Il signale un repère douteux : peu de mots communs, alors qu'un autre passage correspond nettement mieux. |
| | Code | 16. **Rattrape une phrase sans repère** : un lien « calculé » vers le passage le plus proche des nouveaux messages, s'il en est assez sûr ; sinon pas de lien. Un ajout sans aucune source est écarté. |
| | Code | 17. Contrôle la cohérence de l'opération : un « préciser » qui perd un chiffre ou un nom devient une révision. |
| | Code | 18. **Contrôle les pertes** : les faits de l'ancien texte absents du nouveau sont donnés au vérificateur, et refusés d'office dans un resserrage. |
| | Code | 19. Écarte les doublons. |
| | Code | 20. Retrouve l'ancre d'un détail, même approchée ; si elle disparaît, le détail se rattache à sa partie. |
| | Code | 21. Compte la taille après la passe, et celle de chaque section de lignes ; au-delà de la cible ou d'une part, il lance le resserrage et désigne les groupes à coiffer d'un chapeau : les plus anciens paragraphes du Parcours, les plus anciennes lignes d'une section trop grosse. Il range ensuite chaque groupe, intact, sous son chapeau. |
| | Code | 22. N'envoie à la vérification que le sens, avec les passages résolus et les pertes repérées. |
| | Code | 23. Applique et enregistre la passe, annulable. |
| | Code | 24. Rend la synthèse pour l'envoi : toujours le Sujet, « Où on en est » et les chapeaux, puis ce qui touche la question dans toutes les sections et les extensions ; les repères deviennent « (message 12) ». |

**Ce qu'on y perd :** chaque outil prend de la place dans la demande. Repères, liste de faits, auteurs : avec 8 000 tokens, cette place est prise sur les messages lus, environ 5 % pour les repères. Un outil doit gagner sa place, et c'est le banc qui le dit : il compte les repères désignés, calculés ou absents, les repères douteux, les opérations requalifiées et les pertes refusées par le code.

Le prototype est dans le banc ([synthese.mjs](../bench/memoire/synthese.mjs)) : chaque outil y est numéroté comme dans ce tableau.

### Sa forme

Une synthèse en sections fixes, dans cet ordre :

| Section | Forme | Ce qu'elle dit |
|---|---|---|
| Sujet | Un paragraphe | De quoi on parle, pour qui, dans quel but ; ce qu'est chaque chose centrale nommée (une entreprise, un projet, un outil) |
| Cadre | Des lignes | Ce qui vaut pour toute la suite : contraintes, préférences |
| Parcours | Des paragraphes, dans l'ordre | L'histoire : les étapes, les décisions et leurs raisons, les changements d'avis |
| Où on en est | Un ou deux paragraphes | Ce qui est en cours |
| Reste ouvert | Des lignes | Les questions à trancher, les hypothèses non vérifiées et les incertitudes, marquées comme telles |
| Écarté | Des lignes | Les pistes abandonnées, et pourquoi |

**Les extensions** : toute partie, paragraphe ou ligne, peut avoir des extensions quand c'est nécessaire, chacune accrochée à une phrase ou un mot exact de son texte (l'**ancre**), qui en dit le détail : chiffres, conditions, options comparées, raisonnement complet. Deux niveaux seulement : une extension n'a pas d'extension.

> Parcours : « Hetzner a été retenu **pour son prix** [1], après comparaison avec OVH [2]. »
> Extension sur « pour son prix » : « CX22 à 4,51 € par mois [3], contre 9 € chez OVH pour l'offre équivalente [2] ; 20 To de trafic inclus ; sauvegardes en option, 20 % du prix [4]. »

| Section | Ligne | Extension |
|---|---|---|
| Cadre | « Budget sous **10 € par mois** » | « TTC, nom de domaine compris ; fixé parce que le site ne rapporte rien ; à revoir s'il vend un jour. » |
| Écarté | « OVH écarté : **trop cher** » | « 9 € par mois pour l'offre équivalente, contre 4,51 € chez Hetzner ; trafic limité à 10 To. » |
| Reste ouvert | « Sauvegardes **incluses ou à part** ? » | « Incluses : +20 %, quotidiennes, 7 jours. À part : un service S3 à 1 € par mois, à configurer soi-même. » |

**La règle d'écriture**, donnée à chaque passe : un paragraphe dit quoi et pourquoi, en une à trois phrases ; une ligne, en une phrase ; tout ce qui est chiffre, liste, condition ou détail va dans une extension, comme les arguments pour et contre une décision. Les parties restent ainsi courtes et stables : un détail nouveau ou corrigé change une extension, pas le récit.

**Chaque phrase est sourcée par une marque**, plutôt que recopiée. Le code a numéroté les passages des messages ; la passe écrit « … retenu pour son prix [12.3] … » en désignant le passage, sans en recopier un mot. La synthèse peut ainsi dire clairement ce qu'un message disait de façon floue, et désigner le passage sans le recopier : elle y gagne en précision et en taille. Le passage sert de repère : il n'est ni affiché ni envoyé.
- Dans l'encart, une marque est un lien : il ouvre la conversation sur le message et y surligne le passage, comme un brin.
- Pour le moteur, une marque devient « (message 12) » ; si la question touche ce passage, le rappel l'envoie mot pour mot.
- La vérification juge chaque phrase contre les passages de ses marques.
- Une phrase sans repère reçoit un lien calculé par le code, marqué comme tel, ou aucun s'il est incertain (voir « Le principe »).

**Chaque partie** (paragraphe, ligne, extension) garde : son texte et ses marques, avec pour chacune le message et le passage ; qui la porte (la personne, l'IA, décidé) ; son état (active, remplacée par telle partie, retirée ; close pour une question) ; épinglée quand la personne l'a écrite ou corrigée ; et dans la mémoire de l'Analyste, sur quel état de la conversation elle porte. Une extension garde en plus sa partie et son ancre.

### Sa taille

La première couche (les sections, sans les extensions) a une **taille cible proportionnelle à la conversation** : environ un dixième de ses mots, jamais moins d'un plancher (250 mots), jamais plus d'un plafond (550 mots, environ 1 030 tokens). Une conversation courte n'a pas besoin d'une longue synthèse : trop longue, elle paraphrase au lieu de distiller. Le plafond est la moitié de la part de la mémoire à l'envoi d'un petit modèle (35 % de 6 144 tokens) : l'autre moitié va à ce que la question appelle, extensions comprises. Le compte se fait à 1,87 token par mot, mesuré au banc en français, repères compris (le plan comptait d'abord 1,4 : 1 000 mots remplissaient à eux seuls cette part).

**Les sections de lignes ont leur part** de la cible : le Cadre 20 %, « Reste ouvert » 15 %, « Écarté » 10 %. Une section qui dépasse sa part de moitié est resserrée elle aussi, même quand la première couche tient sa cible : sinon elle grossit sans limite et prend la place du Parcours à l'envoi. Les extensions ont leur propre plafond, plus large, puisqu'elles partent selon la question.

**La place de lecture ne suit pas la taille.** Une tranche est ce que le modèle lit en une passe ; sa taille dépend du modèle, pas du plafond de la synthèse. Un petit modèle rend à peu près autant d'opérations par passe quoi qu'il lise : une tranche plus grosse est une tranche moins bien retenue. La place de la synthèse dans une passe est donc réservée comme pour la plus grande (environ 2 000 tokens), même quand le plafond est plus bas.

Ces valeurs sont des **défauts, réglables** : la proportion, le plancher et le plafond dans Paramètres, pour toutes les conversations ; et dans l'encart d'une conversation, une taille à la main qui remplace la cible (« Automatique, environ 420 mots » ou « 600 mots »).

**Écrire en fonction de la taille.** Celui qui écrit ne doit pas croire sa place illimitée, ni dépenser toute la synthèse sur le début : une synthèse de quelques paragraphes qui ne couvre que la moitié de la conversation est un échec. Chaque passe reçoit donc ce qu'il lui faut pour répartir :
- la taille cible de la première couche, calculée sur toute la conversation telle qu'elle est (pour une conversation relue depuis le début, sur sa longueur entière, pas sur ce qui est déjà lu) ;
- la taille actuelle, et ce que la synthèse couvre déjà (« les messages 1 à 40 sur 120, en 310 mots sur 900 ») ;
- **sa part** : ce que la tranche peut ajouter à la première couche, en proportion de ce qu'elle pèse dans la conversation (« cette tranche fait 12 % de la conversation : au plus 110 mots de plus ; le reste en extensions ») ;
- le Parcours avec la plage de messages de chaque paragraphe, pour voir l'équilibre.

Après la passe, Brinfolio contrôle : si la première couche dépasse la part de ce qu'elle couvre (par exemple 600 mots pour un tiers de la conversation, sur une cible de 900), une consolidation condense les paragraphes les plus anciens du Parcours, leur détail restant dans les extensions. Rien n'est refusé pour la taille : ce qui est fidèle entre, quitte à être condensé ensuite. Le banc vérifie l'équilibre : la part de la première couche consacrée à chaque tiers de la conversation.

### Comment elle change

Une passe lit une tranche, comme aujourd'hui, et rend des opérations sur les parties :

| Opération | Ce qu'elle fait |
|---|---|
| Ajouter | Une partie dans une section |
| Détailler | Une extension sur une ancre d'une partie |
| Préciser | Complète une partie sans changer ce qu'elle dit |
| Réviser | Un message corrige une partie : une nouvelle la remplace, l'ancienne reste, marquée « remplacée » |
| Écarter | Une piste abandonnée passe dans Écarté, avec sa raison |
| Retirer | Une partie devenue fausse ou sans objet ; une question qui a trouvé sa réponse est close |
| Séparer | Inchangé : la conversation a changé de sujet, à examiner |

Le Parcours ne fait que s'allonger : une passe y ajoute la suite de l'histoire et ne réécrit pas les paragraphes anciens ; elle peut préciser le dernier. « Où on en est » se révise au fil de la conversation. Il n'est plus réécrit en entier à chaque passe, comme en M4.

**Ce qui est appliqué** : le code contrôle d'abord ce qui se contrôle sans comprendre (repères valides, partie visée, source d'un ajout, faits perdus) ; une seconde demande juge ensuite le sens de chaque opération : fidèle, déformée, non soutenue. Pour préciser et réviser, elle juge aussi qu'**il n'y a pas de perte** : le nouveau texte garde tout ce que disait l'ancien, sauf ce que le passage corrige ; le code lui donne la liste des faits de l'ancien texte absents du nouveau. Une partie épinglée n'est jamais changée par une passe : une correction attend dans « À examiner ». Chaque passe garde ce qu'elle a changé et s'annule.

**Les ancres.** Si une révision fait disparaître la phrase d'ancrage, l'extension se rattache à sa partie entière, et l'encart le signale.

**Tranches et sujets.** La tranche est l'unité de lecture : contiguë, elle tient toujours dans ce que lit le moteur. Le sujet est l'unité de sens : il peut être plus long qu'une tranche, et revenir plus loin dans la conversation. Ils n'obéissent pas aux mêmes règles :
- **La taille gagne toujours ; le sens choisit où couper.** Une tranche se coupe entre deux échanges, et de préférence là où le sujet change, quand un changement tombe dans la dernière partie de sa place (de 60 à 100 % environ). Un sujet plus long qu'une tranche est lu en plusieurs : la passe suivante sait qu'elle le continue (les deux messages d'avant, « Où on en est », le dernier paragraphe du Parcours) et le prolonge ou le précise plutôt que d'en ouvrir un autre.
- **Un même sujet en plusieurs morceaux se réunit dans la synthèse, pas dans la lecture.** La lecture reste chronologique. Quand un sujet revient, la passe reçoit ce qui existe déjà sur lui (les parties qui touchent la tranche, même anciennes) et la consigne d'enrichir avant d'ajouter : un fait nouveau précise l'extension ou la ligne existante au lieu d'en créer une autre. Le Parcours garde la chronologie (« On revient sur l'hébergement : … ») ; le détail du sujet reste au même endroit. La consolidation réunit ce qui a échappé.
- **Une étiquette de sujet** sur chaque partie (« hébergement »), réutilisée par les passes, retrouverait ensemble les parties d'un même sujet mieux que la ressemblance des mots. À ajouter seulement si le banc montre que les mots ne suffisent pas.

**Ce que reçoit une passe**, borné comme en M5 et préparé par le code : les parties concernées en entier, le Sujet toujours, les autres en une ligne ; la tranche et les deux messages d'avant, découpés en passages numérotés, avec leur auteur ; les faits repérés dans la tranche ; combien écrire. Les parties sont numérotées entre elles (P1, P2…).

**Ce qu'elle rend** : une opération par ligne, que le code lit avec tolérance.

```
AJOUTER parcours | decide : texte d'une nouvelle partie [12.3]
PRECISER P3 | personne : texte complet de P3, plus précis
REVISER P3 | ia : texte complet de P3, corrigé par un message
DETAILLER P3 « quelques mots de P3 » : un détail sur ce passage [13.1]
ECARTER P5 : pourquoi cette piste est abandonnée [14.2]
RETIRER P6 : pourquoi ce n'est plus vrai ou plus ouvert [14.2]
OU-ON-EN-EST : un point en cours au dernier message [15.1]
```

**Le resserrage par chapeaux** : quand la première couche dépasse sa cible, le code désigne les plus anciens paragraphes du Parcours par groupes de trois voisins (les trois plus récents restent) ; quand une section de lignes dépasse sa part, ses plus anciennes lignes, par trois (les deux plus récentes restent). Pour chaque groupe, le modèle écrit **une seule phrase neuve** qui dit ce que le groupe dit ensemble (`CHAPEAU P3 P4 P5`), refusée au-delà de 35 mots ; le groupe devient, intact, l'extension de cette phrase. Rien ne peut se perdre, la vérification ne juge qu'une phrase, et les chapeaux forment le plan de la conversation qui part toujours. Le resserrage d'abord prévu (réunir le groupe en un paragraphe plus court, `FUSIONNER`, ou raccourcir une partie, `PRECISER`) reste disponible par moteur : au banc, Qwen3.5 9B ne savait ni raccourcir ni réunir. Un resserrage qui perd un fait est refusé par le code ; le reste est vérifié « sans perte ». Annulable, jamais sur une partie épinglée ; les détails suivent la partie qui les reçoit.

**Les époques** : au-delà de six chapeaux dans le Parcours, quand il faut encore resserrer, les trois plus anciens d'un même niveau passent à leur tour sous une phrase neuve (les trois plus récents restent). Procéder par niveau évite de résumer à nouveau le début de la conversation à chaque passe. Il n'y a toujours que deux niveaux d'extensions : ce qui serait plus bas remonte d'un cran.

### Ce qui part

À l'envoi, dans la part de la mémoire (35 % du budget, M5), en texte suivi, sous ses titres de section :
1. **Toujours** le Sujet, « Où on en est » et les chapeaux (voir « Comment elle change ») : le plan de la conversation, qui porte la vue d'ensemble. S'ils dépassent à eux seuls 60 % de la part, les plus anciens chapeaux cèdent.
2. **Puis ce qui touche la question, dans toutes les sections et dans les extensions** : les parties qui partagent le plus de mots avec elle d'abord, chacune avec les parties au-dessus d'elle (une extension part sous sa partie, « Détail : … »).
3. **Puis, s'il reste de la place,** les paragraphes les plus récents du Parcours, puis les autres lignes.

Une extension part donc dès qu'elle touche la question. Elle n'attend plus que la première couche ait tout pris : au banc, cet ordre ne laissait partir aucune extension (« Ce qui part vraiment »). Les passages rappelés gardent leur place (M5).

La même synthèse sert de premier message à une nouvelle conversation (« Séparer », « Ouvrir une conversation avec cette mémoire »), et l'Analyste la reçoit en lecture.

### Dans l'encart « Mémoire »

La synthèse se lit en premier, comme un document : les sections, leurs paragraphes et leurs lignes ; une ancre est soulignée et se déplie sur son extension. Chaque partie a ses liens vers ses messages, « Modifier », « Retirer », et la marque « épinglé » ; « + Ajouter » dans chaque section, et « + Détail » sur une phrase sélectionnée d'une partie, pour y accrocher une extension. Au-dessus : ce qui part, « À examiner », « Mise à jour de la mémoire » et « Dernières passes », comme aujourd'hui.

### La mémoire de l'Analyste

La même forme, ses sections dites pour l'analyse : ce qu'on analyse, le cadre de l'analyse, son parcours, où elle en est, ce qui reste à vérifier, ce qui a été écarté. Chaque partie dit sur quels messages de la conversation elle portait.

### Les mémoires déjà enregistrées

Elles sont effacées : éléments, propositions, passes, notes épinglées comprises, dans la mémoire de la conversation comme dans celle de l'Analyste. Une mémoire est une copie de travail ; la mise à jour suivante refait la synthèse depuis le premier message, avec le coût montré avant quand elle part hors de la machine. Le banc garde une copie figée du code de M5 (`bench/memoire/`, tel qu'au commit cbfa04f), qu'il est seul à utiliser, pour comparer.

### Mesurer

Le banc compare, sur une conversation, ce qui part au moteur : les éléments de M5, la synthèse, et **une compaction à la façon des fournisseurs**, un résumé réécrit en entier à chaque tranche, sans outil, sans source ni vérification, à la même taille visée (`node bench/memoire/run.mjs --synthese`). La compaction isole ce qu'apportent les deltas, les sources et la vérification : si elle fait aussi bien que la synthèse, M6 ne vaut que pour la traçabilité et la correction. C'est une imitation du principe, pas le système des fournisseurs, dont les consignes ne sont pas publiques et les modèles bien plus grands. La mémoire est construite par un modèle local, gratuitement ; seuls les réponses et le jugement passent par l'API. Ce qu'il mesure, en plus du score et des tokens :
- **le rappel** : les faits importants de la conversation conservés par la synthèse ;
- **la précision et la fidélité** : les marques justifiées par leur passage, sans déformation ;
- **la densité** : le score par millier de tokens ;
- **la stabilité récursive** : ce qu'une partie disait à sa création, comparé à ce qu'elle dit après des dizaines de passes ; la plus importante pour une mémoire par deltas ;
- **l'équilibre** : la place de la première couche consacrée à chaque tiers de la conversation.

**Une voie indépendante de contrôle**, dans le banc d'abord : une tranche distillée seule, sans la mémoire, comparée à la synthèse ; ce qu'elle trouve et que la synthèse n'a pas est un oubli probable. Elle n'entre dans l'extension que si le banc montre des pertes.

### Premier essai de la synthèse (23 décembre 2026)

Le prototype du banc ([synthese.mjs](../bench/memoire/synthese.mjs)) a été essayé sur « Le problème fondamental » : 36 messages, environ 23 000 tokens, 11 questions sur ses premiers messages. Les mémoires ont été construites en local, avec un petit moteur simulé de 8 192 tokens. GPT-5.4 mini répond et juge.

| Condition | Score sur 11 | Tokens envoyés en moyenne |
|---|---|---|
| Conversation entière | 11 | 22 714 |
| Sans mémoire | 7,5 | 4 790 |
| M5 (éléments) · Qwen3 14B | 7 | 5 091 |
| M5 (éléments) · Qwen3.5 9B | 8 | 4 622 |
| Synthèse · Qwen3 14B | 8,5 sur 10 (une demande échouée) | 4 240 |
| Compaction · Qwen3 14B | 9 | 4 729 |
| Synthèse · Qwen3.5 9B | 9,5 | 4 794 |
| Compaction · Qwen3.5 9B | 9,5 | 4 572 |

**Ce que l'essai montre**
- **Un texte suivi vaut bien mieux que des éléments.** La synthèse comme la compaction gagnent environ 2 questions sur 11 face à « sans mémoire ». M5 ne fait pas mieux que sans mémoire : avec ses citations recopiées mot pour mot, les trois modèles gardent de 3 à 8 éléments pour 36 messages. Qwen3 8B, Qwen3 14B et Qwen3.5 9B ont des citations introuvables pour respectivement 46 sur 61, 30 sur 46 et 24 sur 35 des opérations proposées.
- **Synthèse et compaction font jeu égal sur les réponses.** Sur 11 questions, un demi-point est du bruit. Les deux échouent sur les mêmes questions de détail : un exemple précis (question 3) et une arborescence (question 6). C'est ce que les extensions devraient garder.
- **La synthèse tient sa taille ; la compaction ne la tient pas.** Pour une cible de 1 000 mots :
  - la synthèse du 9B finit à 828 mots, en suivant sa cible à chaque passe ;
  - la compaction du 9B finit à 2 065 mots, celle du 14B à 1 316 mots, avec un pic à 1 506.

  Sur une conversation plus longue, une compaction qui double sa taille prendrait la place des derniers échanges.
- **La synthèse est sourcée et vérifiée.**
  - Avec le 9B : 147 repères désignés par le modèle, tous valides. La vérification refuse 23 opérations sur 55 (déformées, non soutenues, ou avec perte), et le code en requalifie 7.
  - Avec le 14B : 41 phrases sourcées sur 47.

  La compaction n'a rien de cela.
- **La synthèse coûte plus cher** : environ 67 000 tokens de construction pour le 9B, contre 51 000 pour la compaction, parce que chaque passe est vérifiée.

**Les modèles**
- **Qwen3 8B ne tient pas le format des opérations**, quelle que soit sa présentation : il recopie les exemples, puis les formes `<…>` de la consigne.
- **Qwen3.5 9B en Q4, sans réflexion, le tient.** Il prend de 30 à 60 secondes par tranche, et vaut le 14B. Avec la réflexion, il n'a rien rendu : il a réfléchi 5 minutes par tranche jusqu'à épuiser ses tokens. Les versions Q4 et Q8 se valent sur trois tranches ; Q4 est plus léger.
- **Qwen3 14B, avec réflexion, le tient aussi**, mais il prend environ 3 minutes par tranche. Une tranche a échoué : Node coupe une demande restée sans réponse au bout de 5 minutes.

**Les rattrapages du code ont servi**
- Le modèle vise une section au lieu d'une partie 18 à 20 fois par synthèse ; le code la ramène à la partie la plus proche.
- Le code calcule des liens pour les phrases sans repère, retire les formes de la consigne recopiées, et rattache les détails dont l'ancre est introuvable.

**Les défauts relevés à la lecture de la synthèse du 9B**
- « Décidé » est mis presque partout : « qui porte » n'est pas fiable avec ce modèle.
- Le Sujet est écrit en deux paragraphes au lieu d'un, précisé.
- Des détails sans ancre sont rattachés à une partie qui parle d'autre chose.
- Un tiers des phrases restent sans source.
- Les sources pèsent plus sur le début de la conversation : 44 % dans le premier quart, 15 % dans le dernier.

**Les limites de l'essai :** une seule conversation, 11 questions, et une conversation assez courte pour que la compaction n'ait pas le temps de dériver. Le prochain essai devra porter sur la plus longue conversation du corpus (micro1, environ 56 000 tokens) et en ajouter une plus longue encore.

**Sur micro1** (60 messages, environ 56 000 tokens, 12 questions, Qwen3.5 9B seulement) :

| Condition | Score sur 12 | Tokens envoyés en moyenne |
|---|---|---|
| Conversation entière | 11,5 | 55 732 |
| Sans mémoire | 6,5 | 2 346 |
| Synthèse | **9** | 4 266 |
| Compaction | 7 | 3 607 |

- **Sur une conversation plus longue, la synthèse prend l'avantage : 2 questions de plus que la compaction.** La compaction fait à peine mieux que « sans mémoire ». C'est cohérent avec la dérive d'un résumé réécrit à chaque tranche, mais 12 questions restent peu.
- **La synthèse a pourtant mal tenu sa taille.** Elle finit à 1 864 mots pour une cible de 1 000 (la compaction à 1 743). Le déroulé :
  1. Dès la première tranche, le modèle écrit plus que sa part : 355 mots pour 250.
  2. Le resserrage échoue : le code refuse tout raccourcissement qui perd un « fait », et sa liste de faits est trop large (presque tout mot à majuscule). Sur 25 tentatives, 2 seulement passent.
  3. La synthèse grossit, et 8 demandes dépassent la place du modèle. Ollama en coupe alors le début, c'est-à-dire les consignes, sans le dire.
  4. Le modèle produit des repères qui ne pointent nulle part : 1 789 sont écartés sur 2 053, et 45 opérations sont jugées non soutenues.
  5. Un message trop grand pour une tranche y entre quand même seul.
- **Le début de la conversation garde 65 % des sources, le dernier quart 8 %** : la synthèse dépense sa place au début et décrit mal la suite.
- **Les deux méthodes ratent** la question la plus simple (« Qu'est-ce que micro1 ? ») et un taux horaire précis.

**Deuxième essai sur micro1** (23 décembre au soir), après les corrections de « Adaptations à un petit modèle » : plus aucune demande trop longue, et des sources mieux réparties (36 · 9 · 42 · 13 % par quart). Mais aucun score : la clé de l'API a été révoquée pendant l'essai. La synthèse a fini à 2 978 mots pour 1 000. La trace des échanges avec le modèle en a donné deux causes :
- au resserrage, le modèle recopiait les numéros des exemples de la consigne : il réécrivait une partie non désignée et laissait les autres (0 mot gagné) ;
- le même détail était rangé une dizaine de fois sous la même partie.

**Troisième essai** (24 décembre), ces causes corrigées :

| Condition | Score sur 12 | Tokens envoyés en moyenne |
|---|---|---|
| Conversation entière | 11,5 | 55 732 |
| Sans mémoire | 6,5 | 2 346 |
| Synthèse | **10** | 4 487 |
| Compaction | **10** | 4 073 |

- **La synthèse gagne une question (9 → 10), et la compaction trois (7 → 10).** La compaction n'a pas été refaite : c'est celle du deuxième essai. D'une construction à l'autre, elle varie donc de trois questions sur douze. C'est sa faiblesse : son résultat dépend des passes où elle a perdu la moitié de son texte (de 2 061 à 956 mots, de 2 194 à 425), et ces passes ne se prévoient pas. Douze questions ne suffisent pas à départager les deux méthodes.
- **Les sources tiennent :** 80 phrases sourcées sur 119 (31 sur 131 au deuxième essai) ; 9 repères écartés sur 1 145 (709 au deuxième essai) ; sources par quart 35 · 11 · 37 · 16 %.
- **La taille tient jusqu'aux deux tiers de la conversation** (1 069 mots pour 1 000 à la tranche 23), puis monte à 2 027. Le resserrage vise maintenant les bonnes parties, mais le modèle ne sait pas raccourcir un paragraphe de 30 à 55 mots : il le rend mot pour mot, et le code a refusé 109 de ces « raccourcis ». La synthèse grossit par le nombre de ses parties (66), pas par leur longueur.
- **La synthèse rate encore « Qu'est-ce que micro1 ? »** : la réponse dit « un intermédiaire ». La synthèse nomme bien le siège à Palo Alto et la collecte de données, mais parmi des « points positifs et de vigilance » ; aucune partie ne dit ce qu'est l'entreprise : une startup de Palo Alto qui collecte et annote des données pour entraîner des modèles d'IA (la réponse attendue).

**Quatrième essai** (24 décembre), avec deux changements :
- le resserrage par réunion des plus anciens paragraphes du Parcours ;
- un Sujet qui dit ce qu'est chaque chose centrale.

La compaction est la même que celle du troisième essai.

| Condition | Score sur 12 | Tokens envoyés en moyenne |
|---|---|---|
| Synthèse | **11** | 4 398 |
| Compaction | **11** | 4 073 |

- **« Qu'est-ce que micro1 ? » est juste.** La synthèse dit dès la troisième passe : « startup américaine basée à Palo Alto spécialisée dans la production et l'évaluation de données expertes humaines pour entraîner des modèles d'IA ».
- **La même compaction passe de 10 à 11.** Le moteur qui répond et le juge varient donc d'environ une question sur douze à mémoire égale. Les écarts d'une question entre deux essais ne disent rien.
- **La taille déraille tout à fait : 4 087 mots pour 1 000.**
  - Dès la troisième passe, le modèle ajoute 880 mots d'un coup, en paragraphes de cinq à huit phrases, malgré la consigne « ajoute environ N mots ».
  - Au resserrage, il « réunit » trois paragraphes en les mettant bout à bout. Le code a refusé 240 de ces réunions, qui ne raccourcissaient pas.
  - Le 9B ne sait donc ni écrire court, ni raccourcir, ni réunir.
- **Le score reste bon malgré la taille** parce que l'envoi choisit dans la synthèse les paragraphes proches de la question (« Ce qui part »). Une synthèse de 4 000 mots se comporte alors comme une réserve où le rappel puise. Elle cesse d'être la vue d'ensemble que prévoit le plan.
- **Les sources :** 170 phrases sourcées sur 181 ; 19 repères écartés sur 4 385.

**Le bruit du banc**, mesuré en reposant deux fois les mêmes questions sur les mémoires du quatrième essai, sans rien reconstruire. Trois questions de vue d'ensemble s'ajoutent aux douze questions de détail : les grandes étapes de la conversation, comment la personne a décrit son expérience au fil des messages, et où en est la candidature à la fin.

| Condition | Premier passage, sur 15 | Second passage, sur 15 | Dont vue d'ensemble, sur 3 |
|---|---|---|---|
| Conversation entière | 14,5 | 14,5 | 3 et 3 |
| Sans mémoire | 7,5 | 7,5 | 1 et 1 |
| Synthèse | 12 | 13 | 1 et 2 |
| Compaction | 13 | 12 | 1,5 et 1,5 |

- **À mémoire égale, le score varie d'une question sur quinze** d'un passage à l'autre : la réponse et le juge ne sont pas constants. Entre synthèse et compaction, un écart d'une question n'a pas de sens.
- **Les deux méthodes sont faibles sur la vue d'ensemble** : 1 à 2 sur 3, quand la conversation entière a 3 sur 3. C'est pourtant le rôle d'une synthèse.

**Cinquième essai** (24 décembre). Il ajoute la règle d'écriture tenue par le code : les phrases en trop d'une partie deviennent des extensions. La compaction est la même.

| Condition | Score sur 15 | Dont vue d'ensemble, sur 3 | Tokens envoyés en moyenne |
|---|---|---|---|
| Conversation entière | 14,5 | 3 | 55 733 |
| Sans mémoire | 7,5 | 1 | 2 336 |
| Synthèse | **14** | 2 | 4 471 |
| Compaction | 11,5 | 1 | 4 065 |

- **La synthèse a son meilleur score : 14 sur 15.** C'est 2,5 questions de plus que la compaction, au-delà du bruit mesuré (une question). Mais c'est un seul passage.
- **La taille baisse sans tenir : 2 641 mots pour 1 000**, contre 4 087 au quatrième essai. La règle a coupé 9 parties trop longues. La synthèse grossit désormais par le nombre de ses parties (90), à raison de deux ou trois ajouts par passe sur 37 passes. Le resserrage ne compense pas : 187 réunions refusées parce qu'elles ne raccourcissaient pas, et 340 mots gagnés en tout.
- **L'équilibre recule :** 50 · 13 · 28 · 9 % des sources par quart.
- **Second passage des questions** sur la même synthèse : encore 14 sur 15, dont 2,5 sur 3 en vue d'ensemble ; la compaction 12. L'écart tient.

**Le resserrage par chapeaux** (24 décembre). Le modèle ne raccourcit plus et ne réunit plus. Pour chaque groupe des trois plus anciens paragraphes du Parcours, il écrit une seule phrase neuve, que le code refuse au-delà de 35 mots. Les trois paragraphes deviennent, intacts, les extensions de cette phrase. Rien ne peut se perdre, et la vérification n'a qu'une phrase à juger. Le resserrage se règle par moteur ; le chapeau est le défaut, et le resserrage du plan reste disponible.

| Synthèse de micro1 | Première couche, pour 1 000 | Extensions | Mots rangés sous des chapeaux | Score sur 15 |
|---|---|---|---|---|
| Qwen3.5 9B, réunions (cinquième essai) | 2 641 | 958 | (340 gagnés par les réunions) | 14 |
| Qwen3.5 9B, chapeaux | 1 834 | 3 634 | 2 261 | pas posées : crédits de l'API épuisés |
| GPT-5.5 lisant 8 192 tokens, chapeaux | **1 273** | 3 637 | (585 gagnés) | 11 (vue d'ensemble 1,5) |
| GPT-5.5 lisant 8 192 tokens, resserrage du plan | arrêté à la tranche 33 : crédits épuisés | | | |

- **Le chapeau marche avec le petit modèle** : 19 resserrages appliqués, contre 3 à 11 avant. La taille baisse d'un tiers sans rien perdre, mais elle ne tient toujours pas : les passes ajoutent plus vite que les chapeaux ne rangent.
- **Avec GPT-5.5, la taille tient**, à 1 273 mots pendant toute la conversation. Le score baisse pourtant à 11.

**Ce qui part vraiment**, reconstitué question par question avec les fonctions du banc (part de la mémoire : 2 150 tokens) :

| Synthèse | Première couche | Parties envoyées | Extensions envoyées | Paragraphes du Parcours envoyés |
|---|---|---|---|---|
| 9B, réunions (cinquième essai) | 5 730 tokens | 33 à 36 sur 90 | 0 à 2 sur 37 | 13 sur 69 |
| 9B, chapeaux | 3 917 tokens | 33 sur 68 | **0 sur 115** | **0 sur 35** |
| GPT-5.5, chapeaux | 2 728 tokens | 24 sur 33 | **0 sur 101** | **0 sur 9** |

Trois défauts du plan, et non du petit modèle :
- **Le compte des tokens est faux.** Le plan estime 1 000 mots à environ 1 400 tokens. Le banc en mesure 1,87 par mot en français, repères compris : 1 000 mots font environ 1 870 tokens. Une première couche à son plafond remplit donc à elle seule la part de la mémoire d'un petit moteur, et il ne reste rien pour les extensions.
- **Aucune extension ne part.** La règle « la première couche d'abord, puis les extensions » ne leur laisse jamais de place. Or le chapeau et la règle d'écriture rangent justement les détails dans les extensions. Avec des chapeaux, la réponse est donc à aller chercher dans une partie qui ne part jamais : la fourchette de 20 à 120 $ est dans la synthèse du 9B, mais dans aucun envoi.
- **Seul le Parcours s'efface pour faire de la place.** Le Sujet, le Cadre, « Reste ouvert » et « Écarté » partent toujours en entier, et ils grossissent sans limite : « Reste ouvert » fait 934 tokens chez GPT-5.5, le Cadre 1 495 tokens chez le 9B avec chapeaux. Ils prennent toute la place, et le Parcours ne part plus du tout. Le moteur qui répond ne voit plus l'histoire de la conversation : c'est ce qui coûte les questions de vue d'ensemble.

Le meilleur score, celui du cinquième essai, vient d'une synthèse trop grosse : sa première couche, triée paragraphe par paragraphe selon la question, faisait office de rappel.

**Ces trois défauts corrigés** (24 décembre) : le nouvel ordre de « Ce qui part », le plafond de 550 mots et la part de chaque section de lignes. Recalculés sur les synthèses déjà construites, les envois font partir 5 à 18 extensions par question, contre aucune avant.

La synthèse de micro1 reconstruite par Qwen3.5 9B avec ces règles et les chapeaux :
- **Pour la première fois, sa taille tient presque : 768 mots pour 550**, en 26 parties et 52 extensions. 10 resserrages ont été appliqués, et 931 mots rangés sous des chapeaux.
- **Elle part presque entière** : 17 à 26 de ses 26 parties et 5 à 14 extensions par question, dans 2 150 tokens.
- **Mais elle retient moins.** Elle compte 102 opérations, dont 57 appliquées, contre 139 et 106 dans la version plus grosse, et le deuxième quart de la conversation n'a que 5 % des sources. Certaines réponses attendues n'y sont plus, comme les 85 jours entre le 8 juin et le 1er septembre.
- **Le Sujet a quatre parties** au lieu d'un paragraphe : le modèle y ajoute au lieu de préciser.
- Les questions restent à poser : les crédits de l'API sont épuisés.

**Un juge local** (24 décembre). Sans crédits, le 9B répond et juge. Juger d'un bloc ne marche pas avec un petit modèle : il dit presque toujours « JUSTE », et « sans mémoire » obtient 11 sur 15. Étalonnage sur 80 réponses déjà jugées par GPT-5.4 mini, dont 40 non justes selon lui :

| Juge | Accord | Non justes repérées | Justes gardées | Durée |
|---|---|---|---|---|
| 9B, d'un bloc | 45 | 6 | 39 | 3,5 min |
| 9B avec réflexion, d'un bloc | 43 | 9 (31 sans verdict) | 34 | 1 h 54 |
| Qwen3 14B, d'un bloc | 43 | 4 | 40 | 2,5 min |
| Qwen3 14B avec réflexion, d'un bloc | 52 | 20 | 36 | 14 min |
| Qwen3 14B avec réflexion, découpant lui-même l'attendu | 39 | 38 | 7 | 29 min |
| **Qwen3 14B, sur grille** | 50 | **34** | 27 | **70 s** |
| Qwen3 14B avec réflexion, sur grille | 47 | 32 | 26 | 13 min |

Un petit juge lit l'attendu d'un bloc et laisse passer les réponses partielles ; s'il découpe lui-même l'attendu, il invente des éléments (« une fréquence de paiement » dans « de 20 à 120 $ de l'heure ») et sanctionne les réponses justes. **Le jugement sur grille** sépare les deux : les éléments attendus de chaque question sont écrits une fois, relus par la personne (`corpus/<conversation>.grille.json`, les précisions entre parenthèses n'étant pas exigées) ; le juge marque chacun présent, absent ou contredit ; le code tranche (tous présents, JUSTE ; aucun ou un contredit, FAUX ; sinon PARTIEL). C'est la même règle qu'ailleurs : le modèle lit, le code décide. Il ne se trompe franchement que 4 fois sur 80. Réserve : il est plus sévère que GPT sur les réponses vagues, surtout celles de la compaction (15 fois sur 41), sans qu'on sache encore lequel a raison.

Les réponses du 9B rejugées sur grille (15 questions, le 9B répond ; ces scores ne se comparent pas à ceux où GPT répondait) :

| Condition | Score sur grille | Vue d'ensemble | Avec le 9B juge d'un bloc |
|---|---|---|---|
| Sans mémoire | 5 | 1 | 11 |
| Compaction | 6 | 0,5 | 14 |
| Synthèse 9B, 550 mots | 8 | 2 | 12 |
| Synthèse GPT-5.5, chapeaux | 11 | 2 | 13,5 |
| Synthèse 9B, cinquième essai | 11 | 1,5 | 15 |
| **Synthèse 9B, chapeaux à 1 000 mots** | **12** | 1,5 | 14 |

- **Les trois synthèses complètes passent devant**, et ce sont les seules qui gardent le taux horaire et les heures par semaine conseillés (Q10, Q11).
- **La compaction tombe au niveau de « sans mémoire »** : elle conseille encore « hands-on experience » à la question 6, une erreur que le 9B juge d'un bloc laissait passer.
- **La synthèse à 550 mots perd 3 à 4 points** sur les complètes, comme sa construction le laissait prévoir.
- **La vue d'ensemble reste faible partout** (2 sur 3 au mieux).

**Diagnostic de la synthèse à 550 mots** (25 décembre, 12 tranches tracées, 59 énoncés vérifiés dont 22 refusés). Trois causes, toutes mécaniques :
- **Des tranches trop grosses.** Le plafond abaissé avait réduit d'autant la place réservée à la synthèse dans la passe ; la conversation l'avait prise : 26 tranches au lieu de 37, des demandes de 5 000 à 5 950 tokens sur 6 144. La première tranche (2 700 tokens) donne 18 opérations, les suivantes 1 à 6.
- **Des repères posés sur un titre.** 21 énoncés citent un passage très court (« Pour ton cas : », « #### 1. Apprends ton pitch ») ; 12 sont refusés (57 %, contre 26 % pour les autres) : le juge ne voit pas le contenu, qui est dans le passage suivant. Ainsi « préciser que l'expérience O3DE est académique et non de production » est jugé non soutenu, alors que le message dit « My O3DE experience is project-based and academic rather than production-level ».
- **Les questions de « Reste ouvert » toutes refusées** (5 sur 5) : le juge cherche un passage qui affirme la question.
- Reste un défaut sans correction : 13 énoncés racontent les messages (« Le message 35 demande… ») au lieu du contenu ; 5 sont refusés, dont celui qui portait les 15 heures par semaine conseillées.

Corrections, dans le code : la place de lecture fixe (« Sa taille ») ; un repère sur un titre ou une ligne qui finit par « : » prend les passages suivants du même message, jusqu'à 600 caractères (`[12.3-5]`), pour le juge comme pour le lien ; un énoncé de « Reste ouvert » est présenté au juge comme une question restée ouverte, que le passage soulève sans y répondre.

**La synthèse à 550 mots reconstruite avec ces corrections** (25 décembre, 37 tranches, jugée sur grille) :

| Condition | Score sur 15 |
|---|---|
| Sans mémoire | 5 |
| Compaction (construite pour 1 000 mots, 1 965 à l'arrivée) | 6,5 |
| Synthèse 9B, 550 mots, avant les corrections | 8 |
| **Synthèse 9B, 550 mots, après les corrections** | **11,5** |
| Synthèse 9B, chapeaux à 1 000 mots | 12 |

- **La construction retient plus** : 216 opérations dont 132 changements appliqués, contre 102 et 57. Le deuxième quart de la conversation passe de 5 à 22 % des sources.
- **La taille n'est pas tenue** : 1 326 mots pour 550, dont 570 pour les 23 chapeaux du Parcours.
- **La compaction n'est pas à la même taille** : elle date du plafond à 1 000 mots. Son score ne se compare qu'avec prudence.

**Ce que ces mesures ont coûté** (25 décembre, la construction rejouée à l'identique depuis sa trace) :
- **Le plafond abaissé de 1 000 à 550 mots n'a pas de gain démontré.** Le score est tombé de 12 à 8, et les corrections l'ont surtout ramené à 11,5. L'envoi moyen est le même (4 473 tokens contre 4 472). Le plafond est gardé le temps de comparer.
- **Le repère étendu aide le juge mais trompe le modèle.** Les énoncés à repère étendu sont refusés à 30 %, contre 57 % auparavant pour ceux posés sur un titre. Mais le modèle a imité leur forme, et le code la lisait mal : « du passage 12.3 au message 5 ».
- **L'étiquette « décidé » était fausse ou vide** : posée sur les 99 parties qui ont un porteur, dont 75 n'ont que l'IA pour source, elle partait avec la synthèse sans être vérifiée.
- **Les réécritures refusées venaient surtout d'une boucle** : 43 PRECISER ou REVISER, mais 22 distincts, dont 16 dans la seule tranche 15. Faire d'un PRECISER refusé une extension a donc été écarté : cela rangerait surtout des redites.
- **Les demandes trop longues venaient des extensions**, rappelées une ligne chacune, et non des chapeaux.

Six changements en découlent : les époques (« Le resserrage par chapeaux ») et cinq adaptations (« Adaptations à un petit modèle »).

### Adaptations à un petit modèle

**Le modèle de la mémoire ne change pas.** Sa forme (sections, extensions, « Où on en est »), ses opérations par deltas, ses sources, sa vérification et sa taille proportionnelle restent ceux décrits plus haut. Ce qui suit adapte seulement la façon de les obtenir d'un modèle local de 9 milliards de paramètres, qui lit 8 192 tokens. Un modèle plus grand n'en a pas besoin, mais elles ne lui nuisent pas.

| Limite constatée au banc | Adaptation |
|---|---|
| Le modèle se perd dans sa réflexion (Qwen3.5 9B n'a rien rendu) | Réflexion coupée pour rédiger et pour juger |
| Le juge sans réflexion laisse passer les certitudes gonflées | La consigne du jugement les nomme comme déformations : un « probablement » disparu, une suggestion devenue un fait, une proposition de l'IA présentée comme décidée |
| Le modèle recopie les exemples ou les formes de la consigne | Des formes `<…>`, et le code retire ce qui en est recopié |
| Il donne ses sources en plages (`[4.1-4.43]`) | Le code choisit dans la plage le passage de chaque phrase |
| Il vise une section au lieu d'une partie | Le code la ramène à la partie la plus proche |
| Un message est plus grand que la place d'une tranche | Il est lu en plusieurs morceaux, selon ses passages numérotés ; la mémoire ne le couvre qu'au dernier |
| La demande dépasse ce que lit le modèle, et Ollama en coupe le début (les consignes) sans le dire | La synthèse montrée à la passe rétrécit jusqu'à ce que la demande tienne |
| Une longue réponse est coupée : Node abandonne une demande qui ne reçoit rien pendant 5 minutes (« fetch failed ») | La réponse d'Ollama est reçue au fil de l'eau, et une demande coupée par le réseau est retentée une fois. À vérifier dans l'extension, qui parle aussi à Ollama |
| Le resserrage est refusé presque à chaque fois | Les faits contrôlés se limitent aux chiffres qui disent quelque chose (avec une unité, une version, quatre chiffres et plus), aux noms, fichiers et liens. Un fait n'est perdu que s'il n'est plus nulle part : ni dans le nouveau texte, ni dans un détail, ni ailleurs dans la synthèse |
| Au resserrage, il recopie les numéros des exemples (`PRECISER P3`, `FUSIONNER P3 P7`) : il réécrit une partie qu'on ne lui a pas désignée et laisse intactes celles à raccourcir (8 resserrages, 0 mot gagné) | La consigne du resserrage écrit ses formes entre `< >`, comme celle des passes. Le code refuse toute opération qui vise une partie qu'il n'a pas désignée |
| Il recopie les tailles données par le code (« 52 mots réduits à 27 ») comme un détail, ou rend un « raccourci » aussi long que l'original | Le code écarte ces lignes, et un resserrage qui ne raccourcit pas d'au moins 10 % |
| Il vise une section (`PRECISER <parcours>`) avec une matière nouvelle, et le code la rattachait à la partie la plus proche, qu'elle écrasait | Une réécriture qui partage moins de 35 % de ses mots avec la partie la plus proche est ajoutée à la section, jamais écrite par-dessus une partie |
| Il range plusieurs fois le même détail sous la même partie (une dizaine de fois sur micro1) | Un détail qui répète une partie ou un autre détail est refusé, comme un ajout |
| Il ne sait pas raccourcir un paragraphe de 30 à 55 mots : il le rend mot pour mot | Le resserrage lui donne d'abord les plus anciens paragraphes du Parcours à réunir par trois, comme le prévoit « Sa taille » ; raccourcir une partie seule ne vise plus que les plus longues |
| Il ne dit pas ce qu'est la chose dont on parle (micro1 « un intermédiaire ») | La consigne du Sujet demande la nature de chaque chose centrale nommée, en quelques mots |
| Une consigne qui mêle deux cas (« pour des paragraphes…, pour des lignes… ») lui fait recopier au lieu de résumer : 132 chapeaux refusés, trop longs, sur un essai | Une demande par sorte de groupe, chacune avec sa consigne simple : les paragraphes du Parcours d'un côté, les lignes des autres sections de l'autre. Sur la même demande, la consigne simple donne des chapeaux de 25 mots |
| Il écrit long malgré la taille demandée (880 mots en une passe, des paragraphes de cinq à huit phrases), et ne sait ni raccourcir ni réunir | Le code tient la règle d'écriture de « Sa forme » : une partie de plus de trois phrases (deux pour une ligne) garde ses premières, et les suivantes deviennent, deux par deux, des extensions accrochées à elle, avec leurs repères. Le texte jugé fidèle est rangé, pas réécrit |
| Il imite tout ce que la synthèse lui montre : la forme `[12.3-5]` d'un repère étendu lui a fait rendre 191 plages, contre aucune avant | Un repère étendu reste l'affaire du code : le modèle ne voit que `[12.3]`. Une plage qu'il écrit quand même (`[12.3-5]`) est lue comme les passages 3 à 5 du message 12 |
| Il dit « décidé » de tout (99 parties sur 99), y compris de ce que seule l'IA a proposé | Le code déduit le porteur des sources : des messages d'un seul côté donnent la personne ou l'IA ; « décidé » demande une source de chaque côté |
| Il tourne en boucle (52 lignes dans une réponse, dont 26 distinctes) | Une opération déjà donnée dans la même réponse n'est pas relue |
| Pour un chapeau, il écrit une ligne par paragraphe au lieu d'une par groupe (52 lignes rejetées sur 94) | Les groupes sont numérotés, et il ne nomme que le groupe : `CHAPEAU G1`. Le code connaît ses parties |
| Une ligne par extension, même sans rapport avec la tranche, finit par remplir la demande (106 extensions, environ 1 770 tokens) | Une extension qui ne touche pas la tranche, ou qui ne tient pas, est seulement comptée sur la partie au-dessus d'elle (« + 4 détails ») |

Trois corrections ramènent le prototype au plan, dont il s'écartait :
- **La taille ne compte que la première couche.** Les extensions ont leur propre plafond (« Sa taille »).
- **Le resserrage déplace le détail dans une extension** au lieu de le supprimer, et vise d'abord les parties les plus longues et les plus anciens paragraphes du Parcours (« Sa taille »).
- **L'envoi suit « Ce qui part ».** La première couche part entière quand elle tient dans la part de la mémoire ; sinon les paragraphes du Parcours les plus éloignés de la question, puis les plus anciens, sortent d'abord. Les extensions suivent, celles qui touchent la question en premier.

**Écartée :** une part de mots imposée à chaque tranche, au-delà de laquelle des ajouts attendraient. Elle contredirait la règle « rien n'est refusé pour la taille : ce qui est fidèle entre, quitte à être condensé ensuite ».

### Le temps de construction

Au banc, Qwen3 8B met un peu plus d'une minute par tranche, vérification comprise, sur une carte graphique qu'Ollama occupe entièrement. Une conversation de 36 messages demande environ un quart d'heure par mémoire. Dans l'extension, une passe ne lit que la nouvelle tranche, en arrière-plan, après une réponse : la personne n'attend pas. Seule la première mise à jour d'une longue conversation déjà archivée coûte cher. Le banc, lui, reconstruit tout depuis le premier message.

Ce qui peut l'accélérer, par ordre de gain, avec son effet sur la qualité :

| Moyen | Gain | Effet sur la qualité |
|---|---|---|
| **La réflexion au seul jugement** : coupée pour rédiger (`think: false`), rétablie pour la vérification (`thinkVerify: true`). Rédiger, c'est lire et reformuler ce qu'on a sous les yeux. Juger, c'est repérer ce qui manque ou ce qui est subtilement déformé, un « peut-être » devenu certitude par exemple : c'est un raisonnement, et c'est là qu'une erreur coûte le plus. | Le plus gros : la rédaction sans réflexion prend de 30 à 60 secondes par tranche avec Qwen3.5 9B | Pour la rédaction, rien de perdu au banc : sans réflexion, le 9B rédige bien. Avec la réflexion, il n'a rien rendu : il a réfléchi 5 minutes par tranche jusqu'à épuiser ses tokens. Pour le jugement, mesuré par le double jugement (`--double-jugement`) sur « Le problème fondamental », 55 opérations : 53 verdicts identiques. Les 2 différences sont de vraies déformations repérées par la seule réflexion : une suggestion de l'IA (« Forge ne devrait probablement pas exister comme module séparé au début ») devenue un fait (« Forge est absorbé dans Lumen »). Mais le jugement avec réflexion a pris 2 651 secondes contre 47 sans, et 11 jugements sur 55 n'ont rendu aucun verdict et ont dû être refaits sans réflexion (le garde-fou a servi). Verdict : trop lent pour l'usage tel quel. La piste retenue est de nommer ce type de déformation dans la consigne du jugement sans réflexion : une certitude gonflée, ou une proposition présentée comme décidée. Essayée sur la même conversation, elle tient :
- la synthèse n'a plus les deux déformations : Forge y est « pas considéré comme un module autonome au stade actuel » ;
- le juge n'est pas devenu trop zélé : 4 opérations jugées déformées au lieu de 7, 29 appliquées au lieu de 32 ;
- le temps est inchangé.

La comparaison n'est pas faite opération par opération, puisque les verdicts changent la suite de la synthèse. |
| **Ne vérifier que ce qui le demande** : accepter sans seconde demande un ajout dont tous les repères sont désignés, dont les mots correspondent nettement au passage, et sans fait perdu. Seuls les révisions, les repères douteux ou calculés et les pertes vont au vérificateur. | Une bonne part des demandes de vérification | Risque réel : le code compare des mots, pas le sens. Une phrase peut reprendre les mots d'un passage et dire le contraire (« n'est pas retenu »). À n'adopter que si le banc montre que le vérificateur n'aurait refusé presque aucune des opérations acceptées d'office. |
| **Profiter du cache d'Ollama** : la partie fixe des consignes en premier, ce qui change ensuite. Avec `OLLAMA_NUM_PARALLEL=2`, la passe et la vérification gardent chacune leur cache. | Modéré, gratuit | Aucun en principe : le cache réutilise exactement le même calcul. Déplacer une consigne peut changer légèrement la manière dont le modèle la suit, ce que le banc vérifie. |
| **Des tranches plus grandes** : Qwen3 accepte 32 000 tokens. Avec quatre fois moins de tranches, la consigne et la synthèse sont relues quatre fois moins souvent. | Important | Partagé. Plus de contexte aide à comprendre un enchaînement, et moins de passes veut dire moins de dérive. Mais un petit modèle rate des détails dans un long texte et doit en rendre plus en une réponse. À mesurer. Le banc garde 8 192 tokens pour mesurer le cas du petit moteur. |
| **Paralléliser les questions sur l'API**, par exemple par 6 (banc seulement) | Le quart d'heure des questions tombe à 2 ou 3 minutes | Aucun : ce sont les mêmes demandes. |
| **Réutiliser les réponses** des conditions qui ne changent pas d'un essai à l'autre, « entière » et « sans mémoire » (banc seulement). Elles sont reprises tant que la demande envoyée et les moteurs sont les mêmes. | Un quart des questions | Aucun, et des comparaisons plus stables : une API ne répond pas toujours pareil à la même demande. |
| **Synthèse et compaction en même temps** sur la carte graphique | Faible : la carte est déjà occupée | Aucun |

**L'ordre retenu :**
1. **Les moyens sans effet sur la qualité d'abord** : questions en parallèle et réponses réutilisées, puis le cache.
2. **Puis ceux à mesurer avant de les adopter** : la réflexion au seul jugement (mesurée par le double jugement), puis les tranches plus grandes.
3. **La vérification seulement si nécessaire en dernier**, et seulement si le banc montre qu'elle ne laisse rien passer de plus.

### Décidé le 23 décembre 2026

1. Pas de section « Ce que la personne a demandé » : les brins gardent ses mots exacts.
2. Des extensions sur toute partie, paragraphe ou ligne, quand c'est nécessaire ; deux niveaux seulement.
3. Les mémoires déjà enregistrées sont effacées et refaites ; le banc garde le code de M5 pour comparer.
4. Une taille proportionnelle, avec plancher et plafond, réglables ; chaque passe écrit en fonction de sa part.
5. Chaque phrase est sourcée par une marque vers un passage exact, plutôt que recopiée.
6. La tranche est l'unité de lecture, le sujet l'unité de sens : la taille d'une tranche gagne toujours, un changement de sujet choisit où couper ; un sujet en plusieurs morceaux se réunit dans la synthèse.
7. Reste ouvert garde aussi les hypothèses et les incertitudes ; les arguments pour et contre vont dans les extensions.
8. Le banc mesure le rappel, la fidélité, la densité, la stabilité récursive et l'équilibre ; la voie indépendante de contrôle y est essayée avant l'extension.
9. Le modèle comprend et rédige, le code fait le reste : il prépare avant la demande, contrôle après, et n'appelle pas d'outils. Le code décide de ce qui se vérifie mécaniquement, le modèle du sens.
10. Les marques sont des repères de passages numérotés par le code, désignés par le modèle, et seulement rattrapés par le code ; plus de mots recopiés.
11. Le banc compare la synthèse à une compaction à la façon des fournisseurs, à la même taille.
12. Les essais se font désormais avec Qwen3.5 9B seulement (Q4, sans réflexion pour rédiger) : il vaut le 14B, en deux à trois fois moins de temps. M5 n'est plus mesuré.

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
- **L'Analyste lit la mémoire de la conversation, sans jamais y écrire.** Il reçoit les deux : où en est la conversation, où en est l'analyse. Une décision que la personne y confirme entre dans la mémoire de la conversation comme un élément épinglé : c'est la personne qui l'écrit.
- **Il peut proposer de la connaissance** : des brins (« Extraire »), des fils à terme. Ses propositions citent la conversation mot pour mot et attendent la personne, comme celles du bilan de fin de tour ; elles ne passent par aucune mémoire.
- **Le passage d'une couche à l'autre est un geste de la personne** : « Reprendre dans la conversation », sur une réponse de l'Analyste, prépare une question dans la conversation qui cite la remarque. Ce qui s'y dit ensuite entre dans la mémoire de la conversation comme le reste, à sa date et à sa place.
- **La mémoire de l'Analyste naît quand elle sert** : au premier changement de moteur, quand le dialogue dépasse la taille du moteur, ou quand la personne y écrit. La plupart des dialogues d'analyse sont courts et n'en ont pas besoin.
- **Elle se construit comme celle de la conversation** : par passes et deltas, éléments épinglés, passes annulables (fait en M3 ; M4 et M5 à venir). Chaque élément qu'une passe ajoute dit sur quels messages de la conversation portaient les échanges qu'il cite.

### Changer le moteur de l'Analyste en cours de dialogue

Le dialogue de l'Analyste n'est plus attaché à son premier moteur. Celui qui le reprend n'a rien vu : avant la question, il reçoit, après une confirmation qui détaille chaque partie et son poids (« Continuer », « Modifier », « Rester ») :
1. la mémoire de la conversation, en lecture ;
2. la mémoire de l'Analyste, s'il en a une ;
3. les derniers échanges de l'Analyste, tels quels, chaque contexte joint une seule fois (les blocs sont gardés à part de la question dans chaque échange) ;
4. une ligne qui situe l'analyse (« Ces échanges portaient sur la conversation jusqu'au message 12 ; elle en compte 20 aujourd'hui »).

Revenir à un moteur déjà utilisé reprend sa conversation, et ne lui envoie que ce qu'il n'a pas vu.

### Plan de l'Analyste

| Étape | Contenu | État |
|---|---|---|
| A1 | Les blocs gardés à part dans chaque échange de l'Analyste, avec la version de la conversation | Fait : chaque échange garde le nom et la longueur de ses blocs (`context`, leur texte reste en tête de la question, une seule fois) et le nombre de messages de la conversation (`archiveMessages`) ; il s'affiche en question seule, ses blocs en puces qui s'ouvrent |
| A2 | L'Analyste daté : « Sur les messages 1 à 12 », et la conversation qui a avancé depuis | Fait : chaque échange dit sur quels messages il portait ; quand la conversation en a de nouveaux, un bandeau le dit en haut du champ et « Joindre ces messages » en fait un bloc |
| A3 | La mémoire généralisée à un dialogue ; celle de l'Analyste, éléments ancrés | Fait : la mémoire de l'Analyste vit avec son dialogue (`analysis.memory`, synchronisée avec lui) ; un moteur relit les nouveaux échanges (seul après trois échanges, ou sur « Examiner ») et propose distiller, mettre à jour, mettre de côté, ouvrir, clore, jamais relier ni consolider ; chaque élément dit « sur les messages 1 à N » et le signale quand la conversation a avancé ; elle peut être jointe depuis « Contexte » |
| A4 | Chaque mémoire à sa place | Fait : la mémoire de l'Analyste est dans sa fenêtre, vue « Sa mémoire » à côté du dialogue, avec ce qui y attend ; celle de la conversation s'ouvre par « Mémoire » dans la barre du lecteur, qui compte ses propositions, sans onglets entre les deux |
| A5 | Changer le moteur de l'Analyste en cours de dialogue, avec rattrapage et confirmation | Fait : « Changer de moteur… » reste offert ; à l'envoi, ce que le moteur n'a pas vu est montré partie par partie avec son poids (mémoire de la conversation, mémoire de l'Analyste, échanges manqués avec la ligne de version), puis Continuer, Modifier ou Rester ; ces parties partent en blocs marqués, jamais redonnés ; chaque moteur garde son propre fil dans le dialogue, et « Suite avec … » le dit dans l'historique |
| A6 | « Reprendre dans la conversation » sur une réponse de l'Analyste | Fait : sous chaque réponse, il prépare dans le champ de réponse de la conversation une question qui cite la remarque (ou la partie sélectionnée), « Qu'en penses-tu ? » sélectionné pour être remplacé ; ce qui y était écrit reste, rien ne part |

## Version 1 : par propositions (faite)

C'est ce que faisait le code jusqu'à l'étape M3. Ce qui suit décrit cette version ; les parties remplacées depuis sont dites dans le plan.

**La règle** : Brinfolio ne changeait jamais la mémoire tout seul. Chaque changement était une proposition, avec ce qu'il ferait, pourquoi, les passages qui l'appuient (cités mot pour mot et vérifiés), puis « Accepter », « Modifier » ou « Refuser ». Un refus était retenu. Seul le calcul de ce qui tient dans le moteur n'était pas demandé.

**Les opérations proposées** : distiller, mettre à jour, mettre de côté, ouvrir et clore une question, relier un fil, consolider (en faire un fil), séparer. « Rappeler » était mécanique, montré sans être demandé.

**Pourquoi elle change.** Elle appliquait à une copie de travail les règles de la connaissance : chaque changement attendait la personne, et une longue conversation pouvait en produire des dizaines. Elle gardait des faits sans le récit (où on en est, ce qui a été écarté et pourquoi). Et sa couverture était trop large : accepter une seule distillation qui annonçait « jusqu'au message 48 » faisait passer les messages 1 à 48 pour couverts, et ils étaient coupés sans question. Enfin, elle mêlait la connaissance à la mémoire : les brins partaient dans son bloc, les fils reliés étaient rangés en elle (`links`), et un élément pouvait devenir un fil (`filId`, « Consolider »).

| Étape | Contenu | État |
|---|---|---|
| 1 | Le budget : calculer ce qui tient ; au-delà, l'envoi s'arrête et propose de couper les échanges les plus anciens, avec la raison. | Fait |
| 2 | La mémoire comme objet : brins d'office, éléments ajoutés à la main, encart « Mémoire » dans le lecteur. | Fait |
| 3 | « À examiner » : distiller, mettre à jour, mettre de côté, questions ouvertes, proposés par le moteur et confirmés. | Fait |
| 4 | Relier et consolider : fils du dossier (relier un fil, faire d'un élément un fil validé). Les autres conversations : non faites. | En partie |
| 5 | Séparer, et rappeler. | Fait |

### Ce qui est fait

- **Le budget** (`src/data/memory.ts`, `planSend`). La taille d'un moteur est celle de sa fiche ; sans elle, 8 192 tokens pour un modèle local, 200 000 pour Anthropic, 128 000 pour une autre API. Un quart est gardé pour la réponse, 8 192 tokens au plus. Les échanges partent entiers, des plus récents aux plus anciens, tant qu'ils tiennent avec la mémoire. Couper ce que la mémoire ne couvre pas est demandé une fois par conversation, avec la raison et la recommandation ; ce qu'elle couvre (`distilledUpTo`) part ou non sans question. La ligne sous le champ le dit avant l'envoi.
- **Ce qui part.** La mémoire est un message « system » placé avant l'historique : éléments actifs, brins des messages coupés, fils reliés, passages rappelés. Elle ne change que quand un élément change : le début de la requête reste stable pour le cache des API.
- **Rappeler** : les paragraphes des messages coupés qui partagent le plus de mots (quatre lettres et plus) avec la question, trois au plus, mot pour mot.
- **L'encart « Mémoire »** (`memory-panel.ts`), « Mémoire de la conversation », ouvert par « Mémoire » dans la barre du lecteur, à la place de l'Analyste dans la même colonne : ce qui part pour le moteur choisi (avec la place prise), « À examiner », les éléments (« + Ajouter », modifier, mettre de côté, remettre, supprimer, en faire un fil), les brins et les fils reliés repliés, « Ouvrir une conversation avec cette mémoire ». Les décisions confirmées dans l'Analyste d'une conversation y sont reprises une fois, et l'Analyste les joint par « + Contexte → Mémoire de la conversation ».
- **Les propositions** (`memory-review.ts`) : le moteur du bilan, même quand le bilan est coupé, lit ce qui est nouveau après une réponse gardée (huit messages, ou deux quand la conversation ne tient plus) si l'Analyste est actif, ou sur « Examiner ». Quand la conversation ne tient plus, il relit depuis ce que la mémoire ne couvre pas encore (`distilledUpTo`), sauf si des distillations attendent déjà la personne. Ce qu'il lit part par tranches qui tiennent dans son moteur (24 messages au plus), chacune avec la mémoire telle qu'elle est et ce qui attend : jamais la conversation entière d'un coup. Une proposition sans citation retrouvée mot pour mot est écartée ; une proposition refusée n'est plus faite.
- **Relire depuis le début**, dans « À examiner » de chaque mémoire (`memory-reread.ts`) : le coût d'abord (moteur, tranches, tokens, si cela part hors de la machine), puis « Lancer » ou « Annuler » ; des tranches de 24 messages au plus, chacune avec les deux messages d'avant, la mémoire, ce qui attend et ce qui a été refusé ; la progression, « Arrêter », et « Reprendre la relecture » à la tranche suivante ; les propositions rangées par tranche, avec « Accepter la sélection » et « Refuser la sélection ».
- **Synchronisation** : la mémoire est fusionnée élément par élément (le plus récent gagne), à l'enregistrement, dans la base centrale, la sauvegarde et la restauration.
