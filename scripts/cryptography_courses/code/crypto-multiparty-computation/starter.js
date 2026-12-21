// Guided mode: finish the private-average protocol from additive shares.
// sharesByParty[i][j] is party i's share of input j (decimal strings); modulus is a decimal string.
function reconstructAverage(sharesByParty, modulus) {
  const m = BigInt(modulus)
  // TODO 1: return null for invalid input: modulus not a decimal string >= 2, fewer than two parties,
  // rows of different lengths or no inputs, or a share that is not a decimal string below the modulus.
  const count = sharesByParty[0].length
  const localSums = sharesByParty.map(row => {
    let sum = 0n
    for (const share of row) sum = (sum + BigInt(share)) % m
    return sum
  })
  // TODO 2: the total is the sum of the local sums reduced modulo m.
  const total = localSums.reduce((acc, value) => acc + value, 0n)
  // TODO 3: format total / count with exactly two decimals, rounding half up, using BigInt only.
  const average = String(total / BigInt(count))
  return { localSums: localSums.map(String), total: String(total), average }
}
