// Reference solution: finish the private-average protocol from additive shares.
// sharesByParty[i][j] is party i's share of input j; every share is a decimal string in 0..modulus-1.
function reconstructAverage(sharesByParty, modulus) {
  const toBig = value => (typeof value === 'string' && /^\d+$/.test(value) ? BigInt(value) : null)
  const m = toBig(modulus)
  if (m === null || m < 2n || !Array.isArray(sharesByParty) || sharesByParty.length < 2) return null
  const count = Array.isArray(sharesByParty[0]) ? sharesByParty[0].length : 0
  if (count === 0) return null
  const localSums = []
  for (const row of sharesByParty) {
    if (!Array.isArray(row) || row.length !== count) return null
    let sum = 0n
    for (const share of row) {
      const value = toBig(share)
      if (value === null || value >= m) return null
      sum = (sum + value) % m                       // each party adds the shares it holds
    }
    localSums.push(sum)
  }
  const total = localSums.reduce((acc, value) => acc + value, 0n) % m   // published local sums -> total
  const n = BigInt(count)
  const hundredths = (total * 200n + n) / (2n * n)                      // round half up to 0.01
  const average = `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, '0')}`
  return { localSums: localSums.map(String), total: String(total), average }
}
