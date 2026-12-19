# Priorités produit et pistes d’expansion

Ces priorités sont proposées pour les prochains essais. Le résultat recherché est qu’une personne puisse réutiliser dans un autre contexte une connaissance qu’elle a produite, en gardant sa justification et sa source.

## Prochain essai prioritaire

Le premier essai multisource propose un dossier Markdown et une action « Préparer la mise à jour de cette page ». La deuxième révision permet de vérifier si les arbitrages conservés servent à nouveau avant d’étendre la capture aux tickets, PDF ou annotations Readwise. [Revue de projet et domaines à explorer](connaissance-multisource.md)

Pour préparer ce folio, évaluer une présélection textuelle suivie de propositions de brins par une IA locale facultative. Le protocole compare le gain humain, la fidélité aux sources et les temps de réponse sur plusieurs profils matériels. [Annotation locale et choix du modèle](annotation-locale.md)

Comparer la préparation d’une page par export brut et consigne à Codex avec une sélection de brins, les arbitrages exprimés par les fils et un folio de rédaction. Ajouter comme première source externe la page Markdown à réviser. Mesurer le temps de préparation et la capacité à repérer les passages périmés avant d’investir dans de nouveaux canaux. [Protocole et points de départ disponibles](preparation-documentaire.md)

## Parcours sur ordinateur et pistes d’évolution

| Ordre proposé | Fonction | Ce qui permet de juger de sa valeur |
|---|---|---|
| 1 | **Retenir et réinsérer.** Dans une archive Claude, sélectionner une ligne de tableau, la retenir comme brin avec la note « pour le pilote uniquement », puis l’insérer depuis le projet dans une question à Gemini. L’aperçu réunit la copie exacte, la note et la source. La première version passe par le lecteur des archives et le relais, sans surcouche dans les sites. [Plan](../brins.md) | La personne retrouve l’information au moment d’écrire, vérifie ce qu’elle va transmettre et refait ce parcours sur un autre sujet. |
| 2 | **Proposer des brins automatiquement dans le même projet.** Commencer par des étiquettes déjà utilisées dans le projet, comme `exigence` ou `question ouverte`. Afficher le passage à l’origine de chaque proposition. Une correction dans la conversation est conservée lors de l’analyse suivante. | Relever les éléments utiles retrouvés sans intervention, les corrections nécessaires et les doublons. Vérifier qu’une option proposée par l’IA conserve son statut de proposition jusqu’au choix de l’utilisateur. |
| 3 | **Composer un folio à partir de plusieurs conversations.** Produire une fiche de reprise ou un tableau des brins étiquetés `exigence`. Chaque ligne peut revenir à sa source et être exportée dans un format réutilisable. | La fiche sert à reprendre un projet réel ou le tableau est ouvert dans un autre outil. Observer les passages repris et les informations que la personne doit encore recopier à la main. |

La fiabilité traverse ces trois étapes. Un brin doit rester lisible quand le message d’origine change. Pour une image, indiquer si le fichier est disponible hors ligne et permettre de réparer une association manquante. [Usages et essais détaillés](usages.md) · [Modèle de connaissance](connaissance.md)

## Premier fournisseur supplémentaire proposé — Perplexity

Perplexity permet d’explorer un usage de recherche documentaire. Une réponse peut associer une affirmation à des citations. Un brin issu de cette réponse doit pouvoir conserver deux références distinctes : le passage de la conversation et la publication citée pour cette affirmation. [Fonctionnement des réponses citées de Perplexity](https://www.perplexity.ai/help-center/en/articles/10352903-what-is-pro-search)

L’essai consiste à retenir une affirmation dans Perplexity, à la réutiliser dans un brouillon Claude, puis à ouvrir la publication exacte depuis le brin réutilisé. Si le passage cite plusieurs publications, préserver cette correspondance. Pour les fournisseurs suivants, mettre en balance l’usage supplémentaire demandé et l’entretien d’une nouvelle intégration à chaque évolution de son interface.

## Mobile — Capturer en déplacement et retrouver sur ordinateur

Le premier compagnon mobile proposé offre deux gestes. Depuis une application, choisir « Partager vers Brinfolio », sélectionner le projet et vérifier l’élément reçu. Dans l’autre sens, retrouver un brin retenu sur ordinateur et le copier dans une application mobile.

Le pilote doit vérifier sur chaque application et système ce que le partage transmet réellement : extrait, lien ou image. Si l’application fournit uniquement une URL, la confirmation indique « Lien enregistré ». Tester également le transfert vers la bibliothèque de l’autre appareil, avec un emplacement ou un mode de transfert choisi par la personne. Mesurer combien de captures mobiles sont ensuite réutilisées sur ordinateur.

Une surcouche pour les conversations ouvertes dans Safari sur iPhone ou iPad, ou dans Firefox sur Android, constitue une piste distincte. Elle demande un essai dans le navigateur concerné. Pour les applications natives des fournisseurs, le parcours envisagé passe par le menu de partage du système. [Extensions Safari](https://developer.apple.com/safari/extensions/) · [Extensions Firefox sur Android](https://support.mozilla.org/en-US/kb/find-and-install-add-ons-firefox-android)

## Quand élargir

Le parcours Claude → Gemini permet de tester la réutilisation entre assistants via le relais. Pour la cible documentaire, commencer par une deuxième mise à jour de la même page, y compris avec un seul assistant. Tester ensuite Perplexity si les utilisateurs ont besoin de transporter leurs citations jusqu’au document final. Avancer le compagnon mobile si les entretiens font ressortir des pertes répétées entre téléphone et ordinateur.
