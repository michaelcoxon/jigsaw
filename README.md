# Jigsaw

Turn your own images into jigsaw puzzles. Runs entirely in the browser: images, puzzles and progress stay on the device. It can be installed as an app and works offline.

```
npm install
npm run dev        # start the app
npm test           # unit and browser tests (first run: npx playwright install chromium)
npm run build      # typecheck and build to dist/
```

## Deploying

Every push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/pages.yml`). To turn this on, set
**Settings > Pages > Source** to **GitHub Actions** in the repository, once.

## Changing the icon

Replace `icon.svg`. Every other icon is generated from it when the app is built. Colours and sizes are in `icon.ts`.

## Where things plug in

The UI depends on two contract files, never on concrete implementations.

**Puzzles: `src/core/contracts.ts`**

| To add | Implement | Register in |
| --- | --- | --- |
| A new connector shape | `EdgeShape` (declares its own sliders and presets) | the style's `shapes` |
| A new kind of jigsaw | `PuzzleStyle`, which opens its source and cuts it. The cut's `createGame` owns its own rendering and input | `src/styles/registry.ts` |
| A new kind of source, besides pictures and models | `SourceServices` (importing and storage) | `src/services/index.ts` |

Flat puzzles (`src/styles/classic2d`) and 3D ones (`src/styles/shell3d`) share these interfaces. The kind of file a player chooses
decides the style. `Assembly` (which pieces are joined) is generic over a pose, so both use it.

Saved puzzles store a `PuzzleDefinition` (seed, settings and picture size), not outlines, so an existing definition must
always cut the same pieces. Extend a shape by adding settings with a `whenMissing` value that matches how it behaved before.

**Sharing puzzles**

"Export" saves a `.jigsaw` file, or `.jigsaw3d` for a 3D puzzle, which is a `.glb` with the same details in an extra block. A `.jigsaw` file is a JPEG with the puzzle's name, settings, seed and background embedded. Neither has tries or times. "Import
puzzle" (in the menu beside "New puzzle"), or dropping the file on the new game screen, recreates exactly the same pieces. See `src/app/puzzleFile.ts`.

**Storage and devices: `src/services/contracts.ts`**

`PuzzleRepository`, `SourceStore`, `ProgressStore`, `PreferencesStore`, `SourceImporter`, `FileSender` and `SoundPlayer`. All storage is
async and uses JSON records with UUIDs. Every stored format has a version and migrations from the older ones. To add a back end, implement these and swap them in `src/services/index.ts`.
