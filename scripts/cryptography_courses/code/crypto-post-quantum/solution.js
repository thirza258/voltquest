// Reference solution: triage a cryptographic inventory with Mosca's inequality.
const VULNERABLE = new Set(['RSA', 'DH', 'ECDH', 'ECDSA', 'EDDSA', 'X25519'])
const RESISTANT = new Set(['AES', 'SHA-2', 'SHA-3', 'HMAC', 'ML-KEM', 'ML-DSA', 'SLH-DSA'])

function validYears(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function assessMigration(assets) {
  return assets.map(asset => {
    const { name, algorithm, shelfLife: x, migrationYears: y, threatYears: z } = asset
    if (![x, y, z].every(validYears)) return { name, action: 'invalid' }
    const family = String(algorithm ?? '').toUpperCase()
    if (RESISTANT.has(family)) return { name, action: 'keep' }
    // Mosca: data is at risk when shelf life + migration time exceeds the time to a quantum threat.
    if (VULNERABLE.has(family)) return { name, action: x + y > z ? 'migrate-now' : 'plan' }
    return { name, action: 'review' }
  })
}
