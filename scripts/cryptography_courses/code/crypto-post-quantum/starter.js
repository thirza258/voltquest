// Guided mode: triage a cryptographic inventory with Mosca's inequality (x + y > z).
// Families are compared case-insensitively, so the lists below are written in upper case.
const VULNERABLE = ['RSA', 'DH', 'ECDH', 'ECDSA', 'EDDSA', 'X25519']   // broken by Shor's algorithm
const RESISTANT = ['AES', 'SHA-2', 'SHA-3', 'HMAC', 'ML-KEM', 'ML-DSA', 'SLH-DSA']

function validYears(value) {
  // TODO 1: return true only for a finite number that is 0 or more (not a string, NaN or -1).
  return true
}

function assessMigration(assets) {
  return assets.map(asset => {
    const x = asset.shelfLife, y = asset.migrationYears, z = asset.threatYears
    // TODO 2: if x, y or z is not valid, return { name: asset.name, action: 'invalid' }.
    const family = String(asset.algorithm ?? '').toUpperCase()
    if (RESISTANT.includes(family)) return { name: asset.name, action: 'keep' }
    if (VULNERABLE.includes(family)) {
      // TODO 3: Mosca's inequality. Return 'migrate-now' when x + y > z, otherwise 'plan'.
      return { name: asset.name, action: 'plan' }
    }
    return { name: asset.name, action: 'review' }
  })
}
