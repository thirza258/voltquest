"""Symmetric encryption companion for the VoltQuest course crypto-symmetric-encryption.

Production-oriented: data is encrypted with AES-256-GCM from pyca/cryptography
(pip install 'cryptography>=50'). AES in ECB mode appears in exactly one place, to check single raw
blocks against the FIPS 197 known-answer examples; never use ECB to encrypt data.

The "file" format below is a teaching container, kept in memory: this program reads and writes no
files and needs no network. Format VQF1:
    magic "VQF1" | 1-byte key mode | 16-byte salt | 12-byte nonce | ciphertext | 16-byte tag
The whole header and the file name are authenticated as associated data.
"""

import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id

MAGIC = b"VQF1"
MODE_RAW_KEY, MODE_PASSWORD = 0, 1
HEADER_LEN = len(MAGIC) + 1 + 16 + 12
TAG_LEN = 16

# FIPS 197 Appendix B and Appendix C.1-C.3: (name, key, plaintext, ciphertext).
FIPS197 = [
    ("Appendix B, AES-128", "2b7e151628aed2a6abf7158809cf4f3c",
     "3243f6a8885a308d313198a2e0370734", "3925841d02dc09fbdc118597196a0b32"),
    ("Appendix C.1, AES-128", "000102030405060708090a0b0c0d0e0f",
     "00112233445566778899aabbccddeeff", "69c4e0d86a7b0430d8cdb78070b4c55a"),
    ("Appendix C.2, AES-192", "000102030405060708090a0b0c0d0e0f1011121314151617",
     "00112233445566778899aabbccddeeff", "dda97ca4864cdfe06eaf70a0ec0d7191"),
    ("Appendix C.3, AES-256", "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
     "00112233445566778899aabbccddeeff", "8ea2b7ca516745bfeafc49904b496089"),
]


def aes_single_block(key: bytes, block: bytes) -> bytes:
    """Encrypt ONE raw 16-byte block. ECB here is only a way to reach the bare cipher for a test vector."""
    encryptor = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    return encryptor.update(block) + encryptor.finalize()


def password_key(password: str, salt: bytes) -> bytes:
    """Derive a 256-bit key with Argon2id (OWASP baseline: 19 MiB memory, 2 passes, 1 lane)."""
    return Argon2id(salt=salt, length=32, iterations=2, lanes=1, memory_cost=19456).derive(password.encode())


def seal(data: bytes, name: str, key: bytes | None = None, password: str | None = None) -> bytes:
    """Encrypt `data` into a VQF1 container. Give exactly one of a 32-byte key or a password."""
    salt, nonce = os.urandom(16), os.urandom(12)  # fresh for every encryption
    if password is not None:
        mode, key = MODE_PASSWORD, password_key(password, salt)
    elif key is not None and len(key) == 32:
        mode = MODE_RAW_KEY
    else:
        raise ValueError("give a 32-byte key or a password")
    header = MAGIC + bytes([mode]) + salt + nonce
    return header + AESGCM(key).encrypt(nonce, data, header + name.encode())


def open_sealed(blob: bytes, name: str, key: bytes | None = None, password: str | None = None) -> bytes:
    """Return the plaintext, or raise. Nothing is returned unless the tag verifies."""
    if len(blob) < HEADER_LEN + TAG_LEN or blob[:4] != MAGIC:
        raise ValueError("not a VQF1 container")
    header, body = blob[:HEADER_LEN], blob[HEADER_LEN:]
    mode, salt, nonce = header[4], header[5:21], header[21:33]
    if mode == MODE_PASSWORD:
        if password is None:
            raise ValueError("this file needs a password")
        key = password_key(password, salt)
    elif mode != MODE_RAW_KEY or key is None:
        raise ValueError("unknown key mode or missing key")
    return AESGCM(key).decrypt(nonce, body, header + name.encode())  # raises InvalidTag on any change


def rejected(action) -> bool:
    try:
        action()
    except (InvalidTag, ValueError):
        return True
    return False


def main() -> None:
    for name, key, plaintext, expected in FIPS197:
        got = aes_single_block(bytes.fromhex(key), bytes.fromhex(plaintext)).hex()
        assert got == expected, (name, got)
        print(f"FIPS 197 {name}: {got}")

    key = AESGCM.generate_key(bit_length=256)  # from the operating system's CSPRNG
    samples = {"empty.txt": b"", "one.bin": b"\x00", "report.txt": b"Quarterly figures for Kestrel Valley Ferries\n" * 40000}
    for name, data in samples.items():
        blob = seal(data, name, key=key)
        assert len(blob) == len(data) + HEADER_LEN + TAG_LEN
        assert open_sealed(blob, name, key=key) == data
    print(f"round trips: {len(samples)} files, overhead {HEADER_LEN + TAG_LEN} bytes each "
          f"(largest {len(samples['report.txt']):,} bytes)")

    name, data = "report.txt", samples["report.txt"]
    first, second = seal(data, name, key=key), seal(data, name, key=key)
    assert first != second, "a fresh nonce must make every encryption different"
    print("same file encrypted twice: different nonces, different ciphertexts")

    flipped = bytearray(first)
    flipped[HEADER_LEN + 5] ^= 0x01
    header_changed = bytearray(first)
    header_changed[25] ^= 0x80  # a nonce byte
    attacks = {
        "one flipped ciphertext bit": lambda: open_sealed(bytes(flipped), name, key=key),
        "changed header (nonce)": lambda: open_sealed(bytes(header_changed), name, key=key),
        "renamed file": lambda: open_sealed(first, "report-final.txt", key=key),
        "truncated tag": lambda: open_sealed(first[:-1], name, key=key),
        "wrong key": lambda: open_sealed(first, name, key=AESGCM.generate_key(bit_length=256)),
    }
    for label, attack in attacks.items():
        assert rejected(attack), label
        print(f"rejected, no plaintext released: {label}")

    secret = b"Board minutes, draft 2"
    locked = seal(secret, "minutes.txt", password="correct horse battery staple")
    assert open_sealed(locked, "minutes.txt", password="correct horse battery staple") == secret
    assert rejected(lambda: open_sealed(locked, "minutes.txt", password="correct horse battery stable"))
    print("password mode: Argon2id key, random salt in the header, wrong password rejected")
    print("PASS crypto-symmetric-encryption")


if __name__ == "__main__":
    main()
