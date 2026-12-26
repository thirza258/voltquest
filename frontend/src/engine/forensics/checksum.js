/** CRC-32 (IEEE), CRC-32C and Adler-32, used by GPT, gzip, ZIP, EVTX, E01, VHDX and ESP32 structures. */
function makeTable(polynomial) {
  return Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ polynomial : c >>> 1
    return c >>> 0
  })
}
const IEEE = makeTable(0xedb88320), CASTAGNOLI = makeTable(0x82f63b78)
function crc(table, bytes, seed) {
  let c = (seed ^ 0xffffffff) >>> 0
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
export const crc32 = (bytes, seed = 0) => crc(IEEE, bytes, seed)
export const crc32c = (bytes, seed = 0) => crc(CASTAGNOLI, bytes, seed)
export function adler32(bytes) {
  let a = 1, b = 0
  for (let i = 0; i < bytes.length;) {
    const end = Math.min(bytes.length, i + 3800)
    for (; i < end; i++) { a += bytes[i]; b += a }
    a %= 65521; b %= 65521
  }
  return ((b << 16) | a) >>> 0
}
