"""crypto-advanced-capstone companion: a secure document exchange built with pyca/cryptography.

A teaching implementation of the capstone design, kept short enough to read in one sitting; it is a
reference for the course, not a product. In production, use HPKE (RFC 9180) for the encryption layer and
a reviewed messaging or document format around it. The design:

  identity     each user has a long-term Ed25519 signing key, published in a directory
  encryption   each recipient has X25519 keys with key ids (kid); one kid is active, older ones are
               decrypt-only until they are destroyed
  envelope     header (canonical JSON) + AES-256-GCM ciphertext + Ed25519 signature
  key          ephemeral-static X25519, then HKDF-SHA-256 with salt = epk || recipient public key and
               info = canonical {from, kid, suite, to}, giving a 32-byte key and a 12-byte nonce
  binding      the header is the AEAD associated data and is signed together with the ciphertext
               (the signature over (enc, ct) that RFC 9180 Section 9.1.1 suggests against
               key-compromise impersonation)
  replay       the signed header carries a document id and a timestamp; the recipient keeps a cache
  downgrade    the recipient accepts only allow-listed versions and suites, before any decryption

Self-checks: known-answer tests (RFC 7748, RFC 8032, RFC 5869, the GCM specification's test cases 13
and 14, RFC 8785 key order), a fixed-key regression vector, and negative tests for tampering, sender
substitution, forwarding, replay, downgrade, invalid points and key rotation.

Requires Python 3.11+ and cryptography >= 50. No network access, no files written.
"""

import hashlib
import json

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

VERSION = 1
SUITE = "X25519-HKDF-SHA256-AES256GCM-Ed25519"
ALLOWED = {(VERSION, SUITE)}
SIGNATURE_CONTEXT = b"harbor-docx v1 signature\x00"
REPLAY_WINDOW = 600  # seconds a document stays acceptable
CLOCK_SKEW = 120  # seconds a sender's clock may be ahead
FIELDS = {"v": int, "suite": str, "kid": str, "from": str, "to": str, "doc": str, "ts": int, "epk": str}


class Rejected(Exception):
    """The recipient refused an envelope; the message says at which check."""


def raw(public_key) -> bytes:
    return public_key.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def canonical(value: dict) -> bytes:
    """Canonical JSON: sorted keys, no whitespace. Python sorts by code point, which equals the UTF-16
    order of RFC 8785 for ASCII keys, so non-ASCII keys are refused."""
    if not all(key.isascii() for key in value):
        raise ValueError("protocol keys must be ASCII")
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def derive(shared: bytes, epk: bytes, recipient_public: bytes, kid: str, sender: str, recipient: str):
    info = canonical({"from": sender, "kid": kid, "suite": SUITE, "to": recipient})
    okm = HKDF(hashes.SHA256(), 44, epk + recipient_public, info).derive(shared)
    return okm[:32], okm[32:]


def signed_bytes(header: bytes, ciphertext: bytes) -> bytes:
    return SIGNATURE_CONTEXT + len(header).to_bytes(4, "big") + header + ciphertext


class Directory:
    """Who is who. In production this is authenticated (signed, logged or verified out of band)."""

    def __init__(self) -> None:
        self.identity: dict[str, Ed25519PublicKey] = {}
        self.encryption: dict[str, tuple[str, X25519PublicKey]] = {}  # only the active kid is published

    def active_key(self, user: str) -> tuple[str, X25519PublicKey]:
        return self.encryption[user]


class User:
    def __init__(self, name: str, directory: Directory, signing_key: Ed25519PrivateKey | None = None) -> None:
        self.name = name
        self.directory = directory
        self.signing_key = signing_key or Ed25519PrivateKey.generate()
        self.keys: dict[str, X25519PrivateKey] = {}
        self.status: dict[str, str] = {}
        self.seen: dict[tuple[str, str], int] = {}
        directory.identity[name] = self.signing_key.public_key()

    def add_key(self, kid: str, key: X25519PrivateKey | None = None) -> None:
        for old in self.status:
            if self.status[old] == "active":
                self.status[old] = "decrypt-only"
        self.keys[kid] = key or X25519PrivateKey.generate()
        self.status[kid] = "active"
        self.directory.encryption[self.name] = (kid, self.keys[kid].public_key())

    def destroy(self, kid: str) -> None:
        if self.status.get(kid) == "active":
            raise ValueError("rotate before destroying the active key")
        del self.keys[kid]  # Python cannot wipe the object's memory; a KMS or HSM would destroy it
        self.status[kid] = "destroyed"

    def seal(self, recipient: str, doc: str, plaintext: bytes, ts: int,
             ephemeral: X25519PrivateKey | None = None, header_override: dict | None = None) -> dict:
        kid, recipient_public = self.directory.active_key(recipient)
        ephemeral = ephemeral or X25519PrivateKey.generate()
        epk = raw(ephemeral.public_key())
        key, nonce = derive(ephemeral.exchange(recipient_public), epk, raw(recipient_public), kid, self.name, recipient)
        header = {"v": VERSION, "suite": SUITE, "kid": kid, "from": self.name, "to": recipient,
                  "doc": doc, "ts": ts, "epk": epk.hex()}
        header.update(header_override or {})
        header_bytes = canonical(header)
        ciphertext = AESGCM(key).encrypt(nonce, plaintext, header_bytes)
        signature = self.signing_key.sign(signed_bytes(header_bytes, ciphertext))
        return {"header": header_bytes, "ciphertext": ciphertext, "signature": signature}

    def open(self, envelope: dict, now: int) -> bytes:
        header_bytes = envelope["header"]
        try:
            header = json.loads(header_bytes)
        except ValueError as error:
            raise Rejected("malformed header") from error
        if not isinstance(header, dict) or set(header) != set(FIELDS) or not all(
                isinstance(header[name], kind) for name, kind in FIELDS.items()):
            raise Rejected("malformed header")
        if canonical(header) != header_bytes:
            raise Rejected("header is not canonical")
        if len(header["epk"]) != 64 or not all(c in "0123456789abcdef" for c in header["epk"]):
            raise Rejected("malformed header")
        if (header.get("v"), header.get("suite")) not in ALLOWED:
            raise Rejected("version or suite not allowed")
        if header.get("to") != self.name:
            raise Rejected("addressed to another recipient")
        sender_key = self.directory.identity.get(header.get("from"))
        if sender_key is None:
            raise Rejected("unknown sender")
        try:
            sender_key.verify(envelope["signature"], signed_bytes(header_bytes, envelope["ciphertext"]))
        except InvalidSignature as error:
            raise Rejected("bad signature") from error
        ts, marker = header["ts"], (header["from"], header["doc"])
        if not now - REPLAY_WINDOW <= ts <= now + CLOCK_SKEW:
            raise Rejected("outside the replay window")
        self.seen = {k: v for k, v in self.seen.items() if v >= now - REPLAY_WINDOW}
        if marker in self.seen:
            raise Rejected("replayed document")
        private = self.keys.get(header["kid"])
        if private is None:
            raise Rejected("unknown or destroyed key")
        epk = bytes.fromhex(header["epk"])
        try:
            shared = private.exchange(X25519PublicKey.from_public_bytes(epk))
        except ValueError as error:  # all-zero shared secret from a low-order point (RFC 7748 Section 6.1)
            raise Rejected("invalid ephemeral key") from error
        key, nonce = derive(shared, epk, raw(private.public_key()), header["kid"], header["from"], self.name)
        try:
            plaintext = AESGCM(key).decrypt(nonce, envelope["ciphertext"], header_bytes)
        except InvalidTag as error:
            raise Rejected("decryption failed") from error
        self.seen[marker] = ts  # recorded only after every check succeeded
        return plaintext


def expect_reject(user: User, envelope: dict, now: int, reason: str) -> None:
    try:
        user.open(envelope, now)
    except Rejected as error:
        assert str(error) == reason, (str(error), reason)
        return
    raise AssertionError("expected rejection: " + reason)


def known_answer_tests() -> None:
    a = bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
    b = bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")
    alice, bob = X25519PrivateKey.from_private_bytes(a), X25519PrivateKey.from_private_bytes(b)
    assert raw(alice.public_key()).hex() == "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
    assert raw(bob.public_key()).hex() == "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"
    shared = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"  # RFC 7748 Section 6.1
    assert alice.exchange(bob.public_key()).hex() == shared == bob.exchange(alice.public_key()).hex()

    signer = Ed25519PrivateKey.from_private_bytes(
        bytes.fromhex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"))
    assert raw(signer.public_key()).hex() == "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
    assert signer.sign(b"").hex() == (
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46b"
        "d25bf5f0595bbe24655141438e7a100b")  # RFC 8032 Section 7.1, TEST 1

    okm = HKDF(hashes.SHA256(), 42, bytes.fromhex("000102030405060708090a0b0c"),
               bytes.fromhex("f0f1f2f3f4f5f6f7f8f9")).derive(b"\x0b" * 22)
    assert okm.hex() == ("3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf"
                         "34007208d5b887185865")  # RFC 5869 test case 1

    gcm = AESGCM(bytes(32))  # GCM specification, test cases 13 and 14 (256-bit zero key, zero IV)
    assert gcm.encrypt(bytes(12), b"", None).hex() == "530f8afbc74536b9a963b4f1c4cb738b"
    assert gcm.encrypt(bytes(12), bytes(16), None).hex() == (
        "cea7403d4d606b6e074ec5d3baf39d18" "d0d1c8a799996bf0265b98b5d48ab919")

    # RFC 8785 Sections 3.2.2 and 3.2.3: the sample input and its canonical form (its keys are ASCII)
    sample = json.loads(r'''{"numbers": [333333333.33333329, 1E30, 4.50, 2e-3, 0.000000000000000000000000001],
        "string": "\u20ac$\u000F\u000aA'\u0042\u0022\u005c\\\"\/", "literals": [null, true, false]}''')
    expected = ('{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],'
                r'''"string":"€$\u000f\nA'B\"\\\\\"/"}''')
    assert canonical(sample).decode() == expected
    print("known-answer tests: RFC 7748, RFC 8032, RFC 5869, GCM test cases 13 and 14, RFC 8785 canonical JSON")


def regression_vector() -> None:
    """Fixed keys (RFC 7748 Section 6.1) make the whole envelope reproducible: the lesson's numbers."""
    directory = Directory()
    ana = User("ana@harbor.example", directory)
    ben = User("ben@harbor.example", directory)
    ben.add_key("ben-v2", X25519PrivateKey.from_private_bytes(
        bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")))
    ephemeral = X25519PrivateKey.from_private_bytes(
        bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
    envelope = ana.seal("ben@harbor.example", "q3-report", b"Quarterly report v3", 1798761600, ephemeral)
    assert envelope["header"].decode() == (
        '{"doc":"q3-report","epk":"8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a",'
        '"from":"ana@harbor.example","kid":"ben-v2","suite":"X25519-HKDF-SHA256-AES256GCM-Ed25519",'
        '"to":"ben@harbor.example","ts":1798761600,"v":1}')
    key, nonce = derive(bytes.fromhex("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"),
                        bytes.fromhex("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"),
                        bytes.fromhex("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"),
                        "ben-v2", "ana@harbor.example", "ben@harbor.example")
    assert (key + nonce).hex() == ("9c84e978b597145d32c6be0d0328c962e8008b9366779e78e62ca19f001c48f9"
                                   "9147ba45cf828cebdf8c19f0")
    assert envelope["ciphertext"].hex() == "e3bfd328d7f13064182c2f58cab937e378c139a5b6e8f5fa5059acdc13684473a465a4"
    assert len(envelope["header"]) + len(envelope["ciphertext"]) + len(envelope["signature"]) == 329
    assert ben.open(envelope, now=1798761660) == b"Quarterly report v3"
    print("regression vector: header 230 bytes, ciphertext 35 bytes, signature 64 bytes, envelope 329 bytes")


def flip(data: bytes, index: int) -> bytes:
    return data[:index] + bytes([data[index] ^ 1]) + data[index + 1:]


def negative_tests() -> None:
    directory = Directory()
    ana = User("ana@harbor.example", directory)
    ben = User("ben@harbor.example", directory)
    carol = User("carol@harbor.example", directory)
    mallory = User("mallory@harbor.example", directory)  # a registered user who turns malicious
    for user, kid in ((ben, "ben-v1"), (carol, "carol-v1"), (mallory, "mallory-v1")):
        user.add_key(kid)
    now = 1798761600
    good = ana.seal("ben@harbor.example", "q3-report", b"Quarterly report v3", now)

    header = json.loads(good["header"])
    header["doc"] = "q4-report"
    expect_reject(ben, dict(good, header=canonical(header)), now, "bad signature")
    expect_reject(ben, dict(good, ciphertext=flip(good["ciphertext"], 0)), now, "bad signature")
    expect_reject(ben, dict(good, signature=flip(good["signature"], 5)), now, "bad signature")
    expect_reject(ben, dict(good, header=good["header"].replace(b",", b", ", 1)), now, "header is not canonical")

    # sender-key: Mallory re-signs Ana's envelope under her own name; the key derivation binds the sender
    claimed = json.loads(good["header"])
    claimed["from"] = "mallory@harbor.example"
    claimed_bytes = canonical(claimed)
    resigned = {"header": claimed_bytes, "ciphertext": good["ciphertext"],
                "signature": mallory.signing_key.sign(signed_bytes(claimed_bytes, good["ciphertext"]))}
    expect_reject(ben, resigned, now, "decryption failed")
    # Mallory signs with her own key but keeps Ana's name
    forged = dict(good, signature=mallory.signing_key.sign(signed_bytes(good["header"], good["ciphertext"])))
    expect_reject(ben, forged, now, "bad signature")

    expect_reject(carol, good, now, "addressed to another recipient")  # Ben forwards Ana's envelope to Carol
    old = ana.seal("ben@harbor.example", "q2-report", b"Quarterly report v2", now - 3600)
    expect_reject(ben, old, now, "outside the replay window")
    downgraded = ana.seal("ben@harbor.example", "q3-legacy", b"x", now,
                          header_override={"suite": "X25519-HKDF-SHA256-AES128CBC-Ed25519"})
    expect_reject(ben, downgraded, now, "version or suite not allowed")
    low_order = ana.seal("ben@harbor.example", "q3-zero", b"x", now, header_override={"epk": "00" * 32})
    expect_reject(ben, low_order, now, "invalid ephemeral key")

    assert ben.open(good, now + 30) == b"Quarterly report v3"
    expect_reject(ben, good, now + 60, "replayed document")
    print("negative tests: tampering, sender substitution, forwarding, replay, downgrade and invalid points are rejected")


def rotation_tests() -> None:
    directory = Directory()
    ana = User("ana@harbor.example", directory)
    ben = User("ben@harbor.example", directory)
    now = 1798761600
    ben.add_key("ben-v1")
    first = ana.seal("ben@harbor.example", "doc-1", b"sent to version 1", now)
    third = ana.seal("ben@harbor.example", "doc-3", b"also sent to version 1", now)
    ben.add_key("ben-v2")  # rotation: v2 is active, v1 becomes decrypt-only
    assert ben.status == {"ben-v1": "decrypt-only", "ben-v2": "active"}
    second = ana.seal("ben@harbor.example", "doc-2", b"sent to version 2", now)
    assert json.loads(second["header"])["kid"] == "ben-v2"
    assert ben.open(first, now) == b"sent to version 1"
    assert ben.open(second, now) == b"sent to version 2"
    ben.destroy("ben-v1")
    expect_reject(ben, third, now, "unknown or destroyed key")
    print("rotation tests: new documents use ben-v2, ben-v1 decrypts until destroyed, then its documents are unreadable")


def metadata_check() -> None:
    # Why the header carries no plaintext hash: a guessable document is confirmed by anyone who sees it
    digest = hashlib.sha256(b"Quarterly report v3").hexdigest()
    assert digest == "149ec59a9f969631e55fca6b5fa6fca67f87d1a6d3f8470997a429816ddf2939"
    guesses = ["Quarterly report v%d" % n for n in range(1, 10)]
    assert [g for g in guesses if hashlib.sha256(g.encode()).hexdigest() == digest] == ["Quarterly report v3"]
    print("metadata check: a plaintext hash in the header lets an observer confirm a guess")


def main() -> None:
    known_answer_tests()
    regression_vector()
    negative_tests()
    rotation_tests()
    metadata_check()
    print("PASS crypto-advanced-capstone")


if __name__ == "__main__":
    main()
