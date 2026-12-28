import { ShownError } from '../../core/errors'

/** Fetches the 3D code, which is large, the first time it is needed. After that it works offline. */
export const loadEngine = () =>
  import('./engine').catch((error: unknown) => {
    console.error(error)
    throw new ShownError('The 3D part of the app couldn’t be downloaded. Check your connection, then try again.')
  })
