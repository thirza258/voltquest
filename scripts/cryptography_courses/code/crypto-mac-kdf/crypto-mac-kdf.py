"""crypto-mac-kdf companion: message authentication and key derivation with vetted libraries.

HMAC-SHA-256 (hmac, RFC 2104 / FIPS 198-1), HKDF-SHA-256 (cryptography, RFC 5869), PBKDF2-HMAC-SHA-256
(hashlib, RFC 8018) and Argon2id (cryptography, RFC 9106), each checked against its published test
vectors, followed by a small password-verification demo at the OWASP Password Storage Cheat Sheet
settings (Argon2id m = 19 MiB, t = 2, p = 1; PBKDF2-HMAC-SHA-256 with 600,000 iterations).

Requires Python 3.11+ and cryptography 50+ (pip install 'cryptography>=50'). No network, no files.
Run: python3 crypto-mac-kdf.py
"""
import hashlib
import hmac
import secrets

from cryptography.exceptions import InvalidKey
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id
from cryptography.hazmat.primitives.kdf.hkdf import HKDF, HKDFExpand

# --- 1. HMAC-SHA-256: RFC 4231 test cases 1, 2, 6 and 7 ----------------------------------------------
RFC4231 = [
    ("0b" * 20, b"Hi There".hex(), "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"),
    ("4a656665", b"what do ya want for nothing?".hex(),
     "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"),
    ("aa" * 131, b"Test Using Larger Than Block-Size Key - Hash Key First".hex(),
     "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"),
    ("aa" * 131, (b"This is a test using a larger than block-size key and a larger than block-size data. "
                  b"The key needs to be hashed before being used by the HMAC algorithm.").hex(),
     "9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2"),
]
for key_hex, message_hex, expected in RFC4231:
    tag = hmac.new(bytes.fromhex(key_hex), bytes.fromhex(message_hex), hashlib.sha256).hexdigest()
    assert tag == expected, "RFC 4231 vector failed"
print("HMAC-SHA-256 matches RFC 4231 test cases 1, 2, 6 and 7")


def verify_tag(key: bytes, message: bytes, received: bytes) -> bool:
    """Recompute the tag and compare in constant time (never with ==)."""
    expected = hmac.new(key, message, hashlib.sha256).digest()
    return hmac.compare_digest(expected, received)


mac_key = secrets.token_bytes(32)                     # 256-bit random MAC key from the OS CSPRNG
order = b"amount=100&to=alice"
order_tag = hmac.new(mac_key, order, hashlib.sha256).digest()
assert verify_tag(mac_key, order, order_tag)
assert not verify_tag(mac_key, b"amount=900&to=mallory", order_tag)
assert not verify_tag(mac_key, order, order_tag[:-1] + bytes([order_tag[-1] ^ 1]))
print("A changed message or a changed tag is rejected by the constant-time check")

# The course's lab values (key 'teaching-key' is a teaching value, never a real key).
assert hashlib.sha256(b"teaching-key" + order).hexdigest() == \
    "f2f301a2141e806da6a8feba4b0d5e94059a0ceaf2630add0ebac3cd0a5ad372"   # naive SHA-256(K || m)
assert hmac.new(b"teaching-key", order, hashlib.sha256).hexdigest() == \
    "93331b0b4ce9c2653c8c9bcfcb5221bec340662e5224beed5e0c7e4d1bb8b34e"   # HMAC-SHA-256(K, m)

# --- 2. HKDF-SHA-256: RFC 5869 test case 1 -------------------------------------------------------------
ikm = bytes.fromhex("0b" * 22)
salt = bytes.fromhex("000102030405060708090a0b0c")
info = bytes.fromhex("f0f1f2f3f4f5f6f7f8f9")
okm = HKDF(algorithm=hashes.SHA256(), length=42, salt=salt, info=info).derive(ikm)
assert okm.hex() == "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"

prk = hmac.new(salt, ikm, hashlib.sha256).digest()           # extract, written out with hmac
assert prk.hex() == "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5"
assert HKDFExpand(algorithm=hashes.SHA256(), length=42, info=info).derive(prk) == okm
print("HKDF-SHA-256 matches RFC 5869 test case 1 (PRK and OKM)")

# One secret, several purposes: distinct info strings give independent keys.
shared_secret = secrets.token_bytes(32)
session_salt = secrets.token_bytes(32)
keys = {
    purpose: HKDF(algorithm=hashes.SHA256(), length=32, salt=session_salt,
                  info=b"larkspur-sync v1 " + purpose).derive(shared_secret)
    for purpose in (b"client->server", b"server->client", b"confirm")
}
assert len(set(keys.values())) == 3
print("Three purpose-bound 32-byte keys derived from one shared secret")

# --- 3. PBKDF2-HMAC-SHA-256: RFC 7914 section 11 vectors -------------------------------------------------
assert hashlib.pbkdf2_hmac("sha256", b"passwd", b"salt", 1, 64).hex() == (
    "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc"
    "49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783")
assert hashlib.pbkdf2_hmac("sha256", b"Password", b"NaCl", 80000, 64).hex() == (
    "4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56"
    "a1d425a1225833549adb841b51c9b3176a272bdebba1d078478f62b397f33c8d")
print("PBKDF2-HMAC-SHA-256 matches both RFC 7914 vectors")

# --- 4. Argon2id: RFC 9106 section 5.3 vector (with secret and associated data) --------------------------
rfc9106 = Argon2id(salt=b"\x02" * 16, length=32, iterations=3, lanes=4, memory_cost=32,
                   ad=b"\x04" * 12, secret=b"\x03" * 8).derive(b"\x01" * 32)
assert rfc9106.hex() == "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659"
print("Argon2id matches the RFC 9106 test vector")

# --- 5. Password verification demo (fictional Larkspur Library portal) ------------------------------------
OWASP_ARGON2ID = {"iterations": 2, "lanes": 1, "memory_cost": 19456}     # t = 2, p = 1, m = 19 MiB
PBKDF2_ITERATIONS = 600_000


def hash_password(password: str, params=OWASP_ARGON2ID) -> str:
    """Return a PHC string: algorithm, version, parameters, random 16-byte salt and 32-byte hash."""
    kdf = Argon2id(salt=secrets.token_bytes(16), length=32, **params)
    return kdf.derive_phc_encoded(password.encode("utf-8"))


def check_password(password: str, phc: str) -> bool:
    try:
        Argon2id.verify_phc_encoded(password.encode("utf-8"), phc)   # constant-time inside the library
        return True
    except InvalidKey:
        return False


def needs_rehash(phc: str, params=OWASP_ARGON2ID) -> bool:
    fields = dict(item.split("=") for item in phc.split("$")[3].split(","))
    return (int(fields["m"]), int(fields["t"]), int(fields["p"])) < \
        (params["memory_cost"], params["iterations"], params["lanes"])


password = "correct horse battery staple"            # 28 characters: meets the 15-character minimum
record = hash_password(password)
assert record.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
assert check_password(password, record)
assert not check_password("correct horse battery stapler", record)
assert hash_password(password) != record             # a fresh salt gives a different record
print("Argon2id PHC record:", record.split("$")[3], "- right password accepted, wrong one rejected")

legacy = hash_password(password, {"iterations": 1, "lanes": 1, "memory_cost": 8192})
assert check_password(password, legacy) and needs_rehash(legacy)
upgraded = hash_password(password)                    # rehash at the next successful login
assert not needs_rehash(upgraded)
print("Legacy record (m=8192,t=1) upgraded to", upgraded.split("$")[3])

# PBKDF2 alternative for FIPS 140 environments: store iterations and salt with the hash.
pbkdf2_salt = secrets.token_bytes(16)
stored = hashlib.pbkdf2_hmac("sha256", password.encode(), pbkdf2_salt, PBKDF2_ITERATIONS, 32)
attempt = hashlib.pbkdf2_hmac("sha256", password.encode(), pbkdf2_salt, PBKDF2_ITERATIONS, 32)
assert hmac.compare_digest(stored, attempt)
print("PBKDF2-HMAC-SHA-256 with", PBKDF2_ITERATIONS, "iterations verified with compare_digest")

print("PASS crypto-mac-kdf")
