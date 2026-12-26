"""Guided lab pack "The Permission That Stayed": audit logs of three clouds and a copy of a trail archive. Serves DF-308 and DF-406."""

import csv
import datetime as dt
import hashlib
import io
import json

from ..lib.case import Case
from ..lib.clock import WIB, at, iso, later
from ..lib.cloud import AWS_KEY, SESSION_KEY, assumed_role, azure_activity, cloudtrail, entra_signin, gcp_audit, gz, iam_user, json_lines, stable_id, trail_digest, trail_file, trail_key
from ..lib.documents import make_zip

DF308, DF406 = "cloud-forensics", "cloud-and-enterprise-forensic-architecture"
PROD, DATA, AUDIT = "111122223333", "444455556666", "777788889999"
HOME, GLOBAL, ARCHIVE = "ap-southeast-3", "us-east-1", "titian-trail-archive"
OFFICE, BUILD, BATCH, MOBILE, OUTSIDE = "203.0.113.9", "203.0.113.20", "203.0.113.30", "198.51.100.140", "198.51.100.77"
ADMIN, POWER = "arn:aws:iam::aws:policy/AdministratorAccess", "arn:aws:iam::aws:policy/PowerUserAccess"
NEW_KEY, NIGHTLY_KEY = "AKIAI44QH8DHBEXAMPLE", "ASIAI44QH8DHBEXAMPLE"
MAINTENANCE = "OrganizationAccountAccessRole"
CLI, SDK = "aws-cli/2.27.31 md/awscrt#0.26.1 ua/2.1 os/linux md/arch#x86_64 lang/python#3.13.4", "aws-sdk-go-v2/1.36.5 os/linux lang/go#1.24.4 md/GOARCH#amd64"
BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36"


def pick(alphabet: str, count: int, *seed: object) -> str:
    return "".join(alphabet[byte % len(alphabet)] for byte in hashlib.sha256(":".join(map(str, seed)).encode()).digest()[:count])


def example_key(*seed: object) -> str:
    """A temporary key ID in the form of the examples in the AWS documentation: ASIA, nine characters, EXAMPLE."""
    return "ASIA" + pick("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", 9, *seed) + "EXAMPLE"


def five_minutes(moment: dt.datetime) -> dt.datetime:
    """Delivery time of the log file with this event: the next full five minutes, at least two minutes later."""
    base = later(moment, minutes=2)
    return base.replace(minute=0, second=0) + dt.timedelta(minutes=-(-(base.minute * 60 + base.second) // 300) * 5)


def service(name: str) -> dict:
    return {"type": "AWSService", "invokedBy": f"{name}.amazonaws.com"}


def build() -> Case:
    case = Case(
        "lab-cloud", code="LAB-15", kind="lab", level="advanced", title="The Permission That Stayed", minutes=60,
        summary="A parcel start-up gave three technical identities broad rights for one day. Compare the audit logs of three clouds, follow a key and a role across accounts, and find out what the log archive does not hold.",
        organization="Titian Parcel (fictional)", role="You examine the exports for Titian Parcel. The managing director has authorised the examination of these eight items in writing.",
        scenario=[
            "Titian Parcel runs a sorting depot and a delivery service in Bandung. Its systems are spread over three AWS accounts (production, data and audit), one Azure subscription and one Google Cloud project. Staff sign in through one Microsoft Entra directory.",
            "On Thursday 3 September 2026 a second depot moved to the cloud. Change CHG-2071 gave three technical identities broad rights for this day. The change ticket says that all three were taken back on Friday.",
            "On Wednesday 9 September at 08:30 local time (WIB, UTC+07:00) the weekly credential report listed a second access key for the user label-printer. Nobody in the team remembers creating it. The platform engineer stopped the keys, and IT operations exported the logs.",
        ],
        tools=["shell", "aws", "cyberchef"], domains=["cloud"],
    )
    # -- identities ----------------------------------------------------------------------------------------------------
    def engineer(since: dt.datetime) -> dict:
        return assumed_role("PlatformAdmin", "arga.m@titian.example", PROD, since=since, key=example_key("PlatformAdmin", since))

    deploy, printer = iam_user("ci-deploy", PROD, key=AWS_KEY), iam_user("label-printer", PROD, key=NEW_KEY)
    task = lambda day: hashlib.md5(f"billing-{day}".encode()).hexdigest()  # noqa: E731
    production, data_account, late = [], [], {}

    def aws(target: list, moment: str | dt.datetime, source: str, name: str, identity: dict, ip: str, *, account: str = PROD, delivered: str = "", **more) -> dict:
        """One CloudTrail record of ``account`` together with its delivery time."""
        moment = at(moment) if isinstance(moment, str) else moment
        more.setdefault("region", GLOBAL if source in {"iam", "signin"} else HOME)
        record = cloudtrail(moment, source, name, identity, ip, **more) | {"recipientAccountId": account}
        target.append((at(delivered) if delivered else five_minutes(moment), record))
        return record

    def role_response(role: str, session: str, account: str, key: str, moment: dt.datetime) -> dict:
        principal = assumed_role(role, session, account, since=moment)["principalId"]
        return {"credentials": {"accessKeyId": key, "sessionToken": "<encoded session token blob>", "expiration": f"{later(moment, hours=1):%b} {moment.day}, {later(moment, hours=1):%Y, %-I:%M:%S %p}"},
                "assumedRoleUser": {"assumedRoleId": principal, "arn": f"arn:aws:sts::{account}:assumed-role/{role}/{session}"}}

    def console(moment: str):
        """The engineer signs in at the directory, which hands over a SAML assertion for the role PlatformAdmin."""
        start, role = at(moment), f"arn:aws:iam::{PROD}:role/PlatformAdmin"
        saml = {"type": "SAMLUser", "principalId": f"{pick('ABCDEFGHIJKLMNOPabcdefghijklmnop0123456789', 27, 'entra')}=:arga.m@titian.example", "userName": "arga.m@titian.example", "identityProvider": f"{pick('ABCDEFGHIJKLMNOPabcdefghijklmnop0123456789', 27, 'entra')}="}
        identity = engineer(start)
        aws(production, start, "sts", "AssumeRoleWithSAML", saml, OFFICE, region=GLOBAL, agent=BROWSER, read_only=True,
            request={"sAMLAssertionID": f"_{stable_id('saml', moment)}", "roleSessionName": "arga.m@titian.example", "roleArn": role, "principalArn": f"arn:aws:iam::{PROD}:saml-provider/entra", "durationSeconds": 3600},
            response=role_response("PlatformAdmin", "arga.m@titian.example", PROD, identity["accessKeyId"], start) | {"subject": "arga.m@titian.example", "subjectType": "persistent", "issuer": "https://login.titian.example/entra", "audience": "https://signin.aws.amazon.com/saml"},
            resources=[{"accountId": PROD, "type": "AWS::IAM::Role", "ARN": role}, {"accountId": PROD, "type": "AWS::IAM::SAMLProvider", "ARN": f"arn:aws:iam::{PROD}:saml-provider/entra"}])
        aws(production, later(start, seconds=2), "signin", "ConsoleLogin", identity, OFFICE, agent=BROWSER, response={"ConsoleLogin": "Success"}, extra={"MobileVersion": "No", "MFAUsed": "No"})
        return identity

    def cross_account(moment: str, caller: dict, ip: str, role: str, key: str, agent: str, delivered: str = ""):
        """A role in the data account is assumed from production: one request, one record in each account."""
        start, arn = at(moment), f"arn:aws:iam::{DATA}:role/{role}"
        more = dict(agent=agent, read_only=True, request={"roleArn": arn, "roleSessionName": "nightly-billing", "durationSeconds": 3600}, response=role_response(role, "nightly-billing", DATA, key, start), resources=[{"ARN": arn, "accountId": DATA, "type": "AWS::IAM::Role"}], delivered=delivered)
        first = aws(production, start, "sts", "AssumeRole", caller, ip, **more)
        first["sharedEventID"] = stable_id("shared", moment, role)
        if start >= at("2026-09-08 17:05:00"):  # only this night is part of the copy of the data account
            second = aws(data_account, start, "sts", "AssumeRole", {"type": "AWSAccount", "principalId": caller["principalId"], "accountId": PROD}, ip, account=DATA, **more)
            second |= {"requestID": first["requestID"], "eventID": stable_id("event", "data", moment), "sharedEventID": first["sharedEventID"]}
            data_account[-1] = (data_account[-1][0], second)
        return first

    # -- production account, 3 to 9 September (UTC) ----------------------------------------------------------------------
    arga = console("2026-09-03 02:00:44")
    attach = aws(production, "2026-09-03 02:03:10", "iam", "AttachUserPolicy", arga, OFFICE, agent="AWS Internal", request={"userName": "ci-deploy", "policyArn": ADMIN})
    build_call = dict(identity=deploy, ip=BUILD, agent=SDK)
    aws(production, "2026-09-03 02:21:07", "rds", "CreateDBInstance", request={"dBInstanceIdentifier": "depot-west", "dBInstanceClass": "db.t4g.medium", "engine": "postgres", "allocatedStorage": 50}, response={"dBInstanceIdentifier": "depot-west", "dBInstanceStatus": "creating"}, **build_call)
    aws(production, "2026-09-03 02:34:52", "s3", "CreateBucket", request={"bucketName": "titian-depot-west", "CreateBucketConfiguration": {"LocationConstraint": HOME}}, resources=[{"accountId": PROD, "type": "AWS::S3::Bucket", "ARN": "arn:aws:s3:::titian-depot-west"}], **build_call)
    aws(production, "2026-09-03 02:36:15", "iam", "CreateRole", request={"roleName": "depot-sorter-task", "assumeRolePolicyDocument": '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}'}, response={"role": {"roleName": "depot-sorter-task", "arn": f"arn:aws:iam::{PROD}:role/depot-sorter-task"}}, **build_call)
    aws(production, "2026-09-03 02:36:41", "iam", "AttachRolePolicy", request={"roleName": "depot-sorter-task", "policyArn": "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"}, **build_call)

    def release(moment: str, version: int, first: bool = False):
        aws(production, moment, "ecs", "RegisterTaskDefinition", request={"family": "depot-sorter"}, response={"taskDefinition": {"family": "depot-sorter", "revision": version}}, **build_call)
        aws(production, later(at(moment), seconds=28), "ecs", "CreateService" if first else "UpdateService", request={"cluster": "depots", ("serviceName" if first else "service"): "depot-sorter", "taskDefinition": f"depot-sorter:{version}"}, response={"service": {"serviceName": "depot-sorter", "status": "ACTIVE"}}, **build_call)

    release("2026-09-03 02:41:30", 1, first=True)
    release("2026-09-07 03:12:08", 2)
    release("2026-09-08 07:40:11", 3)
    for day in range(3, 9):  # the nightly billing export runs at 01:00 WIB
        start, name = at(f"2026-09-0{day} 18:00:00"), task(day)
        aws(production, start, "sts", "AssumeRole", service("ecs-tasks"), "ecs-tasks.amazonaws.com", agent="ecs-tasks.amazonaws.com", read_only=True, request={"roleArn": f"arn:aws:iam::{PROD}:role/billing-batch", "roleSessionName": name, "durationSeconds": 3600}, response=role_response("billing-batch", name, PROD, example_key("billing", day), start))
        cross_account(f"2026-09-0{day} 18:00:05", assumed_role("billing-batch", name, PROD, since=start, key=example_key("billing", day)), BATCH, "parcel-export", NIGHTLY_KEY if day == 8 else example_key("export", day), SDK)
    arga = console("2026-09-04 08:55:12")
    failed = aws(production, "2026-09-04 09:02:17", "iam", "DetachUserPolicy", arga, OFFICE, agent="AWS Internal", request={"userName": "ci-deploy", "policyArn": POWER}, error="NoSuchEntityException", message=f"Policy {POWER} was not found.")

    # The night from 8 to 9 September: the key of ci-deploy is used from an address outside the company.
    outside = dict(ip=OUTSIDE, agent=CLI)
    first_use = aws(production, "2026-09-08 19:41:26", "sts", "GetCallerIdentity", deploy, response={"userId": deploy["principalId"], "account": PROD, "arn": deploy["arn"]}, **outside)
    aws(production, "2026-09-08 19:42:03", "iam", "ListAttachedUserPolicies", deploy, request={"userName": "ci-deploy"}, **outside)
    aws(production, "2026-09-08 19:44:50", "iam", "ListUsers", deploy, **outside)
    created = aws(production, "2026-09-08 19:47:12", "iam", "CreateAccessKey", deploy, request={"userName": "label-printer"}, response={"accessKey": {"userName": "label-printer", "accessKeyId": NEW_KEY, "status": "Active", "createDate": "Sep 8, 2026, 7:47:12 PM"}}, **outside)
    production.append((at("2026-09-08 19:55:00"), created))  # CloudTrail delivers this record a second time
    denied = aws(production, "2026-09-08 19:49:30", "sts", "AssumeRole", printer, error="AccessDenied", message=f"User: {printer['arn']} is not authorized to perform: sts:AssumeRole on resource: arn:aws:iam::{DATA}:role/{MAINTENANCE}", read_only=True, **outside)
    policy = json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": "sts:AssumeRole", "Resource": f"arn:aws:iam::{DATA}:role/{MAINTENANCE}"}]}, separators=(",", ":"))
    granted = aws(production, "2026-09-08 19:52:08", "iam", "PutUserPolicy", deploy, request={"userName": "label-printer", "policyName": "nightly-export", "policyDocument": policy}, delivered="2026-09-08 20:35:00", **outside)
    granted["addendum"] = {"reason": "DELIVERY_DELAY"}
    allowed = cross_account("2026-09-08 19:53:45", printer, OUTSIDE, MAINTENANCE, SESSION_KEY, CLI, delivered="2026-09-08 19:55:00")

    arga = console("2026-09-09 01:52:30")
    aws(production, "2026-09-09 01:58:11", "iam", "ListAccessKeys", arga, OFFICE, agent="AWS Internal", request={"userName": "label-printer"})
    for moment, user, key in (("2026-09-09 02:06:12", "label-printer", NEW_KEY), ("2026-09-09 02:07:40", "ci-deploy", AWS_KEY)):
        aws(production, moment, "iam", "UpdateAccessKey", arga, OFFICE, agent="AWS Internal", request={"userName": user, "status": "Inactive", "accessKeyId": key})
    removed = aws(production, "2026-09-09 02:11:05", "iam", "DetachUserPolicy", arga, OFFICE, agent="AWS Internal", request={"userName": "ci-deploy", "policyArn": ADMIN})

    # -- data account, evening of 8 September --------------------------------------------------------------------------
    for hour in (17, 18, 19, 21):  # the 20:30 run falls into the time without logging
        aws(data_account, f"2026-09-08 {hour}:30:00", "sts", "AssumeRole", service("glue"), "glue.amazonaws.com", account=DATA, agent="glue.amazonaws.com", read_only=True, request={"roleArn": f"arn:aws:iam::{DATA}:role/catalog-crawler", "roleSessionName": "parcel-catalog"}, response=role_response("catalog-crawler", "parcel-catalog", DATA, example_key("crawler", hour), at(f"2026-09-08 {hour}:30:00")))
    export = assumed_role("parcel-export", "nightly-billing", DATA, since=at("2026-09-08 18:00:05"), key=NIGHTLY_KEY)
    query = stable_id("athena", "2026-09-08")
    batch = dict(account=DATA, ip=BATCH, agent=SDK, identity=export)
    aws(data_account, "2026-09-08 18:00:11", "athena", "StartQueryExecution", request={"queryString": "***OMITTED***", "workGroup": "billing", "resultConfiguration": {"outputLocation": "s3://titian-parcel-exports/billing/"}}, response={"queryExecutionId": query}, **batch)
    aws(data_account, "2026-09-08 18:01:20", "athena", "GetQueryExecution", request={"queryExecutionId": query}, **batch)
    aws(data_account, "2026-09-08 18:01:24", "athena", "GetQueryResults", request={"queryExecutionId": query}, **batch)
    session = assumed_role(MAINTENANCE, "nightly-billing", DATA, since=at("2026-09-08 19:53:45"), key=SESSION_KEY)
    trail = f"arn:aws:cloudtrail:{HOME}:{DATA}:trail/data-trail"
    visit = dict(account=DATA, identity=session, **outside)
    lost = [aws([], moment, source, name, **visit, **more) for moment, source, name, more in (
        ("2026-09-08 19:54:12", "s3", "ListBuckets", {}), ("2026-09-08 19:54:40", "s3", "GetBucketPolicy", {"request": {"bucketName": "titian-parcel-exports", "policy": ""}}), ("2026-09-08 19:54:58", "cloudtrail", "DescribeTrails", {}))]
    stop = aws(data_account, "2026-09-08 19:55:20", "cloudtrail", "StopLogging", request={"name": trail}, **visit)
    start = aws(data_account, "2026-09-08 20:37:41", "cloudtrail", "StartLogging", request={"name": trail}, **visit)
    aws(data_account, "2026-09-08 20:38:06", "cloudtrail", "GetTrailStatus", request={"name": trail}, **visit)

    # -- log files and digests in the archive bucket -------------------------------------------------------------------
    files: dict[str, bytes] = {}
    stamps: dict[str, dt.datetime] = {}

    def deliver(account: str, region: str, records: list[tuple[dt.datetime, dict]], since: str, until: str) -> list[tuple[dt.datetime, str, bytes]]:
        out = []
        for moment in sorted({when for when, record in records if record["awsRegion"] == region and at(since) <= when < at(until)}):
            content = sorted((record for when, record in records if when == moment and record["awsRegion"] == region), key=lambda record: record["eventID"])
            parts = [[record] for record in content] if len(content) > 1 and account == DATA and moment == at("2026-09-08 20:00:00") else [content]
            out += [(moment, trail_key(account, region, moment, pick("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", 16, account, region, moment, n)), trail_file(part)) for n, part in enumerate(parts)]
        return out

    def keep(moment: dt.datetime, key: str, content: bytes):
        files[key], stamps[key] = gz(content, moment), moment

    def chain(account: str, region: str, name: str, logs: list[tuple[dt.datetime, str, bytes]], windows: list[tuple[str, str]], *, starting: bool = False):
        """Digest files for these delivery windows. The first one refers to a digest from before the copied period."""
        def digest(since: dt.datetime, until: dt.datetime, inside, previous):
            key, body = trail_digest(account, region, name, ARCHIVE, since, until, inside, previous=previous)
            swap = lambda text: text.replace(f"_{name}_{region}_", f"_{name}_{HOME}_")  # noqa: E731  the last Region is the home Region of the trail
            return swap(key), swap(body.decode()).encode()

        begin = at(f"2026-09-08 {windows[0][0]}")
        previous = None if starting else digest(later(begin, hours=-1), begin, [], None)
        out = []
        for since, until in windows:
            low, high = at(f"2026-09-08 {since}"), at(f"2026-09-08 {until}")
            previous = digest(low, high, [(key, content) for moment, key, content in logs if low <= moment < high], previous)
            keep(later(high, minutes=4), *previous)
            out.append(previous)
        return out

    window = ("2026-09-08 17:05:00", "2026-09-08 22:00:00")
    logs = {(PROD, GLOBAL): deliver(PROD, GLOBAL, production, *window), (PROD, HOME): deliver(PROD, HOME, production, *window), (DATA, HOME): deliver(DATA, HOME, data_account, *window)}
    gone_key, gone = trail_key(DATA, HOME, at("2026-09-08 20:00:00"), pick("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", 16, "visit", DATA)), trail_file(lost)
    for entries in logs.values():
        for item in entries:
            keep(*item)
    logs[DATA, HOME].append((at("2026-09-08 20:00:00"), gone_key, gone))  # delivered and listed in the digest, but not in the copy
    logs[DATA, HOME].sort()
    logs[DATA, GLOBAL] = deliver(DATA, GLOBAL, data_account, *window)  # no IAM event in the data account: digests without log files
    chain(PROD, GLOBAL, "prod-trail", logs[PROD, GLOBAL], [("17:03:40", "18:03:40"), ("18:03:40", "19:03:40"), ("19:03:40", "20:03:40"), ("20:03:40", "21:03:40")])
    chain(PROD, HOME, "prod-trail", logs[PROD, HOME], [("17:02:55", "18:02:55"), ("18:02:55", "19:02:55"), ("19:02:55", "20:02:55"), ("20:02:55", "21:02:55")])
    for since, until, restart in (("17:01:18", "18:01:18", False), ("20:37:41", "21:37:41", True)):
        chain(DATA, GLOBAL, "data-trail", [], [(since, until)] if restart else [(since, until), (until, "19:01:18"), ("19:01:18", "20:00:29")], starting=restart)
    before = chain(DATA, HOME, "data-trail", logs[DATA, HOME], [("17:04:12", "18:04:12"), ("18:04:12", "19:04:12"), ("19:04:12", "20:00:31")])
    after = chain(DATA, HOME, "data-trail", logs[DATA, HOME], [("20:37:41", "21:37:41")], starting=True)
    assert gone_key not in files and len(files) == sum(map(len, logs.values())) - 1 + 16
    local = lambda moment: tuple(moment.astimezone(WIB).timetuple())[:6]  # noqa: E731
    archive_zip = make_zip([(key, files[key]) for key in sorted(files)], times={key: local(moment) for key, moment in stamps.items()})

    # -- one merged export of the production files, in the order of delivery ---------------------------------------------
    merged = [record for _, record in sorted(production, key=lambda item: (item[0], item[1]["awsRegion"], item[1]["eventID"]))]
    ids = [record["eventID"] for record in merged]
    assert len(ids) - 1 == len(set(ids)) and ids.count(created["eventID"]) == 2
    export_file = ("{\"Records\":[\n" + ",\n".join(json.dumps(record, separators=(",", ":")) for record in merged) + "\n]}\n").encode()
    row = lambda record: f"L{merged.index(record) + 1}"  # noqa: E731

    # -- Azure, Google Cloud and the directory --------------------------------------------------------------------------
    tenant, subscription = stable_id("titian tenant"), stable_id("titian subscription")
    group = f"/subscriptions/{subscription}/resourceGroups/rg-depot"
    assignment = f"{group}/providers/Microsoft.Authorization/roleAssignments/{stable_id('titian assignment')}"
    contributor = "/providers/Microsoft.Authorization/roleDefinitions/b24988ac-6180-42a0-ab88-20f7382dd24c"
    request = json.dumps({"Properties": {"PrincipalId": stable_id("migration-runner"), "PrincipalType": "ServicePrincipal", "RoleDefinitionId": contributor, "Scope": group}}, separators=(",", ":"))
    azure = []
    for begin, end, operation, caller, resource, properties in (
        ("2026-09-03 02:05:36.412", "2026-09-03 02:05:38.027", "Microsoft.Authorization/roleAssignments/write", "arga.m", assignment, {"requestbody": request}),
        ("2026-09-04 09:04:31.655", "2026-09-04 09:04:33.118", "Microsoft.Authorization/roleAssignments/delete", "arga.m", assignment, {}),
        ("2026-09-07 03:41:05.310", "2026-09-07 03:41:06.884", "Microsoft.Web/sites/restart/Action", "nadira.k", f"{group}/providers/Microsoft.Web/sites/label-service", {}),
    ):
        for moment, result in ((begin, "Start"), (end, "Success")):
            azure.append(azure_activity(at(moment), operation, f"{caller}@titian.example", OFFICE, resource, tenant=tenant, result=result, properties=properties) | {"correlationId": stable_id("azure", begin, operation)})
    runner = "migration@titian-routing.iam.gserviceaccount.com"
    owners = [{"role": "roles/owner", "members": ["user:arga.m@titian.example"]}, {"role": "roles/viewer", "members": ["user:nadira.k@titian.example"]}]

    def set_policy(moment: str, action: str) -> dict:
        entry = gcp_audit(at(moment), "cloudresourcemanager", "SetIamPolicy", "arga.m@titian.example", OFFICE, "projects/titian-routing", project="titian-routing", request={"@type": "type.googleapis.com/google.iam.v1.SetIamPolicyRequest", "resource": "titian-routing"})
        entry["protoPayload"]["serviceData"] = {"@type": "type.googleapis.com/google.iam.v1.logging.AuditData", "policyDelta": {"bindingDeltas": [{"action": action, "role": "roles/editor", "member": f"serviceAccount:{runner}"}]}}
        entry["protoPayload"]["response"] = {"@type": "type.googleapis.com/google.iam.v1.Policy", "bindings": ([{"role": "roles/editor", "members": [f"serviceAccount:{runner}"]}] if action == "ADD" else []) + owners}
        return entry

    google = [
        set_policy("2026-09-03 02:08:52.318", "ADD"),
        gcp_audit(at("2026-09-03 02:24:47.150"), "compute", "v1.compute.instances.insert", runner, BUILD, "projects/titian-routing/zones/asia-southeast2-a/instances/route-west-1", project="titian-routing", resource_type="gce_instance", agent="google-cloud-sdk gcloud/530.0.0"),
        set_policy("2026-09-04 09:06:09.702", "REMOVE"),
        gcp_audit(at("2026-09-07 04:12:20.449"), "storage", "storage.buckets.update", "nadira.k@titian.example", OFFICE, "projects/_/buckets/titian-route-maps", project="titian-routing", resource_type="gcs_bucket", agent=BROWSER),
    ]
    people = {"arga.m": "Arga Mahardika", "nadira.k": "Nadira Kusuma"}
    aws_app, mail_app, google_app = "AWS Titian production", "Office 365 Exchange Online", "Google Cloud (SSO)"
    signins = [entra_signin(at(f"2026-09-{when}"), f"{user}@titian.example", people[user], ip, app, code=code, reason=reason, city="Bandung", country="ID", mfa="multiFactorAuthentication" if app != mail_app else "singleFactorAuthentication", os="Windows 11" if ip == OFFICE else "Android 16", browser="Chrome 152.0.0" if ip == OFFICE else "Chrome Mobile 152.0.0")
               for when, user, app, ip, code, reason in (
                   ("03 01:48:20", "nadira.k", mail_app, OFFICE, 0, ""), ("03 02:00:41", "arga.m", aws_app, OFFICE, 0, ""), ("03 02:05:02", "arga.m", "Azure Portal", OFFICE, 0, ""), ("03 02:08:15", "arga.m", google_app, OFFICE, 0, ""),
                   ("04 01:55:10", "nadira.k", mail_app, OFFICE, 0, ""), ("04 08:55:09", "arga.m", aws_app, OFFICE, 0, ""), ("04 09:03:40", "arga.m", "Azure Portal", OFFICE, 0, ""), ("04 09:05:31", "arga.m", google_app, OFFICE, 0, ""),
                   ("07 02:11:47", "nadira.k", mail_app, OFFICE, 0, ""), ("07 03:38:29", "nadira.k", "Azure Portal", OFFICE, 0, ""), ("07 04:10:02", "nadira.k", google_app, OFFICE, 0, ""),
                   ("08 02:03:33", "nadira.k", mail_app, OFFICE, 0, ""), ("08 12:31:55", "nadira.k", mail_app, MOBILE, 50126, "Error validating credentials due to invalid username or password."), ("08 12:32:20", "nadira.k", mail_app, MOBILE, 0, ""),
                   ("09 01:31:20", "nadira.k", mail_app, OFFICE, 0, ""), ("09 01:52:27", "arga.m", aws_app, OFFICE, 0, ""))]
    newest_first = lambda items, key: sorted(items, key=lambda item: item[key], reverse=True)  # noqa: E731
    google, signins = newest_first(google, "timestamp"), newest_first(signins, "createdDateTime")

    # -- settings, register and ticket ----------------------------------------------------------------------------------
    selectors = [{"ReadWriteType": "All", "IncludeManagementEvents": True, "DataResources": [], "ExcludeManagementEventSources": []}]
    setting = lambda account, name, trail_name: {"accountId": account, "accountName": name, "trail": {"Name": trail_name, "HomeRegion": HOME, "IsMultiRegionTrail": True, "IsOrganizationTrail": False, "LogFileValidationEnabled": True, "S3BucketName": ARCHIVE} if trail_name else None, "eventSelectors": selectors if trail_name else []}  # noqa: E731
    settings = [setting(PROD, "titian-prod", "prod-trail"), setting(DATA, "titian-data", "data-trail"), setting(AUDIT, "titian-audit", "")]
    register = io.StringIO()
    writer = csv.writer(register, lineterminator="\n")
    writer.writerows([
        ["provider", "id", "name", "purpose", "audit_log", "collected_in", "checked"],
        ["aws", PROD, "titian-prod", "depot and delivery systems, management account", "own trail, all Regions", ARCHIVE, "2026-02-10"],
        ["aws", DATA, "titian-data", "parcel and billing exports", "own trail, all Regions", ARCHIVE, "2026-02-10"],
        ["aws", AUDIT, "titian-audit", "log archive and security tools", "own trail, all Regions", ARCHIVE, "2026-02-10"],
        ["azure", subscription, "titian-office", "label service", "activity log, diagnostic setting", "storage account titianlogs", "2026-02-10"],
        ["gcp", "titian-routing", "titian-routing", "route planning", "Admin Activity", "_Required bucket", "2026-02-11"],
        ["entra", tenant, "titian.example", "directory for all staff", "sign-in and audit logs", "export on request", "2026-02-11"],
    ])
    ticket = """Change CHG-2071: temporary rights for the depot migration
Requested by: Nadira Kusuma, operations
Carried out by: Arga Mahardika, platform
Window: Thursday 3 September 2026, 09:00 to 12:00 WIB (UTC+07:00)
Reason: the migration creates databases, buckets and roles. The normal rights of the three identities do not allow this.

Temporary rights, to be removed on Friday 4 September before 18:00 WIB
1. AWS production: policy AdministratorAccess for the user ci-deploy
2. Azure, resource group rg-depot: role Contributor for the application migration-runner
3. Google Cloud, project titian-routing: role Editor for the service account migration

Comments
2026-09-03 09:10 WIB, arga.m: All three rights are in place. The migration starts.
2026-09-04 16:08 WIB, arga.m: Removed all three rights. Closing this change.
""".encode()

    # -- evidence ------------------------------------------------------------------------------------------------------
    common = dict(by="Ratri Handayani, IT operations")
    collected = lambda time: at(f"2026-09-09 {time}", WIB)  # noqa: E731
    change = case.evidence("change-CHG-2071.txt", ticket, type="change-ticket", description="Text export of the change ticket CHG-2071.", source="Ticket system", device="-", method="Export as text", tool="Ticket system", acquired=collected("09:32:00"), notes="People write the comments by hand. The times are local time (WIB).", **common)
    events = case.evidence("prod-cloudtrail.json", export_file, type="cloud-audit-log", description="CloudTrail records of the AWS production account 111122223333 from 3 to 9 September 2026, both Regions in one file.", source="Bucket titian-trail-archive, log files of prod-trail", device="AWS account 111122223333", method="All log files downloaded and joined with a script", tool="aws-cli 2.27.31 and jq 1.7.1", acquired=collected("09:41:00"), notes="The script wrote the records one after another, file by file. It did not sort and did not filter.", **common)
    azure_log = case.evidence("azure-activity.jsonl", json_lines(azure), type="cloud-audit-log", description="Azure activity log of the subscription titian-office, category Administrative, 3 to 9 September 2026.", source="Storage account titianlogs, diagnostic setting of the subscription", device="Azure subscription titian-office", method="Download of the exported log", tool="Azure CLI 2.77", acquired=collected("09:48:00"), **common)
    google_log = case.evidence("gcp-admin-activity.json", (json.dumps(google, indent=1) + "\n").encode(), type="cloud-audit-log", description="Admin Activity audit log of the Google Cloud project titian-routing, 3 to 9 September 2026.", source="Cloud Logging, bucket _Required", device="Google Cloud project titian-routing", method="gcloud logging read with JSON output", tool="Google Cloud CLI 530.0.0", acquired=collected("09:52:00"), notes="The command lists the newest entry first.", **common)
    directory = case.evidence("entra-signins.json", (json.dumps({"value": signins}, indent=1) + "\n").encode(), type="sign-in-log", description="Interactive user sign-ins of the Microsoft Entra tenant, 3 to 9 September 2026.", source="Microsoft Entra ID, sign-in logs", device="Tenant titian.example", method="Export through Microsoft Graph", tool="Microsoft Graph PowerShell 2.30", acquired=collected("09:57:00"), notes="Non-interactive sign-ins and sign-ins of applications are separate logs. They were not exported.", **common)
    options = case.evidence("trail-settings.json", (json.dumps(settings, indent=1) + "\n").encode(), type="configuration", description="Trails and event selectors of the three AWS accounts, read on 9 September 2026.", source="CloudTrail API: DescribeTrails and GetEventSelectors", device="AWS accounts of Titian Parcel", method="Script with a read-only role in every account", tool="aws-cli 2.27.31", acquired=collected("10:04:00"), notes="This is the state on the morning of 9 September. The event history of the three accounts shows no PutEventSelectors call since 3 September.", **common)
    archive = case.evidence("trail-archive-2026-09-08.zip", archive_zip, type="log-archive", description="Copy of the trail archive for the evening of 8 September 2026: log files and digest files of all accounts, with their original object keys.", source="Bucket titian-trail-archive in the audit account 777788889999", device="Bucket titian-trail-archive", method="aws s3 sync to a laptop, then packed as ZIP", tool="aws-cli 2.27.31 and 7-Zip 25.01", acquired=collected("10:21:00"), notes="Copied: the Regions us-east-1 and ap-southeast-3, all objects with a time from 17:05 to 22:00 UTC in their name. The sync ended with a warning, and the window was closed before anyone wrote the text down. Object metadata was not saved. ZIP times are local time (WIB).", **common)
    accounts = case.evidence("account-register.csv", register.getvalue().encode(), type="register", description="Register of all cloud accounts of the company and of the place where each audit log should arrive.", source="Shared folder of the platform team", device="-", method="File copy", tool="-", acquired=collected("10:26:00"), notes="The column checked holds the date of the last review.", **common)
    case.clock(archive, 420, note="The ZIP entries carry the local time of the laptop (WIB). The records inside the log files are in UTC.")
    case.handover(collected("10:30:00"), "transferred", ", ".join([change, events, azure_log, google_log, directory, options, archive, accounts]), "Ratri Handayani", to="Examination team", purpose="Unknown access key in the credential report")

    inner = lambda key: f"{archive}:/{key}:/{key.split('/')[-1].removesuffix('.gz')}"  # noqa: E731
    holder = {record["eventID"]: (key, n) for entries in logs.values() for _, key, content in entries for n, record in enumerate(json.loads(content)["Records"], 1)}
    nested = lambda record: f"{inner(holder[record['eventID']][0])}#L{holder[record['eventID']][1]}"  # noqa: E731
    second = next(record for _, record in data_account if record.get("sharedEventID") == allowed["sharedEventID"])
    stop_file, start_file = holder[stop["eventID"]][0], holder[start["eventID"]][0]
    final, restarted = before[-1], after[0]
    assert all(record in merged for (account, _), entries in logs.items() if account == PROD for _, _, content in entries for record in json.loads(content)["Records"])

    case.question("Which of the three temporary rights stayed, and until when?", "What was done with the right that stayed, and with which credentials?", "Which part of the night do the logs not cover, and why?")
    preserve = ("Preserve first", "In the evidence register, verify the SHA-256 of each item against the acquisition record and make working copies. Every panel reads the copies.", "register")

    # -- DF-308 cloud forensics -------------------------------------------------------------------------------------------
    case.exercise(DF308, "Three clouds, one change ticket", "Compare a change ticket with the audit logs of three providers, find the permission that was never removed, and follow a new access key from its creation to its use.",
                  expected="AdministratorAccess was attached to ci-deploy at 2026-09-03T02:03:10Z. The removal on 4 September named another policy and failed, so the right stayed until 2026-09-09T02:11:05Z. Azure and Google Cloud show a successful removal. On 8 September the key of ci-deploy was used from 198.51.100.77. It created the key AKIAI44QH8DHBEXAMPLE and gave its user the right to assume a role in the data account.",
                  reflection="Every record names a credential, and the key of ci-deploy lies in the build system. You can show what the key did, from which address and in which order. You cannot show how it left the company. Who could read it, and which log outside these eight items would show that?",
                  local=[Case.command("shell", "jq -r '.Records | unique_by(.eventID) | sort_by(.eventTime)[] | [.eventTime, .eventName, (.userIdentity.userName // .userIdentity.arn // .userIdentity.invokedBy), .sourceIPAddress, (.errorCode // \"-\")] | @tsv' prod-cloudtrail.json", "One line per event, without the duplicate and in the order of the event time.", tested="jq 1.7.1 (macOS)"),
                         Case.command("shell", "jq -r '.Records[].eventID' prod-cloudtrail.json | sort | uniq -d", "Prints every eventID that occurs more than once.", tested="jq 1.7.1 (macOS)"),
                         Case.command("shell", "grep -c AKIAI44QH8DHBEXAMPLE prod-cloudtrail.json", "The export has one record per line, so this counts the records that contain the key ID.", tested="BSD grep on macOS"),
                         Case.command("aws", "aws cloudtrail lookup-events --region us-east-1 --lookup-attributes AttributeKey=EventName,AttributeValue=DetachUserPolicy", "In an account of your own: searches the event history, which keeps management events for 90 days per Region.")])
    case.guide(*preserve, group=DF308)
    case.guide("Write a coverage table", "EV-006 shows for each AWS account which trail exists and what it selects. Note which kind of event no source records. You need this line at the end of your report.", "records", options, group=DF308)
    case.guide("Read the ticket as a claim", "EV-001 names three rights, and two comments with local times. Convert the times to UTC and treat both comments as statements that the logs can confirm or refute.", "text", change, group=DF308)
    case.guide("Find each right twice", "Look for the grant and for the removal in EV-002, EV-003 and EV-004. The providers use other words for the same step: AttachUserPolicy, roleAssignments/write, SetIamPolicy. Read the result of each record too.", "records", azure_log, group=DF308)
    case.guide("Order and count the records", "EV-002 holds the records in the order in which the files arrived. Compare eventTime, not the position in the file. Count by eventID, because a trail can deliver a record twice.", "records", events, group=DF308)
    case.guide("Follow the key", "Filter EV-002 for the new key ID. It appears first in the response that created it, and later as the key that signed a request.", "records", events, group=DF308)
    case.task("308-twice", "One record is in EV-002 twice, because the trail delivered it two times. What is its eventID?", panel="records", kind="text", accept=created["eventID"], group=DF308, hint="Count EV-002 by the field eventID.", proof=("records.count", {"ref": events, "field": "eventID"}, [0, "value"]), why="Both rows are the creation of one access key. Without this check the report would claim two new keys.")
    case.prove("only one eventID occurs twice", ("records.count", {"ref": events, "field": "eventID"}, [1, "count"]), 1)
    case.prove("the repeated record occurs twice", ("records.count", {"ref": events, "field": "eventID"}, [0, "count"]), 2)
    case.task("308-attach", "At what UTC time was the policy AdministratorAccess attached to the user ci-deploy?", panel="records", kind="time", accept=attach["eventTime"], tolerance=1, group=DF308, hint="Filter EV-002 for AttachUserPolicy. AttachRolePolicy belongs to a role.", proof=("records.open", {"ref": events, "query": "eventName=AttachUserPolicy"}, ["rows", 0, "utc"]), why="09:03:10 WIB fits the first comment in the ticket. IAM is a global service, so the record comes from us-east-1.")
    case.prove("one AttachUserPolicy", ("records.open", {"ref": events, "query": "eventName=AttachUserPolicy"}, ["matched"]), 1)
    case.task("308-failed", "The removal on 4 September did not work. Which policy did the request name?", panel="records", kind="text", accept=["PowerUserAccess", POWER, "policy/PowerUserAccess"], group=DF308, hint="Look for DetachUserPolicy and read requestParameters and errorCode.", proof=("records.open", {"ref": events, "query": "eventName=DetachUserPolicy errorCode=NoSuchEntityException"}, ["rows", 0, "cells", "requestParameters.policyArn"]), equals=POWER, why="The request asked for a policy that was not attached. AWS answered with NoSuchEntityException and changed nothing. The ticket was closed all the same.")
    case.task("308-azure", "How many changes of role assignments does the Azure activity log EV-003 record? Count changes, not rows.", panel="records", kind="number", accept=2, group=DF308, hint="Filter for roleAssignments and compare correlationId.", proof=("records.count", {"ref": azure_log, "field": "correlationId", "query": "roleAssignments"}, ["length"]), equals=2, why="Azure writes one entry when an operation starts and one when it ends. Both carry the same correlationId. One operation gave the role, the other one removed it.")
    case.task("308-gcp", "Which role did the second SetIamPolicy entry in EV-004 take away from the service account migration?", panel="records", kind="text", accept=["roles/editor", "editor"], group=DF308, hint="The entry lists its changes under policyDelta. The newest entry is at the top of the file.", proof=("records.open", {"ref": google_log, "query": "action=SetIamPolicy REMOVE"}, ["rows", 0, "cells", "protoPayload.serviceData.policyDelta.bindingDeltas.0.role"]), why="SetIamPolicy always sends a whole policy, so the method name alone does not say whether a right was given or taken. The list of changes and the resulting policy do.")
    case.task("308-stayed", "Which of the three temporary rights was still in place on 8 September?", panel="records", kind="choice", accept="aws", options=[("aws", "AdministratorAccess for ci-deploy in AWS"), ("azure", "Contributor for migration-runner in Azure"), ("gcp", "Editor for the service account migration in Google Cloud"), ("none", "None of them, as the ticket says")], group=DF308, hint="Compare the result of the three removals on 4 September.", proof=("records.open", {"ref": events, "query": "eventName=DetachUserPolicy errorCode=NoSuchEntityException"}, ["matched"]), equals=1, why="Azure reports Success and Google Cloud lists the removed role. The request in AWS failed. A closed ticket is a statement by a person, and the audit log is the record of the change.")
    case.task("308-key", "Which access key ID was created for label-printer on 8 September?", panel="records", kind="text", accept=NEW_KEY, group=DF308, hint="Read the response of CreateAccessKey.", proof=("records.open", {"ref": events, "query": "eventName=CreateAccessKey"}, ["rows", 0, "cells", "responseElements.accessKey.accessKeyId"]), why="The response holds the key ID and never the secret part. This value connects the creation with every later request that the key signs.")
    case.task("308-effect", "The holder of this key asked for a role in the data account at 19:49:30 UTC and was refused. At 19:53:45 UTC the same request succeeded. Which event between the two explains the change? Give its eventName.", panel="records", kind="text", accept=["PutUserPolicy", "iam:PutUserPolicy"], group=DF308, hint="Sort by eventTime. One record arrived in the file much later than its neighbours.", proof=("records.open", {"ref": events, "query": "userName=label-printer policyName=nightly-export"}, ["rows", 0, "cells", "eventName"]), why="The inline policy allows sts:AssumeRole on exactly this role. Its record carries the addendum DELIVERY_DELAY and stands behind the success in the file, although it is 97 seconds older.")
    case.prove("the policy lies between the two requests", ("records.open", {"ref": events, "query": "eventName=PutUserPolicy"}, ["rows", 0, "utc"]), granted["eventTime"])
    case.prove("the refused request", ("records.open", {"ref": events, "query": "eventName=AssumeRole errorCode=AccessDenied"}, ["rows", 0, "utc"]), denied["eventTime"])
    case.task("308-gone", "At what UTC time was AdministratorAccess really detached from ci-deploy?", panel="records", kind="time", accept=removed["eventTime"], tolerance=1, group=DF308, hint="There are two requests with the name DetachUserPolicy. Only one has no errorCode.", proof=("records.open", {"ref": events, "query": "eventName=DetachUserPolicy result=Success"}, ["rows", 0, "utc"]), why="The right was planned for one day and stayed for six. The night of 8 September lies inside this time.")
    case.task("308-objects", "EV-002 contains no GetObject event. What does this tell you about the objects in the buckets of the production account?", panel="records", kind="choice", accept="off", options=[("none", "Nobody read an object between 3 and 9 September."), ("off", "The trail did not select data events, so a read would leave no record here."), ("other", "Reads of objects are recorded in the trail of the audit account."), ("cut", "Somebody removed the GetObject records from the file.")], group=DF308, hint="Look at DataResources in EV-006.", proof=("records.open", {"ref": options, "query": f"accountId={PROD}"}, ["rows", 0, "cells", "eventSelectors.0.DataResources"]), equals="", why="Reading an object is a data event, and the list of selected data resources is empty. The honest sentence is: no source recorded reads in this period.")
    case.prove("no GetObject record", ("records.open", {"ref": events, "query": "eventName=GetObject"}, ["matched"]), 0)

    case.action("308-preserve", "Verify the originals of EV-002, EV-003 and EV-004 and make working copies.", panel="register", do=[{"type": kind, "ref": ref} for ref in (events, azure_log, google_log) for kind in ("verified", "copied")], group=DF308, hint="Both buttons are in the evidence register.", why="Three exports from three providers need the same first step as a disk image.")
    case.action("308-timeline", "Put four records from EV-002 on the case timeline: the grant of AdministratorAccess, the failed removal, the first request from 198.51.100.77 and the creation of the new key.", panel="timeline", do=[{"type": "event", "ref": f"{events}#{row(record)}", "utc": record["eventTime"], **({"also": [f"{events}#L{n}" for n, item in enumerate(merged, 1) if item is created and f"L{n}" != row(created)]} if record is created else {})} for record in (attach, failed, first_use, created)], group=DF308, hint="Collect the events of EV-002 on the timeline and add the four rows.", why="The four rows show the gap between the plan and the state of the account, and the first use that fell into it.")
    case.action("308-finding", "Save a finding about the removal on 4 September. Cite the record and choose a wording that it supports.", panel="notes", do=[{"type": "finding", "ref": f"{events}#{row(failed)}", "classification": ["confirmed", "supported"]}], group=DF308, hint="Name the session, the request and the result. Add the method and one limitation.", why="The record supports a statement about a request that failed. Whether it was a slip in a menu or something else is not in the log.")

    # -- DF-406 architecture and completeness -----------------------------------------------------------------------------
    case.exercise(DF406, "Is the archive complete?", "Compare the accounts that should send logs with the files that arrived, follow one role from the production account into the data account, and describe every hole in the record with its start, its end and its cause.",
                  expected="The audit account has no file in the archive. The two records of the role assumption at 19:53:45 UTC share one sharedEventID. The session with the key ASIAIOSFODNN7EXAMPLE stopped the trail of the data account at 19:55:20 UTC and started it again at 20:37:41 UTC. The digest from the time of the stop lists four log files, and the copy holds three of them.",
                  reflection="Two holes look alike and have different causes. The stop of the trail is a recorded request. The missing file was delivered, because its digest lists it with a hash, so ask for a new copy before you suspect anyone. What would you request today, from which account, and which part of the night stays unknown even then?",
                  local=[Case.command("shell", "gunzip -c AWSLogs/444455556666/CloudTrail/ap-southeast-3/2026/09/08/FILE.json.gz | shasum -a 256", "SHA-256 of the uncompressed log file. This is the value to compare with hashValue in the digest.", tested="Apple gzip 479 and shasum 6.02 (macOS)"),
                         Case.command("shell", "find AWSLogs -path '*CloudTrail-Digest*' -name '*.json.gz' | while read -r d; do gunzip -c \"$d\" | jq -r '.logFiles[] | [.hashValue, .s3Object] | @tsv'; done | while read -r h f; do if [ ! -f \"$f\" ]; then echo \"MISSING $f\"; elif [ \"$(gunzip -c \"$f\" | shasum -a 256 | cut -d' ' -f1)\" = \"$h\" ]; then echo \"ok $f\"; else echo \"DIFFERS $f\"; fi; done", "Run it in the unpacked archive. It checks every log file that a digest lists.", tested="zsh 5.9, jq 1.7.1, shasum 6.02 (macOS)"),
                         Case.command("aws", "aws cloudtrail validate-logs --region ap-southeast-3 --trail-arn arn:aws:cloudtrail:ap-southeast-3:444455556666:trail/data-trail --start-time 2026-09-08T17:00:00Z --end-time 2026-09-08T22:00:00Z", "The normal check for a real trail. It needs the original bucket and the signatures in the object metadata, so it cannot work on this copy.")])
    case.guide(*preserve, group=DF406)
    case.guide("Compare two lists", "EV-008 lists the accounts that should send logs. The folders under AWSLogs in EV-007 show which accounts did. EV-006 can explain a difference.", "tree", archive, group=DF406)
    case.guide("Cross the account border", "Open the log files of the data account from 19:55 UTC on. The record of the role assumption there names only the calling account. The field sharedEventID leads to the second record of the same request in EV-002.", "records", inner(holder[second["eventID"]][0]), group=DF406)
    case.guide("Trust identifiers more than names", "The session name nightly-billing appears for two different roles. A caller can choose this name freely. Compare the role in sessionIssuer and the temporary key ID.", "records", inner(stop_file), group=DF406)
    case.guide("Check the files against the digests", "A digest lists the log files that were delivered in its hour, with the SHA-256 of their uncompressed content. Open the .json.gz file first and hash the .json file inside.", "hash", inner(final[0]), group=DF406)
    case.guide("Walk along the chain", "Each digest names the digest before it. These header fields stand above the list of files, so read them in the Text view. Compare the last digest before the stop with the first one after it.", "text", inner(restarted[0]), group=DF406)
    case.guide("Keep a gap register", "Write one line for each hole: account, start, end, cause and the source that could fill it.", "notes", group=DF406)
    case.task("406-silent", "Which AWS account from the register EV-008 has no file in the copy of the archive EV-007? Give the account number.", panel="tree", kind="text", accept=[AUDIT, "titian-audit", f"{AUDIT} (titian-audit)"], group=DF406, hint="Compare the numbers in EV-008 with the folders under AWSLogs. EV-006 confirms the reason.", proof=("records.open", {"ref": options, "query": "accountName=titian-audit"}, ["rows", 0, "cells", "accountId"]), why="The register expects a trail there, and the settings show that none exists. Of all accounts, it is the one that keeps the archive. No record shows who read or changed the archived files.")
    case.prove("the audit account has no trail", ("records.open", {"ref": options, "query": f"accountId={AUDIT}"}, ["rows", 0, "cells", "trail"]), "")
    assert {key.split("/")[1] for key in files} == {PROD, DATA}
    case.task("406-user", "In the data account, the record of the role assumption at 19:53:45 UTC names only account 111122223333. Which IAM user sent this request?", panel="records", kind="text", accept=["label-printer", printer["arn"]], group=DF406, hint="Copy sharedEventID from the record in EV-007 and filter EV-002 with it.", proof=("records.open", {"ref": events, "query": f"sharedEventID={allowed['sharedEventID']}"}, ["rows", 0, "cells", "userIdentity.userName"]), why="Each account receives its own record of the request. Only the record of the calling account names the user. Without the logs of both accounts the trace ends at an account number. The refused request at 19:49:30 UTC has no record in the data account at all, because AWS does not log refused role requests in the target account.")
    case.prove("the record in the data account has the same sharedEventID", ("records.open", {"ref": inner(holder[second["eventID"]][0])}, ["rows", f"id=L{holder[second['eventID']][1]}", "cells", "sharedEventID"]), allowed["sharedEventID"])
    case.task("406-role", "Which role did the session use that stopped the trail of the data account?", panel="records", kind="text", accept=[MAINTENANCE, session["sessionContext"]["sessionIssuer"]["arn"]], group=DF406, hint="Find StopLogging in the data account and read userIdentity.sessionContext.sessionIssuer.", proof=("records.open", {"ref": inner(stop_file), "query": "eventName=StopLogging"}, ["rows", 0, "cells", "userIdentity.sessionContext.sessionIssuer.userName"]), why="The session is called nightly-billing, exactly like the session of the billing job. The billing job uses the role parcel-export and another key. OrganizationAccountAccessRole is the administrator role that AWS Organizations creates in a member account. A name that the caller chooses does not identify the caller.")
    case.prove("the billing session has another key", ("records.open", {"ref": inner(holder[next(r for _, r in data_account if r["eventName"] == "StartQueryExecution")["eventID"]][0]), "query": "eventName=StartQueryExecution"}, ["rows", 0, "cells", "userIdentity.accessKeyId"]), NIGHTLY_KEY)
    case.task("406-class", "The response to AssumeRole in EV-002 contains the key ID ASIAIOSFODNN7EXAMPLE, and the request StopLogging in the data account was signed with it. Which class of link is this?", panel="records", kind="choice", accept="issued", options=[("issued", "Issued identifier: one system created the value, and another record repeats it"), ("configured", "Configured attribute: an administrator decided which value is sent"), ("coincidence", "Coincidence: the times are close to each other"), ("chosen", "Free text: the caller typed the value")], group=DF406, hint="Ask who made the value.", proof=("records.open", {"ref": inner(stop_file), "query": "eventName=StopLogging"}, ["rows", 0, "cells", "userIdentity.accessKeyId"]), equals=SESSION_KEY, why="AWS issued the temporary key and writes its ID into every request that it signs. This is the strongest link in the chain. The session name would be the weakest.")
    case.prove("the same key in the response of AssumeRole", ("records.open", {"ref": events, "query": f"sharedEventID={allowed['sharedEventID']}"}, ["rows", 0, "cells", "responseElements.credentials.accessKeyId"]), SESSION_KEY)
    case.task("406-stop", "When did the trail of the data account stop recording, in UTC?", panel="records", kind="time", accept=stop["eventTime"], tolerance=1, group=DF406, hint="Look for StopLogging in the log file of the data account with T2000Z in its name.", proof=("records.open", {"ref": inner(stop_file), "query": "eventName=StopLogging"}, ["rows", 0, "utc"]), why="The time in the file name is the time of delivery. The gap starts at the eventTime of the request.")
    case.task("406-start", "When did it start again, in UTC?", panel="records", kind="time", accept=start["eventTime"], tolerance=1, group=DF406, hint="The next log file of the data account was delivered at 20:40 UTC.", proof=("records.open", {"ref": inner(start_file), "query": "eventName=StartLogging"}, ["rows", 0, "utc"]), why="The gap lasts 42 minutes and 21 seconds. The hourly run of the catalog crawler supports it: it leaves a record at 17:30, 18:30, 19:30 and 21:30, and none at 20:30.")
    named = gone_key.split("/")[-1]
    case.task("406-missing", "One log file is listed in a digest of the data account but is not in the copy EV-007. Give its file name.", panel="records", kind="text", accept=[named, named.removesuffix(".gz"), gone_key, f"/{gone_key}", f"{archive}:/{gone_key}", f"s3://{ARCHIVE}/{gone_key}"], group=DF406, hint="Open the digest that ends at 20:00:31 UTC and compare s3Object with the files in the evidence tree.", proof=("records.open", {"ref": inner(final[0]), "query": f"hashValue={hashlib.sha256(gone).hexdigest()}"}, ["rows", 0, "cells", "s3Object"]), equals=gone_key, why="The digest proves that CloudTrail delivered the file, and its hash will show whether a second copy is genuine. The file covers 19:54:12 to 19:54:58 UTC, the minute before the stop. The sync warning in the acquisition notes is an ordinary explanation.")
    case.prove("the digest lists four files", ("records.open", {"ref": inner(final[0])}, ["total"]), 4)
    case.prove("first event in the missing file", ("records.open", {"ref": inner(final[0]), "query": gone_key}, ["rows", 0, "cells", "oldestEventTime"]), "2026-09-08T19:54:12Z")
    case.prove("last event in the missing file", ("records.open", {"ref": inner(final[0]), "query": gone_key}, ["rows", 0, "cells", "newestEventTime"]), "2026-09-08T19:54:58Z")
    case.task("406-hash", "Check the log file that contains StopLogging against its digest. Which SHA-256 value do both show?", panel="hash", kind="hash", accept=hashlib.sha256(next(content for _, key, content in logs[DATA, HOME] if key == stop_file)).hexdigest(), group=DF406, hint="Hash the .json file inside the .json.gz file. The hash of the compressed file is a different value.", proof=("fs.hash", {"ref": inner(stop_file)}, ["sha256"]), why="Equal values show that the content is what CloudTrail delivered. The signature that protects the digest itself is object metadata, and the copy does not contain it.")
    case.prove("the digest holds the same value", ("records.open", {"ref": inner(final[0]), "query": stop_file}, ["rows", 0, "cells", "hashValue"]), hashlib.sha256(next(content for _, key, content in logs[DATA, HOME] if key == stop_file)).hexdigest())
    empty = restarted[1].index(b'"previousDigestS3Object": null')
    case.task("406-chain", "In the first digest after 20:37 UTC the field previousDigestS3Object is null. What does this mean?", panel="text", kind="choice", accept="starting", options=[("starting", "It is a starting digest: logging was started again, and the chain does not reach back over the gap."), ("deleted", "Somebody deleted the digest before it."), ("forged", "The digest is a forgery, because a real one always names its predecessor."), ("quiet", "Nothing happened in the hour before.")], group=DF406, hint="Compare it with the digests of the production account in hours without any event.", proof=("decode.run", {"ref": inner(restarted[0]), "offset": empty, "length": 30, "steps": []}, []), equals='"previousDigestS3Object": null', why="CloudTrail writes null here when validation starts, and also after logging was stopped and started. An hour without events gives a digest with an empty list that still names its predecessor. A deleted digest would leave a name that points to nothing.")
    case.task("406-directory", "EV-005 shows no sign-in between 19:00 and 21:00 UTC on 8 September. Why does this not contradict EV-002?", panel="records", kind="choice", accept="key", options=[("key", "The requests were signed with access keys. AWS checks such a key itself and does not ask the directory."), ("clock", "The clock of the directory was seven hours wrong."), ("office", "Requests from the office network need no sign-in."), ("erased", "The sign-in was removed from the directory log.")], group=DF406, hint="Compare userIdentity.type of the requests at 19:41 UTC with the type of a request by the platform engineer.", proof=("records.open", {"ref": events, "query": f"sourceIPAddress={OUTSIDE} eventName=GetCallerIdentity"}, ["rows", 0, "cells", "userIdentity.type"]), equals="IAMUser", why="An IAM user with a long-term key lives in one AWS account and is unknown to the directory. A block of a person in the directory would not have stopped this key.")
    case.task("406-fill", "Which source could still show management events of the data account from the time of the gap?", panel="notes", kind="choice", accept="history", options=[("history", "The CloudTrail event history of the data account, for 90 days"), ("digest", "The digest files, because they contain a copy of the events"), ("prod", "The trail of the production account, because it calls the data account"), ("later", "A new trail, because it also delivers events from the past")], group=DF406, hint="Which record of management events exists without any trail?", proof=("records.open", {"ref": inner(final[0])}, ["rows", 0, "cells", "hashAlgorithm"]), equals="SHA-256", why="The event history works without a trail, for one account and one Region at a time. It has no data events. Whether an object was read during the gap stays unknown, because no trail selected data events before or after it.")

    case.action("406-archive", "Verify and copy EV-007, then hash the files inside it.", panel="hash", do=[{"type": "verified", "ref": archive}, {"type": "copied", "ref": archive}, {"type": "used", "ops": ["fs.hashAll", "fs.hash"], "ref": archive}], group=DF406, hint="Use Hash every file inside on EV-007, or open single files and hash them.", why="The hash of the ZIP protects your copy. The hashes in the digests protect what CloudTrail delivered.")
    case.action("406-gap", "Put the stop and the start of the trail on the case timeline.", panel="records", do=[{"type": "event", "ref": nested(stop), "utc": stop["eventTime"]}, {"type": "event", "ref": nested(start), "utc": start["eventTime"]}], group=DF406, hint="Open the two log files in EV-007. The star in the row of a record adds it to the timeline.", why="The two rows are the start and the end of the gap. Everything in between is outside the reach of this archive.")
    case.action("406-register", "Write the gap register: at least two notes, one for the time without logging and one for the missing file.", panel="notes", do=[{"type": "notes", "count": 2}], group=DF406, hint="Account, start, end, cause, and the source that could fill the gap.", why="With this register you can say later whether silence in the logs has a meaning.")

    case.reflect(
        limitations=["The records name credentials and addresses, not people.", "No trail selected data events, so nothing shows whether objects were read.", "The data account was not recorded from 19:55:20 to 20:37:41 UTC on 8 September, and one delivered log file is missing from the copy.", "The signatures of the digests were not saved, so the chain could be checked only by hash."],
        alternatives=["The failed removal can be a slip in a list of similar policy names.", "The missing log file can be a transfer error of the copy."],
        lesson="A ticket said that a permission was gone, and one error code said that it was not. The strongest links were values that the providers issued themselves: event IDs, key IDs and hashes. Names that people choose were the weakest.")
    return case
