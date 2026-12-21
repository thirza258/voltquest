"""crypto-implementation-security companion: secure defaults with pyca/cryptography, tested like production code.

It shows the repaired versions of the flaws the course reviews and the three kinds of tests that catch
implementation bugs:
  - known-answer tests (KATs) against published vectors: RFC 4231 (HMAC), RFC 5869 (HKDF), RFC 7914
    Section 11 (PBKDF2-HMAC-SHA-256), RFC 9106 (Argon2id), RFC 7748 (X25519) and RFC 8032 (Ed25519);
  - negative tests: a flipped tag bit, a truncated tag, changed associated data, a low-order X25519 point
    and a modified signature must all be rejected;
  - property tests: decrypt(encrypt(m)) == m for many messages, and fresh nonces never repeat.
It also shows unambiguous (length-prefixed) MAC input, key separation with HKDF, and a secret wrapper that
never appears in logs.

Requires Python 3.11+ and cryptography >= 50. No network access, no files written.
"""

import hashlib
import hmac
import io
import logging
import secrets

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives import hmac as crypto_hmac
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

TAG_LENGTH = 32


class Secret:
    """Holds key material; its text form is redacted so it cannot leak through logs or tracebacks."""

    def __init__(self, value: bytes) -> None:
        self._value = bytearray(value)

    def reveal(self) -> bytes:
        return bytes(self._value)

    def wipe(self) -> None:
        # Best effort only: Python may hold other copies (see lesson 3 on zeroization limits).
        for index in range(len(self._value)):
            self._value[index] = 0

    def __repr__(self) -> str:
        return "Secret(<redacted, %d bytes>)" % len(self._value)

    __str__ = __repr__


def mac_fields(key: bytes, *fields: str) -> bytes:
    """HMAC-SHA-256 over length-prefixed fields: ("alice", "admin") and ("alic", "eadmin") differ."""
    encoded = b"".join(len(f.encode()).to_bytes(4, "big") + f.encode() for f in fields)
    return hmac.new(key, encoded, hashlib.sha256).digest()


def verify_tag(key: bytes, message: bytes, tag: bytes) -> bool:
    if len(tag) != TAG_LENGTH:  # check the exact length before comparing
        return False
    mac = crypto_hmac.HMAC(key, hashes.SHA256())
    mac.update(message)
    try:
        mac.verify(tag)  # constant-time comparison inside the library
        return True
    except InvalidSignature:
        return False


def encrypt_note(key: bytes, note_id: str, plaintext: bytes) -> bytes:
    nonce = secrets.token_bytes(12)  # fresh 96-bit nonce per message (SP 800-38D)
    return nonce + AESGCM(key).encrypt(nonce, plaintext, note_id.encode())  # note id as associated data


def decrypt_note(key: bytes, note_id: str, blob: bytes) -> bytes:
    return AESGCM(key).decrypt(blob[:12], blob[12:], note_id.encode())


def hash_password(password: str) -> tuple[bytes, bytes]:
    salt = secrets.token_bytes(16)
    # OWASP Password Storage Cheat Sheet: Argon2id with m = 19 MiB, t = 2, p = 1
    kdf = Argon2id(salt=salt, length=32, iterations=2, lanes=1, memory_cost=19 * 1024)
    return salt, kdf.derive(password.encode())


def check_password(password: str, salt: bytes, stored: bytes) -> bool:
    kdf = Argon2id(salt=salt, length=32, iterations=2, lanes=1, memory_cost=19 * 1024)
    return hmac.compare_digest(kdf.derive(password.encode()), stored)


def known_answer_tests() -> None:
    tc1 = bytes.fromhex("b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7")
    tc2 = bytes.fromhex("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843")
    assert verify_tag(b"\x0b" * 20, b"Hi There", tc1)  # RFC 4231 test case 1
    assert verify_tag(b"Jefe", b"what do ya want for nothing?", tc2)  # RFC 4231 test case 2

    okm = HKDF(hashes.SHA256(), 42, bytes.fromhex("000102030405060708090a0b0c"),
               bytes.fromhex("f0f1f2f3f4f5f6f7f8f9")).derive(b"\x0b" * 22)
    assert okm.hex() == ("3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf"
                         "34007208d5b887185865")  # RFC 5869 test case 1

    dk = PBKDF2HMAC(hashes.SHA256(), 64, b"salt", 1).derive(b"passwd")
    assert dk.hex() == ("55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc"
                        "49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783")  # RFC 7914 Section 11

    tag = Argon2id(salt=b"\x02" * 16, length=32, iterations=3, lanes=4, memory_cost=32,
                   ad=b"\x04" * 12, secret=b"\x03" * 8).derive(b"\x01" * 32)
    assert tag.hex() == "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659"  # RFC 9106 Section 5.3

    alice = X25519PrivateKey.from_private_bytes(
        bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
    bob_public = X25519PublicKey.from_public_bytes(
        bytes.fromhex("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"))
    assert alice.exchange(bob_public).hex() == (
        "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742")  # RFC 7748 Section 6.1

    signer = Ed25519PrivateKey.from_private_bytes(
        bytes.fromhex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"))
    signature = signer.sign(b"")
    assert signature.hex() == (
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46b"
        "d25bf5f0595bbe24655141438e7a100b")  # RFC 8032 Section 7.1, TEST 1
    public = signer.public_key()
    assert public.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex() == (
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
    print("known-answer tests: RFC 4231, RFC 5869, RFC 7914, RFC 9106, RFC 7748 and RFC 8032 all match")


def negative_tests() -> None:
    key = b"Jefe"
    message = b"what do ya want for nothing?"
    good = hmac.new(key, message, hashlib.sha256).digest()
    flipped = good[:-1] + bytes([good[-1] ^ 1])
    assert not verify_tag(key, message, flipped)
    assert not verify_tag(key, message, good[:1])  # a 1-byte "tag" must not be compared as a prefix

    aead_key = AESGCM.generate_key(bit_length=256)
    blob = encrypt_note(aead_key, "note-17", b"meeting moved to 10:00")
    for tampered, note_id in ((blob[:-1] + bytes([blob[-1] ^ 1]), "note-17"),
                              (blob[:12] + bytes([blob[12] ^ 1]) + blob[13:], "note-17"),
                              (blob, "note-18")):
        try:
            decrypt_note(aead_key, note_id, tampered)
        except InvalidTag:
            continue
        raise AssertionError("a tampered note must not decrypt")

    try:  # u = 0 is a low-order point: the all-zero shared secret must be rejected (RFC 7748 Section 6.1)
        X25519PrivateKey.generate().exchange(X25519PublicKey.from_public_bytes(bytes(32)))
        raise AssertionError("a low-order X25519 point must be rejected")
    except ValueError:
        pass

    signer = Ed25519PrivateKey.generate()
    signature = bytearray(signer.sign(b"release 1.4.2"))
    signature[0] ^= 1
    try:
        signer.public_key().verify(bytes(signature), b"release 1.4.2")
        raise AssertionError("a modified signature must not verify")
    except InvalidSignature:
        pass
    print("negative tests: flipped and truncated tags, tampered AES-GCM data, a low-order point and a bad signature are rejected")


def property_tests() -> None:
    key = AESGCM.generate_key(bit_length=256)
    nonces = set()
    for length in range(0, 200, 7):
        message = secrets.token_bytes(length)
        blob = encrypt_note(key, "note-%d" % length, message)
        nonces.add(blob[:12])
        assert decrypt_note(key, "note-%d" % length, blob) == message
    assert len(nonces) == len(range(0, 200, 7))
    token = secrets.token_urlsafe(32)  # 256 bits from the operating system's CSPRNG
    assert len(token) == 43
    print("property tests: round trips succeed and every nonce is fresh; session token length", len(token))


def design_checks() -> None:
    key = b"teaching-key"
    concatenated = hmac.new(key, b"alice" + b"admin", hashlib.sha256).hexdigest()
    assert concatenated == hmac.new(key, b"alic" + b"eadmin", hashlib.sha256).hexdigest()
    assert concatenated == "bbaf4d4fb28107d49633b6a2e6ec6d408fe64aaccd7b26cd80e2c557157bed1d"
    assert mac_fields(key, "alice", "admin") != mac_fields(key, "alic", "eadmin")

    master = Secret(bytes(range(0xA0, 0xC0)))  # teaching value, never a real key
    salt = bytes(range(16))
    enc = HKDF(hashes.SHA256(), 32, salt, b"vault enc v1").derive(master.reveal())
    mac = HKDF(hashes.SHA256(), 32, salt, b"vault mac v1").derive(master.reveal())
    assert enc.hex() == "361586cebfe8e24871c9348fae5e8c066cdd1c61af05a552d9099b958692e025"
    assert mac.hex() == "ea92c24a62d1e14511ac2dd5b7b77fea8efcb78a39bce60373b21292512e1e3b"

    stream = io.StringIO()
    logger = logging.getLogger("vault")
    logger.addHandler(logging.StreamHandler(stream))
    logger.setLevel(logging.INFO)
    logger.info("loaded master key %s", master)
    assert master.reveal().hex() not in stream.getvalue() and "redacted" in stream.getvalue()
    master.wipe()
    assert master.reveal() == bytes(32)

    salt_pw, stored = hash_password("correct horse battery staple")
    assert check_password("correct horse battery staple", salt_pw, stored)
    assert not check_password("Correct horse battery staple", salt_pw, stored)
    print("design checks: length-prefixed MAC input, HKDF key separation, redacted logging, Argon2id passwords")


def main() -> None:
    known_answer_tests()
    negative_tests()
    property_tests()
    design_checks()
    print("PASS crypto-implementation-security")


if __name__ == "__main__":
    main()
