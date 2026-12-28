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
| A different way to divide the picture | `CutLayout` | the style's `layout` |
| A new kind of jigsaw, such as 3D | `PuzzleStyle`, whose `createGame` owns its own rendering and input | `src/styles/registry.ts` |

`Assembly` (which pieces are joined) is generic over a pose, so it can be reused by a 3D style. The setup form currently
uses the first style and shape; it needs a picker once there is more than one.

Saved puzzles store a `PuzzleDefinition` (seed, settings and picture size), not outlines, so an existing definition must
always cut the same pieces. Extend a shape by adding settings with a `whenMissing` value that matches how it behaved before.

**Sharing puzzles**

"Export" saves a `.jigsaw` file: a JPEG with the puzzle's name, settings, seed and background embedded, and no tries or times. "Import
puzzle" (in the menu beside "New puzzle"), or dropping the file on the new game screen, recreates exactly the same pieces. See `src/app/puzzleFile.ts`.

**Storage and devices: `src/services/contracts.ts`**

`PuzzleRepository`, `ImageStore`, `ProgressStore`, `PreferencesStore`, `ImageImporter`, `FileSender` and `SoundPlayer`. All storage is
async and uses JSON records with UUIDs. Every stored format has a version and migrations from the older ones. To add a back end, implement these and swap them in `src/services/index.ts`.
