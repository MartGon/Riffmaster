import { ANALYSIS_RATE } from './align'

/** A file the browser could not decode as audio. */
export class AudioDecodeError extends Error {}

/**
 * Decodes an audio file and mixes it down to one channel at the rate the
 * analysis needs. Returns the sound and the file's length in ms.
 */
export async function decodeForAnalysis(data: ArrayBuffer): Promise<{ samples: Float32Array; durationMs: number }> {
  const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext
  if (!Offline) throw new AudioDecodeError('This browser cannot analyse audio.')
  // Decoding needs a context of its own; its rate does not matter.
  const decoder = new Offline(1, 1, 44100)
  let decoded: AudioBuffer
  try {
    decoded = await decoder.decodeAudioData(data.slice(0))
  } catch {
    throw new AudioDecodeError('This file could not be read as audio.')
  }
  const length = Math.max(1, Math.ceil(decoded.duration * ANALYSIS_RATE))
  const mixer = new Offline(1, length, ANALYSIS_RATE)
  const source = mixer.createBufferSource()
  source.buffer = decoded
  // Every channel is mixed into the one output, and resampled on the way.
  source.connect(mixer.destination)
  source.start()
  const rendered = await mixer.startRendering()
  return { samples: rendered.getChannelData(0), durationMs: decoded.duration * 1000 }
}
