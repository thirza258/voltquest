// Independent mode: encrypt message with AES-256-GCM in Web Crypto, using aad as associated data, a fresh
// non-extractable key and a random 12-byte nonce. Return { roundTrip, tamperDetected, aadBound, sealedBytes }:
// the decrypted text equals the message, a one-bit change to the sealed bytes is rejected, decryption with
// different associated data is rejected, and the length of the encrypt output (ciphertext plus tag).
// Return null if message or aad is not a string.
async function sealOpen(message, aad) {
}
