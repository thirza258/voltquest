"""Security games with real primitives: IND-CPA and IND-CCA experiments in a few lines.

The games below are teaching harnesses: they estimate an adversary's advantage
Adv = 2 * |Pr[b' = b] - 1/2| by running many trials. The schemes are built from pyca/cryptography
(>= 50). AES in ECB mode and AES-CTR without a MAC appear ONLY as the broken examples the course
analyses; real code should use an AEAD such as AES-GCM or ChaCha20-Poly1305.

Published vectors asserted: FIPS 197 Appendix B and C.1 (AES), RFC 3686 test vector 1 (AES-CTR),
RFC 4231 test case 2 (HMAC-SHA-256) and RFC 8439 section 2.8.2 (ChaCha20-Poly1305).
No network, no files written.
"""
import hmac
import math
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives import hmac as crypto_hmac
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM, ChaCha20Poly1305

TRIALS = 200


def advantage(wins, trials):
    """Point estimate and 95% normal-approximation interval of Pr[win], plus the advantage."""
    p = wins / trials
    half = 1.96 * math.sqrt(p * (1 - p) / trials)
    return 2 * abs(p - 0.5), max(0.0, p - half), min(1.0, p + half)


# ---------------------------------------------------------------- published vectors
def check_vectors():
    ecb = Cipher(algorithms.AES(bytes.fromhex("2b7e151628aed2a6abf7158809cf4f3c")), modes.ECB()).encryptor()
    assert ecb.update(bytes.fromhex("3243f6a8885a308d313198a2e0370734")).hex() == "3925841d02dc09fbdc118597196a0b32"
    ecb = Cipher(algorithms.AES(bytes(range(16))), modes.ECB()).encryptor()
    assert ecb.update(bytes.fromhex("00112233445566778899aabbccddeeff")).hex() == "69c4e0d86a7b0430d8cdb78070b4c55a"
    # RFC 3686 test vector 1: counter block = nonce 00000030 || IV 0000000000000000 || counter 00000001.
    ctr = Cipher(algorithms.AES(bytes.fromhex("ae6852f8121067cc4bf7a5765577f39e")),
                 modes.CTR(bytes.fromhex("00000030000000000000000000000001"))).encryptor()
    assert ctr.update(b"Single block msg").hex() == "e4095d4fb7a7b3792d6175a3261311b8"
    mac = crypto_hmac.HMAC(b"Jefe", hashes.SHA256())
    mac.update(b"what do ya want for nothing?")
    assert mac.finalize().hex() == "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
    plaintext = (b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for "
                 b"the future, sunscreen would be it.")
    sealed = ChaCha20Poly1305(bytes(range(0x80, 0xa0))).encrypt(
        bytes.fromhex("070000004041424344454647"), plaintext, bytes.fromhex("50515253c0c1c2c3c4c5c6c7"))
    assert sealed[:16].hex() == "d31a8d34648e60db7b86afbc53ef7ec2"
    assert sealed[-16:].hex() == "1ae10b594f09e26a7e902ecbd0600691"
    print("vectors: FIPS 197 B and C.1, RFC 3686 #1, RFC 4231 #2 and RFC 8439 2.8.2 reproduced")


# ---------------------------------------------------------------- IND-CPA
def ecb_encrypt(key, message):
    enc = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    return enc.update(message) + enc.finalize()


def gcm_encrypt(key, message):
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(key).encrypt(nonce, message, None)


def ind_cpa(encrypt, trials=TRIALS):
    """Query-compare adversary: ask the oracle for Enc(m0), guess 0 if the challenge matches."""
    m0, m1 = b"ATTACK AT DAWN!!", b"RETREAT AT DUSK!"
    wins = 0
    for _ in range(trials):
        key, b = secrets.token_bytes(16), secrets.randbelow(2)
        reference = encrypt(key, m0)
        challenge = encrypt(key, (m0, m1)[b])
        wins += (0 if challenge == reference else 1) == b
    return wins


# ---------------------------------------------------------------- IND-CCA
def ctr_encrypt(keys, message):
    nonce = secrets.token_bytes(16)
    enc = Cipher(algorithms.AES(keys[0]), modes.CTR(nonce)).encryptor()
    return nonce + enc.update(message) + enc.finalize()


def ctr_decrypt(keys, ciphertext):
    dec = Cipher(algorithms.AES(keys[0]), modes.CTR(ciphertext[:16])).decryptor()
    return dec.update(ciphertext[16:]) + dec.finalize()


def etm_encrypt(keys, message):
    body = ctr_encrypt(keys, message)
    mac = crypto_hmac.HMAC(keys[1], hashes.SHA256())
    mac.update(body)
    return body + mac.finalize()


def etm_decrypt(keys, ciphertext):
    body, tag = ciphertext[:-32], ciphertext[-32:]
    mac = crypto_hmac.HMAC(keys[1], hashes.SHA256())
    mac.update(body)
    if not hmac.compare_digest(mac.finalize(), tag):    # verify first, release nothing on failure
        return None
    return ctr_decrypt(keys, body)


def gcm_cca_encrypt(keys, message):
    return gcm_encrypt(keys[0], message)


def gcm_cca_decrypt(keys, ciphertext):
    try:
        return AESGCM(keys[0]).decrypt(ciphertext[:12], ciphertext[12:], None)
    except InvalidTag:
        return None


def ind_cca(encrypt, decrypt, offset, trials=TRIALS):
    """Bit-flip adversary: flip one bit of c*, ask the decryption oracle (c' != c* is allowed).

    offset is where the first message byte sits in the ciphertext (after the nonce)."""
    m0, m1 = b"ATTACK AT DAWN!!", b"RETREAT AT DUSK!"
    wins = 0
    for _ in range(trials):
        keys, b = (secrets.token_bytes(16), secrets.token_bytes(32)), secrets.randbelow(2)
        challenge = encrypt(keys, (m0, m1)[b])
        modified = bytearray(challenge)
        modified[offset] ^= 0x01                  # flips the first message bit's ciphertext bit
        assert bytes(modified) != challenge       # the oracle may answer this query
        answer = decrypt(keys, bytes(modified))
        if answer is None:
            guess = secrets.randbelow(2)          # rejected: the adversary can only guess
        else:
            restored = bytes([answer[0] ^ 0x01]) + answer[1:]
            guess = 0 if restored == m0 else 1
        wins += guess == b
    return wins


def main():
    check_vectors()
    wins = ind_cpa(ecb_encrypt)
    assert wins == TRIALS                          # deterministic encryption: Adv = 1, always
    print("IND-CPA  AES-ECB (deterministic): %d/%d wins, advantage 1" % (wins, TRIALS))
    wins = ind_cpa(gcm_encrypt)
    adv, low, high = advantage(wins, TRIALS)
    print("IND-CPA  AES-GCM (fresh nonces):  %d/%d wins, advantage estimate %.2f, Pr[win] in [%.2f, %.2f]" % (wins, TRIALS, adv, low, high))
    wins = ind_cca(ctr_encrypt, ctr_decrypt, 16)
    assert wins == TRIALS                          # malleable: the decryption oracle gives b away
    print("IND-CCA  AES-CTR without a MAC:   %d/%d wins, advantage 1" % (wins, TRIALS))
    for label, enc, dec, offset in (("encrypt-then-MAC", etm_encrypt, etm_decrypt, 16),
                                    ("AES-GCM", gcm_cca_encrypt, gcm_cca_decrypt, 12)):
        wins = ind_cca(enc, dec, offset)
        adv, low, high = advantage(wins, TRIALS)
        print("IND-CCA  %-23s %d/%d wins, advantage estimate %.2f, Pr[win] in [%.2f, %.2f] (forgeries rejected)" % (label + ":", wins, TRIALS, adv, low, high))
    # Concrete bound for Enc(k, m) = (r, F_k(r) xor m): Adv_CPA <= 2 * Adv_PRF + q^2 / 2^(n+1).
    for n, q_log in ((128, 32), (96, 32), (64, 32)):
        print("bound    n = %3d bits, q = 2^%d encryptions: collision term q^2/2^(n+1) = 2^%d" % (n, q_log, 2 * q_log - n - 1))
    assert 2 * 32 - 64 - 1 == -1                   # 64-bit random values: term = 1/2, no guarantee left
    print("PASS crypto-security-models")


if __name__ == "__main__":
    main()
