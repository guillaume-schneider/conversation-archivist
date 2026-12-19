# Animation d'écriture (2026-12-19)

Comment Brinfolio montre une réponse en train de s'écrire, quand on écrit à un assistant
depuis la page Archives (« Répondre »). Cette page décrit l'intention, le déroulé, les
valeurs retenues et les règles à garder si on y touche.

Code : `src/views/library/live-writer.ts` (rythme, encre, suivi),
`src/views/library/relay.css` (fil, nœud, encre, reflet), `src/views/library/library.ts`
(`liveTurn`, `markKept`). Tests : `tests/unit/live-writer.test.mjs`, `tests/unit/relay.test.mjs`.

## Intention

Les sites font apparaître le texte mot à mot. Brinfolio montre autre chose : la réponse
**se tisse dans l'archive**. L'image vient du vocabulaire du produit : un passage est un
brin, une connaissance un fil. Trois signes, pas plus :

- **le fil** : un trait dans la marge gauche, qui s'allonge avec la réponse ;
- **l'encre** : les mots qui viennent d'arriver, couleur accent, qui sèchent dans la couleur
  du texte ;
- **le nœud** puis le **reflet** : la réponse est terminée, puis rangée dans l'archive.

Tout se passe dans la marge ou par la couleur. Rien ne bouge sous les yeux pendant la
lecture : le texte ne glisse pas, ne saute pas, ne change pas de place.

## Déroulé

| Moment | Ce qu'on voit | Classe |
|---|---|---|
| Attente (« réfléchit… ») | La pointe de l'aiguille seule, qui respire, là où la réponse va commencer | `.live-weaving`, section vide |
| Écriture | Le fil s'allonge dans la marge, plus intense vers le bas ; sa pointe garde un halo qui respire. Les mots nouveaux arrivent dans l'encre | `.live-weaving`, `.live-ink` |
| Fin de l'écriture | La pointe enfle, se resserre en nœud ; le fil s'estompe | `.live-knotted` |
| Archivage | Un reflet passe une fois sur le message ; le badge « Archivée » s'affiche un instant dans l'en-tête | `.bf-just-kept`, `.kept-badge` |

## Valeurs

**Le fil** : 2 px de large, à 18 px à gauche du texte. Dégradé du transparent (en haut) à
l'accent plein (en bas), à 55 % dès 40 px. Il apparaît en 0,5 s.

**L'aiguille** : un point de 8 px couleur accent, au bas du fil. Halo de 4 px (accent à 22 %)
et lueur de 14 px (accent à 70 %). Elle respire sur 1,4 s : le halo passe à 7 px.

**L'encre** : 900 ms (`INK_MS`), courbe `cubic-bezier(.2, .7, .3, 1)`.
- Au départ : accent, flou de 2 px, opacité 0,25.
- À 35 % : accent net et opaque.
- Puis : la couleur du texte.

Le texte est redessiné à chaque image. Un mot garde donc son âge (délai d'animation négatif)
et continue de sécher où il en était, même quand d'autres arrivent derrière lui.

**Le nœud** : 0,9 s, courbe à rebond `cubic-bezier(.3, 1.6, .5, 1)`. La pointe passe à
×1,6 puis se resserre à ×0,75, sans halo. Le fil descend à 35 % d'opacité en 1,6 s, après
0,5 s.

**Le reflet** : un dégradé accent à 14 %, qui traverse le message une fois en 1,3 s. Le badge
« Archivée » dure 2,6 s : il apparaît, reste, puis s'efface. Les deux sont retirés après
2,8 s.

## Rythme et suivi

Le site livre le texte par paquets : la page Archives le relit toutes les 700 ms pendant
l'attente, toutes les 350 ms pendant l'écriture. Entre deux lectures, le texte est **dévoilé à
vitesse régulière** :
- au moins 90 caractères par seconde ;
- assez vite pour rattraper le retard en 1,1 s environ.

Une réponse rapide défile donc plus vite, sans à-coups.

**Suivi** : la page garde la fin du texte 20 px au-dessus de la zone de saisie. Elle avance de
22 % de l'écart à chaque image, ce qui donne un mouvement amorti.
- Le suivi s'arrête dès que la personne remonte : molette vers le haut, glissé du doigt,
  flèche haut, Page précédente ou Début.
- Il reprend quand elle revient à la fin du texte, à 8 px près.

**Battements** : une fenêtre ouverte derrière les autres n'a ses minuteries réveillées
qu'une fois par seconde. La page Archives lui envoie donc un battement toutes les 40 ms tant
qu'une réponse ou une mise à jour est en cours. Les messages de l'extension ne sont pas
retardés : à chaque battement, la page masquée exécute ses images d'animation et ses
minuteries échues (`src/capture/page-visible.ts`). Le nombre de battements reçus figure dans
« Diagnostiquer le site ».

## Mouvement réduit

Quand le système demande de réduire les animations (`prefers-reduced-motion`) :
- le texte s'affiche d'un coup, et le suivi se fait sans amorti ;
- le fil, l'aiguille et le nœud restent, mais immobiles ;
- l'encre et le reflet ne s'animent pas ;
- le badge « Archivée » apparaît puis disparaît, sans glisser.

## Règles à garder

- **Un seul signe qui bouge à la fois** : l'aiguille pendant l'écriture, puis le nœud, puis le
  reflet. Pas de mots qui glissent ni de curseur qui clignote.
- **Rien sous le texte** : l'animation se fait dans la marge ou par la couleur.
- **La couleur accent seulement**, mélangée en `color-mix` : l'animation suit le thème clair
  ou sombre sans règle de plus.
- **L'encre sèche toujours** : un mot ne reste pas en couleur accent une fois la réponse finie.
- **Le site garde le dernier mot** : une fois l'écriture finie, la réponse prend le HTML du
  site, puis celui de l'archive.
- **Les messages archivés ne s'animent pas** : seul le message en cours porte le fil ; le
  reflet ne joue qu'une fois, au moment de l'archivage.

## Régler

| Réglage | Où |
|---|---|
| Durée de l'encre | `INK_MS` (`live-writer.ts`) et `.live-ink` (`relay.css`), à garder égaux |
| Vitesse de dévoilement | options `minRate` et `catchUp` de `liveWriter` |
| Amorti du suivi | coefficient 0,22 dans `follow()` (`live-writer.ts`) |
| Marge du suivi | `limit` passé par `liveTurn` (`library.ts`) |
| Fréquence des battements | `BEAT` (`refresh.ts`) |
| Fréquence de lecture du site | `POLL` et `POLL_WRITING` (`relay.ts`) |
| Fil, aiguille, nœud, reflet, badge | `relay.css` |
