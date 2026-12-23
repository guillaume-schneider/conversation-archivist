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

### Sa forme

Une synthèse en sections fixes, dans cet ordre :

| Section | Forme | Ce qu'elle dit |
|---|---|---|
| Sujet | Un paragraphe | De quoi on parle, pour qui, dans quel but |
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

**Chaque phrase est sourcée par une marque**, plutôt que recopiée. La passe écrit « … retenu pour son prix [1] … » ; chaque marque renvoie à un message et à un passage exact de ce message, retrouvé mot pour mot. La synthèse peut ainsi dire clairement ce qu'un message disait de façon floue, et désigner le passage sans le recopier : elle y gagne en précision et en taille. Le passage sert de repère : il n'est ni affiché ni envoyé.
- Dans l'encart, une marque est un lien : il ouvre la conversation sur le message et y surligne le passage, comme un brin.
- Pour le moteur, une marque devient « (message 12) » ; si la question touche ce passage, le rappel l'envoie mot pour mot.
- La vérification juge chaque marque contre son passage, phrase par phrase.
- Une passe qui oublie ses marques garde ses citations comme sources de la partie entière.

**Chaque partie** (paragraphe, ligne, extension) garde : son texte et ses marques, avec pour chacune le message et le passage ; qui la porte (la personne, l'IA, décidé) ; son état (active, remplacée par telle partie, retirée ; close pour une question) ; épinglée quand la personne l'a écrite ou corrigée ; et dans la mémoire de l'Analyste, sur quel état de la conversation elle porte. Une extension garde en plus sa partie et son ancre.

### Sa taille

La première couche (les sections, sans les extensions) a une **taille cible proportionnelle à la conversation** : environ un dixième de ses mots, jamais moins d'un plancher (250 mots), jamais plus d'un plafond (1 000 mots, environ 1 400 tokens). Une conversation courte n'a pas besoin d'une longue synthèse : trop longue, elle paraphrase au lieu de distiller. Le plafond laisse la première couche tenir dans la place d'une passe et dans la part de la mémoire à l'envoi d'un petit modèle (35 % de 6 144 tokens), avec de la place pour les extensions. Les extensions ont leur propre plafond, plus large, puisqu'elles partent selon la question.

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
| Ajouter | Une partie dans une section (après telle autre), ou une extension sur une ancre |
| Préciser | Complète une partie sans changer ce qu'elle dit |
| Réviser | Un message corrige une partie : une nouvelle la remplace, l'ancienne reste, marquée « remplacée » |
| Retirer | Une partie devenue fausse ou sans objet ; une question qui a trouvé sa réponse est close |
| Séparer | Inchangé : la conversation a changé de sujet, à examiner |

Le Parcours ne fait que s'allonger : une passe y ajoute la suite de l'histoire et ne réécrit pas les paragraphes anciens ; elle peut préciser le dernier. « Où on en est » se révise au fil de la conversation. Il n'est plus réécrit en entier à chaque passe, comme en M4.

**Ce qui est appliqué**, comme en M3 : une opération cite ses passages, retrouvés mot pour mot parmi les messages donnés ; une seconde demande juge chacune fidèle, déformée ou non soutenue. Pour préciser et réviser, elle juge aussi qu'**il n'y a pas de perte** : le nouveau texte garde tout ce que disait l'ancien, sauf ce que le passage corrige. Une partie épinglée n'est jamais changée par une passe : une correction attend dans « À examiner ». Chaque passe garde ce qu'elle a changé et s'annule.

**Les ancres.** Si une révision fait disparaître la phrase d'ancrage, l'extension se rattache à sa partie entière, et l'encart le signale.

**Tranches et sujets.** La tranche est l'unité de lecture : contiguë, elle tient toujours dans ce que lit le moteur. Le sujet est l'unité de sens : il peut être plus long qu'une tranche, et revenir plus loin dans la conversation. Ils n'obéissent pas aux mêmes règles :
- **La taille gagne toujours ; le sens choisit où couper.** Une tranche se coupe entre deux échanges, et de préférence là où le sujet change, quand un changement tombe dans la dernière partie de sa place (de 60 à 100 % environ). Un sujet plus long qu'une tranche est lu en plusieurs : la passe suivante sait qu'elle le continue (les deux messages d'avant, « Où on en est », le dernier paragraphe du Parcours) et le prolonge ou le précise plutôt que d'en ouvrir un autre.
- **Un même sujet en plusieurs morceaux se réunit dans la synthèse, pas dans la lecture.** La lecture reste chronologique. Quand un sujet revient, la passe reçoit ce qui existe déjà sur lui (les parties qui touchent la tranche, même anciennes) et la consigne d'enrichir avant d'ajouter : un fait nouveau précise l'extension ou la ligne existante au lieu d'en créer une autre. Le Parcours garde la chronologie (« On revient sur l'hébergement : … ») ; le détail du sujet reste au même endroit. La consolidation réunit ce qui a échappé.
- **Une étiquette de sujet** sur chaque partie (« hébergement »), réutilisée par les passes, retrouverait ensemble les parties d'un même sujet mieux que la ressemblance des mots. À ajouter seulement si le banc montre que les mots ne suffisent pas.

**Ce que reçoit une passe**, borné comme en M5 : la première couche (sections et leurs parties), dans une place fixe ; les extensions qui touchent la tranche (par leurs mots ou ceux de leur ancre), puis les plus récentes ; la tranche et les deux messages d'avant. Les parties sont numérotées entre elles, P pour les paragraphes, L pour les lignes, X pour les extensions.

**La consolidation** : quand la synthèse dépasse sa place, une passe sans messages fusionne d'anciens paragraphes voisins du Parcours (leurs extensions suivent la partie qui les remplace) ou des extensions qui disent la même chose. Fusions vérifiées « sans perte », annulables, jamais sur une partie épinglée.

### Ce qui part

À l'envoi, la première couche part entière quand elle tient dans la part de la mémoire (35 % du budget, M5), en texte suivi, sous ses titres de section ; puis les extensions, celles qui touchent la question d'abord, chacune sous sa partie (« Détail : … »), tant qu'il y a de la place. Si la première couche ne tient pas, on garde Sujet, Cadre, Où on en est, Reste ouvert et Écarté, puis les paragraphes du Parcours les plus récents et ceux qui touchent la question. Les passages rappelés gardent leur place (M5).

La même synthèse sert de premier message à une nouvelle conversation (« Séparer », « Ouvrir une conversation avec cette mémoire »), et l'Analyste la reçoit en lecture.

### Dans l'encart « Mémoire »

La synthèse se lit en premier, comme un document : les sections, leurs paragraphes et leurs lignes ; une ancre est soulignée et se déplie sur son extension. Chaque partie a ses liens vers ses messages, « Modifier », « Retirer », et la marque « épinglé » ; « + Ajouter » dans chaque section, et « + Détail » sur une phrase sélectionnée d'une partie, pour y accrocher une extension. Au-dessus : ce qui part, « À examiner », « Mise à jour de la mémoire » et « Dernières passes », comme aujourd'hui.

### La mémoire de l'Analyste

La même forme, ses sections dites pour l'analyse : ce qu'on analyse, le cadre de l'analyse, son parcours, où elle en est, ce qui reste à vérifier, ce qui a été écarté. Chaque partie dit sur quels messages de la conversation elle portait.

### Les mémoires déjà enregistrées

Elles sont effacées : éléments, propositions, passes, notes épinglées comprises, dans la mémoire de la conversation comme dans celle de l'Analyste. Une mémoire est une copie de travail ; la mise à jour suivante refait la synthèse depuis le premier message, avec le coût montré avant quand elle part hors de la machine. Le banc garde une copie figée du code de M5 (`bench/memoire/`, tel qu'au commit cbfa04f), qu'il est seul à utiliser, pour comparer.

### Mesurer

Le banc compare, sur une conversation, ce qui part au moteur : les éléments de M5, la première couche seule, la première couche et ses extensions. La mémoire est construite par un modèle local, gratuitement ; seuls les réponses et le jugement passent par l'API. Ce qu'il mesure, en plus du score et des tokens :
- **le rappel** : les faits importants de la conversation conservés par la synthèse ;
- **la précision et la fidélité** : les marques justifiées par leur passage, sans déformation ;
- **la densité** : le score par millier de tokens ;
- **la stabilité récursive** : ce qu'une partie disait à sa création, comparé à ce qu'elle dit après des dizaines de passes ; la plus importante pour une mémoire par deltas ;
- **l'équilibre** : la place de la première couche consacrée à chaque tiers de la conversation.

**Une voie indépendante de contrôle**, dans le banc d'abord : une tranche distillée seule, sans la mémoire, comparée à la synthèse ; ce qu'elle trouve et que la synthèse n'a pas est un oubli probable. Elle n'entre dans l'extension que si le banc montre des pertes.

### Décidé le 23 décembre 2026

1. Pas de section « Ce que la personne a demandé » : les brins gardent ses mots exacts.
2. Des extensions sur toute partie, paragraphe ou ligne, quand c'est nécessaire ; deux niveaux seulement.
3. Les mémoires déjà enregistrées sont effacées et refaites ; le banc garde le code de M5 pour comparer.
4. Une taille proportionnelle, avec plancher et plafond, réglables ; chaque passe écrit en fonction de sa part.
5. Chaque phrase est sourcée par une marque vers un passage exact, plutôt que recopiée.
6. La tranche est l'unité de lecture, le sujet l'unité de sens : la taille d'une tranche gagne toujours, un changement de sujet choisit où couper ; un sujet en plusieurs morceaux se réunit dans la synthèse.
7. Reste ouvert garde aussi les hypothèses et les incertitudes ; les arguments pour et contre vont dans les extensions.
8. Le banc mesure le rappel, la fidélité, la densité, la stabilité récursive et l'équilibre ; la voie indépendante de contrôle y est essayée avant l'extension.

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
