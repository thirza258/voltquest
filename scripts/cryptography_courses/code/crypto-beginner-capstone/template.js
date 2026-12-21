// Independent mode: packet = { ciphertext, tag }, where tag is the SHA-256 hex digest of the ciphertext.
// Recompute the digest with crypto.subtle.digest; if it differs from tag, return { ok: false, plaintext: null },
// otherwise return { ok: true, plaintext } with the Vigenère decryption under key (course 3 rules).
// Return null for a malformed packet or a key without letters.
async function openPacket(packet, key) {
  // Your code here
}
