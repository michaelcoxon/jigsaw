import type { FileSender } from '../contracts'

function download(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  // Some browsers start reading only after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const browserFiles: FileSender = {
  async send(file) {
    const data = { files: [file] }
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.(data)) {
      try {
        return await navigator.share(data)
      } catch (error) {
        // The player closed the share menu. Anything else means sharing didn't work here.
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    download(file)
  },
}
