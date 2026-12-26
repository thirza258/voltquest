"""INV-303 The Container Intrusion (advanced): a borrowed service account, a reused pod name, a moved tag and a harmless debug session."""

import datetime as dt
import hashlib
import io
import json
import tarfile

from ..lib.case import Case
from ..lib.clock import WIB, at, iso, later
from ..lib.cloud import cri, image, json_lines, k8s_audit, layer, stable_id

REGISTRY = "registry.loketsenja.example"
WEB, ACCOUNT = "loket-web:5.4", "system:serviceaccount:tickets:web"
VISITOR, OUTSIDE = "198.51.100.23", "198.51.100.140"
NODES = {"node-a": "10.10.0.11", "node-b": "10.10.0.12"}
OLD_IP, NEW_IP, RUNNER = "10.42.2.17", "10.42.2.29", "10.20.0.9"
TOKEN_FILE = "/var/run/secrets/kubernetes.io/serviceaccount/token"
DEBUGGER = "debugger-7k2xq"


def hexes(count: int, *seed: object) -> str:
    return hashlib.sha256(":".join(map(str, seed)).encode()).hexdigest()[:count]


def between(low: int, high: int, *seed: object) -> int:
    """A whole number that depends only on the seed."""
    return low + int(hexes(8, "number", *seed), 16) % (high - low + 1)


def by_digest(archive: bytes, repository: str) -> tuple[bytes, str]:
    """The image archive as a node exports it by digest, without a tag, and the digest of its manifest."""
    source, buffer = tarfile.open(fileobj=io.BytesIO(archive)), io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.USTAR_FORMAT) as target:
        for member in source.getmembers():
            data = source.extractfile(member).read() if member.isfile() else b""
            if member.name == "index.json":
                index = json.loads(data)
                digest = index["manifests"][0]["digest"]
                index["manifests"][0]["annotations"] = {"io.containerd.image.name": f"{repository}@{digest}", "org.opencontainers.image.ref.name": f"@{digest}"}
                data = json.dumps(index, separators=(",", ":")).encode()
            elif member.name == "manifest.json":
                data = json.dumps([json.loads(data)[0] | {"RepoTags": []}], separators=(",", ":")).encode()
            member.size = len(data)
            target.addfile(member, io.BytesIO(data))
    return buffer.getvalue(), digest


def build() -> Case:
    case = Case(
        "container-intrusion", code="INV-303", kind="mission", level="advanced", title="The Container Intrusion", minutes=90,
        summary="On the day of a big sale, a ticket shop finds a pod in its cluster that nobody ordered. The engineer on call is under suspicion. Use an image, container logs, the audit log and the registry to find out which credential started the pod, and from where.",
        organization="Loket Senja (fictional)", role="You are the independent examiner. The managing director of Loket Senja has authorised you in writing to examine the eight items listed here.",
        scenario=[
            "Loket Senja sells concert tickets in Yogyakarta. The shop runs in a Kubernetes cluster with two nodes, in the namespace tickets. On Saturday 14 November 2026 the sale for the Senja Festival opened at 10:00 local time (WIB, UTC+07:00).",
            "At 12:27 the engineer on call, Rangga Wibowo, wrote in the incident ticket that a pod with the name node-report was running and that nobody knew it. Rangga deleted this pod and then restarted the web shop. The platform team collected the evidence from 13:20 on.",
            "The head of operations suspects Rangga. At 12:05 Rangga's account had started a container from the company's own toolbox image inside the web shop, and the unknown pod used the same toolbox image. Both deletions also came from this account. The web team adds that the image of the shop in the registry is no longer the one that ran on the node. The managing director wants to know what the records really show before anybody is accused.",
        ],
        tools=["kubectl", "docker", "shell"], domains=["cloud"],
    )
    day = lambda clock: at(f"2026-11-14 {clock}")  # noqa: E731

    # -- the image of the web shop: a weekly rebuild moves the tag ---------------------------------------------------------------
    note = "# Preview\n\nThe preview returns every file that the program can read. If the file is not a poster, it only writes a warning.\nLimit it to the folder posters before the sale of the Senja Festival.\n\nbackend team, 29 October 2026\n"

    release_file = lambda version: f'NAME="Loket Base"\nVERSION_ID="{version}"\nID=loket\n'  # noqa: E731
    shop_settings = json.dumps({"preview": True, "status_configmap": "sale-status"}, indent=1) + "\n"

    def web_image(built: str, base_time: str, base_version: str) -> bytes:
        moment = at(built)
        base = layer({"etc/os-release": release_file(base_version), "etc/passwd": "root:x:0:0:root:/root:/bin/sh\nweb:x:1000:1000:web:/app:/bin/sh\n", "bin/sh": "stand-in for the shell of this teaching image\n", "usr/bin/python3": "stand-in for the interpreter of this teaching image\n"}, time=at(base_time), modes={"bin/sh": 0o755, "usr/bin/python3": 0o755})
        program = layer({
            "app/README.md": "# loket-web\n\nWeb shop of Loket Senja. The preview shows the poster of an event.\n", "app/TODO-preview.md": note, "app/preview.py": '"""Preview of posters. The program text is left out of this teaching image."""\n',
            "app/server.py": '"""Web shop, version 5.4. The program text is left out of this teaching image."""\nPORT = 8080\n', "app/settings.json": shop_settings,
            "app/posters/senja-festival.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="280"><rect width="200" height="280" fill="#f59e0b"/><text x="20" y="140">Senja Festival</text></svg>\n',
        }, time=at("2026-11-05 08:02:17"), owner=(1000, 1000, "web"))
        cleaned = layer({}, time=moment, removed=["app/README.md", "app/TODO-preview.md"])
        steps = [(at(base_time), f"ADD rootfs.tar / # loket-base:{base_version}", base), (moment, "ENV TZ=Asia/Jakarta", None), (moment, "WORKDIR /app", None), (moment, "COPY . /app # buildkit", program), (moment, "RUN /bin/sh -c rm -f /app/*.md # buildkit", cleaned), (moment, "USER web", None), (moment, 'CMD ["python3" "/app/server.py"]', None)]
        return image(WEB, steps, config={"User": "web", "Env": ["PATH=/usr/bin:/bin", "TZ=Asia/Jakarta"], "Cmd": ["python3", "/app/server.py"], "WorkingDir": "/app", "ExposedPorts": {"8080/tcp": {}}}, compress=True)

    reference = f"{REGISTRY}/{WEB}"
    _, first_digest = by_digest(web_image("2026-11-05 08:12:11", "2026-10-30 04:00:12", "3.20"), f"{REGISTRY}/loket-web")
    exported, ran_digest = by_digest(web_image("2026-11-07 02:10:09", "2026-11-06 04:00:09", "3.21"), f"{REGISTRY}/loket-web")
    _, moved_digest = by_digest(web_image("2026-11-14 02:10:11", "2026-11-13 04:00:10", "3.22"), f"{REGISTRY}/loket-web")
    tools_before, tools_now, checkout = (f"sha256:{hexes(64, name)}" for name in ("tools 7 November", "tools 14 November", "checkout 2.8"))

    pulls = []

    def registry(moment: str, action: str, repository: str, digest: str, *, tag: str = "", ip: str, actor: str, agent: str):
        pulls.append({"id": stable_id("registry", moment, digest), "timestamp": iso(at(moment), ms=True), "action": action, "target": {"mediaType": "application/vnd.oci.image.manifest.v1+json", "digest": digest, "repository": repository, **({"tag": tag} if tag else {})},
                      "request": {"id": stable_id("request", moment, digest), "addr": ip, "host": REGISTRY, "method": "PUT" if action == "push" else "GET", "useragent": agent}, "actor": {"name": actor}})

    pushed = lambda moment, repository, digest, tag: registry(moment, "push", repository, digest, tag=tag, ip=RUNNER, actor="ci-push", agent="buildkit/v0.25")  # noqa: E731
    fetched = lambda moment, repository, digest, node: registry(moment, "pull", repository, digest, ip=NODES[node], actor="node-pull", agent="containerd/v2.1.4")  # noqa: E731
    pushed("2026-11-05 08:12:40.311", "loket-web", first_digest, "5.4")
    pushed("2026-11-07 02:10:31.870", "loket-web", ran_digest, "5.4")
    pushed("2026-11-07 02:12:02.415", "loket-tools", tools_before, "1.2")
    fetched("2026-11-09 02:00:12.206", "loket-web", ran_digest, "node-b")
    fetched("2026-11-10 01:15:44.930", "loket-checkout", checkout, "node-b")
    pushed("2026-11-14 02:10:33.052", "loket-web", moved_digest, "5.4")
    pushed("2026-11-14 02:12:05.733", "loket-tools", tools_now, "1.2")
    fetched("2026-11-14 03:10:23.518", "loket-checkout", checkout, "node-a")
    fetched("2026-11-14 04:36:22.047", "loket-tools", tools_now, "node-a")
    fetched("2026-11-14 05:05:14.391", "loket-tools", tools_now, "node-b")
    fetched("2026-11-14 05:40:14.126", "loket-web", moved_digest, "node-b")

    # -- the web shop: the program prints local time ------------------------------------------------------------------------------
    old_uid, new_uid = stable_id("web-0", "9 November"), stable_id("web-0", "14 November")
    shopper = lambda *seed: (f"192.0.2.{between(2, 250, *seed)}" if between(0, 1, "net", *seed) else f"203.0.113.{between(80, 250, *seed)}")  # noqa: E731

    def shop_lines(start: dt.datetime, end: dt.datetime, seed: str) -> list[tuple[dt.datetime, str, str]]:
        lines, moment, n = [], start, 0
        while True:
            n += 1
            moment = later(moment, seconds=between(24, 96, seed, n), milliseconds=between(0, 999, seed, n, "ms"))
            if moment >= end:
                return lines
            kind, client = between(1, 20, seed, n, "kind"), shopper(seed, n)
            if kind <= 3:
                lines.append(said(moment, "INFO", f"preview file=/app/posters/senja-festival.svg bytes=182 client={client}"))
            else:
                path, status = ("/events/senja-festival", 200) if kind <= 10 else ("/cart", 200) if kind <= 14 else ("/checkout", 303) if kind <= 18 else ("/", 200) if kind == 19 else ("/events/senja-festifal", 404)
                lines.append(said(moment, "INFO", f"request method={'POST' if path == '/checkout' else 'GET'} path={path} status={status} ms={between(18, 240, seed, n, 'took')} client={client}"))

    def said(moment: dt.datetime, level: str, text: str) -> tuple[dt.datetime, str, str]:
        moment = moment.replace(microsecond=moment.microsecond // 1000 * 1000 + between(1, 999, moment))
        return moment, "stdout", f"{moment.astimezone(WIB):%Y-%m-%dT%H:%M:%S} {level} {text}"

    outside_folder = lambda clock, file, size: said(day(clock), "WARN", f'preview file={file} bytes={size} client={VISITOR} note="outside the poster folder"')  # noqa: E731
    saved_lines = shop_lines(day("02:22:20"), day("05:22:00"), "saved") + [
        said(day("04:08:41.300"), "INFO", f"request method=GET path=/events/senja-festival status=200 ms=64 client={VISITOR}"), said(day("04:09:17.120"), "INFO", f"preview file=/app/posters/senja-festival.svg bytes=182 client={VISITOR}"),
        outside_folder("04:12:33.118", "/etc/hostname", 6), outside_folder("04:13:05.604", "/etc/os-release", len(release_file("3.21"))), outside_folder("04:16:48.271", "/app/settings.json", len(shop_settings)), outside_folder("04:19:50.946", TOKEN_FILE, 1214)]
    saved_lines.sort(key=lambda line: line[0])
    saved_text = "".join(f"{iso(moment)[:-1]}.{moment.microsecond * 1000 + between(1, 999, 'ns', moment):09d}Z {text}\n" for moment, _, text in saved_lines).encode()
    saved_line = lambda part: f"L{next(n for n, line in enumerate(saved_lines, 1) if part in line[2])}"  # noqa: E731
    current = [said(day("05:40:17.402"), "INFO", "start version=5.4 port=8080")] + shop_lines(day("05:40:20"), day("06:30:40"), "current")
    assert not any("WARN" in line[2] for line in current)

    # -- the API server -------------------------------------------------------------------------------------------------------------
    audit: list[dict] = []
    people = {"rangga.wibowo": "10.20.0.17", "citra.lestari": "10.20.0.21"}
    tokens = {name: stable_id("token", name) for name in ("03:10", "03:58", "04:47", "05:40")}  # the kubelet renews the token file

    def asked(clock: str, verb: str, user: str, resource: str, *, ip: str = "", pod: str = "", token: str = "", agent: str = "", until: str = "", **more) -> dict:
        """One request in the namespace tickets. A long-running request leaves two events with the same auditID."""
        if more.get("subresource") in {"exec", "attach", "log"}:  # kubectl fetches the pod first
            before = later(day(clock), milliseconds=-between(90, 260, clock))
            asked(f"{before:%H:%M:%S.%f}", "get", user, resource, name=more["name"], ip=ip, pod=pod, token=token, agent=agent)
        name = user.split(":")[-1]
        if user in people:
            identity = {"groups": ["platform", "system:authenticated"]}
            more.setdefault("reason", 'RBAC: allowed by RoleBinding "platform/tickets" of ClusterRole "platform" to Group "platform"')
        else:
            space = user.split(":")[2]
            identity = {"groups": ["system:serviceaccounts", f"system:serviceaccounts:{space}", "system:authenticated"]}
            if more.get("code", 200) < 400:
                more.setdefault("reason", f'RBAC: allowed by RoleBinding "{name}/tickets" of Role "{name}" to ServiceAccount "{name}/{space}"' if space != "kube-system" else f'RBAC: allowed by ClusterRoleBinding "system:controller:{name}" of ClusterRole "system:controller:{name}" to ServiceAccount "{name}/kube-system"')
        more.setdefault("namespace", "tickets")
        event = k8s_audit(day(clock), verb=verb, user=user, ip=ip or people[user], resource=resource, groups=identity["groups"], **({"agent": agent} if agent else {}), **({"stage": "ResponseStarted"} if until else {}), **more)
        if pod:
            event["user"]["extra"] = {f"authentication.kubernetes.io/{key}": [value] for key, value in (("credential-id", f"JTI={tokens[token]}"), ("node-name", "node-b"), ("node-uid", stable_id("node", "node-b")), ("pod-name", "web-0"), ("pod-uid", pod))}
        if verb == "create" and not more.get("subresource") and more.get("name"):
            event["requestURI"] = event["requestURI"].rsplit("/", 1)[0]  # a new object is sent to the collection
        audit.append(event)
        if until:
            audit.append(event | {"stage": "ResponseComplete", "stageTimestamp": f"2026-11-14T{until}.{between(100000, 999999, clock)}Z"})
        return event

    own = lambda clock, token, pod=old_uid, ip=OLD_IP: asked(clock, "get", ACCOUNT, "configmaps", name="sale-status", ip=ip, pod=pod, token=token, agent="loket-web/5.4")  # noqa: E731
    stolen = lambda clock, verb, resource, **more: asked(clock, verb, ACCOUNT, resource, ip=OUTSIDE, pod=old_uid, token="03:58", agent="kubectl/v1.32.3 (linux/amd64) kubernetes/32cc146", **more)  # noqa: E731
    controller = lambda clock, which, verb, resource, **more: asked(clock, verb, f"system:serviceaccount:kube-system:{which}", resource, ip="10.10.0.10", agent=f"kube-controller-manager/v1.33.2 (linux/amd64) kubernetes/a57b6f7/system:serviceaccount:kube-system:{which}", **more)  # noqa: E731
    for clock, token in (("02:30:02.114", "03:10"), ("03:00:02.093", "03:10"), ("03:30:02.140", "03:10"), ("04:00:02.108", "03:58"), ("04:30:02.127", "03:58"), ("05:00:02.099", "04:47"), ("05:30:02.151", "04:47")):
        own(clock, token)
    # The token file of 02:30 was older than the one of 03:10.
    audit[0]["user"]["extra"]["authentication.kubernetes.io/credential-id"] = audit[1]["user"]["extra"]["authentication.kubernetes.io/credential-id"] = [f"JTI={stable_id('token', '02:21')}"]
    asked("02:45:10.380", "list", "rangga.wibowo", "pods")
    controller("03:10:21.204", "horizontal-pod-autoscaler", "update", "deployments", group="apps", name="checkout", subresource="scale")
    for clock, name in (("03:10:22.017", "checkout-6f7d9c8b54-hv2mz"), ("03:10:22.041", "checkout-6f7d9c8b54-qk8wt")):
        controller(clock, "replicaset-controller", "create", "pods", name=name, code=201)
    first_use = stolen("04:31:08.655", "create", "selfsubjectrulesreviews", group="authorization.k8s.io", namespace="", code=201, reason='RBAC: allowed by ClusterRoleBinding "system:basic-user" of ClusterRole "system:basic-user" to Group "system:authenticated"')
    stolen("04:33:20.412", "list", "pods")
    stolen("04:34:02.970", "list", "secrets", code=403, decision="forbid", reason=f'User "{ACCOUNT}" cannot list resource "secrets" in API group "" in the namespace "tickets"')
    created = stolen("04:36:20.283", "create", "pods", name="node-report", code=201)
    stolen("04:36:41.566", "get", "pods", name="node-report")
    shell = stolen("04:44:10.337", "get", "pods", name="orders-db-0", subresource="exec", code=101, query="command=sh&container=postgres&stdin=true&stdout=true&tty=true", until="04:52:47")
    asked("05:03:40.729", "list", "rangga.wibowo", "pods")
    debug = asked("05:05:12.440", "patch", "rangga.wibowo", "pods", name="web-0", subresource="ephemeralcontainers")
    asked("05:05:19.815", "get", "rangga.wibowo", "pods", name="web-0", subresource="attach", code=101, query=f"container={DEBUGGER}&stdin=true&stdout=true&tty=true", until="05:21:40")
    asked("05:22:10.236", "get", "rangga.wibowo", "pods", name="web-0", subresource="log", query="container=web&sinceSeconds=10800&timestamps=true")
    asked("05:25:31.608", "list", "rangga.wibowo", "pods")
    asked("05:26:12.150", "get", "rangga.wibowo", "pods", name="node-report")
    asked("05:26:40.902", "get", "rangga.wibowo", "pods", name="node-report", subresource="log", query="container=tools")
    removed = asked("05:38:02.511", "delete", "rangga.wibowo", "pods", name="node-report")
    restarted = asked("05:40:05.274", "delete", "rangga.wibowo", "pods", name="web-0")
    controller("05:40:12.066", "statefulset-controller", "create", "pods", name="web-0", code=201)
    own("05:40:18.390", "05:40", new_uid, NEW_IP)
    asked("05:41:03.718", "list", "rangga.wibowo", "pods")
    refused = stolen("05:47:31.844", "list", "pods", code=401, decision="", reason="")
    refused["user"], refused["annotations"] = {}, {}
    refused["responseStatus"] = {"metadata": {}, "status": "Failure", "message": "Unauthorized", "reason": "Unauthorized", "code": 401}
    own("06:00:02.117", "05:40", new_uid, NEW_IP)
    asked("06:18:27.049", "list", "citra.lestari", "pods")
    own("06:30:02.105", "05:40", new_uid, NEW_IP)
    audit.sort(key=lambda event: event["stageTimestamp"])
    twice = [event["auditID"] for event in audit]
    assert len(set(twice)) == len(twice) - 2
    audit_lines = lambda event: [f"L{n}" for n, item in enumerate(audit, 1) if item["auditID"] == event["auditID"]]  # noqa: E731

    # -- events of the cluster, exported because the API server keeps them for one hour only ---------------------------------------------
    happenings = []

    def event(clock: str, reason: str, name: str, uid: str, message: str, *, part: str = "", node: str = "", component: str = "kubelet", kind: str = "Pod", level: str = "Normal") -> dict:
        happenings.append({"time": iso(day(clock)), "type": level, "reason": reason, "involvedObject": {"kind": kind, "namespace": "tickets", "name": name, "uid": uid, **({"fieldPath": part} if part else {})}, "message": message, "source": {"component": component, **({"host": node} if node else {})}})
        return happenings[-1]

    def started(clock: str, name: str, uid: str, node: str, container: str, target: str, took: float, size: int, *, part: str = "containers", scheduled: bool = True) -> dict:
        moment = day(clock)
        tick = lambda seconds: f"{later(moment, seconds=seconds):%H:%M:%S}"  # noqa: E731
        where = dict(part=f"spec.{part}{{{container}}}", node=node)
        if scheduled:
            event(tick(0), "Scheduled", name, uid, f"Successfully assigned tickets/{name} to {node}", component="default-scheduler")
        event(tick(1), "Pulling", name, uid, f'Pulling image "{REGISTRY}/{target}"', **where)
        event(tick(1 + took), "Pulled", name, uid, f'Successfully pulled image "{REGISTRY}/{target}" in {took:.2f}s ({took:.2f}s including waiting). Image size: {size} bytes.', **where)
        event(tick(1 + took), "Created", name, uid, f"Created container: {container}", **where)
        return event(tick(2 + took), "Started", name, uid, f"Started container {container}", **where)

    report_uid, scaled = stable_id("pod", "node-report"), stable_id("deployment", "checkout")
    event("03:10:21", "ScalingReplicaSet", "checkout", scaled, "Scaled up replica set checkout-6f7d9c8b54 from 2 to 4", kind="Deployment", component="deployment-controller")
    for clock, name in (("03:10:22", "checkout-6f7d9c8b54-hv2mz"), ("03:10:22", "checkout-6f7d9c8b54-qk8wt")):
        started(clock, name, stable_id("pod", name), "node-a", "checkout", "loket-checkout:2.8", 2.1, 31440182)
    event("04:33:11", "Unhealthy", "web-0", old_uid, "Readiness probe failed: context deadline exceeded", part="spec.containers{web}", node="node-b", level="Warning")
    report_start = started("04:36:20", "node-report", report_uid, "node-a", "tools", "loket-tools:1.2", 2.61, 8412233)
    event("04:58:41", "Unhealthy", "web-0", old_uid, "Readiness probe failed: context deadline exceeded", part="spec.containers{web}", node="node-b", level="Warning")
    debug_start = started("05:05:12", "web-0", old_uid, "node-b", DEBUGGER, "loket-tools:1.2", 2.48, 8412233, part="ephemeralContainers", scheduled=False)
    event("05:38:02", "Killing", "node-report", report_uid, "Stopping container tools", part="spec.containers{tools}", node="node-a")
    event("05:40:05", "Killing", "web-0", old_uid, "Stopping container web", part="spec.containers{web}", node="node-b")
    event("05:40:12", "SuccessfulCreate", "web", stable_id("statefulset", "web"), "create Pod web-0 in StatefulSet web successful", kind="StatefulSet", component="statefulset-controller")
    fresh = started("05:40:12", "web-0", new_uid, "node-b", "web", WEB, 2.94, 22910467)
    happenings.sort(key=lambda item: item["time"])
    happened = lambda item: f"L{next(n for n, entry in enumerate(happenings, 1) if entry is item)}"  # noqa: E731

    # -- ticket and settings ------------------------------------------------------------------------------------------------------------------
    ticket = """INC-881: web shop slow since 11:30
Opened: Saturday 14 November 2026, 12:02 WIB (UTC+07:00), by monitoring
On call: Rangga Wibowo

12:04 rangga.wibowo: Checkout takes 8 seconds. I look at web-0 with a debug container from our toolbox image.
12:22 rangga.wibowo: Nothing strange in the process list. Saved the last three hours of the web-0 log before I change anything.
12:27 rangga.wibowo: A pod node-report is running in the namespace tickets. It is not in our repository, and its log is empty. I did not start it.
12:38 rangga.wibowo: Deleted node-report.
12:41 rangga.wibowo: Deleted web-0 so that it starts fresh. It is back.
12:52 rangga.wibowo: Checkout is fast again. Told Citra about the unknown pod. I did not save its YAML.
13:05 citra.lestari: Please leave the cluster alone from now on. I collect the evidence.
""".encode()
    config = [
        {"kind": "Policy", "name": "audit-policy", "omitStages": ["RequestReceived"], "rules": [{"level": "None", "userGroups": ["system:nodes"]}, {"level": "Metadata"}]},
        {"kind": "StatefulSet", "name": "web", "serviceAccountName": "web", "image": reference, "imagePullPolicy": "Always", "volumes": []},
        {"kind": "Role", "name": "web", "createdAt": "2026-10-02T03:40:12Z", "description": "ticket printer test", "rules": [{"resources": ["configmaps"], "verbs": ["get"]}, {"resources": ["pods"], "verbs": ["get", "list", "create"]}, {"resources": ["pods/exec"], "verbs": ["get", "create"]}]},
        {"kind": "Database", "name": "orders-db", "pod": "orders-db-0", "log_connections": "off", "log_statement": "none"},
        {"kind": "Network", "name": "pods", "addresses": "10.42.0.0/16"},
        {"kind": "Network", "name": "nodes", "addresses": "10.10.0.0/24"},
        {"kind": "Network", "name": "office and VPN", "addresses": "10.20.0.0/24"},
        {"kind": "Endpoint", "name": "Kubernetes API", "host": "api.loketsenja.example", "reachableFrom": "everywhere, a valid credential is required"},
    ]

    # -- evidence --------------------------------------------------------------------------------------------------------------------------------
    collected = lambda time: at(f"2026-11-14 {time}", WIB)  # noqa: E731
    common = dict(by="Citra Lestari, platform team")
    archive = case.evidence("loket-web-node-b.tar", exported, type="container-image", description="Image that the container of web-0 used before the restart, exported from the image store of node-b.", source="containerd image store, namespace k8s.io", device="Node node-b", method="ctr -n k8s.io images export", tool="containerd 2.1.4", acquired=collected("13:20:00"), notes="node-b holds two images of loket-web, and the tag on the node belongs to the newer one. The older one was exported by its digest. The export keeps the original manifest and the compressed layers.", **common)
    saved = case.evidence("web-0-saved.log", saved_text, type="container-log", description="Log of the container web in the pod web-0, as saved by the engineer on call at 12:22 local time.", source="kubectl logs web-0 -c web --timestamps --since=3h", device="Laptop of the engineer on call", method="File copy", tool="kubectl 1.33.2", acquired=collected("13:26:00"), notes="kubectl writes the time of the node in front of each line, in UTC. The rest of the line comes from the program. The program does not log the parameters of a request.", **common)
    node_log = case.evidence("0.log", cri(current), type="container-log", description="Log file of the container web in the pod web-0, copied from the node.", source=f"/var/log/pods/tickets_web-0_{new_uid}/web/0.log", device="Node node-b", method="File copy", tool="cp and sha256sum", acquired=collected("13:31:00"), notes="This was the only folder of a pod with the name web-0. When a pod is deleted, the node deletes its log folder.", **common)
    api = case.evidence("kube-audit.jsonl", json_lines(audit), type="cluster-audit-log", description="Audit log of the API server for the namespace tickets and its service accounts, 14 November 2026, 02:25 to 06:32 UTC.", source="/var/log/kubernetes/audit.log", device="Control plane of the cluster loket", method="Lines copied with jq", tool="jq 1.7.1", acquired=collected("13:35:00"), notes="The lines stand in the order of stageTimestamp. The audit policy is in EV-008.", **common)
    cluster = case.evidence("cluster-events.jsonl", json_lines(happenings), type="event-log", description="Events of the namespace tickets, 14 November 2026, 02:25 to 06:32 UTC.", source="Event exporter in the namespace monitoring", device="Cluster loket", method="Export of a query", tool="Event exporter 1.7", acquired=collected("13:38:00"), notes="The API server keeps events for one hour. The exporter writes every event to its own store as soon as it appears.", **common)
    store = case.evidence("registry-events.jsonl", json_lines(pulls), type="registry-log", description="Push and pull events of the image registry for the repositories loket-web, loket-tools and loket-checkout, 5 to 14 November 2026.", source="Event log of the registry", device=REGISTRY, method="File copy", tool="cp and sha256sum", acquired=collected("13:44:00"), notes="A push by tag shows the tag and the digest. The nodes ask for a manifest by its digest, so a pull shows no tag.", **common)
    incident = case.evidence("incident-INC-881.txt", ticket, type="incident-ticket", description="Text export of the incident ticket INC-881.", source="Ticket system", device="-", method="Export as text", tool="Ticket system", acquired=collected("13:47:00"), notes="People write the comments by hand. The times are local time (WIB).", **common)
    settings = case.evidence("cluster-settings.json", (json.dumps(config, indent=1) + "\n").encode(), type="configuration", description="Audit policy, one workload, one role, database logging and networks of the cluster.", source="Kubernetes API and documentation of the platform team", device="Cluster loket", method="Script with read-only access", tool="kubectl 1.33.2", acquired=collected("13:52:00"), notes="The API server showed no change of these settings on 14 November.", **common)
    case.handover(collected("14:10:00"), "transferred", ", ".join([archive, saved, node_log, api, cluster, store, incident, settings]), "Citra Lestari", to="Independent examiner", purpose="Examination for the managing director")

    ref = lambda item: f"{api}#{audit_lines(item)[0]}"  # noqa: E731
    rest = lambda item: [f"{api}#{line}" for line in audit_lines(item)[1:]] or None  # noqa: E731
    token_line, hidden_note = f"{saved}#{saved_line(TOKEN_FILE)}", f"{archive}:/layer-2.tar.gz:/app/TODO-preview.md"
    registry_line = lambda digest, action: f"{store}#L{next(n for n, item in enumerate(pulls, 1) if item['target']['digest'] == digest and item['action'] == action)}"  # noqa: E731
    setting = lambda name: f"{settings}#L{next(n for n, item in enumerate(config, 1) if item['name'] == name)}"  # noqa: E731
    replaced = f"{cluster}#{happened(fresh)}"

    # -- questions ---------------------------------------------------------------------------------------------------------------------------------
    case.question("Which credential created the pod node-report, and from where was it used?", "How could somebody get this credential?", "What else was done with it, and when did the access end?", "Which records explain the actions of the engineer on call, and what does the moved image tag mean?")
    case.task("t-digest", "What is the manifest digest of the image in EV-001?", panel="hash", kind="hash", accept=[ran_digest.split(":")[1], ran_digest], hint="Open index.json inside EV-001, or hash image-manifest.json.", proof=("fs.hash", {"ref": f"{archive}:/image-manifest.json"}, ["sha256"]), why="The tag loket-web:5.4 named three images in ten days. Only the digest says which one ran. The layers view shows that every layer matches its digest and its DiffID, so the image is unchanged.")
    case.task("t-pull", "At what UTC time did node-b fetch this image from the registry?", panel="records", kind="time", accept="2026-11-09T02:00:12Z", tolerance=1, hint="Filter EV-006 for the digest. The addresses of the nodes begin with 10.10.0.", proof=("records.open", {"ref": store, "query": f"action=pull digest={ran_digest}"}, ["rows", 0, "utc"]), why="The image was on the node five days before the sale. Nothing on 14 November could change the content of this digest.")
    case.task("t-pusher", "On 14 November the tag loket-web:5.4 moved to another digest. Which registry account pushed it?", panel="records", kind="text", accept=["ci-push"], hint="Look at the push events of loket-web in EV-006 and compare their weekdays and times.", proof=("records.open", {"ref": store, "query": f"action=push digest={moved_digest}"}, ["rows", 0, "cells", "actor.name"]), why="The build runner pushed at 02:10:33 UTC, one week after the push of 7 November and almost at the same minute. This was two hours before the first strange request. A new base image explains a new digest.")
    case.task("t-note", "A later layer of the image hides a note of the developers about a weakness. Give the path of this note.", panel="layers", kind="text", accept=["/app/TODO-preview.md", "app/TODO-preview.md", "TODO-preview.md"], hint="Open the layers view of EV-001 and read the hidden files in the layer that contains them.", proof=("cloud.layers", {"ref": archive}, ["hidden", 1, "path"]), why="Layer 2 contains the note, and layer 3 hides it. The digest shows that this note was part of the image of 7 November, so the weakness was known before the sale.")
    case.task("t-file", "At what UTC time did a client receive the file with the service account token?", panel="records", kind="time", accept="2026-11-14T04:19:50Z", tolerance=1, hint="Filter EV-002 for the word WARN. Two times stand in each line.", proof=("records.open", {"ref": saved, "query": f"file={TOKEN_FILE}"}, ["rows", 0, "utc"]), why="The node wrote 04:19:50 in UTC. The program wrote 11:19:50, because the image sets the time zone Asia/Jakarta. Both use the clock of the node, so nothing was seven hours wrong.")
    case.task("t-creator", "Which user name does the audit log give for the creation of node-report?", panel="records", kind="text", accept=[ACCOUNT], hint="Filter EV-004 for the verb create and the resource pods.", proof=("records.open", {"ref": api, "query": "verb=create resource=pods name=node-report"}, ["rows", 0, "cells", "user.username"]), why="This is the service account of the web shop, a technical identity. The record does not say who held its token.")
    case.task("t-normal", "From which address did the program that owns this service account use it before 05:40 UTC?", panel="records", kind="text", accept=OLD_IP, hint="Look for the regular requests with the userAgent loket-web/5.4.", proof=("records.open", {"ref": api, "query": f"userAgent:loket-web {old_uid}"}, ["rows", 0, "cells", "sourceIPs"]), why="Every 30 minutes the shop read a setting from its pod address. The pod node-report was created from 198.51.100.140, which is in none of the networks in EV-008, with another program and with the same token.")
    case.task("t-uid", "The user record of the request that created node-report names the pod to which the token was issued. What is the UID of this pod?", panel="records", kind="text", accept=old_uid, hint="Look for pod-uid under user.extra. Compare it with the UIDs of web-0 in EV-005.", proof=("records.open", {"ref": api, "query": "verb=create resource=pods name=node-report"}, ["rows", 0, "cells", "user.extra.authentication.kubernetes.io/pod-uid"]), why="The name web-0 was used by two pods. The token belongs to the first one, which was deleted at 05:40:05 UTC. The log in EV-003 comes from the second one.")
    case.task("t-count", "How many different requests reached the API server from the address that created node-report? Count requests, not events.", panel="records", kind="number", accept=8, hint="Filter for the source address and count by auditID.", proof=("records.count", {"ref": api, "field": "auditID", "query": f"sourceIPs={OUTSIDE}"}, ["length"]), why="Nine events are eight requests, because the open shell has two stages. One request was refused with 403, and the last one with 401: after web-0 had been deleted, its token was no longer valid.")
    case.task("t-shell", "The same token opened a shell in another pod. At what UTC time did this shell end?", panel="records", kind="time", accept="2026-11-14T04:52:47Z", tolerance=1, hint="Two events belong to the request. Compare their stageTimestamp.", proof=("records.open", {"ref": api, "query": "subresource=exec stage=ResponseComplete"}, ["rows", 0, "cells", "stageTimestamp"]), why="The shell in orders-db-0 was open from 04:44:10 to 04:52:47 UTC. The audit log records the command sh and nothing that was typed in it.")
    case.task("t-hidden", "What can nobody say about node-report from these items?", panel="notes", kind="choice", accept="body", options=[("who", "Which user name created it"), ("image", "Which image it used"), ("body", "Which command it ran and which volumes it had"), ("when", "When its container started")], hint="Read the audit policy in EV-008, and look at what EV-005 adds.", proof=("records.open", {"ref": api, "query": "verb=create resource=pods name=node-report"}, ["rows", 0, "cells", "level"]), equals="Metadata", why="The level Metadata leaves out the body of the request. The events name the image and the start. Command and volumes stood only in the pod itself, and it was deleted before anybody saved its YAML.")
    case.task("t-debug", "What is the name of the container that the engineer on call added to web-0?", panel="records", kind="text", accept=[DEBUGGER], hint="Look at the events of web-0 shortly after 05:05 UTC.", proof=("records.open", {"ref": cluster, "query": "reason=Started message:debugger"}, ["rows", 0, "cells", "message"]), equals=f"Started container {DEBUGGER}", why="kubectl debug adds such a container for a look into a running pod. The ticket announced it one minute earlier, the request came from the VPN, and it changed only web-0. The shared toolbox image is no link to node-report.")
    for label, args, count in (("one request created node-report", {"ref": api, "query": "verb=create resource=pods name=node-report"}, 1), ("one line about the token file", {"ref": saved, "query": f"file={TOKEN_FILE}"}, 1), ("no such line in the log of the new pod", {"ref": node_log, "query": 'note:"outside the poster folder"'}, 0), ("no push during the attack", {"ref": store, "query": f"action=push tag=5.4 digest!={first_digest} digest!={ran_digest} digest!={moved_digest}"}, 0), ("one shell with exec", {"ref": api, "query": "subresource=exec stage=ResponseComplete"}, 1)):
        case.prove(label, ("records.open", args, ["matched"]), count)
    case.prove("the new pod has another UID", ("records.open", {"ref": cluster, "query": "reason=Scheduled name=web-0"}, ["rows", 0, "cells", "involvedObject.uid"]), new_uid)
    case.prove("the layers match their digests", ("cloud.layers", {"ref": archive}, ["warnings", "length"]), 0)
    case.prove("the last request was refused", ("records.open", {"ref": api, "query": f"sourceIPs={OUTSIDE} code=401"}, ["rows", 0, "utc"]), iso(day("05:47:31")))

    # -- statements ----------------------------------------------------------------------------------------------------------------------------------
    case.claim("c-engineer", "The pod node-report was created with the account of Rangga Wibowo.", "contradicted", [ref(created), ref(debug)], why=f"The audit log names {ACCOUNT}, the address {OUTSIDE} and another version of kubectl. The requests of rangga.wibowo come from 10.20.0.17, and none of them creates a pod.")
    case.claim("c-token", "node-report was created with a token of the web shop's service account, from an address outside the company networks.", "confirmed", [ref(created), setting("office and VPN"), setting("pods")], why="The request names the service account, the pod to which the token was issued and the source address. EV-008 lists the networks of the company, and the address is in none of them.")
    case.claim("c-leak", "The token left the cluster through the preview function of the web shop.", "supported", [token_line, ref(first_use), ref(created)], why="The shop sent the token file to a client at 04:19:50 UTC. Eleven minutes later the token of the same pod was used from outside for the first time. The two outside addresses differ, and the log was saved by the engineer who is under suspicion. Another way remains possible.")
    case.claim("c-image", "The intruder replaced the image loket-web:5.4 in the registry during the attack.", "contradicted", [registry_line(moved_digest, "push"), registry_line(ran_digest, "push")], why="The registry shows no push between 02:12:05 UTC and the end of the log. The tag moved at 02:10:33 UTC with the weekly build, before the first strange request. The shop ran the image that node-b had fetched on 9 November.")
    case.claim("c-name", "The log file of web-0 on the node covers the time of the attack and shows no strange preview request.", "contradicted", [f"{node_log}#L1", replaced, token_line], why="This log belongs to a new pod with the same name. It starts at 05:40:17 UTC, when the attack was over, so its silence says nothing about the time before. The log that was saved from the first web-0 contains four requests for files outside the poster folder.")
    case.claim("c-clock", "The web shop wrote 11:19 next to the token file, but the token was used at 04:31. So the file was read almost seven hours too late to be the source.", "contradicted", [token_line, ref(first_use)], why="11:19:50 is local time and 04:31:08 is UTC. In UTC the file was sent at 04:19:50, eleven minutes before the first use. The container has no clock of its own. It has only its own time zone.")
    case.claim("c-data", "The intruder copied customer data from the order database.", "inconclusive", [ref(shell), setting("orders-db")], why="A shell was open in the database pod for more than eight minutes. The audit log does not record what was typed, and the database logs neither connections nor statements. The customers may have to be informed all the same. That is a decision about risk and not a finding.")
    case.claim("c-node", "The pod node-report could read the disk of its node.", "inconclusive", [ref(created), setting("audit-policy")], why="Volumes stand in the body of the request, and the audit policy does not record it. The name of the pod proves nothing about its rights. The pod was deleted before its YAML was saved.")

    # -- key evidence, timeline, procedures ------------------------------------------------------------------------------------------------------------
    case.key(ref(created), "Creation of node-report in the audit log", "Names the service account, the outside address and the pod to which the token belongs.")
    case.key(token_line, "Web shop sends the token file to a client", "The most likely moment at which the credential left the cluster.")
    case.key(ref(first_use), "First use of the token from outside", "Start of the misuse, eleven minutes after the file was sent.")
    case.key(ref(shell), "Shell in the database pod", "The most serious action, and the limit of what the logs can say.", also=rest(shell))
    case.key(ref(debug), "Debug container of the engineer on call", "Looks similar and is explained by user, address and ticket.", also=[f"{cluster}#{happened(debug_start)}", incident])
    case.key(registry_line(moved_digest, "push"), "Weekly build moves the tag", "Explains why the registry and the node show different digests.")
    case.key(hidden_note, "Note about the preview function in layer 2", "Shows that the weakness was known, and it is invisible in the running container.")
    case.key(replaced, "New pod with the name web-0", "Separates the two pods, and so the two logs.", also=[ref(restarted)])
    routine = {ACCOUNT, "rangga.wibowo"}
    case.acceptable(*[f"{api}#L{n}" for n, item in enumerate(audit, 1) if item["sourceIPs"] == [OUTSIDE] or item["user"].get("username") in routine or item["objectRef"].get("name") in {"web-0", "node-report"}])
    case.acceptable(*[f"{cluster}#L{n}" for n, item in enumerate(happenings, 1) if item["involvedObject"]["name"] in {"web-0", "node-report", "web"}])
    case.acceptable(*[f"{saved}#L{n}" for n, line in enumerate(saved_lines, 1) if VISITOR in line[2]], *[f"{store}#L{n}" for n in range(1, len(pulls) + 1)], *[f"{settings}#L{n}" for n in range(1, len(config) + 1)])
    case.acceptable(archive, saved, node_log, api, cluster, store, incident, settings, f"{node_log}#L1", f"{archive}:/image-manifest.json", f"{archive}:/index.json", f"{archive}:/config.json")
    case.event(token_line, day("04:19:50"), "Web shop sends the token file to 198.51.100.23")
    case.event(ref(first_use), day("04:31:08"), "First request with the token from 198.51.100.140")
    case.event(ref(created), day("04:36:20"), "node-report created with the service account web")
    case.event(ref(shell), day("04:44:10"), "Shell opened in orders-db-0 with the same token", also=rest(shell))
    case.event(ref(debug), day("05:05:12"), "Engineer on call adds a debug container to web-0")
    case.event(ref(removed), day("05:38:02"), "Engineer on call deletes node-report", also=[f"{cluster}#L{n}" for n, item in enumerate(happenings, 1) if item["message"] == "Stopping container tools"])
    case.event(ref(restarted), day("05:40:05"), "Engineer on call deletes web-0, and the token loses its validity", also=[f"{cluster}#L{n}" for n, item in enumerate(happenings, 1) if item["message"] == "Stopping container web"])
    case.event(ref(refused), day("05:47:31"), "Request from 198.51.100.140 refused with 401")
    case.procedure("Image identified by digest, layers checked", ["cloud.layers"], archive)
    case.procedure("Container log of the first pod examined", ["records.open"], saved)
    case.procedure("Audit log examined", ["records.open"], api)
    case.procedure("Audit events counted by a field, so that stages do not count twice", ["records.count"], api)
    case.procedure("Cluster events compared", ["records.open"], cluster)
    case.procedure("Registry events compared with the digest", ["records.open"], store)
    case.procedure("Sources merged on one timeline", ["timeline.collect"])

    # -- guidance ----------------------------------------------------------------------------------------------------------------------------------------
    case.objective("Identify the image that ran and explain the moved tag", ["t-digest", "t-pull", "t-pusher", "t-note", "c-image"])
    case.objective("Trace the credential that created the pod from its origin to its use", ["t-file", "t-creator", "t-normal", "c-token", "c-leak", "c-clock"])
    case.objective("Keep two pods with one name apart", ["t-uid", "c-name"])
    case.objective("Compare the requests of the engineer on call with those of the unknown user", ["t-count", "t-shell", "t-debug", "c-engineer"])
    case.objective("Name what the records leave open", ["t-hidden", "c-data", "c-node"])
    case.guide("Preserve first", "Verify the SHA-256 of all eight items against the acquisition record, then make working copies. Never start the exported image.", "register")
    case.guide("Make a coverage table", "Write down for each source what it records, for which period and with which clock. EV-008 shows the audit policy and the logging of the database.", "records", settings)
    case.guide("Identify the image", "Find the manifest digest of EV-001 and look at its layers, also at files that a later layer hides. Follow the digest and the tag through EV-006.", "layers", archive)
    case.guide("Start with the unknown pod", "Find the request that created it in EV-004. Read user, source address, program and the fields under user.extra. Then collect everything else from the same source.", "records", api)
    case.guide("Compare with normal use", "Look for the usual requests of the same account and for the requests of the engineer on call. Compare address, program and time with the ticket.", "records", api)
    case.guide("Check which pod a log belongs to", "A pod name can be used again. The UID cannot. Compare the UIDs in EV-005, in the audit log and in the path of EV-003.", "records", cluster)
    case.guide("Use one time zone", "Note for each time who wrote it: the node, the program in the container, the API server or a person. Convert everything to UTC before you compare.", "timeline")
    case.guide("Word your conclusions", "Say which credential did something, and keep it apart from the person or program that held it. Name the actions that no source could record.", "notes")
    case.hint("Count audit events by auditID. One long request leaves two events.", "A tag can move. A digest names one image for ever.", "The first time in a container log line comes from the node, the second one from the program.", "Two containers from the same image have no other connection than the image.")
    case.reflect(
        limitations=["The command, the environment and the volumes of node-report are lost.", "The log of the first web-0 covers 02:22 to 05:22 UTC on 14 November. Earlier lines, and the last 18 minutes before its deletion, are gone.", "The log of the first web-0 was saved by the engineer on call, who is under suspicion. The audit log confirms the time and the options of this request, and nothing confirms the content of the file.", "Nothing records what was typed in the shell in orders-db-0 or in the debug container.", "The outside addresses say nothing about the person who used them."],
        alternatives=["The client who received the token file and the user of the token may be different people.", "The token may have been read in another way that left no trace in these logs, for example with the older role for the ticket printer test.", "The slow checkout may have had an ordinary cause on the day of a big sale.", "Everybody who held the token could use it from outside. The records neither accuse nor clear a person."],
        lesson="Four things had one name and two meanings: the tag loket-web:5.4, the pod web-0, the time 11:19 and the toolbox image. Digest, UID, time zone and user record took them apart. The service account did it, and nobody knows yet who held its token.",
        explanation="The preview function of the web shop returned files that were not posters. This weakness stood in a note that the image still contains in layer 2. At 04:19:50 UTC the shop sent its service account token to 198.51.100.23. From 04:31:08 UTC this token was used from 198.51.100.140. It created the pod node-report at 04:36:20 and opened a shell in orders-db-0 from 04:44:10 to 04:52:47. The role of the web shop allowed both, because of an old test. The account of Rangga Wibowo added a debug container to web-0 at 05:05:12, as the ticket says, and deleted node-report at 05:38:02 and web-0 at 05:40:05. This made the token invalid, and a request from the outside address was refused at 05:47:31. The new web-0 fetched the image that the weekly build had pushed at 02:10:33, so the digests differ. The deletions removed the only description of node-report. Whether customer data was copied remains open.")
    return case
