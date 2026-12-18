# Identité : nom et logo

## Le nom

**Brinfolio** associe *brin*, l’une des fibres d’un fil, ou un brin d’herbe, et *folio*, une feuille de livre. On y entend aussi *portfolio*. Le nom résume la vision : retenir des brins de ses conversations et les rassembler en un recueil à soi. [Vision](connaissance.md)

Le nom suit une règle : un néologisme d’origine française, prononçable à l’international et utilisable seul comme nom d’application. Pensefil et Glanier ont été écartés. Un anglophone lit Pensefil comme « pence » ou « pencil ». La graphie de Glanier ressemble à une faute de frappe et le nom est proche de Glean, un outil de recherche existant.

**Disponibilité au 18 décembre 2026.** Les registres ne connaissent pas les domaines brinfolio.com, .app, .fr et .io : ils étaient donc libres. Une recherche sur le web et le Chrome Web Store n’a trouvé aucun produit de ce nom. Brandfolio, Bragfolio et Brikfolio existent dans d’autres domaines. Il reste à vérifier les marques dans les bases INPI, EUIPO et USPTO, en classe 9 (logiciels), et à réserver les domaines.

Les dossiers de copie gardent l’ancien nom, « Conversation Archivist », pour que les archives déjà copiées restent au même endroit. Les identifiants techniques le gardent aussi. [README](../../README.md)

## Le logo

![Logo sur fond clair](identite/logo-clair.png)

Trois feuilles de couleurs différentes représentent des brins venus de sources différentes. Un fil crème les traverse : c’est la continuité et le lien vers la source. Le symbole évoque les deux sens de « brin », la feuille et le fil. Il a été produit par un générateur d’images, à partir d’une description de la vision sans image suggérée.

| Fichier | Usage |
|---|---|
| [icone-source.png](identite/icone-source.png) | Image générée d’origine, 1024 px, avec un fond noir bruité autour du carré. |
| [icone-512.png](identite/icone-512.png) | Carré découpé, coins arrondis et fond transparent. Les icônes de l’extension en dérivent. |
| [logo-clair.png](identite/logo-clair.png) · [logo-sombre.png](identite/logo-sombre.png) | Logo avec le nom, sur fond clair et sur fond sombre. |

Les icônes de l’extension (`public/icons/brinfolio-16|32|48|128.png`) sont découpées dans l’image d’origine. Le carré vert occupe les pixels 99 à 923, avec un rayon d’angle d’environ 22 % du côté.

### Points forts

- Le symbole raconte la vision sans l’illustrer littéralement. Il évite les clichés de l’IA.
- Le ton est chaleureux, artisanal, discrètement français.
- La palette reprend le vert foncé et le crème de l’extension, et l’orange existe déjà dans l’interface.
- Le nom, dans une police à empattements, reste lisible sur fond clair et sur fond sombre.

### Défauts connus

1. **Il ressemble à une flamme en petit.** À 16 et 32 px, le fil disparaît et les feuilles orange et jaune serrées ressemblent à une flamme (on pense à Firebase). Il manque une variante pour les petites tailles : feuilles plus séparées, ou une seule feuille avec un fil épais.
2. **La boucle du bas déséquilibre l’ensemble.** Elle alourdit le coin en bas à gauche, et le fil fait deux boucles semblables. Une boucle unique et franche serait plus lisible. Le fil pourrait aussi dessiner une lettre cursive, *b* ou *f*, pour donner un monogramme.
3. **Le fichier n’est pas propre.** L’image générée a du bruit dans les coins et un fond qui n’est pas transparent, et ses courbes sont un peu molles. Il n’existe pas de version vectorielle.
4. **La protection est fragile.** Le droit d’auteur protège mal une image produite par une IA. Un redessin fait à la main, même proche, appartient plus solidement au projet. Le motif de feuilles avec un fil qui tourne est assez courant (thé, bien-être, bio) : faire une recherche d’images avant tout dépôt de marque.

### Prochaines étapes

- Redessiner le logo en SVG, avec des courbes propres et une seule boucle, puis régénérer les icônes à partir de ce fichier.
- Dessiner une variante pour 16 px et la vérifier dans la barre d’outils, sur fond clair et sur fond sombre.
- Choisir la police définitive du nom.
- Vérifier les marques et rechercher des logos semblables avant tout dépôt.
