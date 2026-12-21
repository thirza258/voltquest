// Vigenère cipher: each key letter is a Caesar shift (A = 0 … Z = 25), and the key repeats.
function vigenere(text, key, mode = 'encrypt') {
  const shifts = []
  for (const ch of String(key).toUpperCase()) {
    if (ch >= 'A' && ch <= 'Z') shifts.push(ch.charCodeAt(0) - 65)
  }
  if (shifts.length === 0) return null
  const sign = mode === 'decrypt' ? -1 : 1

  let out = ''
  let k = 0 // index of the next key letter to use
  for (const ch of String(text)) {
    const code = ch.charCodeAt(0)
    // TODO 1: find the base, 65 for A-Z and 97 for a-z; copy any other character unchanged.
    // TODO 2: shift the letter by sign * shifts[k % shifts.length], wrapping with ((n % 26) + 26) % 26.
    // TODO 3: advance k only after a letter.
    out += ch
  }
  return out
}
