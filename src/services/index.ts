import { browserFiles } from './browser/browserFiles'
import { canvasImporter } from './browser/canvasImporter'
import { modelStores, pictureStores } from './browser/indexedDb'
import { localPreferences } from './browser/localPreferences'
import { modelImporter } from './browser/modelImporter'
import { webAudioSound } from './browser/webAudioSound'
import type { Services } from './contracts'

/** The one place that picks implementations. Swap in API-backed stores here. */
export const createServices = (): Services => ({
  sources: [
    { source: 'model', importer: modelImporter, ...modelStores },
    { source: 'picture', importer: canvasImporter, ...pictureStores },
  ],
  preferences: localPreferences,
  sound: webAudioSound,
  files: browserFiles,
})
