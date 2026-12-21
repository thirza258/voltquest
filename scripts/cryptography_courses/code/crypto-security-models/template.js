// cpaGame(scheme, m0, m1, bits): play one IND-CPA game per challenge bit with Web Crypto.
// scheme: "aes-cbc-fixed-iv" (all-zero IV) or "aes-gcm-random-nonce" (fresh 12-byte nonce).
// The adversary queries Enc(k, m0) and guesses 0 when the challenge equals it, otherwise 1.
// Return { guesses, wins, trials, advantage } (advantage = 2·|wins/trials − 1/2|, 3 decimals) or null.
async function cpaGame(scheme, m0, m1, bits) {
  // Your code here.
}
