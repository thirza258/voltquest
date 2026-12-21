// English letter frequencies in percent, A to Z (Lewand, Cryptological Mathematics, 2000).
const ENGLISH = [8.167, 1.492, 2.782, 4.253, 12.702, 2.228, 2.015, 6.094, 6.966, 0.153, 0.772, 4.025, 2.406,
  6.749, 7.507, 1.929, 0.095, 5.987, 6.327, 9.056, 2.758, 0.978, 2.360, 0.150, 1.974, 0.074]

// Caesar key recovery: score every shift with chi-squared against English and keep the lowest.
function crackCaesar(ciphertext) {
  const counts = new Array(26).fill(0)
  let total = 0
  for (const ch of String(ciphertext).toUpperCase()) {
    const i = ch.charCodeAt(0) - 65
    if (i >= 0 && i < 26) { counts[i] += 1; total += 1 }
  }
  if (total === 0) return null
  let best = 0
  let bestScore = Infinity
  for (let k = 0; k < 26; k++) {
    let chi = 0
    for (let i = 0; i < 26; i++) {
      const observed = counts[(i + k) % 26]
      const expected = (ENGLISH[i] / 100) * total
      chi += (observed - expected) ** 2 / expected
    }
    if (chi < bestScore) { bestScore = chi; best = k }
  }
  return best
}
