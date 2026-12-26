"""LAB-16 The Layer Below (advanced): exercises for DF-309 and DF-313. A deleted file in an image, and one order in four logs."""

import datetime as dt
import hashlib
import json
import uuid

from ..lib.case import Case
from ..lib.clock import WIB, at, iso, later
from ..lib.cloud import cri, docker_event, image, json_lines, k8s_audit, layer, stable_id

DF309, DF313 = "container-and-kubernetes-forensics", "distributed-systems-forensics"
REGISTRY, SECRET = "registry.kebunkotak.example", "supplier-login"
OLD_POD, NEW_POD = "orders-6d8f7c9b54-9dz7m", "orders-6d8f7c9b54-k2xqv"
BEHIND = 94  # seconds: the clock of app-1 stood still during a snapshot
ORDER = 48213

CLIENT = '''"""Client for the payments service."""
import uuid

ATTEMPTS = 2
TIMEOUT = 2.0


def charge(http, order, amount):
    for attempt in range(1, ATTEMPTS + 1):
        key = str(uuid.uuid4())
        try:
            return http.post("/charges", json={"order": order, "amount": amount}, headers={"Idempotency-Key": key}, timeout=TIMEOUT)
        except TimeoutError:
            continue
    raise RuntimeError("payments did not answer")
'''
START = """#!/bin/sh
say() { echo "$(date '+%Y-%m-%d %H:%M:%S') start.sh: $*"; }
[ -f /app/settings.json ] && say "settings file /app/settings.json found"
if [ -f /app/deploy.env ]; then . /app/deploy.env; else say "/app/deploy.env not found, reading the supplier login from the environment"; fi
exec python3 /app/server.py
"""


def hexes(count: int, *seed: object) -> str:
    return hashlib.sha256(":".join(map(str, seed)).encode()).hexdigest()[:count]


def between(low: int, high: int, *seed: object) -> int:
    """A delay in milliseconds that depends only on the seed."""
    return low + int(hexes(8, "delay", *seed), 16) % (high - low + 1)


def key_of(*seed: object) -> str:
    return str(uuid.UUID(hexes(32, "key", *seed), version=4))


def build() -> Case:
    case = Case(
        "lab-containers", code="LAB-16", kind="lab", level="advanced", title="The Layer Below", minutes=60,
        summary="A vegetable box shop asks two questions about its cluster: is a deleted password file really gone from an image, and why was one order charged twice? Open the layers, read the runtime and audit records, and put four logs with different clocks into order.",
        organization="Kebun Kotak (fictional)", role="You examine the exports for Kebun Kotak. The owner of the shop has authorised the examination of these ten items in writing.",
        scenario=[
            "Kebun Kotak sells vegetable boxes in Malang. The shop runs in a small Kubernetes cluster of five virtual machines. The program orders takes an order, asks the program payments to charge the customer and sends a message to the warehouse.",
            "On Wednesday 14 October 2026 the supplier Sumber Daun reported a login with the shop's account kebun-orders at 17:20 local time (WIB, UTC+07:00) from an address that nobody knows. The password of this account once stood in a file called deploy.env. The developer Bagas Nugraha says that this file was deleted from the image before anybody outside received it. A test company got the image as a file on Tuesday.",
            "On the same evening a customer complained about two charges for one box, order 48213. The payment team says that the customer tapped twice. The order team says that the payment program did it alone. On Thursday morning operations collected ten items for you.",
        ],
        tools=["docker", "kubectl", "shell"], domains=["cloud"],
    )

    # -- the image: two builds under one tag -------------------------------------------------------------------------------
    first_build, second_build = at("2026-10-12 05:47:52"), at("2026-10-13 02:20:27")
    base = layer({
        "etc/os-release": 'NAME="Kebun Base"\nVERSION_ID="12"\nID=kebun\n', "etc/passwd": "root:x:0:0:root:/root:/bin/sh\napp:x:1000:1000:app:/app:/bin/sh\n", "bin/sh": "stand-in for the shell of this teaching image\n",
        "usr/bin/python3": "stand-in for the interpreter of this teaching image\n", "usr/share/zoneinfo/Asia/Jakarta": "stand-in for the time zone file\n",
    }, time=at("2026-09-21 08:14:05"), modes={"bin/sh": 0o755, "usr/bin/python3": 0o755})
    hidden_file = "# supplier login for the order import\nSUPPLIER_URL=https://portal.sumberdaun.example\nSUPPLIER_USER=kebun-orders\nSUPPLIER_PASSWORD=teaching-value-not-a-password\n"
    settings = {"payments_url": "http://payments:8080", "queue": "deliveries", "log_level": "debug"}
    program = layer({
        "app/README.md": "# orders\n\nTakes orders, asks payments for the charge and tells the warehouse.\n", "app/deploy.env": hidden_file, "app/payments_client.py": CLIENT, "app/settings.json": json.dumps(settings, indent=1) + "\n",
        "app/server.py": '"""HTTP server of the orders service (shortened for teaching)."""\nfrom payments_client import charge\n\nVERSION = "3.8"\nPORT = 8080\n', "app/start.sh": START,
    }, time=at("2026-10-12 05:31:40"), owner=(1000, 1000, "app"), modes={"app/start.sh": 0o755, "app/deploy.env": 0o600})
    release = layer({"app/settings.json": json.dumps(settings | {"log_level": "info"}, indent=1) + "\n"}, time=at("2026-10-12 05:33:02"), owner=(1000, 1000, "app"))
    removal = layer({}, time=second_build, removed=["app/deploy.env"])
    early = [(at("2026-09-21 08:14:05"), "ADD rootfs.tar / # kebun-base:12", base), (first_build, "ENV TZ=Asia/Jakarta", None), (first_build, "WORKDIR /app", None), (first_build, "COPY . /app # buildkit", program), (first_build, "COPY settings.release.json /app/settings.json # buildkit", release)]
    late = [("USER app", None), ('CMD ["/app/start.sh"]', None)]
    config = {"User": "app", "Env": ["PATH=/usr/bin:/bin", "TZ=Asia/Jakarta"], "Cmd": ["/app/start.sh"], "WorkingDir": "/app", "ExposedPorts": {"8080/tcp": {}}}
    old_image = image("kebun-orders:3.8", early + [(first_build, *step) for step in late], config=config, compress=True)
    new_image = image("kebun-orders:3.8", early + [(second_build, "RUN /bin/sh -c rm /app/deploy.env # buildkit", removal)] + [(second_build, *step) for step in late], config=config, compress=True)

    def digest_of(archive: bytes) -> str:
        import io
        import tarfile
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            return json.load(tar.extractfile("index.json"))["manifests"][0]["digest"]

    old_digest, new_digest = digest_of(old_image), digest_of(new_image)
    former_digest = "sha256:" + hexes(64, "kebun-orders 3.7")
    diff_id = lambda data: "sha256:" + hashlib.sha256(data).hexdigest()  # noqa: E731

    # -- the build server ------------------------------------------------------------------------------------------------------
    full = f"{REGISTRY}/kebun-orders"
    runtime = []

    def happened(moment: str, kind: str, action: str, actor: str, **attributes):
        runtime.append(docker_event(at(moment), kind, action, actor, **attributes))

    def trial(moment: str, digest: str):
        start, container = at(moment), hexes(64, "trial", moment)
        for seconds, action, more in ((0, "create", {}), (0.4, "start", {}), (7.9, "die", {"execDuration": "7", "exitCode": "0"}), (8.1, "destroy", {})):
            runtime.append(docker_event(later(start, seconds=seconds), "container", action, container, image="kebun-orders:3.8", name="orders-trial", **more))

    happened("2026-10-12 05:41:17", "image", "pull", f"{REGISTRY}/kebun-base:12", name=f"{REGISTRY}/kebun-base")
    happened("2026-10-12 05:47:55", "image", "tag", old_digest, name="kebun-orders:3.8")
    trial("2026-10-12 05:48:21", old_digest)
    happened("2026-10-12 05:49:02", "image", "tag", old_digest, name=f"{full}:3.8")
    happened("2026-10-12 05:49:04", "image", "push", f"{full}:3.8", name=full)
    happened("2026-10-12 06:30:00", "image", "save", former_digest, name=former_digest)
    happened("2026-10-13 02:20:31", "image", "tag", new_digest, name="kebun-orders:3.8")
    trial("2026-10-13 02:20:44", new_digest)
    happened("2026-10-13 02:21:13", "image", "tag", new_digest, name=f"{full}:3.8")
    happened("2026-10-13 02:21:15", "image", "push", f"{full}:3.8", name=full)
    happened("2026-10-13 03:12:40", "image", "save", new_digest, name=new_digest)
    save_line = f"L{next(n for n, item in enumerate(runtime, 1) if item['Action'] == 'save' and item['Actor']['ID'] == new_digest)}"

    # -- the cluster --------------------------------------------------------------------------------------------------------------
    uid = lambda name: stable_id("pod", name)  # noqa: E731

    def pod(name: str, node: str, ip: str, created: str, tag: str, digest: str, *, secret: str = "", restarted: tuple[str, str] | None = None) -> dict:
        app, repository, started = name.split("-")[0], f"{REGISTRY}/{tag.split(':')[0]}", iso(later(at(created), seconds=4))
        running = {"name": app, "image": f"{REGISTRY}/{tag}", "imageID": f"{repository}@{digest}", "containerID": f"containerd://{hexes(64, name, restarted)}", "ready": True, "started": True, "restartCount": 1 if restarted else 0, "state": {"running": {"startedAt": iso(at(restarted[1])) if restarted else started}},
                   "lastState": {"terminated": {"containerID": f"containerd://{hexes(64, name)}", "exitCode": 1, "reason": "Error", "startedAt": started, "finishedAt": iso(at(restarted[0]))}} if restarted else {}}
        return {"apiVersion": "v1", "kind": "Pod",
                "metadata": {"name": name, "namespace": "shop", "uid": uid(name), "creationTimestamp": iso(at(created)), "labels": {"app": app, "pod-template-hash": name.split("-")[1]}, "ownerReferences": [{"apiVersion": "apps/v1", "kind": "ReplicaSet", "name": name.rsplit("-", 1)[0], "controller": True}]},
                "spec": {"containers": [{"name": app, "image": f"{REGISTRY}/{tag}", "imagePullPolicy": "IfNotPresent", "ports": [{"containerPort": 8080}], "envFrom": [{"configMapRef": {"name": f"{app}-settings"}}, *([{"secretRef": {"name": secret}}] if secret else [])]}], "nodeName": node, "restartPolicy": "Always", "serviceAccountName": "default"},
                "status": {"phase": "Running", "podIP": ip, "startTime": iso(at(created)), "containerStatuses": [running]}}

    pods = [
        pod("gateway-5b7d9f6c48-tq8wz", "gw-1", "10.42.1.12", "2026-10-06 03:15:22", "kebun-gateway:2.1", "sha256:" + hexes(64, "gateway 2.1")),
        pod(OLD_POD, "app-1", "10.42.2.31", "2026-10-12 05:52:07", "kebun-orders:3.8", old_digest, secret=SECRET),
        pod(NEW_POD, "app-2", "10.42.3.18", "2026-10-13 04:02:11", "kebun-orders:3.8", new_digest, secret=SECRET, restarted=("2026-10-14 06:40:10", "2026-10-14 06:40:12")),
        pod("payments-7c5b8d9f64-m4lpx", "pay-1", "10.42.4.9", "2026-10-06 03:15:40", "kebun-payments:5.2", "sha256:" + hexes(64, "payments 5.2")),
        pod("warehouse-84f6c7d5b9-x7c2n", "wh-1", "10.42.5.7", "2026-10-06 03:16:03", "kebun-warehouse:1.9", "sha256:" + hexes(64, "warehouse 1.9")),
    ]
    listing = (json.dumps({"apiVersion": "v1", "items": pods, "kind": "List", "metadata": {"resourceVersion": ""}}, indent=1) + "\n").encode()

    def service_line(moment: dt.datetime, service: str, host: str, event: str, level: str = "info", **fields) -> dict:
        return {"time": iso(moment, ms=True), "host": host, "service": service, "level": level, "event": event, **fields}

    shell_line = lambda moment, text: (moment, "stdout", f"{moment.astimezone(WIB):%Y-%m-%d %H:%M:%S} start.sh: {text}")  # noqa: E731
    console = [shell_line(at("2026-10-14 06:40:12.118204"), "settings file /app/settings.json found"), shell_line(at("2026-10-14 06:40:12.119377"), "/app/deploy.env not found, reading the supplier login from the environment")]
    spoken = lambda moment, event, **fields: console.append((later(moment, milliseconds=1), "stdout", json.dumps(service_line(moment, "orders", "app-2", event, **fields), separators=(",", ":"))))  # noqa: E731
    spoken(at("2026-10-14 06:40:12.874"), "start", version="3.8", port=8080)
    spoken(at("2026-10-14 06:40:13.402"), "supplier.login", account="kebun-orders", result="ok")
    for number, moment, amount in ((48163, "2026-10-14 06:52:30.215", 120000), (48167, "2026-10-14 07:20:08.640", 95000), (48171, "2026-10-14 07:41:55.071", 185000), (48180, "2026-10-14 08:33:19.508", 240000), (48188, "2026-10-14 09:10:44.933", 120000)):
        start, trace = at(moment), hexes(32, "trace", number)
        spoken(start, "request.in", trace_id=trace, order=number, amount=amount)
        spoken(later(start, milliseconds=between(420, 760, number)), "response.out", trace_id=trace, order=number, status=200)
    spoken(at("2026-10-14 09:30:00.012"), "supplier.import", account="kebun-orders", items=41)

    audit = []
    PEOPLE = {"intan.maharani": (["platform", "system:authenticated"], "10.20.0.14"), "bagas.nugraha": (["developers", "system:authenticated"], "10.20.0.31")}

    def asked(moment: str, verb: str, user: str, resource: str, *, ip: str = "", agent: str = "", until: str = "", **more):
        """One request. A long-running request leaves two events with the same auditID."""
        if more.get("subresource"):  # kubectl fetches the pod before it opens a log or a shell
            before = later(at(moment), milliseconds=-between(90, 260, moment))
            asked(f"{before:%Y-%m-%d %H:%M:%S.%f}", verb, user, resource, name=more["name"], reason=more["reason"])
        groups = PEOPLE[user][0] if user in PEOPLE else ["system:nodes", "system:authenticated"] if user.startswith("system:node:") else ["system:serviceaccounts", f"system:serviceaccounts:{user.split(':')[2]}", "system:authenticated"]
        event = k8s_audit(at(moment), verb=verb, user=user, ip=ip or PEOPLE[user][1], resource=resource, namespace="shop", groups=groups, **({"agent": agent} if agent else {}), **({"stage": "ResponseStarted"} if until else {}), **more)
        audit.append(event)
        if until:
            audit.append(event | {"stage": "ResponseComplete", "stageTimestamp": f"{iso(at(until))[:-1]}.{between(100000, 999999, moment)}Z"})

    def refused(moment: str):
        account = "system:serviceaccount:shop:report-job"
        asked(moment, "get", account, "secrets", name=SECRET, ip=f"10.42.3.{between(40, 90, moment)}", agent="report-job/1.4", code=403, decision="forbid", reason=f'User "{account}" cannot get resource "secrets" in API group "" in the namespace "shop"')

    role = lambda name, user: f'RBAC: allowed by RoleBinding "{name}/shop" of Role "{name}" to Group "{user}"'  # noqa: E731
    asked("2026-10-14 02:58:14.207", "list", "intan.maharani", "pods", reason=role("shop-admin", "platform"))
    asked("2026-10-14 03:05:40.881", "get", "bagas.nugraha", "deployments", group="apps", name="orders", reason=role("shop-developer", "developers"))
    refused("2026-10-14 04:00:02.114")
    asked("2026-10-14 04:12:33.459", "get", "bagas.nugraha", "secrets", name=SECRET, reason=role("shop-developer", "developers"))
    asked("2026-10-14 04:12:51.930", "get", "bagas.nugraha", "configmaps", name="orders-settings", reason=role("shop-developer", "developers"))
    refused("2026-10-14 05:00:02.090")
    asked("2026-10-14 06:00:02.131", "watch", "system:node:app-2", "secrets", ip="10.10.0.22", agent="kubelet/v1.33.2 (linux/amd64) kubernetes/a57b6f7", until="2026-10-14 06:08:27", query=f"allowWatchBookmarks=true&fieldSelector=metadata.name%3D{SECRET}&watch=true")
    for event in audit[-2:]:
        event["objectRef"] = {"resource": "secrets", "namespace": "shop", "name": SECRET, "apiVersion": "v1"}  # the API server takes the name from the field selector
    refused("2026-10-14 06:00:02.166")
    asked("2026-10-14 06:41:20.640", "get", "intan.maharani", "pods", name=NEW_POD, subresource="log", query="container=orders", reason=role("shop-admin", "platform"))
    asked("2026-10-14 06:43:05.218", "get", "intan.maharani", "pods", name=NEW_POD, subresource="exec", code=101, query="command=ls&command=-l&command=%2Fapp&container=orders&stderr=true&stdout=true", until="2026-10-14 06:43:05", reason=role("shop-admin", "platform"))
    asked("2026-10-14 06:44:30.702", "get", "intan.maharani", "pods", name=NEW_POD, subresource="exec", code=101, query="command=sh&container=orders&stdin=true&stdout=true&tty=true", until="2026-10-14 06:49:02", reason=role("shop-admin", "platform"))
    refused("2026-10-14 07:00:02.105")
    refused("2026-10-14 08:00:02.098")
    asked("2026-10-14 08:20:11.377", "patch", "system:serviceaccount:ci:deployer", "deployments", group="apps", name="gateway", ip="10.20.0.9", agent="kubectl/v1.33.2 (linux/amd64) kubernetes/a57b6f7", reason='RBAC: allowed by RoleBinding "deployer/shop" of Role "deployer" to ServiceAccount "deployer/ci"')
    refused("2026-10-14 09:00:02.120")
    asked("2026-10-14 09:15:03.518", "list", "bagas.nugraha", "pods", reason=role("shop-developer", "developers"))
    asked("2026-10-14 09:15:20.066", "get", "bagas.nugraha", "pods", name=OLD_POD, subresource="log", query="container=orders&tailLines=200", reason=role("shop-developer", "developers"))
    refused("2026-10-14 10:00:02.103")
    audit.sort(key=lambda event: event["stageTimestamp"])
    exec_ids = {event["auditID"] for event in audit if event["objectRef"].get("subresource") == "exec"}
    assert len(exec_ids) == 2 and len({event["auditID"] for event in audit}) == len(audit) - 3
    audit_line = lambda test: f"L{next(n for n, event in enumerate(audit, 1) if test(event))}"  # noqa: E731
    secret_line = audit_line(lambda event: event["user"]["username"] == "bagas.nugraha" and event["objectRef"]["resource"] == "secrets")

    # -- one evening in four logs -----------------------------------------------------------------------------------------------------
    HOSTS = {"gateway": "gw-1", "orders": "app-1", "payments": "pay-1", "warehouse": "wh-1"}
    lines: dict[str, list[tuple[dt.datetime, dict]]] = {name: [] for name in HOSTS}

    def write(service: str, true: dt.datetime, event: str, level: str = "info", **fields) -> dict:
        """``true`` is the real time. The service prints the time of its own host."""
        printed = later(true, seconds=-BEHIND) if service == "orders" else true
        line = service_line(printed, service, HOSTS[service], event, level, **fields)
        lines[service].append((printed, line))
        return line

    charges = iter(range(7312, 7330))

    def usual(number: int, moment: str, amount: int, client: str, upstream: str = "app-1"):
        """An order without any trouble. EV-007 holds only the instance on app-1."""
        t, trace, span = at(moment), hexes(32, "trace", number), lambda name: hexes(16, "span", number, name)
        step = lambda low, high, name: later(t, milliseconds=between(low, high, number, name))  # noqa: E731
        orders = write if upstream == "app-1" else lambda *args, **fields: None
        key, message = key_of(number), f"msg-{hexes(6, 'message', number)}"
        write("gateway", t, "request.in", trace_id=trace, span_id=span("a1"), order=number, method="POST", path=f"/orders/{number}/pay", client=client)
        t = step(5, 9, 1); write("gateway", t, "call.out", trace_id=trace, span_id=span("a2"), parent_id=span("a1"), order=number, target="orders", upstream=upstream)  # noqa: E702
        t = step(9, 14, 2); orders("orders", t, "request.in", trace_id=trace, span_id=span("b1"), parent_id=span("a2"), order=number, amount=amount)  # noqa: E702
        t = step(15, 25, 3); orders("orders", t, "call.out", trace_id=trace, span_id=span("b2"), parent_id=span("b1"), order=number, target="payments", attempt=1, idempotency_key=key, timeout_ms=2000)  # noqa: E702
        t = step(7, 12, 4); write("payments", t, "request.in", trace_id=trace, span_id=span("c1"), parent_id=span("b2"), order=number, idempotency_key=key, key_state="new")  # noqa: E702
        charge = f"ch_{next(charges)}"
        t = step(3, 5, 5); write("payments", t, "processor.call", trace_id=trace, span_id=span("c1"), order=number, charge_id=charge, amount=amount)  # noqa: E702
        t = step(410, 690, 6); write("payments", t, "charge.captured", trace_id=trace, span_id=span("c1"), order=number, charge_id=charge, amount=amount)  # noqa: E702
        t = step(2, 4, 7); write("payments", t, "response.out", trace_id=trace, span_id=span("c1"), order=number, charge_id=charge, status=200)  # noqa: E702
        t = step(8, 13, 8); orders("orders", t, "call.reply", trace_id=trace, span_id=span("b2"), order=number, attempt=1, charge_id=charge, status=200)  # noqa: E702
        t = step(7, 11, 9); orders("orders", t, "message.publish", trace_id=trace, span_id=span("b4"), parent_id=span("b1"), order=number, queue="deliveries", message_id=message)  # noqa: E702
        t = step(3, 6, 10); orders("orders", t, "response.out", trace_id=trace, span_id=span("b1"), order=number, status=200)  # noqa: E702
        write("gateway", step(9, 13, 11), "response.out", trace_id=trace, span_id=span("a1"), order=number, status=200)
        t = step(22, 34, 12); write("warehouse", t, "message.in", queue="deliveries", message_id=message, delivery=1, order=number, trace_id=trace, span_id=span("d1"), parent_id=span("b4"))  # noqa: E702
        t = step(38, 60, 13); write("warehouse", t, "box.reserved", message_id=message, order=number, box=f"B-{2160 + number % 100}")  # noqa: E702
        write("warehouse", step(4, 8, 14), "message.ack", message_id=message, delivery=1, order=number)

    usual(48209, "2026-10-14 11:38:12.604", 95000, "192.0.2.61")
    usual(48211, "2026-10-14 11:39:41.187", 240000, "198.51.100.18")
    usual(48212, "2026-10-14 11:41:03.442", 120000, "192.0.2.140", upstream="app-2")

    def moment(clock: str) -> dt.datetime:
        return at(f"2026-10-14 11:42:{clock}")

    trace, span, amount = hexes(32, "trace", ORDER), lambda name: hexes(16, "span", ORDER, name), 185000
    keys, message, link = (key_of(ORDER, 1), key_of(ORDER, 2)), f"msg-{hexes(6, 'message', ORDER)}", {"trace_id": trace}
    slow = f"ch_{next(charges)}"
    tapped = write("gateway", moment("07.310"), "request.in", **link, span_id=span("a1"), order=ORDER, method="POST", path=f"/orders/{ORDER}/pay", client="198.51.100.34")
    sent = write("gateway", moment("07.318"), "call.out", **link, span_id=span("a2"), parent_id=span("a1"), order=ORDER, target="orders", upstream="app-1")
    arrived = write("orders", moment("07.330"), "request.in", **link, span_id=span("b1"), parent_id=span("a2"), order=ORDER, amount=amount)
    attempt1 = write("orders", moment("07.352"), "call.out", **link, span_id=span("b2"), parent_id=span("b1"), order=ORDER, target="payments", attempt=1, idempotency_key=keys[0], timeout_ms=2000)
    write("payments", moment("07.361"), "request.in", **link, span_id=span("c1"), parent_id=span("b2"), order=ORDER, idempotency_key=keys[0], key_state="new")
    write("payments", moment("07.365"), "processor.call", **link, span_id=span("c1"), order=ORDER, charge_id=slow, amount=amount)
    usual(48214, "2026-10-14 11:42:08.120", 95000, "192.0.2.77")
    quick = f"ch_{next(charges)}"
    write("orders", moment("09.352"), "call.timeout", "warn", **link, span_id=span("b2"), order=ORDER, attempt=1, waited_ms=2000)
    attempt2 = write("orders", moment("09.355"), "call.out", **link, span_id=span("b3"), parent_id=span("b1"), order=ORDER, target="payments", attempt=2, idempotency_key=keys[1], timeout_ms=2000)
    second_in = write("payments", moment("09.364"), "request.in", **link, span_id=span("c2"), parent_id=span("b3"), order=ORDER, idempotency_key=keys[1], key_state="new")
    write("payments", moment("09.367"), "processor.call", **link, span_id=span("c2"), order=ORDER, charge_id=quick, amount=amount)
    captured2 = write("payments", moment("09.902"), "charge.captured", **link, span_id=span("c2"), order=ORDER, charge_id=quick, amount=amount)
    write("payments", moment("09.905"), "response.out", **link, span_id=span("c2"), order=ORDER, charge_id=quick, status=200)
    write("orders", moment("09.917"), "call.reply", **link, span_id=span("b3"), order=ORDER, attempt=2, charge_id=quick, status=200)
    write("orders", moment("09.926"), "message.publish", **link, span_id=span("b4"), parent_id=span("b1"), order=ORDER, queue="deliveries", message_id=message)
    write("orders", moment("09.931"), "response.out", **link, span_id=span("b1"), order=ORDER, status=200)
    write("gateway", moment("09.943"), "response.out", **link, span_id=span("a1"), order=ORDER, status=200)
    parcel = dict(queue="deliveries", message_id=message, order=ORDER, **link, parent_id=span("b4"))
    write("warehouse", moment("09.958"), "message.in", **parcel, delivery=1, span_id=span("d1"))
    write("warehouse", moment("10.010"), "box.reserved", message_id=message, order=ORDER, box="B-2207")
    write("warehouse", moment("10.027"), "ack.failed", "warn", message_id=message, delivery=1, order=ORDER, reason="connection to the queue closed")
    captured1 = write("payments", moment("10.702"), "charge.captured", **link, span_id=span("c1"), order=ORDER, charge_id=slow, amount=amount)
    write("payments", moment("10.705"), "response.failed", "warn", **link, span_id=span("c1"), order=ORDER, charge_id=slow, reason="the caller closed the connection")
    count_start = write("warehouse", moment("10.719"), "stock.count.start", trigger="timer", shelf="A")
    write("warehouse", moment("16.240"), "stock.count.end", shelf="A", boxes=214)
    again = write("warehouse", moment("40.031"), "message.in", **parcel, delivery=2, span_id=span("d2"))
    write("warehouse", moment("40.034"), "message.known", message_id=message, order=ORDER, action="already processed, nothing changed")
    write("warehouse", moment("40.039"), "message.ack", message_id=message, delivery=2, order=ORDER)
    usual(48215, "2026-10-14 11:43:30.755", 185000, "203.0.113.88")
    usual(48216, "2026-10-14 11:44:52.309", 120000, "192.0.2.61")
    for entries in lines.values():
        entries.sort(key=lambda item: item[0])
    row = lambda service, wanted: f"L{next(n for n, (_, line) in enumerate(lines[service], 1) if line is wanted)}"  # noqa: E731
    quoted = lambda value: f'"{value}"' if " " in str(value) else str(value)  # noqa: E731
    warehouse_text = "".join(f"{line['time']} {line['level'].upper()} " + " ".join(f"{key}={quoted(value)}" for key, value in line.items() if key not in {"time", "level", "host", "service"}) + "\n" for _, line in lines["warehouse"])

    monitor = []
    readings = {"gw-1": (0.2, 1.8, 8.0), "app-1": (0.4, 2.2, 9.0), "pay-1": (0.4, 3.6, 14.0), "wh-1": (0.9, 6.1, 30.0)}
    for minutes in range(0, 100, 5):
        when = at("2026-10-14 10:45:00") + dt.timedelta(minutes=minutes)
        for host, usual_values in readings.items():
            silent = host == "app-1" and at("2026-10-14 10:52:00") < when < at("2026-10-14 12:07:00")
            offset, dispersion, delay = (round(value + (0 if minutes == 55 else between(-1 - n, 1 + n, "clock", host, minutes, n) / 10), 1) for n, value in enumerate(usual_values))
            values = {"offset_ms": None, "root_dispersion_ms": None, "root_delay_ms": None} if silent else {"offset_ms": offset, "root_dispersion_ms": dispersion, "root_delay_ms": delay}
            monitor.append({"time": iso(when), "host": host, "event": "clock.reading", "status": "no answer from chronyd" if silent else "synchronised", **values})
    for when, event, text in (("2026-10-14 10:52:19", "service.stopped", "chronyd"), ("2026-10-14 11:20:05", "vm.paused", "snapshot started"), ("2026-10-14 11:21:39", "vm.resumed", "snapshot finished"), ("2026-10-14 12:06:32", "service.started", "chronyd"), ("2026-10-14 12:06:41", "syslog", "chronyd: System clock was stepped by 94.000211 seconds")):
        monitor.append({"time": iso(at(when)), "host": "app-1", "event": event, "message": text})
    monitor.sort(key=lambda entry: entry["time"])
    monitor_line = lambda host, time: f"L{next(n for n, entry in enumerate(monitor, 1) if entry['host'] == host and entry['time'] == time)}"  # noqa: E731
    reading = next(entry for entry in monitor if entry["host"] == "wh-1" and entry["time"] == "2026-10-14T11:40:00Z")
    bound = reading["offset_ms"] + reading["root_dispersion_ms"] + reading["root_delay_ms"] / 2
    assert abs(bound - 22) < 1e-9

    # -- evidence -------------------------------------------------------------------------------------------------------------------------
    collected = lambda time: at(f"2026-10-15 {time}", WIB)  # noqa: E731
    common = dict(by="Satrio Adi, operations")
    archive = case.evidence("kebun-orders-3.8.tar", new_image, type="container-image", description="Image archive kebun-orders-3.8.tar. The test company received a copy of this file on Tuesday 13 October 2026.", source="Folder /srv/outgoing", device="Build server build-1", method="File copy", tool="cp and sha256sum", acquired=collected("09:10:00"), notes="The archive was written by docker save. Docker on this server uses the containerd image store, so the digests are the same as in the registry.", **common)
    events = case.evidence("docker-events.jsonl", json_lines(runtime), type="event-log", description="Events of the container engine on the build server, 12 and 13 October 2026, one JSON object per line.", source="/var/log/docker-events.jsonl", device="Build server build-1", method="File copy", tool="cp and sha256sum", acquired=collected("09:14:00"), notes="A small service on the server writes the output of docker events to this file. The events do not name the user who gave the command.", **common)
    status = case.evidence("pods.json", listing, type="configuration", description="Running pods of the namespace shop as the API server described them on Thursday morning.", source="Kubernetes API, namespace shop", device="Cluster kebun", method="kubectl get pods -n shop --field-selector=status.phase=Running -o json", tool="kubectl 1.33.2", acquired=collected("09:21:00"), notes="This is the state at the time of the export. The query asked for running pods only, so the pods of finished jobs are not in the list. Pods that were deleted before are missing too.", **common)
    console_log = case.evidence("1.log", cri(console), type="container-log", description="Current log file of the container orders in one of the two pods of the program orders.", source=f"/var/log/pods/shop_{NEW_POD}_{uid(NEW_POD)}/orders/1.log", device="Node app-2", method="File copy", tool="cp and sha256sum", acquired=collected("09:28:00"), notes="The folder contained only this file. A clean-up job on the node removes stopped containers every hour, and their log files go with them.", **common)
    kube = case.evidence("kube-audit.jsonl", json_lines(audit), type="cluster-audit-log", description="Audit log of the API server for the namespace shop, Wednesday 14 October 2026, 02:55 to 10:30 UTC.", source="/var/log/kubernetes/audit.log", device="Control plane of the cluster kebun", method="Lines of the namespace shop copied with jq", tool="jq 1.7.1", acquired=collected("09:36:00"), notes="The audit policy records every request at the level Metadata.", **common)
    query = lambda host: f"Export from the central log store. Query: host {host}, 14 October 2026, 11:36 to 11:46 UTC by the time in the line. The store keeps no time of arrival."  # noqa: E731
    store = dict(source="Central log store", method="Export of a query", tool="Log store 4.2", **common)
    gateway = case.evidence("gateway.jsonl", json_lines([line for _, line in lines["gateway"]]), type="application-log", description="Log of the program gateway, which receives the requests of the customers.", device="Host gw-1", acquired=collected("09:44:00"), notes=query("gw-1"), **store)
    orders = case.evidence("orders.jsonl", json_lines([line for _, line in lines["orders"]]), type="application-log", description="Log of the program orders on host app-1.", device="Host app-1", acquired=collected("09:46:00"), notes=query("app-1") + " Lines of the second instance on app-2 are not part of this export.", **store)
    payments = case.evidence("payments.jsonl", json_lines([line for _, line in lines["payments"]]), type="application-log", description="Log of the program payments, which calls the card processor.", device="Host pay-1", acquired=collected("09:48:00"), notes=query("pay-1"), **store)
    warehouse = case.evidence("warehouse.log", warehouse_text.encode(), type="application-log", description="Log of the program warehouse, which reads the queue deliveries.", device="Host wh-1", acquired=collected("09:50:00"), notes=query("wh-1"), **store)
    clocks = case.evidence("clock-monitor.jsonl", json_lines(monitor), type="monitoring-log", description="Clock readings of four hosts and events of host app-1, 14 October 2026, 10:45 to 12:20 UTC.", source="Monitoring server", device="Monitoring server mon-1", method="Export of a query", tool="-", acquired=collected("09:55:00"), notes="The times are those of the monitoring server. Every five minutes it asks chronyd on each host. offset_ms is the distance of the system clock from NTP time, without a sign.", **common)
    everything = [archive, events, status, console_log, kube, gateway, orders, payments, warehouse, clocks]
    case.clock(orders, 0, skew=-BEHIND, note="The clock of app-1 had no time source when these lines were written. The messages between the programs and EV-010 show how far it was off.")
    case.handover(collected("10:20:00"), "transferred", ", ".join(everything), "Satrio Adi", to="Examiner", purpose="Examination for the owner of the shop")

    case.question("Does the image that left the company still contain the password, and who could have read it?", "Which pod runs this image, and which accounts used the cluster on 14 October?", "Why was order 48213 charged twice, and in which order did the programs act?")

    # -- exercise 1: containers and Kubernetes ----------------------------------------------------------------------------------------------
    program_layer = f"{archive}:/layer-2.tar.gz"
    case.exercise(DF309, "A deleted file in an image", "Take an exported image apart, find out what became of a deleted file, and combine runtime events, a container log and the audit log to say who could have read its content.",
                  expected=f"The manifest digest {new_digest[:19]}… connects the file with the save event of 2026-10-13T03:12:40Z and with the pod {NEW_POD}. Layer 2 still contains /app/deploy.env with the account kebun-orders, and layer 4 only hides it. In the cluster, the account bagas.nugraha read the secret supplier-login at 2026-10-14T04:12:33Z. No item shows who used the password.",
                  reflection="The developer looked at a running container and saw no file. That observation was right, and the conclusion was wrong. Which other places can hold a value that a later step seems to remove? What has to happen to the password now, whatever the answer to the question of guilt is?",
                  local=[Case.command("shell", "tar -xOf kebun-orders-3.8.tar index.json | jq -r '.manifests[0].digest'", "Prints the manifest digest without unpacking the archive.", tested="bsdtar 3.5.3 and jq 1.7.1 (macOS)"),
                         Case.command("shell", "mkdir image && tar -xf kebun-orders-3.8.tar -C image && cd image && for layer in $(jq -r '.[0].Layers[]' manifest.json); do gunzip -c \"$layer\" | shasum -a 256; tar -tzf \"$layer\" | grep deploy.env; done", "One DiffID per layer, followed by every entry whose name contains deploy.env.", tested="zsh 5.9, jq 1.7.1, shasum 6.02 (macOS)"),
                         Case.command("shell", "jq -r 'select(.objectRef.subresource == \"exec\") | [.auditID, .user.username, .stage, .requestURI] | @tsv' kube-audit.jsonl", "Exec requests in the audit log. Equal IDs in the first column are stages of one request.", tested="jq 1.7.1 (macOS)"),
                         Case.command("docker", "docker image history --no-trunc kebun-orders:3.8", "On a test machine of your own, after docker load: the build steps of the image. The history shows the deletion, and it does not show that the file is still there.")])
    case.guide("Preserve first", "In the evidence register, verify the SHA-256 of each item against the acquisition record and make working copies. Never start a container from an image that you examine.", "register", group=DF309)
    case.guide("Identify the image", "A tag can move, so use the digest. The file index.json in EV-001 names the digest of the image manifest. The same value is the SHA-256 of image-manifest.json.", "hash", archive, group=DF309)
    case.guide("Read the layers from the bottom up", "The layers view lists what each layer adds, changes or hides. An entry with the prefix .wh. is a marker: it hides a path and removes nothing from the layers below.", "layers", archive, group=DF309)
    case.guide("Find the image in other sources", "Search for the digest in the events of the build server and in the pod list. In a pod, image is the name that was requested, and imageID is what the node really runs.", "records", status, group=DF309)
    case.guide("Read a container log", "In EV-004 the runtime writes the time in front of each line, in UTC. Everything behind stdout F comes from the program, and it may contain a time in another zone. The file name is the number of restarts.", "records", console_log, group=DF309)
    case.guide("Count requests, not lines", "An audit event belongs to a stage of a request. Requests that stay open, such as watch or exec, leave two events with the same auditID. Read the result code before you say that something was read.", "records", kube, group=DF309)
    layers = ("cloud.layers", {"ref": archive})
    case.task("309-digest", "What is the manifest digest of the image in EV-001?", panel="hash", kind="hash", accept=[new_digest.split(":")[1], new_digest], group=DF309, hint="Open index.json inside EV-001 in the Text view, or hash image-manifest.json.", proof=("fs.hash", {"ref": f"{archive}:/image-manifest.json"}, ["sha256"]), why="The digest is the SHA-256 of the manifest. It names exactly this image, while the tag kebun-orders:3.8 named two different images within two days.")
    case.task("309-pod", "Two pods run an image with the tag kebun-orders:3.8. Which pod runs the image in EV-001?", panel="records", kind="text", accept=[NEW_POD, f"shop/{NEW_POD}"], group=DF309, hint="Compare imageID in EV-003 with the manifest digest.", proof=("records.open", {"ref": status, "query": f"imageID:{new_digest}"}, ["rows", 0, "cells", "metadata.name"]), why="The pod on app-1 was created on 12 October and kept the first build. The tag was pushed again on 13 October, and the pod on app-2 pulled the second build. The pull policy IfNotPresent does not look for a newer image under the same tag.")
    case.prove("one pod runs the exported image", ("records.open", {"ref": status, "query": f"imageID:{new_digest}"}, ["matched"]), 1)
    case.task("309-diffid", "Which layer still contains the file /app/deploy.env? Give the DiffID of this layer.", panel="layers", kind="hash", accept=[diff_id(program).split(":")[1], diff_id(program)], group=DF309, hint="The layers view lists files that a later layer hides, with the number of their layer.", proof=(*layers, ["layers", 1, "diffId"]), equals=diff_id(program), why="The DiffID is the SHA-256 of the uncompressed layer. Deleting a file in a later step does not change an older layer, so everybody with the image can read the file.")
    case.task("309-marker", "What is the name of the entry that hides the file in a later layer?", panel="layers", kind="text", accept=[".wh.deploy.env", "app/.wh.deploy.env", "/app/.wh.deploy.env"], group=DF309, hint="Open layer 4 in the evidence tree.", proof=("fs.hash", {"ref": f"{archive}:/layer-4.tar.gz:/app/.wh.deploy.env"}, ["sha256"]), equals=hashlib.sha256(b"").hexdigest(), why="This empty file is a whiteout. The build step RUN rm /app/deploy.env created it. A file that must never be in the image has to stay out of the COPY step.")
    case.task("309-account", "Which account name stands in the hidden file?", panel="text", kind="text", accept=["kebun-orders", "SUPPLIER_USER=kebun-orders"], group=DF309, hint="Open the file in its layer, not in the merged file system.", proof=("fs.hash", {"ref": f"{program_layer}:/app/deploy.env"}, ["sha256"]), equals=hashlib.sha256(hidden_file.encode()).hexdigest(), why="It is the account that the supplier reported. The file proves that the value was in the image. It does not prove that anybody took it from there.")
    case.task("309-save", "At what UTC time was the image in EV-001 saved to a file on the build server?", panel="records", kind="time", accept="2026-10-13T03:12:40Z", tolerance=1, group=DF309, hint="EV-002 contains two save events. Compare the ID of the image.", proof=("records.open", {"ref": events, "query": f"Action=save ID={new_digest}"}, ["rows", 0, "utc"]), why="The first save event, on 12 October, belongs to another digest. An engine event names the object and the action, and it does not name the person.")
    case.prove("two save events in total", ("records.open", {"ref": events, "query": "Action=save"}, ["matched"]), 2)
    case.task("309-start", "At what UTC time did the container write the first line of EV-004?", panel="records", kind="time", accept="2026-10-14T06:40:12Z", tolerance=1, group=DF309, hint="Two times stand in the line. Ask which program wrote each of them.", proof=("records.open", {"ref": console_log}, ["rows", 0, "utc"]), why="The runtime writes the first time, in UTC. The second time comes from start.sh, which uses the time zone of the image (Asia/Jakarta). The file name 1.log and restartCount in EV-003 agree: the container was restarted once.")
    case.prove("restart count of this pod", ("records.open", {"ref": status, "query": f"name={NEW_POD}"}, ["rows", 0, "cells", "status.containerStatuses.0.restartCount"]), "1")
    case.task("309-secret", "Which user account read the secret supplier-login with kubectl? Give the user name from the audit log.", panel="records", kind="text", accept=["bagas.nugraha"], group=DF309, hint="Filter EV-005 for the resource secrets, then read the result code and userAgent.", proof=("records.open", {"ref": kube, "query": "resource=secrets userAgent:kubectl"}, ["rows", 0, "cells", "user.username"]), why="The requests of report-job were refused with code 403. The kubelet of app-2 watches the secret because a pod on this node needs it. The level Metadata records who asked, when, and with which result. The content that was returned is not recorded.")
    case.prove("one kubectl request for a secret", ("records.open", {"ref": kube, "query": "resource=secrets userAgent:kubectl"}, ["matched"]), 1)
    case.prove("all other reads by the job were refused", ("records.open", {"ref": kube, "query": "resource=secrets user:report-job code!=403"}, ["matched"]), 0)
    case.task("309-exec", "How many exec requests does the audit log EV-005 record?", panel="records", kind="number", accept=2, group=DF309, hint="Filter for the subresource exec and count by auditID.", proof=("records.count", {"ref": kube, "field": "auditID", "query": "subresource=exec"}, ["length"]), why="Four events are two requests of intan.maharani. For ls the audit log shows the whole command. For sh it shows only that a shell was open from 06:44:30 to 06:49:02 UTC. What was typed there is not recorded.")
    case.task("309-conclude", "Which sentence about the password of the supplier account does the evidence support?", panel="notes", kind="choice", accept="could", options=[("company", "The test company used the password, because it had received the image."), ("safe", "Nobody could take the password from the image, because the file was deleted before the export."), ("could", "Everybody with a copy of the image could read the password, and so could the account bagas.nugraha in the cluster. No item shows who used it."), ("bagas", "Bagas Nugraha used the password, because the account read the secret six hours before the login.")], group=DF309, hint="Separate the opportunity to read a value from its use.", proof=(*layers, ["hidden", 1, "reason"]), equals="deleted", why="Opportunity is not use. The supplier can say which address logged in, and only that log can connect the login with somebody. The password has to be changed in any case.")
    case.action("309-preserve", "Verify the original of EV-001 and make a working copy.", panel="register", do=[{"type": "verified", "ref": archive}, {"type": "copied", "ref": archive}], group=DF309, hint="Both buttons are in the evidence register.", why="The hash of the archive protects the export. The digests inside protect each part of the image.")
    case.action("309-layers", "Open the layers view of EV-001 and bookmark the file deploy.env in the layer that contains it.", panel="layers", do=[{"type": "used", "ops": ["cloud.layers"], "ref": archive}, {"type": "bookmark", "ref": f"{program_layer}:/app/deploy.env"}], group=DF309, hint="Open the file from the list of hidden files, then use the star.", why="The bookmark names the archive, the layer and the path. Another examiner can find the file with these three facts.")
    case.action("309-timeline", "Put three records on the case timeline: the export of the image, the first line of the container log, and the reading of the secret.", panel="timeline", do=[{"type": "event", "ref": f"{events}#{save_line}", "utc": at("2026-10-13 03:12:40")}, {"type": "event", "ref": f"{console_log}#L1", "utc": at("2026-10-14 06:40:12")}, {"type": "event", "ref": f"{kube}#{secret_line}", "utc": at("2026-10-14 04:12:33")}], group=DF309, hint="Collect the events of EV-002, EV-004 and EV-005 and add the three rows.", why="All three times come from the clock of a server and not from the program inside the container.")

    # -- exercise 2: one order in four logs ------------------------------------------------------------------------------------------------------
    g, o, p, w = (lambda line: f"{gateway}#{row('gateway', line)}"), (lambda line: f"{orders}#{row('orders', line)}"), (lambda line: f"{payments}#{row('payments', line)}"), (lambda line: f"{warehouse}#{row('warehouse', line)}")
    real = lambda line, late=0: later(at(line["time"].replace("T", " ").rstrip("Z")), seconds=late)  # noqa: E731
    printed_gap = (real(sent) - real(arrived)).total_seconds()
    assert abs(printed_gap - 93.988) < 1e-6
    case.exercise(DF313, "One order in four logs", "Reconstruct order 48213 across four programs whose clocks do not agree. Use trace and message identifiers where the printed times mislead, and explain both charges.",
                  expected=f"The gateway received one request. The first attempt of orders ran into its timeout of 2 seconds, and the second attempt carried a new idempotency key, so payments treated it as a new charge. {quick} was captured at 11:42:09.902 UTC and {slow}, from the first attempt, at 11:42:10.702 UTC. The lines of orders were written with a clock that was 94 seconds behind. The message {message} was delivered twice and had one effect.",
                  reflection="A list that is sorted by printed time looks convincing and starts with an answer before the question. Which two entries told you that the times could not be right? Which steps of your order rest on an identifier, which on the clock of one host, and which would you not defend?",
                  local=[Case.command("shell", "cat gateway.jsonl orders.jsonl payments.jsonl | jq -r 'select(.order == 48213) | [.time, .service, .event, .span_id, (.parent_id // \"-\")] | @tsv' | sort", "The order as the printed times show it. The lines of orders come first, before the request of the customer.", tested="jq 1.7.1 (macOS)"),
                         Case.command("shell", "jq -r 'select(.event == \"request.in\") | [.order, .idempotency_key] | @tsv' payments.jsonl | sort | uniq -c", "One line per order and key. An order with two keys was treated as two payments.", tested="jq 1.7.1 (macOS)"),
                         Case.command("shell", "chronyc tracking", "On a host of your own: system time offset, root delay and root dispersion of now. Past values exist only if somebody recorded them.")])
    case.guide("Preserve first", "Verify and copy the four logs and EV-010 in the evidence register. Note for each log which host wrote it, because each host has its own clock.", "register", group=DF313)
    case.guide("Follow one trace", "Filter EV-006 for order 48213 and take the trace_id. Every program writes it down for the same request. parent_id names the span that caused a step, so the steps form a tree without any clock.", "records", gateway, group=DF313)
    case.guide("Test the clocks with the messages", "A message cannot arrive before it was sent. Compare call.out in EV-006 with request.in in EV-007. The difference is a lower limit for the error of the clocks. EV-010 can confirm it.", "records", orders, group=DF313)
    case.guide("Three passes", "First trust the order inside one log. Then connect the logs through spans and message IDs. Use the wall time last, and only with its error bound.", "timeline", group=DF313)
    case.guide("Calculate a bound", "The bound of a clock is the offset plus the root dispersion plus half of the root delay. Two events on two hosts have a proven order only if they are farther apart than the sum of both bounds.", "records", clocks, group=DF313)
    case.guide("Compare identifiers before you count", "The same message_id with a higher delivery number is a second delivery of one message. Two idempotency keys are two orders to pay, even if a person tapped once.", "records", payments, group=DF313)
    case.guide("Name what is missing", "EV-007 contains only the instance on app-1. Order 48212 went to app-2, so its lines are absent. A missing span is not a missing request.", "notes", group=DF313)
    case.task("313-requests", "How many payment requests for order 48213 did the gateway receive?", panel="records", kind="number", accept=1, group=DF313, hint="Filter EV-006 for the order and for the event request.in.", proof=("records.open", {"ref": gateway, "query": f"event=request.in order={ORDER}"}, ["matched"]), why="One request arrived and got one answer. The statement of the payment team, that the customer tapped twice, has no support in this log.")
    case.task("313-trace", "Which trace_id belongs to this request?", panel="records", kind="text", accept=trace, group=DF313, hint="Copy the value from the line in EV-006.", proof=("records.open", {"ref": gateway, "query": f"event=request.in order={ORDER}"}, ["rows", 0, "cells", "trace_id"]), why="With this value you find the lines of the same request in all four logs. It connects them without any time.")
    case.task("313-skew", "The gateway sent the call to orders, and orders wrote down its arrival. By how many seconds does the printed time of the arrival lie before the printed time of the sending?", panel="records", kind="number", accept=f"{printed_gap:.3f}", tolerance=0.02, group=DF313, hint="Compare call.out in EV-006 with request.in in EV-007 for the same trace_id.", proof=("records.open", {"ref": orders, "query": f"event=request.in order={ORDER}"}, ["rows", 0, "cells", "time"]), equals=arrived["time"], why="The clock of app-1 was at least 93.988 seconds behind the clock of gw-1. EV-010 gives the cause: chronyd was stopped, the virtual machine stood still for 94 seconds during a snapshot, and the clock was corrected at 12:06:41 UTC.")
    case.prove("time of the call in the gateway log", ("records.open", {"ref": gateway, "query": f"event=call.out order={ORDER}"}, ["rows", 0, "cells", "time"]), sent["time"])
    case.prove("the arrival names the call as its parent", ("records.open", {"ref": orders, "query": f"event=request.in order={ORDER}"}, ["rows", 0, "cells", "parent_id"]), sent["span_id"])
    case.task("313-lamport", "Use Lamport numbers for order 48213 and count only the lines request.in and call.out. The request.in of the gateway gets the number 1. Which number does the second request.in in the payments log get?", panel="notes", kind="number", accept=6, group=DF313, hint="Add 1 for each counted line in a program. At an arrival take the larger of the own number and the number of the sender, then add 1.", proof=("records.open", {"ref": payments, "query": f"event=request.in order={ORDER}"}, ["rows", 1, "cells", "parent_id"]), equals=attempt2["span_id"], why="Gateway 1 and 2, orders 3, attempt 1 is 4, attempt 2 is 5. The first arrival at payments gets 5 and the second one 6. Attempt 2 in orders and the first arrival at payments share the number 5. No message connects these two, so they are concurrent.")
    case.task("313-keys", "How many different idempotency keys did payments receive for order 48213?", panel="records", kind="number", accept=2, group=DF313, hint="Count EV-008 by the field idempotency_key with a filter for the order.", proof=("records.count", {"ref": payments, "field": "idempotency_key", "query": f"event=request.in order={ORDER}"}, ["length"]), why="A repeated request with the same key would have received the stored answer. Payments had never seen the second key, so it worked as designed and charged again.")
    case.task("313-first", "Two charges were captured for order 48213. Which one was captured first? Give its charge_id.", panel="records", kind="text", accept=quick, group=DF313, hint="Both lines stand in the same log and were written with one clock.", proof=("records.open", {"ref": payments, "query": f"event=charge.captured order={ORDER}"}, ["rows", 0, "cells", "charge_id"]), why="The second attempt was captured 0.8 seconds before the first one, because the card processor was slow with the first. A lower charge number shows only that the number was given out earlier.")
    case.task("313-cause", "Why was the customer charged twice?", panel="records", kind="choice", accept="key", options=[("tap", "The customer sent the request twice."), ("alone", "The payments program repeated a charge without a request."), ("key", "After a timeout, orders tried again with a new key, while the first attempt was still being processed."), ("queue", "The queue delivered the message to the warehouse twice.")], group=DF313, hint="Follow both captured charges back to the calls that caused them.", proof=("records.open", {"ref": orders, "query": f"event=call.out attempt=2 order={ORDER}"}, ["rows", 0, "cells", "idempotency_key"]), equals=keys[1], why="A timeout says that no answer came in time. It does not say that nothing happened. The exported image in EV-001 supports this: payments_client.py makes a new key inside its loop. The pod on app-1 runs the earlier build, so the file is support and no proof.")
    case.task("313-message", "Which message did the warehouse receive twice? Give its message_id.", panel="records", kind="text", accept=message, group=DF313, hint="Look for a delivery number above 1 in EV-009.", proof=("records.open", {"ref": warehouse, "query": "event=message.in delivery=2"}, ["rows", 0, "cells", "message_id"]), why="The confirmation of the first delivery got lost, so the queue delivered the same message again after 30 seconds. The warehouse knew the ID and changed nothing. One box was reserved.")
    case.task("313-bound", "What was the error bound of the clock of wh-1 at 11:40 UTC, in milliseconds?", panel="records", kind="number", accept=22, tolerance=0.05, group=DF313, hint="Offset plus root dispersion plus half of the root delay, from EV-010.", proof=("records.open", {"ref": clocks}, ["rows", f"id={monitor_line('wh-1', '2026-10-14T11:40:00Z')}", "cells", "root_delay_ms"]), equals="30", why="0.9 ms + 6.1 ms + 15 ms = 22 ms. The formula assumes that the time source at the top of the chain is right.")
    case.task("313-order", f"Payments captured {slow} at 11:42:10.702 UTC. The warehouse started a stock count at 11:42:10.719 UTC. Which of the two came first?", panel="notes", kind="choice", accept="open", options=[("pay", "The charge, because its printed time is 17 ms earlier."), ("count", "The stock count, because the clock of wh-1 is less exact."), ("open", "The logs do not decide it."), ("same", "Neither, because they happened at the same moment.")], group=DF313, hint="Compare the difference with the sum of both bounds, and look for a message between the two.", proof=("records.open", {"ref": warehouse, "query": "event=stock.count.start"}, ["rows", 0, "utc"]), equals=iso(real(count_start)), why="The bounds are 11 ms for pay-1 and 22 ms for wh-1, together 33 ms. The difference is smaller, and no identifier connects the two events. They are concurrent for you: this means that the order is unknown, and it does not mean that they happened at the same moment.")
    case.action("313-preserve", "Verify the originals of the four logs EV-006 to EV-009 and make working copies.", panel="register", do=[condition for ref in (gateway, orders, payments, warehouse) for condition in ({"type": "verified", "ref": ref}, {"type": "copied", "ref": ref})], group=DF313, hint="Both buttons are in the evidence register.", why="The logs come from a store that others can still change. Your copies are the fixed state.")
    case.action("313-clock", "Enter the clock setting for EV-007, so that its lines fit the other logs.", panel="register", do=[{"type": "clock", "ref": orders}], group=DF313, hint="The offset from UTC is 0 minutes. A clock that is behind has a negative number of seconds.", why="The setting belongs to one log and one period. After 12:06:41 UTC the clock of app-1 was right again.")
    case.action("313-timeline", "Put five records on the case timeline: the request of the customer, both attempts of orders and both captured charges.", panel="timeline", do=[{"type": "event", "ref": g(tapped), "utc": real(tapped)}, {"type": "event", "ref": o(attempt1), "utc": real(attempt1, BEHIND)}, {"type": "event", "ref": o(attempt2), "utc": real(attempt2, BEHIND)}, {"type": "event", "ref": p(captured2), "utc": real(captured2)}, {"type": "event", "ref": p(captured1), "utc": real(captured1)}], group=DF313, hint="Enter the clock setting for EV-007 first. Then collect EV-006, EV-007 and EV-008.", why="With the corrected clock the request comes first, and the capture of the first attempt comes last.")
    case.action("313-finding", "Save a finding about the cause of the second charge. Cite the second attempt in EV-007.", panel="notes", do=[{"type": "finding", "ref": o(attempt2), "classification": ["confirmed", "supported"]}], group=DF313, hint="Name the timeout, the two keys and the two charges. Add the method and one limitation.", why="A good finding gives the order through spans and keys, and it says that the times of app-1 were corrected.")
    case.reflect(
        limitations=["No item records who logged in to the portal of the supplier.", "The logs of the container before its restart are gone.", "At the level Metadata, the audit log does not contain what a request returned.", "The export of orders covers one of two instances."],
        alternatives=["The password may have been known to somebody from another place, for example a chat or an old laptop.", "The supplier may have taken a login of the import program from a new address for a login by a stranger."],
        lesson="Look below the surface that a system shows you. A merged file system hides a file that a layer still holds, and a sorted list hides a clock that is wrong.")
    return case
