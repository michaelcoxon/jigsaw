import { canvasImporter } from './browser/canvasImporter'
import { indexedDbImages, indexedDbProgress, indexedDbPuzzles } from './browser/indexedDb'
import { browserFiles } from './browser/browserFiles'
import { localPreferences } from './browser/localPreferences'
import { webAudioSound } from './browser/webAudioSound'
import type { Services } from './contracts'

/** The one place that picks implementations. Swap in API-backed stores here. */
export const createServices = (): Services => ({
  puzzles: indexedDbPuzzles,
  images: indexedDbImages,
  progress: indexedDbProgress,
  preferences: localPreferences,
  importer: canvasImporter,
  sound: webAudioSound,
  files: browserFiles,
})
