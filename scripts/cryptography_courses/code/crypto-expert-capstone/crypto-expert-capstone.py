"""Capstone starter harness for Project A (VoltQuest course crypto-expert-capstone).

A reproducible measurement of a hybrid X25519 + ML-KEM-768 key agreement with pyca/cryptography:
  1. known-answer tests first: RFC 7748 Section 6.1 (X25519) and RFC 5869 test case 1 (HKDF-SHA256);
  2. the hybrid exchange in the RFC 10024 layout (X25519MLKEM768): client share = ML-KEM-768
     encapsulation key || X25519 share, server share = ML-KEM ciphertext || X25519 share, combined
     secret = ML-KEM secret || X25519 secret. Outside TLS this demo feeds the 64-byte secret into
     HKDF-SHA256 with both shares as context; inside TLS 1.3 the key schedule of RFC 9846 does that;
  3. repeated timings reported as median and interquartile range, and a run record with pinned
     versions, the data seed and the parameters, checked by the same rules as the course exercise.
Real keys come from the operating system's CSPRNG on every run; the seed only fixes the test data.

Run: python3 crypto-expert-capstone.py   (needs cryptography >= 50; no network, writes no files)
"""
import hashlib
import json
import platform
import random
import re
import statistics
import time

import cryptography
from cryptography.hazmat.backends.openssl import backend
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import mlkem, x25519
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

RAW = serialization.Encoding.Raw, serialization.PublicFormat.Raw
SEED = 20261220
RUNS = 200


def known_answer_tests():
    # RFC 7748, Section 6.1
    a = x25519.X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
    b = x25519.X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"))
    assert a.public_key().public_bytes(*RAW).hex() == \
        "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a"
    assert b.public_key().public_bytes(*RAW).hex() == \
        "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f"
    shared = a.exchange(b.public_key())
    assert shared == b.exchange(a.public_key())
    assert shared.hex() == "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
    # RFC 5869, Appendix A.1 (test case 1)
    okm = HKDF(algorithm=hashes.SHA256(), length=42, salt=bytes.fromhex("000102030405060708090a0b0c"),
               info=bytes.fromhex("f0f1f2f3f4f5f6f7f8f9")).derive(bytes.fromhex("0b" * 22))
    assert okm.hex() == ("3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf"
                         "34007208d5b887185865")
    print("Known-answer tests pass: RFC 7748 X25519 and RFC 5869 HKDF-SHA256.")


def hybrid_exchange(context: bytes):
    """One X25519MLKEM768-style exchange. Returns (client key, server key, client share, server share)."""
    client_kem = mlkem.MLKEM768PrivateKey.generate()
    client_ecdh = x25519.X25519PrivateKey.generate()
    client_share = client_kem.public_key().public_bytes_raw() + client_ecdh.public_key().public_bytes(*RAW)

    # Server: split the client share, encapsulate to the ML-KEM key, answer with its own X25519 share.
    ek, client_x = client_share[:1184], client_share[1184:]
    kem_secret, ciphertext = mlkem.MLKEM768PublicKey.from_public_bytes(ek).encapsulate()
    server_ecdh = x25519.X25519PrivateKey.generate()
    server_share = ciphertext + server_ecdh.public_key().public_bytes(*RAW)
    ecdh_secret = server_ecdh.exchange(x25519.X25519PublicKey.from_public_bytes(client_x))
    server_secret = kem_secret + ecdh_secret                 # ML-KEM secret first (RFC 10024)

    # Client: decapsulate and finish X25519 with the server's share.
    client_secret = (client_kem.decapsulate(server_share[:1088]) +
                     client_ecdh.exchange(x25519.X25519PublicKey.from_public_bytes(server_share[1088:])))

    def derive(secret):
        info = context + hashlib.sha256(client_share + server_share).digest()
        return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=info).derive(secret)

    return derive(client_secret), derive(server_secret), client_share, server_share, server_secret


def reproducibility_report(run):
    """Same rules as the JavaScript exercise reproducibilityReport(run)."""
    if not isinstance(run, dict):
        return None
    problems = []
    if not isinstance(run.get("command"), str) or not run["command"].strip():
        problems.append("command")
    seed = run.get("seed")
    if not isinstance(seed, int) or isinstance(seed, bool) or seed < 0:
        problems.append("seed")
    versions = run.get("versions")
    if not isinstance(versions, dict) or not versions:
        problems.append("versions")
    else:
        problems += [f"version:{name}" for name, v in versions.items()
                     if not isinstance(v, str) or not re.fullmatch(r"\d+(\.\d+)+", v)]
    if not isinstance(run.get("parameters"), dict) or not run["parameters"]:
        problems.append("parameters")
    results = run.get("results")
    if not isinstance(results, list) or not results:
        problems.append("results")
    else:
        for index, result in enumerate(results):
            values = result.get("values") if isinstance(result, dict) else None
            complete = (isinstance(result, dict) and isinstance(result.get("metric"), str) and result["metric"]
                        and isinstance(result.get("unit"), str) and result["unit"]
                        and isinstance(values, list) and len(values) >= 5
                        and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in values))
            if not complete:
                problems.append(f"result:{index}")
    return sorted(problems)


def main():
    known_answer_tests()
    rng = random.Random(SEED)                                # test data only, never keys
    contexts = [b"capstone-A/" + bytes(rng.randrange(256) for _ in range(8)) for _ in range(RUNS)]

    timings = []
    for context in contexts:
        started = time.perf_counter()
        client_key, server_key, client_share, server_share, secret = hybrid_exchange(context)
        timings.append((time.perf_counter() - started) * 1000)
        assert client_key == server_key
    assert (len(client_share), len(server_share), len(secret)) == (1216, 1120, 64)

    # Negative test: a tampered ML-KEM ciphertext gives a different key (implicit rejection), not an error.
    kem = mlkem.MLKEM768PrivateKey.generate()
    good_secret, ciphertext = kem.public_key().encapsulate()
    tampered = bytes([ciphertext[0] ^ 1]) + ciphertext[1:]
    assert kem.decapsulate(ciphertext) == good_secret and kem.decapsulate(tampered) != good_secret

    q1, median, q3 = statistics.quantiles(timings, n=4)
    parameters = {"kem": "ML-KEM-768", "ecdh": "X25519", "kdf": "HKDF-SHA256"}
    record = {
        "command": "python3 crypto-expert-capstone.py",
        "seed": SEED,
        "versions": {"python": platform.python_version(), "cryptography": cryptography.__version__},
        "provider": backend.openssl_version_text(),
        "parameters": parameters,
        "parameters_sha256": hashlib.sha256(
            json.dumps(parameters, sort_keys=True, separators=(",", ":")).encode()).hexdigest(),
        "results": [{"metric": "hybrid exchange incl. key generation", "unit": "ms",
                     "values": [round(t, 4) for t in timings]}],
    }
    assert record["parameters_sha256"] == "aaac242c6ca9d874d6520d8ff3b92f0a43eb8403f3a5948284fc199d18ec7725"
    complete = {"command": "python3 bench_hybrid.py --runs 1000", "seed": 20261220,
                "versions": {"python": "3.14.4", "cryptography": "50.0.1"}, "parameters": parameters,
                "results": [{"metric": "encap", "unit": "ms", "values": [0.061, 0.059, 0.06, 0.062, 0.06]}]}
    assert reproducibility_report(complete) == []
    assert reproducibility_report({"versions": {"cryptography": "latest"}}) == [
        "command", "parameters", "results", "seed", "version:cryptography"]
    assert reproducibility_report([]) is None
    problems = reproducibility_report(record)                # pre-release versions are not pinned releases
    print("Reproducibility check of this run's record:", ", ".join(problems) if problems else "complete")

    print(f"Hybrid X25519MLKEM768-style exchange: client share 1216 B, server share 1120 B, secret 64 B; "
          f"both sides derive the same key in all {RUNS} runs.")
    print(f"Time per exchange: median {median:.3f} ms, interquartile range {q1:.3f}-{q3:.3f} ms "
          f"({platform.machine()}, Python {platform.python_version()}, cryptography {cryptography.__version__}).")
    print("Run record (results omitted):", json.dumps({k: v for k, v in record.items() if k != "results"}))


if __name__ == "__main__":
    main()
    print("PASS crypto-expert-capstone")
