const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const LOOKUP = (() => {
  const table = new Uint8Array(256);
  for (let i = 0; i < ALPHABET.length; i += 1) {
    table[ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

/**
 * Decodes base64 into bytes without pulling in a polyfill.
 *
 * Hermes ships `atob`, but it produces a binary *string* which then has to be
 * copied char by char anyway — decoding directly is both faster and avoids the
 * encoding foot-guns of the intermediate string.
 */
export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[\r\n]/g, '').replace(/^data:[^,]+,/, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const byteLength = (clean.length / 4) * 3 - padding;
  const bytes = new Uint8Array(Math.max(0, byteLength));

  let byteIndex = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = LOOKUP[clean.charCodeAt(i)] ?? 0;
    const b = LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c = LOOKUP[clean.charCodeAt(i + 2)] ?? 0;
    const d = LOOKUP[clean.charCodeAt(i + 3)] ?? 0;

    if (byteIndex < bytes.length) bytes[byteIndex++] = (a << 2) | (b >> 4);
    if (byteIndex < bytes.length) bytes[byteIndex++] = ((b & 15) << 4) | (c >> 2);
    if (byteIndex < bytes.length) bytes[byteIndex++] = ((c & 3) << 6) | d;
  }

  return bytes;
}
