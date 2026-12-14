// Reject files whose actual bytes do not match the declared MIME type.
// Only the first 16 bytes are needed for every supported format.
const ascii = (b: Buffer, start: number, end: number) => b.toString('ascii', start, end);

const SIGNATURES: Array<{ mime: string; matches: (b: Buffer) => boolean }> = [
  { mime: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    matches: (b) => b[0] === 0x89 && ascii(b, 1, 4) === 'PNG',
  },
  { mime: 'image/gif', matches: (b) => ascii(b, 0, 3) === 'GIF' },
  {
    mime: 'image/webp',
    matches: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP',
  },
  {
    mime: 'audio/mpeg',
    matches: (b) => ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  },
  {
    mime: 'audio/mp3',
    matches: (b) => ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  },
  {
    mime: 'audio/wav',
    matches: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE',
  },
  {
    mime: 'audio/x-wav',
    matches: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE',
  },
  { mime: 'audio/ogg', matches: (b) => ascii(b, 0, 4) === 'OggS' },
  { mime: 'video/mp4', matches: (b) => ascii(b, 4, 8) === 'ftyp' },
  {
    mime: 'video/webm',
    matches: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  },
  { mime: 'application/pdf', matches: (b) => ascii(b, 0, 5) === '%PDF-' },
];

export function hasMatchingSignature(header: Buffer, declaredMime: string): boolean {
  const mime = declaredMime.split(';')[0].trim().toLowerCase();
  const check = SIGNATURES.find((s) => s.mime === mime);
  return check ? check.matches(header) : false;
}
