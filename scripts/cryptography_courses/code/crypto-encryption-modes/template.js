// Decrypt and verify AES-GCM with Web Crypto. sealedHex is the ciphertext followed by the 16-byte tag.
// Return the plaintext as lowercase hex, or null when authentication fails or the input is malformed
// (bad hex, key not 16/24/32 bytes, IV not 12 bytes, fewer than 16 sealed bytes).
async function openGcm(keyHex, ivHex, sealedHex, aadHex) {
  // Your code here.
}
