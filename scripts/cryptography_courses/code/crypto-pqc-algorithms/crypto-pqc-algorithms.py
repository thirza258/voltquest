"""ML-KEM, ML-DSA and a hybrid X25519 + ML-KEM-768 key exchange (VoltQuest course crypto-pqc-algorithms).

Production-oriented: every operation uses pyca/cryptography (>= 50), whose ML-KEM and ML-DSA come from
its OpenSSL backend. Self-checks:
  - NIST ACVP key-generation vectors (ACVP-Server gen-val/json-files, ML-KEM-keyGen-FIPS203 and
    ML-DSA-keyGen-FIPS204, test case tcId 26): the published seeds must give the published keys,
    compared here by their SHA-256 digests so that the file stays short;
  - RFC 7748 Section 6.1 (X25519) and RFC 5869 test case 1 (HKDF-SHA-256);
  - FIPS 203 / FIPS 204 size tables, implicit rejection, hedged signing and context strings.
pyca/cryptography 50 does not provide SLH-DSA or ML-KEM-512, so FIPS 205 sizes are checked from the
parameter table only.

Run: python3 crypto-pqc-algorithms.py   (no network, writes no files)
"""
import hashlib

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import mldsa, mlkem, x25519
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

LABEL = b"hybrid-demo-v1"


def acvp_keygen_vectors():
    # ML-KEM-768 keyGen, tcId 26: seed = d ‖ z; SHA-256 of the published 1184-byte encapsulation key.
    d = bytes.fromhex("662F991D44C84D2580DD89393968EC2DDD33B905195C3596EC5293CD714F78CB")
    z = bytes.fromhex("C843F5583D31B7593C28859DA3A127764D124352B6A7CC5B87D74FFC22894E05")
    ek = mlkem.MLKEM768PrivateKey.from_seed_bytes(d + z).public_key().public_bytes_raw()
    assert hashlib.sha256(ek).hexdigest() == "1d36fae0368a910719b0a7f18524d0c4d4bad9f531a6b83d1b61ad2c37e1b165"
    # ML-DSA-65 keyGen, tcId 26: 32-byte seed; SHA-256 of the published 1952-byte public key.
    seed = bytes.fromhex("89FA68C4FB91EF4B99881FEEC9C101B9B58387D20AC49067FCD0948EE63ABDF7")
    pk = mldsa.MLDSA65PrivateKey.from_seed_bytes(seed).public_key().public_bytes_raw()
    assert hashlib.sha256(pk).hexdigest() == "2e1ce7bf4fa9e8fe95222ee73e72656b3fda0c15b5f0fc0f5906f4a20254c9e7"
    print("NIST ACVP keyGen vectors: ML-KEM-768 and ML-DSA-65 keys match the published values")


def ml_kem():
    table = {mlkem.MLKEM768PrivateKey: (1184, 1088), mlkem.MLKEM1024PrivateKey: (1568, 1568)}   # FIPS 203 Table 3
    for cls, (ek_size, ct_size) in table.items():
        key = cls.generate()
        shared, ciphertext = key.public_key().encapsulate()
        assert key.decapsulate(ciphertext) == shared and len(shared) == 32
        assert (len(key.public_key().public_bytes_raw()), len(ciphertext)) == (ek_size, ct_size)
        assert len(key.private_bytes_raw()) == 64          # pyca stores the 64-byte seed d ‖ z
        tampered = bytearray(ciphertext)
        tampered[0] ^= 1
        rejected = key.decapsulate(bytes(tampered))       # implicit rejection: a key, not an exception
        assert len(rejected) == 32 and rejected != shared
    print("ML-KEM-768 / ML-KEM-1024: round trips, sizes 1184/1088 and 1568/1568, implicit rejection on tampering")


def ml_dsa():
    table = {mldsa.MLDSA44PrivateKey: (1312, 2420), mldsa.MLDSA65PrivateKey: (1952, 3309),
             mldsa.MLDSA87PrivateKey: (2592, 4627)}                                   # FIPS 204 Table 2
    message, context = b"release 4.2.0 sha256=9f2c...", b"lumen-relay/app-update"
    for cls, (pk_size, sig_size) in table.items():
        key = cls.generate()
        public = key.public_key()
        first, second = key.sign(message, context), key.sign(message, context)
        assert first != second                             # hedged signing: fresh randomness each time
        public.verify(first, message, context)
        public.verify(second, message, context)
        assert (len(public.public_bytes_raw()), len(first)) == (pk_size, sig_size)
        for bad_message, bad_context in ((message + b"!", context), (message, b"other-context")):
            try:
                public.verify(first, bad_message, bad_context)
                raise AssertionError("a modified message or context must not verify")
            except InvalidSignature:
                pass
    print("ML-DSA-44/65/87: hedged signatures differ, verify, and fail for a changed message or context")


def slh_dsa_sizes():
    # FIPS 205 Table 2: signature = (1 + k(1 + a) + h + d * len) * n with len = 2n + 3.
    params = {"SLH-DSA-SHA2-128s": (16, 63, 7, 12, 14), "SLH-DSA-SHA2-128f": (16, 66, 22, 6, 33),
              "SLH-DSA-SHA2-192s": (24, 63, 7, 14, 17), "SLH-DSA-SHA2-256f": (32, 68, 17, 9, 35)}
    sizes = {name: (1 + k * (1 + a) + h + d * (2 * n + 3)) * n for name, (n, h, d, a, k) in params.items()}
    assert sizes == {"SLH-DSA-SHA2-128s": 7856, "SLH-DSA-SHA2-128f": 17088,
                     "SLH-DSA-SHA2-192s": 16224, "SLH-DSA-SHA2-256f": 49856}
    print("SLH-DSA signature sizes from the FIPS 205 parameters: %s" % sizes)


def combine(classical, pq, transcript):
    """The course's hybrid combiner: HKDF-SHA-256, IKM = pq ‖ classical, info = label ‖ transcript."""
    assert len(classical) == 32 and len(pq) == 32
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=LABEL + transcript).derive(pq + classical)


def published_vectors():
    okm = HKDF(algorithm=hashes.SHA256(), length=42, salt=bytes(range(13)),
               info=bytes(range(0xF0, 0xFA))).derive(b"\x0b" * 22)
    assert okm.hex() == ("3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c"
                         "5db02d56ecc4c5bf34007208d5b887185865")            # RFC 5869 test case 1
    alice = x25519.X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
    bob_public = x25519.X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")).public_key()
    classical = alice.exchange(bob_public)
    assert classical.hex() == "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"   # RFC 7748
    pq = bytes.fromhex("35ef26ba6059871449db4367b76aac203869e75362f6e6af7864af6e0de22c88")   # ACVP encaps tcId 26
    transcript = hashlib.sha256(b"hybrid demo transcript").digest()
    assert combine(classical, pq, transcript).hex() == "0f0bb01c6f78a404de16ad418c5d87df71ace1cf3161c8ef45cac3a3db68a8b1"
    assert combine(pq, classical, transcript).hex() == "c8ef7b36b977ad43e0edca6a8cba6f422fb01c295f12864896576764bd30d8d1"
    assert combine(classical, pq, b"").hex() == "527cb460c1787703e7a40aa2ff6321e8ec55fa071f3ff24c9f128736f4cea674"
    print("RFC 5869 and RFC 7748 vectors pass; the course combiner gives 0f0bb01c... (same as the JS exercise)")


def hybrid_handshake():
    """Both sides of an X25519 + ML-KEM-768 exchange, with RFC 10024's share layout and order."""
    client_x = x25519.X25519PrivateKey.generate()
    client_kem = mlkem.MLKEM768PrivateKey.generate()
    client_share = client_kem.public_key().public_bytes_raw() + client_x.public_key().public_bytes_raw()

    server_x = x25519.X25519PrivateKey.generate()
    pq_server, ciphertext = mlkem.MLKEM768PublicKey.from_public_bytes(client_share[:1184]).encapsulate()
    classical_server = server_x.exchange(x25519.X25519PublicKey.from_public_bytes(client_share[1184:]))
    server_share = ciphertext + server_x.public_key().public_bytes_raw()
    transcript = hashlib.sha256(client_share + server_share).digest()
    server_key = combine(classical_server, pq_server, transcript)

    pq_client = client_kem.decapsulate(server_share[:1088])
    classical_client = client_x.exchange(x25519.X25519PublicKey.from_public_bytes(server_share[1088:]))
    client_key = combine(classical_client, pq_client, transcript)
    assert (len(client_share), len(server_share)) == (1216, 1120) and client_key == server_key
    print("Hybrid exchange: client share 1216 bytes, server share 1120 bytes, both sides derive the same key")


if __name__ == "__main__":
    acvp_keygen_vectors()
    ml_kem()
    ml_dsa()
    slh_dsa_sizes()
    published_vectors()
    hybrid_handshake()
    print("PASS crypto-pqc-algorithms")
