"""crypto-intermediate-capstone companion: an end-to-end secure messaging prototype.

EDUCATIONAL PROTOTYPE - NOT PRODUCTION SECURITY. It uses vetted primitives from pyca cryptography
(Ed25519, X25519, HKDF-SHA-256, AES-256-GCM) and checks them against published vectors, but the
protocol around them has not been analysed or audited. It has no asynchronous prekeys, no multi-device
support, no Diffie-Hellman ratchet (so no post-compromise security) and no metadata protection.
For production designs see the Signal protocol specifications (https://signal.org/docs/) and
MLS, RFC 9420; this prototype is not equivalent to either.

Flow: Ed25519 identities -> signed ephemeral X25519 handshake over the transcript -> HKDF keys per
direction plus a confirmation key -> AES-256-GCM envelopes with counter nonces and the header as
associated data -> a symmetric HMAC ratchet that rotates keys every few messages -> receiver checks
for tampering, replay, reordering and impersonation.

Requires Python 3.11+ and cryptography 50+ (pip install 'cryptography>=50'). No network, no files.
Run: python3 crypto-intermediate-capstone.py
"""
import hashlib
import hmac
import struct

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

RAW = serialization.Encoding.Raw, serialization.PublicFormat.Raw
LABEL = b"vq-msg-v1"


def hkdf(ikm, salt, info, length=32):
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


# --- 1. Known-answer tests ------------------------------------------------------------------------------
a_kat = X25519PrivateKey.from_private_bytes(bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
b_kat = X25519PrivateKey.from_private_bytes(bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"))
a_pub, b_pub = a_kat.public_key().public_bytes(*RAW), b_kat.public_key().public_bytes(*RAW)
assert a_pub.hex() == "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
assert b_pub.hex() == "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"
k_kat = a_kat.exchange(b_kat.public_key())
assert k_kat.hex() == "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"     # RFC 7748 6.1

ed_kat = Ed25519PrivateKey.from_private_bytes(bytes.fromhex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"))
assert ed_kat.sign(b"").hex() == ("e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155"
                                  "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b")  # RFC 8032 7.1

assert hkdf(bytes.fromhex("0b" * 22), bytes.fromhex("000102030405060708090a0b0c"),
            bytes.fromhex("f0f1f2f3f4f5f6f7f8f9"), 42).hex() == \
    "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"      # RFC 5869 A.1

gcm = AESGCM(bytes.fromhex("92e11dcdaa866f5ce790fd24501f92509aacf4cb8b1339d50c9c1240935dd08b"))
assert gcm.encrypt(bytes.fromhex("ac93a1a6145299bde902f21a"), bytes.fromhex("2d71bcfa914e4ac045b2aa60955fad24"),
                   bytes.fromhex("1e0889016f67601c8ebea4943bc23ad6")).hex() == \
    "8995ae2e6df3dbf96fac7b7137bae67f" "eca5aa77d51d4a0a14d9c51e1da474ab"                     # NIST CAVP GCM
print("Known-answer tests pass: RFC 7748, RFC 8032, RFC 5869 and NIST CAVP AES-256-GCM")

# The course's lesson 3 derivation, reproduced from the RFC 7748 shared secret.
kat_transcript = LABEL + b"|alice|bob|" + a_pub.hex().encode() + b"|" + b_pub.hex().encode()
kat_salt = hashlib.sha256(kat_transcript).digest()
assert kat_salt.hex() == "38249f19efcd37f436bb8823e6732053c3d7605742f500e95d20313b1cb254a1"
assert hkdf(k_kat, kat_salt, LABEL + b" alice->bob").hex() == \
    "d56a677f0f419a39834179c4d874dadacb1e64a80404d4e411858d6ae7a8ab7e"
assert hkdf(k_kat, kat_salt, LABEL + b" bob->alice").hex() == \
    "f937b15f6903c518f565092e1cc0733850734ba91b8332d107d252cf7eb3e8bf"
print("Lesson 3 session keys reproduced from the RFC 7748 shared secret")


# --- 2. Identities and the signed handshake -------------------------------------------------------------
class Party:
    def __init__(self, name: str):
        self.name = name.encode()
        self.identity = Ed25519PrivateKey.generate()
        self.ephemeral = None

    def identity_public(self):
        return self.identity.public_key()

    def fingerprint(self) -> str:
        """A safety number to compare out of band (here: first 10 bytes of SHA-256 of the public key)."""
        return hashlib.sha256(self.identity_public().public_bytes(*RAW)).hexdigest()[:20]

    def new_share(self) -> bytes:
        self.ephemeral = X25519PrivateKey.generate()
        return self.ephemeral.public_key().public_bytes(*RAW)


def transcript(initiator: bytes, responder: bytes, share_i: bytes, share_r: bytes) -> bytes:
    return LABEL + b"|" + initiator + b"|" + responder + b"|" + share_i.hex().encode() + b"|" + share_r.hex().encode()


def finish_handshake(me: Party, peer_identity, peer_share: bytes, view: bytes, peer_signature: bytes, initiator: bool):
    """Verify the peer's signature over the transcript, then derive and return the session keys."""
    peer_identity.verify(peer_signature, view)                     # raises InvalidSignature on failure
    secret = me.ephemeral.exchange(X25519PublicKey.from_public_bytes(peer_share))
    if secret == bytes(32):
        raise ValueError("all-zero shared secret")
    me.ephemeral = None                                            # erase the ephemeral key: forward secrecy
    salt = hashlib.sha256(view).digest()
    k_ab, k_ba = hkdf(secret, salt, LABEL + b" alice->bob"), hkdf(secret, salt, LABEL + b" bob->alice")
    confirm_key = hkdf(secret, salt, LABEL + b" confirm")
    send, receive = (k_ab, k_ba) if initiator else (k_ba, k_ab)
    # Role-bound confirmation MACs: each side proves it holds the keys; neither MAC can be reflected.
    confirm = {role: hmac.new(confirm_key, role + b"|" + view, hashlib.sha256).digest() for role in (b"alice", b"bob")}
    return {"send": send, "receive": receive, "confirm": confirm}


alice, bob = Party("alice"), Party("bob")
# Out of band, each side records the other's identity key after comparing fingerprints.
trusted = {b"alice": alice.identity_public(), b"bob": bob.identity_public()}
print("Safety numbers compared out of band:", alice.fingerprint(), bob.fingerprint())

share_a, share_b = alice.new_share(), bob.new_share()
view = transcript(b"alice", b"bob", share_a, share_b)
sig_a, sig_b = alice.identity.sign(view), bob.identity.sign(view)
keys_a = finish_handshake(alice, trusted[b"bob"], share_b, view, sig_b, initiator=True)
keys_b = finish_handshake(bob, trusted[b"alice"], share_a, view, sig_a, initiator=False)
assert hmac.compare_digest(keys_a["confirm"][b"bob"], keys_b["confirm"][b"bob"])        # Alice checks Bob's MAC
assert hmac.compare_digest(keys_b["confirm"][b"alice"], keys_a["confirm"][b"alice"])    # Bob checks Alice's MAC
assert keys_a["confirm"][b"alice"] != keys_a["confirm"][b"bob"]                       # a reflected MAC fails
assert keys_a["send"] == keys_b["receive"] and keys_a["receive"] == keys_b["send"]
assert keys_a["send"] != keys_a["receive"]
print("Handshake: signatures verified, keys confirmed, one key per direction, ephemeral keys erased")

# Impersonation: Mallory signs with her own identity key while claiming to be Bob.
mallory = Party("mallory")
alice.new_share()
fake_share = mallory.new_share()
fake_view = transcript(b"alice", b"bob", alice.ephemeral.public_key().public_bytes(*RAW), fake_share)
try:
    finish_handshake(alice, trusted[b"bob"], fake_share, fake_view, mallory.identity.sign(fake_view), True)
    raise AssertionError("impersonation must fail")
except InvalidSignature:
    print("Impersonation: Mallory's signature does not verify under Bob's identity key; no keys derived")


# --- 3. Envelopes with counters, AAD and a symmetric ratchet --------------------------------------------
class Channel:
    """One direction of a conversation. The key ratchets every `rotate_every` messages."""

    def __init__(self, chain_key: bytes, sender: bytes, recipient: bytes, fixed: int, rotate_every: int = 2):
        self.chain_key = chain_key
        self.sender, self.recipient = sender, recipient
        self.fixed = struct.pack(">I", fixed)           # distinct fixed field per direction
        self.rotate_every = rotate_every
        self.epoch, self.counter = 0, 0
        self.message_key = self._next_message_key()

    def _next_message_key(self) -> bytes:
        message_key = hmac.new(self.chain_key, b"\x01", hashlib.sha256).digest()
        self.chain_key = hmac.new(self.chain_key, b"\x02", hashlib.sha256).digest()   # old chain key is gone
        return message_key

    def header(self, epoch: int, counter: int) -> bytes:
        return LABEL + b"|" + self.sender + b"|" + self.recipient + b"|" + struct.pack(">IQ", epoch, counter)

    def seal(self, text: str) -> dict:
        if self.counter == self.rotate_every:           # rotate: new epoch, new message key, counter restarts
            self.epoch, self.counter = self.epoch + 1, 0
            self.message_key = self._next_message_key()
        header = self.header(self.epoch, self.counter)
        nonce = self.fixed + struct.pack(">Q", self.counter)
        envelope = {"epoch": self.epoch, "counter": self.counter, "nonce": nonce, "header": header,
                    "sealed": AESGCM(self.message_key).encrypt(nonce, text.encode(), header)}
        self.counter += 1
        return envelope


class Receiver:
    def __init__(self, chain_key: bytes, sender: bytes, recipient: bytes, fixed: int, rotate_every: int = 2):
        self.mirror = Channel(chain_key, sender, recipient, fixed, rotate_every)
        self.keys = {0: self.mirror.message_key}
        self.last = (0, -1)                              # highest (epoch, counter) accepted

    def key_for(self, epoch: int) -> bytes:
        while max(self.keys) < epoch and epoch <= max(self.keys) + 1:
            self.keys[max(self.keys) + 1] = self.mirror._next_message_key()
        return self.keys.get(epoch)

    def open(self, env: dict) -> str:
        position = (env["epoch"], env["counter"])
        if position <= self.last:
            raise ValueError("rejected: replayed or reordered (counter not newer)")
        key = self.key_for(env["epoch"])
        header = self.mirror.header(*position)
        nonce = self.mirror.fixed + struct.pack(">Q", env["counter"])
        if key is None or env["header"] != header or env["nonce"] != nonce:
            raise ValueError("rejected")
        try:
            text = AESGCM(key).decrypt(nonce, env["sealed"], header).decode()
        except InvalidTag:
            raise ValueError("rejected") from None       # one generic error for every failure
        self.last = position
        for old in [e for e in self.keys if e < env["epoch"]]:
            del self.keys[old]                          # erase keys of finished epochs
        return text


send = Channel(keys_a["send"], b"alice", b"bob", fixed=0)
recv = Receiver(keys_b["receive"], b"alice", b"bob", fixed=0)
messages = ["Hi Bob", "Meet at 10", "Bring the report"]
envelopes = [send.seal(m) for m in messages]
assert [(e["epoch"], e["counter"]) for e in envelopes] == [(0, 0), (0, 1), (1, 0)]   # rotation after 2
assert [len(e["sealed"]) for e in envelopes] == [22, 26, 32]                          # message + 16-byte tag
assert [recv.open(e) for e in envelopes] == messages
print("Three envelopes accepted in order; keys rotated once, after the second message")


def expect_rejected(env, why):
    try:
        recv.open(env)
        raise AssertionError(why + " must be rejected")
    except ValueError:
        print("Rejected:", why)


expect_rejected(envelopes[1], "replay of message 2")
late = send.seal("Report sent")
early = send.seal("Thanks")
assert recv.open(early) == "Thanks"
expect_rejected(late, "message delivered out of order")
fresh = send.seal("See you")
expect_rejected(dict(fresh, sealed=bytes([fresh["sealed"][0] ^ 1]) + fresh["sealed"][1:]), "flipped ciphertext bit")
expect_rejected(dict(fresh, header=fresh["header"].replace(b"|bob|", b"|eve|")), "modified header")
assert recv.open(fresh) == "See you"                    # the untouched envelope still opens

# Reflection: the attacker hands Bob his own first message to Alice, relabelled as Alice -> Bob counter 0.
# A fresh receiver (no counter history) still rejects it, because each direction has its own key.
reflected = Channel(keys_b["send"], b"bob", b"alice", fixed=1).seal("Hi Alice")
fresh_recv = Receiver(keys_b["receive"], b"alice", b"bob", fixed=0)
relabelled = dict(reflected, header=fresh_recv.mirror.header(0, 0), nonce=fresh_recv.mirror.fixed + bytes(8))
try:
    fresh_recv.open(relabelled)
    raise AssertionError("a reflected message must be rejected")
except ValueError:
    print("Rejected: Bob's own message reflected back to him (different key per direction)")

print("PASS crypto-intermediate-capstone")
