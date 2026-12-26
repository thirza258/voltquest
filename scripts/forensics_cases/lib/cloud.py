"""Container images (OCI layout as written by ``docker save``) and cloud, identity and Kubernetes audit records.

Field names and nesting follow the providers' documentation. Account numbers, tenants, projects and keys are fictional;
AWS key ids use the documented example forms.
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import io
import json
import tarfile
import uuid

from .clock import iso, unix, unix_ms

AWS_KEY = "AKIAIOSFODNN7EXAMPLE"
SESSION_KEY = "ASIAIOSFODNN7EXAMPLE"


def stable_id(*parts: object) -> str:
    """A UUID that depends only on its arguments, so a rebuilt pack has the same ids."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "voltquest:" + ":".join(map(str, parts))))


def json_lines(records: list[dict]) -> bytes:
    return "".join(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n" for record in records).encode()


def gz(data: bytes, moment: dt.datetime | None = None) -> bytes:
    """gzip with a fixed header: Python 3.12 and 3.14 write a different operating system byte (offset 9)."""
    packed = gzip.compress(data, 9, mtime=unix(moment) if moment else 0)
    return packed[:9] + b"\xff" + packed[10:]


# -- container images ------------------------------------------------------------------------------
def layer(files: dict[str, bytes | str | None], *, time: dt.datetime, owner: tuple[int, int, str] = (0, 0, "root"), modes: dict[str, int] | None = None, links: dict[str, str] | None = None, removed: list[str] | None = None, opaque: list[str] | None = None) -> bytes:
    """One uncompressed layer. ``None`` makes a directory. ``removed`` paths become ``.wh.`` whiteout files (OCI image
    specification, layer.md) and ``opaque`` directories hide everything that lower layers put there."""
    buffer = io.BytesIO()
    entries: dict[str, tuple[bytes, bytes | str]] = {}
    for path, data in files.items():
        entries[path.strip("/")] = (tarfile.DIRTYPE, b"") if data is None else (tarfile.REGTYPE, data.encode() if isinstance(data, str) else data)
    for path, target in (links or {}).items():
        entries[path.strip("/")] = (tarfile.SYMTYPE, target)
    for path in removed or []:
        folder, _, name = path.strip("/").rpartition("/")
        entries[f"{folder}/.wh.{name}" if folder else f".wh.{name}"] = (tarfile.REGTYPE, b"")
    for path in opaque or []:
        entries[f"{path.strip('/')}/.wh..wh..opq"] = (tarfile.REGTYPE, b"")
    for path in list(entries):
        parts = path.split("/")[:-1]
        for i in range(1, len(parts) + 1):
            entries.setdefault("/".join(parts[:i]), (tarfile.DIRTYPE, b""))
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.PAX_FORMAT) as archive:
        for path in sorted(entries):
            kind, data = entries[path]
            info = tarfile.TarInfo(path + ("/" if kind == tarfile.DIRTYPE else ""))
            info.type, info.mtime = kind, unix(time)
            info.uid, info.gid, info.uname, info.gname = owner[0], owner[1], owner[2], owner[2]
            info.mode = (modes or {}).get(path, 0o755 if kind == tarfile.DIRTYPE else 0o777 if kind == tarfile.SYMTYPE else 0o644)
            if kind == tarfile.SYMTYPE:
                info.linkname, data = str(data), b""
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


def image(tag: str, steps: list[tuple[dt.datetime, str, bytes | None]], *, config: dict | None = None, author: str = "", architecture: str = "amd64", compress: bool = False) -> bytes:
    """``docker save`` archive with OCI layout and manifest.json. Each step is (time, created_by, layer or None for metadata)."""
    blobs: dict[str, bytes] = {}

    def put(data: bytes) -> dict:
        digest = hashlib.sha256(data).hexdigest()
        blobs[digest] = data
        return {"digest": f"sha256:{digest}", "size": len(data)}

    layers = [data for _, _, data in steps if data is not None]
    kind = "application/vnd.oci.image.layer.v1.tar" + ("+gzip" if compress else "")
    descriptors = [{"mediaType": kind, **put(gz(data) if compress else data)} for data in layers]
    settings = {"created": iso(steps[-1][0]), **({"author": author} if author else {}), "architecture": architecture, "os": "linux", "config": config or {},
                "rootfs": {"type": "layers", "diff_ids": [f"sha256:{hashlib.sha256(data).hexdigest()}" for data in layers]},
                "history": [{"created": iso(moment), "created_by": command, **({} if data is not None else {"empty_layer": True})} for moment, command, data in steps]}
    encode = lambda value: json.dumps(value, separators=(",", ":")).encode()  # noqa: E731
    config_blob = put(encode(settings))
    manifest = put(encode({"schemaVersion": 2, "mediaType": "application/vnd.oci.image.manifest.v1+json", "config": {"mediaType": "application/vnd.oci.image.config.v1+json", **config_blob}, "layers": descriptors}))
    path = lambda item: "blobs/sha256/" + item["digest"].split(":")[1]  # noqa: E731
    members = {f"blobs/sha256/{digest}": data for digest, data in blobs.items()} | {
        "index.json": encode({"schemaVersion": 2, "mediaType": "application/vnd.oci.image.index.v1+json", "manifests": [{"mediaType": "application/vnd.oci.image.manifest.v1+json", **manifest, "annotations": {"io.containerd.image.name": tag if "/" in tag and "." in tag.split("/")[0] else f"docker.io/library/{tag}", "org.opencontainers.image.ref.name": tag.split(":")[-1]}}]}),
        "manifest.json": encode([{"Config": path(config_blob), "RepoTags": [tag], "Layers": [path(item) for item in descriptors]}]),
        "oci-layout": encode({"imageLayoutVersion": "1.0.0"})}
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.USTAR_FORMAT) as archive:
        for name in ["blobs", "blobs/sha256", *sorted(members)]:
            info = tarfile.TarInfo(name if name in members else name + "/")
            info.mtime, info.mode = 0, 0o644 if name in members else 0o755
            if name in members:
                info.size = len(members[name])
            else:
                info.type = tarfile.DIRTYPE
            archive.addfile(info, io.BytesIO(members.get(name, b"")))
    return buffer.getvalue()


# -- container and Kubernetes logs -------------------------------------------------------------------
def cri(lines: list[tuple[dt.datetime, str, str]]) -> bytes:
    """Container log as kubelet runtimes write it: ``time stream F message``."""
    return "".join(f"{iso(moment)[:-1]}.{moment.microsecond * 1000:09d}Z {stream} F {text}\n" for moment, stream, text in lines).encode()


def docker_log(lines: list[tuple[dt.datetime, str, str]]) -> bytes:
    """Docker's json-file driver: one object per line of output."""
    return json_lines([{"log": text + "\n", "stream": stream, "time": f"{iso(moment)[:-1]}.{moment.microsecond * 1000:09d}Z"} for moment, stream, text in lines])


def docker_event(moment: dt.datetime, kind: str, action: str, actor: str, **attributes: str) -> dict:
    """One line of ``docker events --format '{{json .}}'``."""
    return {"status": action, "id": actor, "from": attributes.get("image", ""), "Type": kind, "Action": action, "Actor": {"ID": actor, "Attributes": attributes}, "scope": "local", "time": unix(moment), "timeNano": unix_ms(moment) * 1_000_000}


def k8s_audit(moment: dt.datetime, *, verb: str, user: str, ip: str, resource: str, name: str = "", namespace: str = "", subresource: str = "", group: str = "", version: str = "v1", code: int = 200, level: str = "Metadata", stage: str = "ResponseComplete", agent: str = "kubectl/v1.33.2 (linux/amd64) kubernetes/a57b6f7", groups: list[str] | None = None, took_ms: int = 12, request: dict | None = None, decision: str = "allow", reason: str = "", query: str = "") -> dict:
    """An audit.k8s.io/v1 Event."""
    path = (f"/apis/{group}/{version}" if group else f"/api/{version}") + (f"/namespaces/{namespace}" if namespace else "") + f"/{resource}" + (f"/{name}" if name else "") + (f"/{subresource}" if subresource else "") + (f"?{query}" if query else "")
    stamp = lambda value: f"{iso(value)[:-1]}.{value.microsecond:06d}Z"  # noqa: E731
    ref = {"resource": resource, **({"namespace": namespace} if namespace else {}), **({"name": name} if name else {}), **({"apiGroup": group} if group else {}), "apiVersion": version, **({"subresource": subresource} if subresource else {})}
    return {"kind": "Event", "apiVersion": "audit.k8s.io/v1", "level": level, "auditID": stable_id("k8s", moment, user, path, verb), "stage": stage, "requestURI": path, "verb": verb,
            "user": {"username": user, "groups": groups or ["system:authenticated"]}, "sourceIPs": [ip], "userAgent": agent, "objectRef": ref, "responseStatus": {"metadata": {}, "code": code},
            **({"requestObject": request} if request and level in {"Request", "RequestResponse"} else {}), "requestReceivedTimestamp": stamp(moment), "stageTimestamp": stamp(moment + dt.timedelta(milliseconds=took_ms)),
            "annotations": {"authorization.k8s.io/decision": decision, "authorization.k8s.io/reason": reason}}


# -- cloud audit logs --------------------------------------------------------------------------------
def iam_user(name: str, account: str, *, key: str = "", console: bool = False, mfa: bool | None = None, since: dt.datetime | None = None) -> dict:
    """CloudTrail userIdentity of an IAM user, by access key or by console session."""
    out = {"type": "IAMUser", "principalId": f"AIDA{hashlib.sha256(name.encode()).hexdigest()[:17].upper()}", "arn": f"arn:aws:iam::{account}:user/{name}", "accountId": account, "userName": name}
    if key:
        out["accessKeyId"] = key
    if console or mfa is not None:
        out["sessionContext"] = {"attributes": {"creationDate": iso(since) if since else "", "mfaAuthenticated": str(bool(mfa)).lower()}}
    return out


def assumed_role(role: str, session: str, account: str, *, since: dt.datetime, key: str = SESSION_KEY) -> dict:
    principal = f"AROA{hashlib.sha256(role.encode()).hexdigest()[:17].upper()}"
    return {"type": "AssumedRole", "principalId": f"{principal}:{session}", "arn": f"arn:aws:sts::{account}:assumed-role/{role}/{session}", "accountId": account, "accessKeyId": key,
            "sessionContext": {"sessionIssuer": {"type": "Role", "principalId": principal, "arn": f"arn:aws:iam::{account}:role/{role}", "accountId": account, "userName": role}, "attributes": {"creationDate": iso(since), "mfaAuthenticated": "false"}}}


def cloudtrail(moment: dt.datetime, source: str, name: str, identity: dict, ip: str, *, region: str = "ap-southeast-3", agent: str = "aws-cli/2.27.31", request: dict | None = None, response: dict | None = None, error: str = "", message: str = "", read_only: bool | None = None, category: str = "Management", resources: list[dict] | None = None, extra: dict | None = None) -> dict:
    """One CloudTrail record. ``source`` is the service, for example ``iam`` or ``s3``."""
    account = identity.get("accountId", "111122223333")
    if read_only is None:
        read_only = name.startswith(("Get", "List", "Describe", "Head", "Lookup"))
    return {"eventVersion": "1.11", "userIdentity": identity, "eventTime": iso(moment), "eventSource": f"{source}.amazonaws.com", "eventName": name, "awsRegion": region, "sourceIPAddress": ip, "userAgent": agent,
            **({"errorCode": error} if error else {}), **({"errorMessage": message} if message else {}), "requestParameters": request, "responseElements": response, **({"additionalEventData": extra} if extra else {}),
            "requestID": stable_id("request", moment, name, ip), "eventID": stable_id("event", moment, name, ip, json.dumps(request, sort_keys=True)), "readOnly": read_only, **({"resources": resources} if resources else {}),
            "eventType": "AwsConsoleSignIn" if name == "ConsoleLogin" else "AwsApiCall", "managementEvent": category == "Management", "recipientAccountId": account, "eventCategory": category}


def trail_file(records: list[dict]) -> bytes:
    """Uncompressed content of one delivered log file."""
    return json.dumps({"Records": records}, separators=(",", ":")).encode()


def trail_digest(account: str, region: str, trail: str, bucket: str, start: dt.datetime, end: dt.datetime, files: list[tuple[str, bytes]], *, previous: tuple[str, bytes] | None = None, home: str = "") -> tuple[str, bytes]:
    """(object key, uncompressed content) of a digest file. ``files`` are (object key, uncompressed log content) pairs.
    ``home`` is the home Region of the trail when it differs from ``region``.

    AWS signs digests; that signature is stored as object metadata and cannot be reproduced for synthetic data. The hash
    values are real, so altered log files are detectable against the digest.
    """
    times = [record["eventTime"] for _, data in files for record in json.loads(data)["Records"]]
    key = f"AWSLogs/{account}/CloudTrail-Digest/{region}/{end:%Y/%m/%d}/{account}_CloudTrail-Digest_{region}_{trail}_{home or region}_{end:%Y%m%dT%H%M%SZ}.json.gz"
    body = {"awsAccountId": account, "digestStartTime": iso(start), "digestEndTime": iso(end), "digestS3Bucket": bucket, "digestS3Object": key, "digestPublicKeyFingerprint": hashlib.md5(trail.encode()).hexdigest(), "digestSignatureAlgorithm": "SHA256withRSA",
            "newestEventTime": max(times) if times else None, "oldestEventTime": min(times) if times else None, "previousDigestS3Bucket": bucket if previous else None, "previousDigestS3Object": previous[0] if previous else None,
            "previousDigestHashValue": hashlib.sha256(previous[1]).hexdigest() if previous else None, "previousDigestHashAlgorithm": "SHA-256" if previous else None, "previousDigestSignature": None,
            "logFiles": [{"s3Bucket": bucket, "s3Object": name, "hashValue": hashlib.sha256(data).hexdigest(), "hashAlgorithm": "SHA-256", "newestEventTime": max(r["eventTime"] for r in json.loads(data)["Records"]), "oldestEventTime": min(r["eventTime"] for r in json.loads(data)["Records"])} for name, data in files]}
    return key, json.dumps(body, indent=2).encode()


def trail_key(account: str, region: str, moment: dt.datetime, suffix: str) -> str:
    return f"AWSLogs/{account}/CloudTrail/{region}/{moment:%Y/%m/%d}/{account}_CloudTrail_{region}_{moment:%Y%m%dT%H%MZ}_{suffix}.json.gz"


def azure_activity(moment: dt.datetime, operation: str, caller: str, ip: str, resource: str, *, tenant: str, result: str = "Success", category: str = "Administrative", level: str = "Information", properties: dict | None = None) -> dict:
    """Azure activity log record as exported through diagnostic settings (resource log common schema)."""
    return {"time": f"{iso(moment)[:-1]}.{moment.microsecond:06d}0Z", "resourceId": resource.upper(), "operationName": operation.upper(), "category": category, "resultType": result, "resultSignature": "Succeeded.OK" if result == "Success" else result,
            "durationMs": "0", "callerIpAddress": ip, "correlationId": stable_id("azure", moment, operation, caller), "identity": {"authorization": {"scope": resource, "action": operation}, "claims": {"name": caller.split("@")[0], "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn": caller}},
            "level": level, "tenantId": tenant, "properties": properties or {}}


def entra_signin(moment: dt.datetime, upn: str, name: str, ip: str, app: str, *, code: int = 0, reason: str = "", city: str = "", country: str = "", mfa: str = "singleFactorAuthentication", browser: str = "Chrome 138.0.0", os: str = "Windows 11", device: str = "", conditional: str = "notApplied", risk: str = "none") -> dict:
    """A Microsoft Entra sign-in record: fields of the Microsoft Graph signIn resource, plus ``authenticationRequirement`` as the SigninLogs table names it (Graph has it only in the beta version)."""
    return {"id": stable_id("signin", moment, upn, ip), "createdDateTime": iso(moment), "userDisplayName": name, "userPrincipalName": upn, "userId": stable_id("user", upn), "appDisplayName": app, "ipAddress": ip, "clientAppUsed": "Browser", "correlationId": stable_id("corr", moment, upn),
            "conditionalAccessStatus": conditional, "isInteractive": True, "riskLevelDuringSignIn": risk, "authenticationRequirement": mfa, "status": {"errorCode": code, "failureReason": reason or "Other.", "additionalDetails": None},
            "deviceDetail": {"deviceId": stable_id("device", device) if device else "", "displayName": device, "operatingSystem": os, "browser": browser}, "location": {"city": city, "countryOrRegion": country}}


def gcp_audit(moment: dt.datetime, service: str, method: str, principal: str, ip: str, resource: str, *, project: str, kind: str = "activity", agent: str = "google-cloud-sdk gcloud/530.0.0", code: int = 0, message: str = "", request: dict | None = None, resource_type: str = "project") -> dict:
    """A Cloud Audit Logs LogEntry. ``kind`` is ``activity`` (always on) or ``data_access``."""
    return {"protoPayload": {"@type": "type.googleapis.com/google.cloud.audit.AuditLog", "status": {"code": code, "message": message} if code else {}, "authenticationInfo": {"principalEmail": principal}, "requestMetadata": {"callerIp": ip, "callerSuppliedUserAgent": agent},
                             "serviceName": f"{service}.googleapis.com", "methodName": method, "resourceName": resource, **({"request": request} if request else {})},
            "insertId": stable_id("gcp", moment, method, principal)[:12].replace("-", ""), "resource": {"type": resource_type, "labels": {"project_id": project}}, "timestamp": f"{iso(moment)[:-1]}.{moment.microsecond:06d}Z",
            "severity": "ERROR" if code else "NOTICE" if kind == "activity" else "INFO", "logName": f"projects/{project}/logs/cloudaudit.googleapis.com%2F{kind}", "receiveTimestamp": f"{iso(moment + dt.timedelta(seconds=1))[:-1]}.{moment.microsecond:06d}Z"}


def flow_log(rows: list[tuple], *, account: str = "111122223333", interface: str = "eni-0a1b2c3d4e5f60718") -> bytes:
    """VPC flow log, default version 2 fields with the header line of files delivered to S3.

    Each row is (start, end, source, destination, source port, destination port, protocol, packets, bytes, action).
    """
    head = "version account-id interface-id srcaddr dstaddr srcport dstport protocol packets bytes start end action log-status"
    return "\n".join([head, *(f"2 {account} {interface} {src} {dst} {sport} {dport} {proto} {packets} {size} {unix(start)} {unix(end)} {action} OK" for start, end, src, dst, sport, dport, proto, packets, size, action in rows)]).encode() + b"\n"
