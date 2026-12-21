// Vigenère cipher: letters only, case kept, the key advances on letters only.
function vigenere(text, key, mode = 'encrypt') {
  const shifts = [...String(key).toUpperCase()]
    .filter(ch => ch >= 'A' && ch <= 'Z')
    .map(ch => ch.charCodeAt(0) - 65)
  if (shifts.length === 0) return null
  const sign = mode === 'decrypt' ? -1 : 1
  let out = ''
  let k = 0
  for (const ch of String(text)) {
    const code = ch.charCodeAt(0)
    const base = code >= 65 && code <= 90 ? 65 : code >= 97 && code <= 122 ? 97 : -1
    if (base < 0) {
      out += ch
      continue
    }
    const shifted = (((code - base + sign * shifts[k % shifts.length]) % 26) + 26) % 26
    out += String.fromCharCode(base + shifted)
    k += 1
  }
  return out
}
