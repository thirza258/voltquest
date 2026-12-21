"""crypto-key-management companion: key generation, envelope encryption, rotation and nonce budgets.

Keys come from the operating-system CSPRNG (secrets). Data keys are wrapped with AES Key Wrap
(RFC 3394 / NIST SP 800-38F) and data is encrypted with AES-256-GCM (NIST SP 800-38D), both from pyca
cryptography and both checked against published vectors first. The key-state policy follows NIST
SP 800-57 Part 1 Rev. 5; the in-memory "KMS" below stands in for an HSM or cloud KMS and is a teaching
model, not a key store.

Requires Python 3.11+ and cryptography 50+ (pip install 'cryptography>=50'). No network, no files.
Run: python3 crypto-key-management.py
"""
import math
import secrets
from datetime import date

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.keywrap import InvalidUnwrap, aes_key_unwrap, aes_key_wrap

# --- 1. Known-answer tests ----------------------------------------------------------------------------
kek_kat = bytes.fromhex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")
dek_kat = bytes.fromhex("00112233445566778899aabbccddeeff000102030405060708090a0b0c0d0e0f")
wrapped_kat = aes_key_wrap(kek_kat, dek_kat)
assert wrapped_kat.hex() == ("28c9f404c4b810f4cbccb35cfb87f8263f5786e2"
                             "d80ed326cbc7f0e71a99f43bfb988b9b7a02dd21")       # RFC 3394 section 4.6
assert aes_key_unwrap(kek_kat, wrapped_kat) == dek_kat
print("AES Key Wrap matches RFC 3394 section 4.6 (256-bit KEK, 256-bit key data)")

# NIST CAVP gcmEncryptExtIV256.rsp, [Keylen = 256] [IVlen = 96] [PTlen = 128] [AADlen = 128], Count = 0
cavp = AESGCM(bytes.fromhex("92e11dcdaa866f5ce790fd24501f92509aacf4cb8b1339d50c9c1240935dd08b"))
sealed = cavp.encrypt(bytes.fromhex("ac93a1a6145299bde902f21a"), bytes.fromhex("2d71bcfa914e4ac045b2aa60955fad24"),
                      bytes.fromhex("1e0889016f67601c8ebea4943bc23ad6"))
assert sealed.hex() == "8995ae2e6df3dbf96fac7b7137bae67f" + "eca5aa77d51d4a0a14d9c51e1da474ab"   # CT || Tag
print("AES-256-GCM matches the NIST CAVP vector (ciphertext and tag)")

# --- 2. Key generation ----------------------------------------------------------------------------------
dek = secrets.token_bytes(32)                       # 256-bit AES key from the OS CSPRNG
assert len(dek) == 32
print("Generated a 256-bit data key; 32 random bytes carry", "%.2f" % (32 * math.log2(256)), "bits")
print("For comparison, 8 random lowercase letters carry", "%.2f" % (8 * math.log2(26)), "bits")


# --- 3. Envelope encryption with KEK versions -------------------------------------------------------------
class TeachingKms:
    """Holds KEK versions in memory. A real KMS or HSM never returns KEK bytes to the caller."""

    def __init__(self):
        self._keks = {}
        self.active = None

    def create_version(self, kid):
        self._keks[kid] = secrets.token_bytes(32)
        self.active = kid

    def wrap(self, dek_bytes):
        return self.active, aes_key_wrap(self._keks[self.active], dek_bytes)

    def unwrap(self, kid, wrapped):
        return aes_key_unwrap(self._keks[kid], wrapped)

    def destroy(self, kid):
        del self._keks[kid]


kms = TeachingKms()
kms.create_version("kek-2026-1")


def encrypt_document(document: bytes, doc_id: str) -> dict:
    dek_bytes = AESGCM.generate_key(bit_length=256)
    nonce = secrets.token_bytes(12)
    aad = ("fernhill-docs v1|" + doc_id).encode()          # binds the ciphertext to its document id
    kid, wrapped = kms.wrap(dek_bytes)
    return {"doc": doc_id, "kid": kid, "wrapped": wrapped, "nonce": nonce,
            "ciphertext": AESGCM(dek_bytes).encrypt(nonce, document, aad)}


def decrypt_document(record: dict) -> bytes:
    dek_bytes = kms.unwrap(record["kid"], record["wrapped"])
    aad = ("fernhill-docs v1|" + record["doc"]).encode()
    return AESGCM(dek_bytes).decrypt(record["nonce"], record["ciphertext"], aad)


records = [encrypt_document(b"Lab result for patient 001 (fictional)", "doc-001"),
           encrypt_document(b"Discharge letter for patient 002 (fictional)", "doc-002")]
assert decrypt_document(records[0]).startswith(b"Lab result")

tampered = dict(records[0], wrapped=bytes([records[0]["wrapped"][0] ^ 1]) + records[0]["wrapped"][1:])
try:
    decrypt_document(tampered)
    raise AssertionError("a tampered wrapped key must not unwrap")
except InvalidUnwrap:
    pass
moved = dict(records[0], doc="doc-002")                    # ciphertext copied to another document id
try:
    decrypt_document(moved)
    raise AssertionError("a moved ciphertext must fail authentication")
except InvalidTag:
    pass
print("Envelope encryption: tampered wrapped key and moved ciphertext are both rejected")

# KEK rotation: re-wrap the small data keys, leave the bulk ciphertext untouched.
kms.create_version("kek-2026-2")
for record in records:
    dek_bytes = kms.unwrap(record["kid"], record["wrapped"])
    record["kid"], record["wrapped"] = kms.wrap(dek_bytes)
kms.destroy("kek-2026-1")                                  # only after every DEK has been re-wrapped
assert all(record["kid"] == "kek-2026-2" for record in records)
assert decrypt_document(records[1]).startswith(b"Discharge letter")
print("KEK rotated to kek-2026-2: data keys re-wrapped, old KEK destroyed, documents still readable")


# --- 4. Key-state policy (the course exercise in Python) ---------------------------------------------------
def key_action(key: dict, today: str) -> str:
    try:
        start, now = date.fromisoformat(key["activated"]), date.fromisoformat(today)
    except ValueError:
        return "invalid"
    period, retention = key["cryptoperiodDays"], key["retentionDays"]
    if not isinstance(period, int) or not isinstance(retention, int) or period < 1 or retention < period:
        return "invalid"
    if now < start:
        return "invalid"
    if key["compromised"]:
        return "revoked"
    age = (now - start).days
    if age < period:
        return "use"
    if age < retention:
        return "decrypt-only" if key.get("successor") else "rotate"
    return "destroy"


policy = {"cryptoperiodDays": 90, "retentionDays": 365}
inventory = [
    ({"activated": "2025-12-10", "compromised": False, "successor": "orders-v2"}, "destroy"),
    ({"activated": "2026-09-06", "compromised": False, "successor": "orders-v5"}, "decrypt-only"),
    ({"activated": "2026-12-05", "compromised": False, "successor": None}, "use"),
    ({"activated": "2026-09-01", "compromised": False, "successor": None}, "rotate"),
    ({"activated": "2026-11-02", "compromised": True, "successor": None}, "revoked"),
]
for key, expected in inventory:
    assert key_action(dict(policy, **key), "2026-12-20") == expected
assert key_action(dict(policy, activated="2026-01-01", compromised=False, successor=None), "2026-02-30") == "invalid"
print("Key-state policy reproduces the lesson 3 table for 2026-12-20")


# --- 5. Nonces: a deterministic counter construction and a random-nonce budget ------------------------------
class CounterNonces:
    """SP 800-38D section 8.2.1: 4-byte fixed field (device id) || 8-byte invocation counter."""

    def __init__(self, device_id: int, limit: int = 2**64):
        self.fixed = device_id.to_bytes(4, "big")
        self.counter = 0
        self.limit = limit

    def next(self) -> bytes:
        if self.counter >= self.limit:
            raise RuntimeError("counter exhausted: rotate the key")
        nonce = self.fixed + self.counter.to_bytes(8, "big")
        self.counter += 1          # a real system persists the counter before using the nonce
        return nonce


nonces = CounterNonces(device_id=1)
issued = [nonces.next() for _ in range(6)]
assert issued[5].hex() == "000000010000000000000005" and len(set(issued)) == 6
print("Counter nonce for device 1, message 5:", issued[5].hex())


class RandomNonceBudget:
    """SP 800-38D section 8.3: at most 2**32 encryptions per key with random 96-bit nonces."""

    def __init__(self, limit: int = 2**32):
        self.used = 0
        self.limit = limit

    def next(self) -> bytes:
        if self.used >= self.limit:
            raise RuntimeError("random-nonce budget spent: rotate the key")
        self.used += 1
        return secrets.token_bytes(12)


small = RandomNonceBudget(limit=3)          # a tiny budget so the demo reaches it
for _ in range(3):
    small.next()
try:
    small.next()
    raise AssertionError("the budget must stop the fourth encryption")
except RuntimeError:
    pass
days = 2**32 / 50_000_000
assert 85 < days < 86
print("At 50,000,000 messages per day the 2^32 budget lasts %.1f days; collision bound at 2^32: 2^%d"
      % (days, 2 * 32 - 97))

print("PASS crypto-key-management")
