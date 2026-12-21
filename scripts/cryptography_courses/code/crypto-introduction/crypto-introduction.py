"""Introduction to Cryptography: encoding, hashing, encryption, MACs and signatures side by side.

Companion for the VoltQuest course crypto-introduction. It uses the Python standard library
(base64, hashlib, hmac, secrets) and pyca/cryptography (pip install 'cryptography>=50'), and checks
each primitive against a published test vector before using it:

    SHA-256        FIPS 180-4, example "abc"
    HMAC-SHA-256   RFC 4231, test case 1
    AES-128-GCM    GCM specification (McGrew and Viega), test case 2
    Ed25519        RFC 8032, section 7.1, TEST 1
    X25519         RFC 7748, section 6.1
    ML-KEM         FIPS 203 sizes (768: public key 1184, ciphertext 1088; 1024: 1568 and 1568;
                   shared secret 32 bytes for both)

Section 3 is a teaching toy: a one-time pad written by hand to show why key reuse and missing
integrity are fatal. Everything else calls the library; never write your own primitives for real use.
Runs offline in well under a second and writes no files.
"""

import base64
import hashlib
import hmac
import secrets

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import mlkem
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

MESSAGE = b"MEET ME AT NOON"


def xor(left: bytes, right: bytes) -> bytes:
    return bytes(a ^ b for a, b in zip(left, right, strict=True))


def encoding() -> None:
    encoded = base64.b64encode(MESSAGE)
    assert encoded == b"TUVFVCBNRSBBVCBOT09O"
    assert MESSAGE.hex() == "4d454554204d45204154204e4f4f4e"
    assert base64.b64decode(encoded) == MESSAGE  # no key needed: encoding hides nothing
    print("1. Encoding        Base64", encoded.decode(), "decodes back without any key")


def hashing() -> None:
    assert hashlib.sha256(b"abc").hexdigest() == (
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")  # FIPS 180-4
    first = hashlib.sha256(MESSAGE).digest()
    second = hashlib.sha256(b"MEET ME AT NOOM").digest()
    assert first.hex() == "e85ea7bb0d445c21b965b22af1f2f306d9310472f9dab8f5ae4a7178d3a00b85"
    flipped = sum(bin(a ^ b).count("1") for a, b in zip(first, second))
    print("2. SHA-256         32-byte digest; changing one letter flips", flipped, "of its 256 bits")


def one_time_pad() -> None:
    key = secrets.token_bytes(len(MESSAGE))  # truly random, as long as the message, used once
    ciphertext = xor(MESSAGE, key)
    assert xor(ciphertext, key) == MESSAGE
    other = b"MEET ME AT FIVE"
    assert xor(ciphertext, xor(other, key)) == xor(MESSAGE, other)  # key reuse leaks m1 XOR m2
    delta = xor(b"NOON".rjust(len(MESSAGE), b"\0"), b"FIVE".rjust(len(MESSAGE), b"\0"))
    assert xor(xor(ciphertext, delta), key) == other  # no integrity: a blind edit decrypts cleanly
    print("3. One-time pad    (toy) key reuse leaks m1 XOR m2, and NOON became FIVE without the key")


def authenticated_encryption() -> None:
    vector = AESGCM(bytes(16)).encrypt(bytes(12), bytes(16), None)  # GCM test case 2
    assert vector.hex() == "0388dace60b6a392f328c2b971b2fe78" "ab6e47d42cec13bdf53a67b21257bddf"
    key = AESGCM.generate_key(bit_length=256)
    nonce = secrets.token_bytes(12)  # a nonce must never repeat under the same key
    header = b"from=ana;to=ben;seq=1"  # authenticated but not encrypted
    sealed = AESGCM(key).encrypt(nonce, MESSAGE, header)
    assert AESGCM(key).decrypt(nonce, sealed, header) == MESSAGE
    tampered = bytes([sealed[0] ^ 1]) + sealed[1:]
    try:
        AESGCM(key).decrypt(nonce, tampered, header)
    except InvalidTag:
        print("4. AES-256-GCM     confidentiality and integrity; a one-bit change raises InvalidTag")
    else:
        raise AssertionError("AES-GCM accepted a modified ciphertext")


def message_authentication() -> None:
    tag = hmac.new(b"\x0b" * 20, b"Hi There", hashlib.sha256).hexdigest()
    assert tag == "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"  # RFC 4231 case 1
    key = secrets.token_bytes(32)
    sent = hmac.new(key, MESSAGE, hashlib.sha256).digest()
    assert hmac.compare_digest(sent, hmac.new(key, MESSAGE, hashlib.sha256).digest())
    assert not hmac.compare_digest(sent, hmac.new(key, b"MEET ME AT NOOM", hashlib.sha256).digest())
    print("5. HMAC-SHA-256    integrity and authentication, but either key holder could have made the tag")


def signatures() -> None:
    signer = Ed25519PrivateKey.from_private_bytes(bytes.fromhex(
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"))  # RFC 8032 TEST 1
    assert signer.public_key().public_bytes_raw().hex() == (
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
    assert signer.sign(b"").hex() == (
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555"
        "fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b")
    ana = Ed25519PrivateKey.generate()
    signature = ana.sign(MESSAGE)
    ana.public_key().verify(signature, MESSAGE)  # raises InvalidSignature on failure
    try:
        ana.public_key().verify(signature, b"MEET ME AT NOOM")
    except InvalidSignature:
        print("6. Ed25519         anyone with the public key verifies; a changed message is rejected")
    else:
        raise AssertionError("Ed25519 accepted a modified message")


def key_agreement() -> None:
    alice = X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))  # RFC 7748 6.1
    bob = X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"))
    assert alice.public_key().public_bytes_raw().hex() == (
        "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a")
    assert bob.public_key().public_bytes_raw().hex() == (
        "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f")
    shared = alice.exchange(bob.public_key())
    assert shared == bob.exchange(alice.public_key())
    assert shared.hex() == "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
    # Hybrid design: public-key agreement, then a key derivation function, then a symmetric AEAD.
    aead_key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"kestrel demo v1").derive(shared)
    nonce = secrets.token_bytes(12)
    assert AESGCM(aead_key).decrypt(nonce, AESGCM(aead_key).encrypt(nonce, MESSAGE, None), None) == MESSAGE
    print("7. X25519 + HKDF   both sides derive one secret over an open channel, then use AES-GCM")


def post_quantum() -> None:
    # ML-KEM-768 is the parameter set inside the X25519MLKEM768 TLS hybrid; ML-KEM-1024 is the
    # higher security category that some government profiles require. Sizes are from FIPS 203.
    for name, key_class, expected in (("ML-KEM-768", mlkem.MLKEM768PrivateKey, (1184, 1088, 32)),
                                      ("ML-KEM-1024", mlkem.MLKEM1024PrivateKey, (1568, 1568, 32))):
        receiver = key_class.generate()
        shared, ciphertext = receiver.public_key().encapsulate()
        assert receiver.decapsulate(ciphertext) == shared
        sizes = (len(receiver.public_key().public_bytes_raw()), len(ciphertext), len(shared))
        assert sizes == expected
        print("8. " + name.ljust(15), "post-quantum key establishment; public key, ciphertext, secret =", sizes, "bytes")


if __name__ == "__main__":
    encoding()
    hashing()
    one_time_pad()
    authenticated_encryption()
    message_authentication()
    signatures()
    key_agreement()
    post_quantum()
    print("PASS crypto-introduction")
