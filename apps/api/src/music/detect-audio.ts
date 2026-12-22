/** Identifies supported audio from its leading bytes; the first 12 bytes are enough. */
export function detectAudio(buffer: Buffer): { extension: string; mime: string } | null {
  if (buffer.length >= 3 && buffer.subarray(0, 3).toString() === 'ID3') return { extension: 'mp3', mime: 'audio/mpeg' };
  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return { extension: 'mp3', mime: 'audio/mpeg' };
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WAVE') return { extension: 'wav', mime: 'audio/wav' };
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString() === 'fLaC') return { extension: 'flac', mime: 'audio/flac' };
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString() === 'ftyp' && ['M4A ', 'M4B ', 'M4P '].includes(buffer.subarray(8, 12).toString())) return { extension: 'm4a', mime: 'audio/mp4' };
  return null;
}
