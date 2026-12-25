# Architecture des plugins et isolation du relais web

Brinfolio sépare son **cœur autonome** (`src/`) des **plugins** (`plugins/` ou dossiers externes déclarés via `BRINFOLIO_PLUGIN_DIRS`).

Le cœur ne dépend d’aucun plugin : toute extension se branche via les contrats typés de `src/plugins/` et est assemblée au moment du build par `scripts/brinfolio-plugins.mjs`.

---

## 1. Frontière architecturale

```text
  src/  (cœur autonome — aucun import vers plugins/)
   ├── src/plugins/contracts.ts     Contrats typés (Source, Engine, Output, Pack, UI, LibraryPlugin, ContentPlugin)
   ├── src/plugins/registry.ts      Registre en mémoire (PluginRegistry), pur TypeScript, testable isolément
   ├── src/plugins/library-host.ts  Charge virtual:brinfolio-plugins/library dans le registre
   └── src/plugins/content-host.ts  Route les messages content-script vers virtual:brinfolio-plugins/content

  plugins/  (extensions isolées, importent le cœur via @brinfolio/core/*)
   └── plugins/web-relay/           Relais web (extension navigateur) isolé en plugin
        ├── plugin.json             Manifeste déclaratif (id, name, provides, entries, manifest)
        ├── library/
        │    ├── index.ts                Enregistre le EnginePlugin + SourcePlugin « web-relay »
        │    ├── web-refresh-session.ts  Mise à jour / vérification / inspection via fenêtre d’arrière-plan
        │    └── relay-session.ts        Envoi de messages et diagnostic via fenêtre relais
        └── content/
             ├── index.ts           Gère les messages ARCHIVIST_RELAY_*
             ├── relay.ts           Interaction DOM des sites (ex-src/capture/relay.ts)
             ├── web-relay-controls.ts
             └── diagnose.ts        Diagnostic DOM (ex-src/capture/diagnose.ts)
```

---

## 2. Les cinq contrats de plugin

Définis dans `src/plugins/contracts.ts` et alignés sur `IN → Brin · Fil · Folio → OUT` :

1. **`SourcePlugin`** (`source`) : normalise une source externe vers une archive ancrable.
2. **`EnginePlugin`** (`engine`) : expose des moteurs implicites, des URLs de nouvelle conversation et des sessions de réponse/diagnostic/vérification.
3. **`OutputPlugin`** (`output`) : publie un folio ou un ensemble de fils vers une destination externe.
4. **`PackPlugin`** (`pack`) : profils d’Analyste et modèles de folios déclaratifs (zéro code exécutable).
5. **`UIPlugin`** (`ui`) : thèmes CSS et actions déclaratives encadrées.

Un plugin peut contribuer à deux contextes d’exécution :
- `entries.library` (`LibraryPlugin`) : appelé au démarrage de la page des archives (`library.ts`) pour s’enregistrer dans `pluginRegistry`.
- `entries.content` (`ContentPlugin`) : appelé par `content-script.ts` pour traiter ses propres messages runtime sans polluer le cœur.

---

## 3. Sélection des plugins au build

`scripts/brinfolio-plugins.mjs` découvre les plugins dans `plugins/` puis dans chaque dossier listé par `BRINFOLIO_PLUGIN_DIRS` (séparés comme `PATH`, ce qui permet d’héberger un plugin privé hors du dépôt).

| Commande / Variable | Effet |
|---|---|
| `npm run build` | Build complet avec tous les plugins découverts (inclut `web-relay` en local) |
| `npm run build:public` (`vite build --mode public`) | Build public **sans aucun plugin** : tout le code de `plugins/web-relay/` est exclu du bundle (`content-script.js` et `library.js`), aucun moteur relais ni bouton de vérification n’apparaît dans l’interface |
| `BRINFOLIO_PLUGINS=none` | Force un build sans plugins |
| `BRINFOLIO_PLUGINS=web-relay` | Sélectionne explicitement une liste d’identifiants séparés par des virgules |
| `BRINFOLIO_PLUGIN_DIRS=/chemin/prive` | Ajoute des répertoires externes de plugins |

---

## 4. Comportement sans le plugin `web-relay`

Lorsque `web-relay` n’est pas chargé :
- `pluginRegistry.relayPlugin()` vaut `undefined` ;
- `implicitEngines()` renvoie `[]` ;
- `hasRelayPlugin()` vaut `false` et `relayProviders.size === 0` ;
- dans **Paramètres → Moteurs**, le groupe « Sur vos comptes », la tuile « Un site » et le bouton « Vérifier toutes les connexions » sont masqués ;
- dans le content script, aucun gestionnaire `ARCHIVIST_RELAY_*` n’est embarqué.

---

## 5. Gestion dans l’interface (**Paramètres → Plugins**)

Le panneau **Paramètres → Plugins** (`src/views/library/plugin-settings.ts`, persistance dans `src/data/plugins.ts`) permet de :
- lister tous les plugins chargés (intégrés ou importés) avec leurs contrats (`Entrée`, `Moteur`, `Sortie`, `Pack`, `Interface`) ;
- **activer ou désactiver** un plugin à chaud (ex. couper `web-relay` sans rebuilder : les moteurs relais disparaissent immédiatement de l’interface) ;
- **importer des Packs déclaratifs (`.json`) et des Thèmes CSS (`.css`)** sans code exécutable ni accès aux clés d’API (validation stricte refusant `@import` et URLs distantes).

