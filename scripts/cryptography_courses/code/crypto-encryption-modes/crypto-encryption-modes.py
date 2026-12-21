"""Block cipher modes and AEAD companion for the VoltQuest course crypto-encryption-modes.

Production-oriented where it matters: messages are protected with AEAD (AESGCM and ChaCha20Poly1305 from
pyca/cryptography, pip install 'cryptography>=50'). ECB, CBC and CTR appear only to reproduce the
SP 800-38A examples and to show why they are not enough on their own. One section deliberately reuses a
GCM nonce to show the damage; never do that in real code. No files are written and no network is used.
"""

import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM, ChaCha20Poly1305

K38A = bytes.fromhex("2b7e151628aed2a6abf7158809cf4f3c")
P38A = bytes.fromhex("6bc1bee22e409f96e93d7e117393172a" "ae2d8a571e03ac9c9eb76fac45af8e51")


def run(mode, data: bytes, key: bytes = K38A, decrypt: bool = False) -> bytes:
    """Raw SP 800-38A mode without padding or authentication (known-answer tests and demonstrations only)."""
    cipher = Cipher(algorithms.AES(key), mode)
    context = cipher.decryptor() if decrypt else cipher.encryptor()
    return context.update(data) + context.finalize()


def xor(a: bytes, b: bytes) -> bytes:
    return bytes(x ^ y for x, y in zip(a, b))


def sp800_38a() -> None:
    assert run(modes.ECB(), P38A).hex() == "3ad77bb40d7a3660a89ecaf32466ef97" "f5d3d58503b9699de785895a96fdbaaf"
    iv = bytes.fromhex("000102030405060708090a0b0c0d0e0f")
    assert run(modes.CBC(iv), P38A).hex() == "7649abac8119b246cee98e9b12e9197d" "5086cb9b507219ee95db113a917678b2"
    counter = bytes.fromhex("f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff")
    assert run(modes.CTR(counter), P38A).hex() == "874d6191b620e3261bef6864990db6ce" "9806f66b7970fdff8617187bb9fffdff"
    print("SP 800-38A F.1.1 (ECB), F.2.1 (CBC) and F.5.1 (CTR): first two blocks match")


def ecb_and_cbc_leakage() -> None:
    key, block = os.urandom(16), b"SAME 16 BYTES!!!"
    ecb = run(modes.ECB(), block * 4, key)
    cbc = run(modes.CBC(os.urandom(16)), block * 4, key)
    ecb_blocks = {ecb[i:i + 16] for i in range(0, 64, 16)}
    cbc_blocks = {cbc[i:i + 16] for i in range(0, 64, 16)}
    assert len(ecb_blocks) == 1 and len(cbc_blocks) == 4
    print("ECB: 4 equal plaintext blocks -> 1 distinct ciphertext block; CBC with a random IV -> 4 distinct")

    # CBC malleability: flipping bits of C1 rewrites the same bits of P2 (and garbles P1). No error appears.
    iv, message = os.urandom(16), b"FROM: OPERATIONS" b"PAY 100 TO DESK7"
    ciphertext = bytearray(run(modes.CBC(iv), message, key))
    ciphertext[4] ^= ord("1") ^ ord("9")  # byte 4 of block 1 sits above byte 4 of block 2 ("1" of "100")
    tampered = run(modes.CBC(iv), bytes(ciphertext), key, decrypt=True)
    assert tampered[16:] == b"PAY 900 TO DESK7" and tampered[:16] != message[:16]
    print("CBC bit flip: block 2 now reads", tampered[16:].decode(), "- block 1 is garbled, nothing detected it")


def gcm_known_answers() -> None:
    zero = bytes(16)
    cases = [  # GCM specification test cases 1-4: key, IV, plaintext, associated data, ciphertext || tag
        (zero, bytes(12), b"", b"", "58e2fccefa7e3061367f1d57a4e7455a"),
        (zero, bytes(12), zero, b"", "0388dace60b6a392f328c2b971b2fe78" "ab6e47d42cec13bdf53a67b21257bddf"),
    ]
    key = bytes.fromhex("feffe9928665731c6d6a8f9467308308")
    iv = bytes.fromhex("cafebabefacedbaddecaf888")
    plaintext = bytes.fromhex(
        "d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72"
        "1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b391aafd255")
    ciphertext = ("42831ec2217774244b7221b784d0d49ce3aa212f2c02a4e035c17e2329aca12e"
                  "21d514b25466931c7d8f6a5aac84aa051ba30b396a0aac973d58e091473f5985")
    cases.append((key, iv, plaintext, b"", ciphertext + "4d5c2af327cd64a62cf35abd2ba6fab4"))
    aad = bytes.fromhex("feedfacedeadbeeffeedfacedeadbeefabaddad2")
    cases.append((key, iv, plaintext[:60], aad, ciphertext[:120] + "5bc94fbc3221a5db94fae95ae7121a47"))
    for number, (k, n, p, a, expected) in enumerate(cases, start=1):
        sealed = AESGCM(k).encrypt(n, p, a or None)
        assert sealed.hex() == expected, number
        assert AESGCM(k).decrypt(n, sealed, a or None) == p
    print("GCM specification test cases 1-4: ciphertexts and tags match")

    # RFC 8439 section 2.8.2: the ChaCha20-Poly1305 AEAD example.
    chacha = ChaCha20Poly1305(bytes(range(0x80, 0xa0)))
    sealed = chacha.encrypt(bytes.fromhex("070000004041424344454647"),
                            b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for "
                            b"the future, sunscreen would be it.", bytes.fromhex("50515253c0c1c2c3c4c5c6c7"))
    assert sealed[-16:].hex() == "1ae10b594f09e26a7e902ecbd0600691"
    print("RFC 8439 2.8.2 ChaCha20-Poly1305 tag matches:", sealed[-16:].hex())


def aead_rejects_tampering() -> None:
    key = AESGCM.generate_key(bit_length=256)
    nonce, aad = os.urandom(12), b"v1|from=ops|to=desk7|seq=42"
    sealed = AESGCM(key).encrypt(nonce, b"PAY 100 TO DESK7", aad)

    def flip(data: bytes, index: int) -> bytes:
        changed = bytearray(data)
        changed[index] ^= 0x01
        return bytes(changed)

    attempts = {
        "a flipped ciphertext bit": (nonce, flip(sealed, 0), aad),
        "a flipped tag bit": (nonce, flip(sealed, len(sealed) - 1), aad),
        "a changed nonce": (flip(nonce, 0), sealed, aad),
        "changed associated data": (nonce, sealed, aad.replace(b"desk7", b"desk9")),
        "a truncated message": (nonce, sealed[:-1], aad),
    }
    for label, (n, s, a) in attempts.items():
        try:
            AESGCM(key).decrypt(n, s, a)
        except InvalidTag:
            print(f"AES-256-GCM rejects {label}: InvalidTag, no plaintext")
        else:
            raise AssertionError(label)


def nonce_reuse_demo() -> None:
    """DON'T DO THIS: one key and one nonce for two messages."""
    key, nonce = AESGCM.generate_key(bit_length=256), os.urandom(12)
    p1, p2 = b"ATTACK AT DAWN. RETREAT AT DUSK.", b"MEET AT THE OLD MILL BY NOON!!!!"
    c1 = AESGCM(key).encrypt(nonce, p1, None)[:-16]
    c2 = AESGCM(key).encrypt(nonce, p2, None)[:-16]
    assert xor(c1, c2) == xor(p1, p2)
    assert xor(c1, c2).hex() == "0c111115630a74610068016118026a001f0c181e65030d000f1b6f0a74726a0f"
    recovered = xor(xor(c1, c2)[:6], b"ATTACK")
    assert recovered == b"MEET A"
    print("nonce reuse: c1 xor c2 = p1 xor p2; the crib ATTACK reveals", recovered.decode())

    q = 2 ** 32
    print(f"random 96-bit nonces: {q} messages give a repeat with probability about {q * q / 2 ** 97:.2e}")


def main() -> None:
    sp800_38a()
    ecb_and_cbc_leakage()
    gcm_known_answers()
    aead_rejects_tampering()
    nonce_reuse_demo()
    print("PASS crypto-encryption-modes")


if __name__ == "__main__":
    main()
