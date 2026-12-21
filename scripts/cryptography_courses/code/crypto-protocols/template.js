// Independent mode: finite-field Diffie–Hellman with BigInt. p, g, a and b are decimal strings that may
// exceed 2^53. Return { A, B, aliceKey, bobKey } as decimal strings, where A = g^a mod p, B = g^b mod p,
// aliceKey = B^a mod p and bobKey = A^b mod p. Return null unless every argument is a decimal string,
// 2 <= g <= p - 2 and 1 <= a, b <= p - 2.
function dhShared(p, g, a, b) {
}
