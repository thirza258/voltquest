"""crypto-tls companion: the TLS 1.3 key schedule (RFC 9846 Section 7) with production primitives.

It recomputes RFC 8448 Section 3, "Simple 1-RTT Handshake", with pyca/cryptography: the X25519 shared
secret, HKDF-Extract, HKDF-Expand-Label and Derive-Secret, the traffic keys and IVs, the Finished MAC and
AES-128-GCM record protection with per-record nonces. It also configures a strict client ssl.SSLContext
and checks the key share sizes of the X25519MLKEM768 hybrid group (RFC 10024).

RFC 9846 (July 2026) obsoletes RFC 8446 and renames the "master" secret to the "main" secret, but the
HKDF labels keep the string "master", so RFC 8448's traces still apply.

This file teaches the key schedule. For real connections use a maintained TLS library (Python's ssl module
over OpenSSL, BoringSSL, rustls, ...). Never implement TLS yourself for production.

Requires Python 3.11+ and cryptography >= 50. No network access, no files written.
"""

import hashlib
import hmac
import ssl

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import mlkem
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDFExpand

HASH_LEN = 32  # TLS_AES_128_GCM_SHA256 uses SHA-256
ZEROS = bytes(HASH_LEN)

# ---- Inputs and published outputs of RFC 8448 Section 3 (hex copied from the RFC) ----
CLIENT_X25519_PRIVATE = bytes.fromhex("49af42ba7f7994852d713ef2784bcbcaa7911de26adc5642cb634540e7ea5005")
SERVER_X25519_PRIVATE = bytes.fromhex("b1580eeadf6dd589b8ef4f2d5652578cc810e9980191ec8d058308cea216a21e")
CLIENT_HELLO = bytes.fromhex(
    "010000c00303cb34ecb1e78163ba1c38c6dacb196a6dffa21a8d9912ec18a2ef6283024dece700000613011303130201"
    "0000910000000b0009000006736572766572ff01000100000a00140012001d0017001800190100010101020103010400"
    "230000003300260024001d002099381de560e4bd43d23d8e435a7dbafeb3c06e51c13cae4d5413691e529aaf2c002b00"
    "03020304000d0020001e040305030603020308040805080604010501060102010402050206020202002d00020101001c"
    "00024001"
)
SERVER_HELLO = bytes.fromhex(
    "020000560303a6af06a4121860dc5e6e60249cd34c95930c8ac5cb1434dac155772ed3e2692800130100002e00330024"
    "001d0020c9828876112095fe66762bdbf7c672e156d6cc253b833df1dd69b1b04e751f0f002b00020304"
)
# Transcript-Hash(ClientHello ... server Finished), as printed in RFC 8448 for "tls13 c ap traffic".
HASH_THROUGH_SERVER_FINISHED = bytes.fromhex("9608102a0f1ccc6db6250b7b7e417b1a000eaada3daae4777a7686c9ff83df13")
# Protected records: the client's Finished (handshake keys, sequence 0), the client's first application
# record (sequence 0) and the server's first application record (sequence 1, after its NewSessionTicket).
CLIENT_FINISHED_RECORD = bytes.fromhex("170303003575ec4dc238cce60b298044a71e219c56cc77b0517fe9b93c7a4bfc44d87f38f80338ac98fc46deb384bd1caeacab6867d726c40546")
CLIENT_APP_RECORD = bytes.fromhex("1703030043a23f7054b62c94d0affafe8228ba55cbefacea42f914aa66bcab3f2b9819a8a5b46b395bd54a9a20441e2b62974e1f5a6292a2977014bd1e3deae63aeebb21694915e4")
SERVER_APP_RECORD = bytes.fromhex("17030300432e937e11ef4ac740e538ad36005fc4a46932fc3225d05f82aa1b36e30efaf97d90e6dffc602dcb501a59a8fcc49c4bf2e5f0a21c0047c2abf332540dd032e167c2955d")

EXPECTED = {
    "shared secret": "8bd4054fb55b9d63fdfbacf9f04b9f0d35e6d63f537563efd46272900f89492d",
    "early secret": "33ad0a1c607ec03b09e6cd9893680ce210adf300aa1f2660e1b22e10f170f92a",
    "derived (for handshake)": "6f2615a108c702c5678f54fc9dbab69716c076189c48250cebeac3576c3611ba",
    "handshake secret": "1dc826e93606aa6fdc0aadc12f741b01046aa6b99f691ed221a9f0ca043fbeac",
    "c hs traffic": "b3eddb126e067f35a780b3abf45e2d8f3b1a950738f52e9600746a0e27a55a21",
    "s hs traffic": "b67b7d690cc16c4e75e54213cb2d37b4e9c912bcded9105d42befd59d391ad38",
    "derived (for main)": "43de77e0c77713859a944db9db2590b53190a65b3ee2e4f12dd7a0bb7ce254b4",
    "main secret": "18df06843d13a08bf2a449844c5f8a478001bc4d4c627984d5a41da8d0402919",
    "server handshake key": "3fce516009c21727d0f2e4e86ee403bc",
    "server handshake iv": "5d313eb2671276ee13000b30",
    "client handshake key": "dbfaa693d1762c5b666af5d950258d01",
    "client handshake iv": "5bd3c71b836e0b76bb73265f",
    "c ap traffic": "9e40646ce79a7f9dc05af8889bce6552875afa0b06df0087f792ebb7c17504a5",
    "s ap traffic": "a11af9f05531f856ad47116b45a950328204b4f44bfb6b3a4b4f1f3fcb631643",
    "exporter secret": "fe22f881176eda18eb8f44529e6792c50c9a3f89452f68d8ae311b4309d3cf50",
    "client application key": "17422dda596ed5d9acd890e3c63f5051",
    "client application iv": "5b78923dee08579033e523d9",
    "server application key": "9f02283b6c9c07efc26bb9f2ac92e356",
    "server application iv": "cf782b88dd83549aadf1e984",
}


def hkdf_extract(salt: bytes, ikm: bytes) -> bytes:
    """HKDF-Extract(salt, IKM) = HMAC-Hash(salt, IKM) (RFC 5869 Section 2.2)."""
    return hmac.new(salt, ikm, hashlib.sha256).digest()


def hkdf_expand_label(secret: bytes, label: str, context: bytes, length: int) -> bytes:
    """HKDF-Expand-Label (RFC 9846 Section 7.1) over pyca's HKDF-Expand."""
    full_label = b"tls13 " + label.encode("ascii")
    hkdf_label = length.to_bytes(2, "big") + bytes([len(full_label)]) + full_label + bytes([len(context)]) + context
    return HKDFExpand(hashes.SHA256(), length, hkdf_label).derive(secret)


def derive_secret(secret: bytes, label: str, transcript_hash: bytes) -> bytes:
    """Derive-Secret(Secret, Label, Messages) with the transcript hash already computed."""
    return hkdf_expand_label(secret, label, transcript_hash, HASH_LEN)


def traffic_keys(secret: bytes) -> tuple[bytes, bytes]:
    """[sender]_write_key and [sender]_write_iv for AES-128-GCM (RFC 9846 Section 7.3)."""
    return hkdf_expand_label(secret, "key", b"", 16), hkdf_expand_label(secret, "iv", b"", 12)


def record_nonce(iv: bytes, sequence: int) -> bytes:
    """Per-record nonce: the 64-bit sequence number, left-padded to the IV length, XORed with the IV."""
    return bytes(a ^ b for a, b in zip(iv, sequence.to_bytes(len(iv), "big")))


def open_record(key: bytes, iv: bytes, sequence: int, record: bytes) -> tuple[bytes, int]:
    """Decrypt a TLSCiphertext record; the 5-byte record header is the AEAD's associated data."""
    header, body = record[:5], record[5:]
    inner = AESGCM(key).decrypt(record_nonce(iv, sequence), body, header)
    inner = inner.rstrip(b"\x00")  # zero padding follows the content type (RFC 9846 Section 5.4)
    return inner[:-1], inner[-1]


def check(name: str, value: bytes) -> bytes:
    assert value.hex() == EXPECTED[name], name + " differs from RFC 8448"
    return value


def key_schedule() -> dict:
    client = X25519PrivateKey.from_private_bytes(CLIENT_X25519_PRIVATE)
    server = X25519PrivateKey.from_private_bytes(SERVER_X25519_PRIVATE)
    client_share = client.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    server_share = server.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    shared = client.exchange(X25519PublicKey.from_public_bytes(server_share))
    assert shared == server.exchange(X25519PublicKey.from_public_bytes(client_share))
    check("shared secret", shared)

    empty_hash = hashlib.sha256(b"").digest()
    hello_hash = hashlib.sha256(CLIENT_HELLO + SERVER_HELLO).digest()

    early = check("early secret", hkdf_extract(ZEROS, ZEROS))  # no PSK: HKDF-Extract(0, 0)
    derived = check("derived (for handshake)", derive_secret(early, "derived", empty_hash))
    handshake = check("handshake secret", hkdf_extract(derived, shared))
    c_hs = check("c hs traffic", derive_secret(handshake, "c hs traffic", hello_hash))
    s_hs = check("s hs traffic", derive_secret(handshake, "s hs traffic", hello_hash))
    derived_main = check("derived (for main)", derive_secret(handshake, "derived", empty_hash))
    main = check("main secret", hkdf_extract(derived_main, ZEROS))
    c_ap = check("c ap traffic", derive_secret(main, "c ap traffic", HASH_THROUGH_SERVER_FINISHED))
    s_ap = check("s ap traffic", derive_secret(main, "s ap traffic", HASH_THROUGH_SERVER_FINISHED))
    check("exporter secret", derive_secret(main, "exp master", HASH_THROUGH_SERVER_FINISHED))

    keys = {}
    for side, secret in (("server handshake", s_hs), ("client handshake", c_hs),
                         ("client application", c_ap), ("server application", s_ap)):
        key, iv = traffic_keys(secret)
        keys[side] = (check(side + " key", key), check(side + " iv", iv))
    return {"c_hs": c_hs, "keys": keys, "main": main}


def verify_records(schedule: dict) -> None:
    key, iv = schedule["keys"]["client handshake"]
    finished, content_type = open_record(key, iv, 0, CLIENT_FINISHED_RECORD)
    assert content_type == 22 and finished[:4] == bytes.fromhex("14000020")  # handshake, Finished, 32 bytes
    finished_key = hkdf_expand_label(schedule["c_hs"], "finished", b"", HASH_LEN)
    expected = hmac.new(finished_key, HASH_THROUGH_SERVER_FINISHED, hashlib.sha256).digest()
    assert hmac.compare_digest(finished[4:], expected), "client Finished verify_data"

    key, iv = schedule["keys"]["client application"]
    data, content_type = open_record(key, iv, 0, CLIENT_APP_RECORD)
    assert content_type == 23 and data == bytes(range(50))
    key, iv = schedule["keys"]["server application"]
    data, content_type = open_record(key, iv, 1, SERVER_APP_RECORD)
    assert content_type == 23 and data == bytes(range(50))
    try:
        open_record(key, iv, 0, SERVER_APP_RECORD)  # wrong sequence number, so wrong nonce
    except InvalidTag:
        pass
    else:
        raise AssertionError("a record must not open with the wrong nonce")


def strict_client_context() -> ssl.SSLContext:
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)  # verifies certificates and host names by default
    context.minimum_version = ssl.TLSVersion.TLSv1_3
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname
    return context


def hybrid_key_shares() -> None:
    """X25519MLKEM768 (RFC 10024, group 0x11EC): shares and the 64-byte shared secret."""
    raw = (serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    client_kem = mlkem.MLKEM768PrivateKey.generate()
    client_x = X25519PrivateKey.generate()
    client_share = client_kem.public_key().public_bytes(*raw) + client_x.public_key().public_bytes(*raw)
    assert len(client_share) == 1216  # 1184-byte ML-KEM-768 encapsulation key + 32-byte X25519 share

    server_x = X25519PrivateKey.generate()
    kem_secret, ciphertext = mlkem.MLKEM768PublicKey.from_public_bytes(client_share[:1184]).encapsulate()
    server_share = ciphertext + server_x.public_key().public_bytes(*raw)
    assert len(server_share) == 1120  # 1088-byte ML-KEM ciphertext + 32-byte X25519 share
    server_secret = kem_secret + server_x.exchange(X25519PublicKey.from_public_bytes(client_share[1184:]))

    client_secret = client_kem.decapsulate(server_share[:1088]) + client_x.exchange(
        X25519PublicKey.from_public_bytes(server_share[1088:]))
    assert client_secret == server_secret and len(client_secret) == 64  # ML-KEM secret first, then X25519


def main() -> None:
    schedule = key_schedule()
    print("RFC 8448 key schedule reproduced: early, handshake and main secrets, 4 traffic secrets, keys and IVs")
    print("server handshake key", schedule["keys"]["server handshake"][0].hex(), "iv", schedule["keys"]["server handshake"][1].hex())
    verify_records(schedule)
    print("client Finished record decrypts and its verify_data matches HMAC(finished_key, transcript hash)")
    print("application records decrypt with nonce = iv XOR sequence number (server record 1 after the ticket)")
    context = strict_client_context()
    print("strict client context: minimum", context.minimum_version.name, "| certificate and host name checks on")
    hybrid_key_shares()
    print("X25519MLKEM768: client share 1216 bytes, server share 1120 bytes, 64-byte shared secret on both sides")
    print("PASS crypto-tls")


if __name__ == "__main__":
    main()
