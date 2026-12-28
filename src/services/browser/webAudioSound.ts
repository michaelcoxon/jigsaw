import type { SoundPlayer } from '../contracts'

let context: AudioContext | null = null

function tone(frequency: number, delay: number, length: number, volume: number, type: OscillatorType) {
  context ??= new AudioContext()
  void context.resume()
  const start = context.currentTime + delay
  const osc = context.createOscillator()
  const gain = context.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(frequency, start)
  osc.frequency.exponentialRampToValueAtTime(frequency * 0.6, start + length)
  gain.gain.setValueAtTime(volume, start)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(gain).connect(context.destination)
  osc.start(start)
  osc.stop(start + length)
}

/** Synthesised, so there are no audio files to load. */
export const webAudioSound: SoundPlayer = {
  join() {
    tone(1500, 0, 0.03, 0.16, 'square')
    tone(420, 0.012, 0.07, 0.3, 'triangle')
  },
  complete() {
    ;[523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12 + i * 0.11, 0.45, 0.2, 'triangle'))
  },
}
