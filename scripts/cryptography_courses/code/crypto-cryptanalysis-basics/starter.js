// English letter frequencies in percent, A to Z (Lewand, Cryptological Mathematics, 2000).
const ENGLISH = [8.167, 1.492, 2.782, 4.253, 12.702, 2.228, 2.015, 6.094, 6.966, 0.153, 0.772, 4.025, 2.406,
  6.749, 7.507, 1.929, 0.095, 5.987, 6.327, 9.056, 2.758, 0.978, 2.360, 0.150, 1.974, 0.074]

function crackCaesar(ciphertext) {
  const counts = new Array(26).fill(0)
  let total = 0
  for (const ch of String(ciphertext).toUpperCase()) {
    const i = ch.charCodeAt(0) - 65
    if (i >= 0 && i < 26) { counts[i] += 1; total += 1 }
  }
  if (total === 0) return null

  // Placeholder: assume the commonest ciphertext letter stands for E (index 4).
  // This simple rule fails on short texts. Replace it with chi-squared:
  // TODO 1: for each shift k from 0 to 25, the decrypted text has count counts[(i + k) % 26] for letter i.
  // TODO 2: chi = sum over i of (observed - expected)^2 / expected, with expected = ENGLISH[i] / 100 * total.
  // TODO 3: return the shift with the smallest chi.
  const top = counts.indexOf(Math.max(...counts))
  return (top - 4 + 26) % 26
}
