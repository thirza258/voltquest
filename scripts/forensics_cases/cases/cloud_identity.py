"""INV-302 The Cloud Identity Incident (advanced): a borrowed session name, an automatic clean-up and a bucket without data events."""

import csv
import datetime as dt
import hashlib
import io
import json

from ..lib.case import Case
from ..lib.clock import WIB, at, iso, later
from ..lib.cloud import SESSION_KEY, assumed_role, cloudtrail, entra_signin, json_lines, stable_id

ACCOUNT, FOREIGN, TEST_ACCOUNT = "123456789012", "210987654321", "999988887777"
HOME, GLOBAL = "ap-southeast-3", "us-east-1"
CAMPUS, RUNNERS, CLINIC, ELSEWHERE = "203.0.113.50", "203.0.113.60", "203.0.113.61", "198.51.100.200"
SECOND_KEY = "ASIAI44QH8DHBEXAMPLE"
IMAGING, GENOMICS, TRIAL = "sbh-imaging-share", "sbh-genomics-raw", "sbh-guard-test"
BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36"
SCRIPT = "Boto3/1.38.23 md/Botocore#1.38.23 ua/2.1 os/linux md/arch#x86_64 lang/python#3.12.10"
FUNCTION = "Boto3/1.38.23 md/Botocore#1.38.23 ua/2.1 os/linux md/arch#x86_64 lang/python#3.13.3 exec-env/AWS_Lambda_python3.13"


def pick(alphabet: str, count: int, *seed: object) -> str:
    return "".join(alphabet[byte % len(alphabet)] for byte in hashlib.sha256(":".join(map(str, seed)).encode()).digest()[:count])


def example_key(*seed: object) -> str:
    """A temporary key ID in the form of the examples in the AWS documentation: ASIA, nine characters, EXAMPLE."""
    return "ASIA" + pick("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", 9, *seed) + "EXAMPLE"


def five_minutes(moment: dt.datetime) -> dt.datetime:
    """Delivery time of the log file with this event: the next full five minutes, at least two minutes later."""
    base = later(moment, minutes=2)
    return base.replace(minute=0, second=0) + dt.timedelta(minutes=-(-(base.minute * 60 + base.second) // 300) * 5)


def build() -> Case:
    case = Case(
        "cloud-identity", code="INV-302", kind="mission", level="advanced", title="The Cloud Identity Incident", minutes=90,
        summary="Research storage of a hospital group was opened to a foreign account, and the log shows the name of a build engineer. Find out whose credentials changed the permissions, what closed them again, and what nobody can know.",
        organization="Selat Biru Hospital Group (fictional)", role="You are the independent examiner. The data protection officer has authorised you in writing to examine the six items listed here.",
        scenario=[
            "The Selat Biru Hospital Group keeps its research data in one AWS account: CT series for a joint study in the bucket sbh-imaging-share, and raw sequencing data in the bucket sbh-genomics-raw. Staff reach the account through the Microsoft Entra directory of the group.",
            "On Wednesday 24 June 2026 at 08:50 local time (WIB, UTC+07:00) the weekly storage report shows that sbh-genomics-raw gives access to an AWS account that does not belong to the group. The cloud team removes this access and exports the logs.",
            "The head of research IT has read the log and blames the build engineer Galih Pranoto. The reasons: the name galih.pranoto stands in the request, the source address is the one that Galih used on the same day, and a bucket policy was deleted a few minutes later, which looks like covering tracks. The data protection officer wants an independent examination before anyone speaks to Galih.",
        ],
        tools=["shell", "aws", "cyberchef"], domains=["cloud"],
    )
    # -- the audit trail (UTC) -------------------------------------------------------------------------------------------
    delivered: list[tuple[dt.datetime, dict]] = []

    def aws(moment: str | dt.datetime, source: str, name: str, identity: dict, ip: str, *, late: str = "", **more) -> dict:
        moment = at(moment) if isinstance(moment, str) else moment
        more.setdefault("region", GLOBAL if source in {"iam", "signin"} else HOME)
        record = cloudtrail(moment, source, name, identity, ip, **more) | {"recipientAccountId": ACCOUNT}
        delivered.append((at(late) if late else five_minutes(moment), record))
        return record

    role_arn = lambda role: f"arn:aws:iam::{ACCOUNT}:role/{role}"  # noqa: E731

    def granted(role: str, session: str, key: str, moment: dt.datetime) -> dict:
        end = later(moment, hours=1)
        return {"credentials": {"accessKeyId": key, "sessionToken": "<encoded session token blob>", "expiration": f"{end:%b} {end.day}, {end:%Y, %-I:%M:%S %p}"},
                "assumedRoleUser": {"assumedRoleId": assumed_role(role, session, ACCOUNT, since=moment)["principalId"], "arn": f"arn:aws:sts::{ACCOUNT}:assumed-role/{role}/{session}"}}

    provider = pick("ABCDEFGHIJKLMNOPabcdefghijklmnop0123456789", 27, "selat biru") + "="

    def federated(moment: str, user: str, role: str, *, key: str = "", ip: str = CAMPUS, agent: str = BROWSER) -> tuple[dict, dict]:
        """The directory hands over a SAML assertion; AWS answers with a temporary key. A browser session also signs in to the console."""
        start, name = at(moment), f"{user}@selatbiru.example"
        identity = assumed_role(role, name, ACCOUNT, since=start, key=key or example_key(user, moment))
        saml = aws(start, "sts", "AssumeRoleWithSAML", {"type": "SAMLUser", "principalId": f"{provider}:{name}", "userName": name, "identityProvider": provider}, ip, region=GLOBAL if agent == BROWSER else HOME, agent=agent, read_only=True,
                   request={"sAMLAssertionID": f"_{stable_id('saml', moment, user)}", "roleSessionName": name, "roleArn": role_arn(role), "principalArn": f"arn:aws:iam::{ACCOUNT}:saml-provider/selatbiru-entra", "durationSeconds": 3600},
                   response=granted(role, name, identity["accessKeyId"], start) | {"subject": name, "subjectType": "persistent", "issuer": "https://login.selatbiru.example/entra", "audience": "https://signin.aws.amazon.com/saml"},
                   resources=[{"accountId": ACCOUNT, "type": "AWS::IAM::Role", "ARN": role_arn(role)}, {"accountId": ACCOUNT, "type": "AWS::IAM::SAMLProvider", "ARN": f"arn:aws:iam::{ACCOUNT}:saml-provider/selatbiru-entra"}])
        if agent == BROWSER:
            aws(later(start, seconds=2), "signin", "ConsoleLogin", identity, ip, agent=agent, response={"ConsoleLogin": "Success"}, extra={"MobileVersion": "No", "MFAUsed": "No"})
        return identity, saml

    def assume(moment: str, caller: dict, ip: str, role: str, session: str, key: str, agent: str) -> tuple[dict, dict]:
        start = at(moment)
        record = aws(start, "sts", "AssumeRole", caller, ip, agent=agent, read_only=True, request={"roleArn": role_arn(role), "roleSessionName": session, "durationSeconds": 3600}, response=granted(role, session, key, start), resources=[{"ARN": role_arn(role), "accountId": ACCOUNT, "type": "AWS::IAM::Role"}])
        return assumed_role(role, session, ACCOUNT, since=start, key=key), record

    def bucket(moment: str, name: str, identity: dict, ip: str, target: str, agent: str, *, request: dict | None = None, **more) -> dict:
        host = {"Host": f"{target}.s3.{HOME}.amazonaws.com"}
        return aws(moment, "s3", name, identity, ip, agent=f"[{agent}]", request={"bucketName": target, **(request or {}), **host}, resources=[{"accountId": ACCOUNT, "type": "AWS::S3::Bucket", "ARN": f"arn:aws:s3:::{target}"}], **more)

    def policy(moment: str, identity: dict, ip: str, target: str, account: str, agent: str, late: str = "") -> dict:
        statement = {"Sid": "share", "Effect": "Allow", "Principal": {"AWS": f"arn:aws:iam::{account}:root"}, "Action": ["s3:GetObject", "s3:ListBucket"], "Resource": [f"arn:aws:s3:::{target}", f"arn:aws:s3:::{target}/*"]}
        return bucket(moment, "PutBucketPolicy", identity, ip, target, agent, request={"bucketPolicy": {"Version": "2012-10-17", "Statement": [statement]}, "policy": ""}, late=late)

    def data_event(moment: str, name: str, identity: dict, ip: str, agent: str, sent: int, key: str = "") -> dict:
        """An object-level call. Only the bucket sbh-imaging-share is selected for these events."""
        return aws(moment, "s3", name, identity, ip, agent=f"[{agent}]", category="Data", request={**({"key": key} if key else {"list-type": "2", "prefix": ""}), "bucketName": IMAGING, "Host": f"{IMAGING}.s3.{HOME}.amazonaws.com"},
                   extra={"SignatureVersion": "SigV4", "CipherSuite": "TLS_AES_128_GCM_SHA256", "bytesTransferredIn": 0 if name != "PutObject" else 7_340_032, "AuthenticationMethod": "AuthHeader", "bytesTransferredOut": sent},
                   resources=[{"type": "AWS::S3::Object", "ARNPrefix": f"arn:aws:s3:::{IMAGING}/"} if not key else {"type": "AWS::S3::Object", "ARN": f"arn:aws:s3:::{IMAGING}/{key}"}, {"accountId": ACCOUNT, "type": "AWS::S3::Bucket", "ARN": f"arn:aws:s3:::{IMAGING}"}])

    def nightly_import(moment: str, run: int, series: str):
        runner = assumed_role("BuildRunner", "i-0f3c2a9d5e7b1a604", ACCOUNT, since=at(f"{moment[:10]} 00:12:31"), key=example_key("runner", moment[:10]))
        session, _ = assume(moment, runner, RUNNERS, "research-pipeline", f"run-{run}", example_key("run", run), SCRIPT)
        for n, name in enumerate(("index.json", "volume.nii.gz")):
            data_event(iso(later(at(moment), seconds=71 + 9 * n)), "PutObject", session, RUNNERS, SCRIPT, 0, f"ct/{series}/{name}")

    maya, _ = federated("2026-06-23 01:31:08", "maya.sutanto", "ResearchAnalyst")
    data_event("2026-06-23 01:44:41", "GetObject", maya, CAMPUS, BROWSER, 18_221, "ct/series-0412/index.json")
    data_event("2026-06-23 01:45:10", "GetObject", maya, CAMPUS, BROWSER, 48_213_504, "ct/series-0412/volume.nii.gz")
    galih, _ = federated("2026-06-23 01:52:20", "galih.pranoto", "BuildEngineer")
    aws("2026-06-23 02:04:55", "logs", "DescribeLogGroups", galih, CAMPUS, agent=BROWSER)
    nightly_import("2026-06-23 02:30:00", 2291, "series-0413")
    yoga, _ = federated("2026-06-23 02:58:33", "yoga.saputra", "ResearchAnalyst", ip=CLINIC)
    data_event("2026-06-23 03:14:55", "GetObject", yoga, CLINIC, BROWSER, 51_902_118, "ct/series-0413/volume.nii.gz")

    # The change of the day: the function policy-guard goes live and is tested on an empty bucket.
    galih, _ = federated("2026-06-23 05:58:02", "galih.pranoto", "BuildEngineer")
    aws("2026-06-23 06:05:44", "lambda", "UpdateFunctionCode20150331v2", galih, CAMPUS, agent=BROWSER, request={"functionName": "policy-guard", "publish": True, "dryRun": False}, response={"functionName": "policy-guard", "version": "3", "role": role_arn("policy-guard")})
    aws("2026-06-23 06:06:02", "events", "EnableRule", galih, CAMPUS, agent=BROWSER, request={"name": "bucket-policy-changed"})
    trial = policy("2026-06-23 06:17:12", galih, CAMPUS, TRIAL, TEST_ACCOUNT, BROWSER)

    def guard_run(moment: str) -> dict:
        return assume(moment, {"type": "AWSService", "invokedBy": "lambda.amazonaws.com"}, "lambda.amazonaws.com", "policy-guard", "policy-guard", example_key("guard", moment), "lambda.amazonaws.com")[0]

    guard = guard_run("2026-06-23 06:18:58")
    bucket("2026-06-23 06:19:29", "GetBucketTagging", guard, "203.0.113.70", TRIAL, FUNCTION, request={"tagging": ""})
    bucket("2026-06-23 06:19:30", "GetBucketPolicy", guard, "203.0.113.70", TRIAL, FUNCTION, request={"policy": ""})
    bucket("2026-06-23 06:19:31", "DeleteBucketPolicy", guard, "203.0.113.70", TRIAL, FUNCTION, request={"policy": ""})
    nightly_import("2026-06-23 08:47:40", 2292, "series-0414")
    yoga, _ = federated("2026-06-23 09:03:17", "yoga.saputra", "ResearchAnalyst", ip=CLINIC)
    data_event("2026-06-23 09:12:26", "GetObject", yoga, CLINIC, BROWSER, 47_118_336, "ct/series-0414/volume.nii.gz")

    # The evening: a session of maya.sutanto takes the role research-pipeline under another name.
    first, saml = federated("2026-06-23 12:49:36", "maya.sutanto", "ResearchAnalyst", key=SESSION_KEY, agent=SCRIPT)
    aws("2026-06-23 12:52:10", "iam", "ListRoles", first, CAMPUS, agent=SCRIPT)
    second, assumed = assume("2026-06-23 12:54:47", first, CAMPUS, "research-pipeline", "galih.pranoto", SECOND_KEY, SCRIPT)
    aws("2026-06-23 12:55:20", "s3", "ListBuckets", second, CAMPUS, agent=f"[{SCRIPT}]")
    look = bucket("2026-06-23 12:56:05", "GetBucketPolicy", second, CAMPUS, IMAGING, SCRIPT, request={"policy": ""}, error="NoSuchBucketPolicy", message="The bucket policy does not exist")
    opened = policy("2026-06-23 12:58:21", second, CAMPUS, IMAGING, FOREIGN, SCRIPT, late="2026-06-23 13:40:00")
    opened["addendum"] = {"reason": "DELIVERY_DELAY"}
    exposed = policy("2026-06-23 12:59:02", second, CAMPUS, GENOMICS, FOREIGN, SCRIPT)
    delivered.append((at("2026-06-23 13:10:00"), exposed))  # this record arrives twice
    visitor = data_event("2026-06-23 12:59:48", "ListObjects", {"type": "AWSAccount", "principalId": "AROA7Q2M4K9T1X5B3N6JD:sync", "accountId": FOREIGN}, ELSEWHERE, "aws-cli/2.27.31 md/awscrt#0.26.1 ua/2.1 os/linux md/arch#x86_64 lang/python#3.13.4", 21_508)
    visitor["sharedEventID"] = stable_id("shared", "visitor")
    guard = guard_run("2026-06-23 13:00:58")
    bucket("2026-06-23 13:01:05", "GetBucketTagging", guard, "203.0.113.70", IMAGING, FUNCTION, request={"tagging": ""})
    bucket("2026-06-23 13:01:06", "GetBucketPolicy", guard, "203.0.113.70", IMAGING, FUNCTION, request={"policy": ""})
    cleaned = bucket("2026-06-23 13:01:07", "DeleteBucketPolicy", guard, "203.0.113.70", IMAGING, FUNCTION, request={"policy": ""})
    skipped = bucket("2026-06-23 13:01:48", "GetBucketTagging", guard, "203.0.113.70", GENOMICS, FUNCTION, request={"tagging": ""}, error="NoSuchTagSet", message="The TagSet does not exist")
    final_use = bucket("2026-06-23 13:08:30", "GetBucketPolicy", second, CAMPUS, GENOMICS, SCRIPT, request={"policy": ""})

    dimas, _ = federated("2026-06-24 02:08:10", "dimas.arief", "PlatformAdmin")
    bucket("2026-06-24 02:11:20", "GetBucketPolicy", dimas, CAMPUS, GENOMICS, BROWSER, request={"policy": ""})
    closed = bucket("2026-06-24 02:14:36", "DeleteBucketPolicy", dimas, CAMPUS, GENOMICS, BROWSER, request={"policy": ""})
    for moment, role in (("2026-06-24 02:21:03", "research-pipeline"), ("2026-06-24 02:21:40", "ResearchAnalyst")):
        revoke = json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Deny", "Action": ["*"], "Resource": ["*"], "Condition": {"DateLessThan": {"aws:TokenIssueTime": f"{moment.replace(' ', 'T')}.000Z"}}}]}, separators=(",", ":"))
        aws(moment, "iam", "PutRolePolicy", dimas, CAMPUS, agent=BROWSER, request={"roleName": role, "policyName": "AWSRevokeOlderSessions", "policyDocument": revoke})

    # The export joins the delivered files in the order of their names and adds the file name to each record.
    delivered.sort(key=lambda item: (item[0], item[1]["awsRegion"], item[1]["eventID"]))
    name_of = lambda moment, region: f"{ACCOUNT}_CloudTrail_{region}_{moment:%Y%m%dT%H%MZ}_{pick('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 16, moment, region)}.json.gz"  # noqa: E731
    trail = [record | {"_file": name_of(moment, record["awsRegion"])} for moment, record in delivered]
    ids = [record["eventID"] for record in trail]
    assert len(set(ids)) == len(ids) - 1 and ids.count(exposed["eventID"]) == 2
    lines = lambda record: [f"L{n}" for n, item in enumerate(ids, 1) if item == record["eventID"]]  # noqa: E731

    # -- the directory ---------------------------------------------------------------------------------------------------
    people = {"maya.sutanto": "Maya Sutanto", "galih.pranoto": "Galih Pranoto", "yoga.saputra": "Yoga Saputra", "dimas.arief": "Dimas Arief"}
    laptops = {"maya.sutanto": "SBH-LT-0417", "galih.pranoto": "SBH-LT-0233", "yoga.saputra": "SBH-LT-0508", "dimas.arief": "SBH-LT-0102"}
    portal, mailbox = "AWS research account", "Office 365 Exchange Online"
    signins = []
    for when, user, app, ip in (
        ("22 01:28:52", "maya.sutanto", mailbox, CAMPUS), ("22 01:30:15", "maya.sutanto", portal, CAMPUS), ("22 01:47:03", "galih.pranoto", mailbox, CAMPUS), ("22 02:20:44", "yoga.saputra", portal, CLINIC), ("22 06:31:27", "galih.pranoto", portal, CAMPUS),
        ("23 01:29:40", "maya.sutanto", mailbox, CAMPUS), ("23 01:31:05", "maya.sutanto", portal, CAMPUS), ("23 01:50:12", "galih.pranoto", mailbox, CAMPUS), ("23 01:52:17", "galih.pranoto", portal, CAMPUS), ("23 02:58:30", "yoga.saputra", portal, CLINIC),
        ("23 05:57:59", "galih.pranoto", portal, CAMPUS), ("23 09:03:14", "yoga.saputra", portal, CLINIC), ("23 12:49:33", "maya.sutanto", portal, CAMPUS), ("24 01:33:21", "maya.sutanto", mailbox, CAMPUS), ("24 01:55:48", "dimas.arief", mailbox, CAMPUS), ("24 02:08:07", "dimas.arief", portal, CAMPUS),
    ):
        evening = when == "23 12:49:33"
        entry = entra_signin(at(f"2026-06-{when}"), f"{user}@selatbiru.example", people[user], ip, app, city="Semarang", country="ID", mfa="multiFactorAuthentication", os="Linux" if evening else "Windows 11", browser="Firefox 152.0" if evening else "Chrome 149.0.0", device="" if evening else laptops[user], conditional="success")
        entry["status"]["additionalDetails"] = "MFA requirement satisfied by claim in the token" if evening or app == portal else "MFA completed in Azure AD"
        signins.append(entry)
    signins.sort(key=lambda entry: entry["createdDateTime"], reverse=True)
    sign_line = f"L{next(n for n, entry in enumerate(signins, 1) if entry['createdDateTime'] == '2026-06-23T12:49:33Z')}"

    # -- settings, ticket, addresses and the log of the function --------------------------------------------------------------
    trust = lambda principal: {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": principal, "Action": "sts:AssumeRole"}]}  # noqa: E731
    settings = [
        {"kind": "trail", "name": "research-trail", "homeRegion": HOME, "isMultiRegionTrail": True, "logFileValidationEnabled": True, "eventSelectors": [{"ReadWriteType": "All", "IncludeManagementEvents": True, "DataResources": [{"Type": "AWS::S3::Object", "Values": [f"arn:aws:s3:::{IMAGING}/"]}]}]},
        {"kind": "bucket", "name": IMAGING, "tags": {"study": "ct-lung", "data-class": "clinical"}, "serverAccessLogging": "disabled", "versioning": "Enabled", "policy": None},
        {"kind": "bucket", "name": GENOMICS, "tags": {}, "serverAccessLogging": "disabled", "versioning": "Enabled", "policy": None},
        {"kind": "bucket", "name": TRIAL, "tags": {"data-class": "clinical"}, "serverAccessLogging": "disabled", "versioning": "Suspended", "policy": None},
        {"kind": "role", "name": "research-pipeline", "maxSessionDuration": 3600, "trustPolicy": trust({"AWS": f"arn:aws:iam::{ACCOUNT}:root"})},
        {"kind": "role", "name": "policy-guard", "maxSessionDuration": 3600, "trustPolicy": trust({"Service": "lambda.amazonaws.com"})},
        {"kind": "function", "name": "policy-guard", "runtime": "python3.13", "role": role_arn("policy-guard"), "trigger": "rule bucket-policy-changed (PutBucketPolicy)"},
    ]
    ticket = """Change CHG-5587: automatic check of bucket policies (policy-guard)
Requested by: data protection office
Carried out by: Galih Pranoto, build team
Planned: Tuesday 23 June 2026, 13:00 to 14:00 WIB (UTC+07:00)

What changes
The function policy-guard starts when somebody writes a bucket policy. It reads the policy. If the policy gives access to an account outside the hospital group, the function deletes the policy and writes a line to its log.

Scope
Only buckets with the tag data-class=clinical. The bucket sbh-imaging-share has this tag. The other research buckets get it with CHG-5601.

Comments
2026-06-23 13:07 WIB, galih.pranoto: Version 3 is live, the rule is switched on.
2026-06-23 13:21 WIB, galih.pranoto: Test on the empty bucket sbh-guard-test with a policy for our test account. The policy was gone after about two minutes. Works as planned.
2026-06-23 13:24 WIB, galih.pranoto: Closing this change.
""".encode()
    table = io.StringIO()
    csv.writer(table, lineterminator="\n").writerows([
        ["address", "site", "used_by", "devices_per_day"],
        [CAMPUS, "main campus", "staff Wi-Fi, guest Wi-Fi and library", "about 1900"],
        ["203.0.113.51", "main campus", "wards and clinical systems", "about 640"],
        [RUNNERS, "data centre", "build runners", "4"],
        [CLINIC, "north clinic", "staff network", "about 210"],
        ["203.0.113.70", "AWS research account", "NAT gateway for functions", "-"],
    ])
    guard_log = []
    for moment, level, message, more in (
        ("2026-06-23 06:19:29.204", "INFO", "policy written", {"bucket": TRIAL, "dataClass": "clinical", "triggerEventID": trial["eventID"]}),
        ("2026-06-23 06:19:31.377", "WARN", "policy deleted", {"bucket": TRIAL, "outsideAccount": TEST_ACCOUNT, "triggerEventID": trial["eventID"]}),
        ("2026-06-23 13:01:05.118", "INFO", "policy written", {"bucket": IMAGING, "dataClass": "clinical", "triggerEventID": opened["eventID"]}),
        ("2026-06-23 13:01:07.402", "WARN", "policy deleted", {"bucket": IMAGING, "outsideAccount": FOREIGN, "triggerEventID": opened["eventID"]}),
        ("2026-06-23 13:01:48.655", "INFO", "policy written, bucket not checked", {"bucket": GENOMICS, "reason": "tag data-class not set", "triggerEventID": exposed["eventID"]}),
    ):
        guard_log.append({"timestamp": iso(at(moment), ms=True), "level": level, "message": message, "function": "policy-guard", "version": "3", **more})
    guard_line = lambda name, message: f"L{next(n for n, entry in enumerate(guard_log, 1) if entry['bucket'] == name and entry['message'] == message)}"  # noqa: E731

    # -- evidence --------------------------------------------------------------------------------------------------------
    collected = lambda time: at(f"2026-06-24 {time}", WIB)  # noqa: E731
    common = dict(by="Dimas Arief, cloud team")
    log = case.evidence("research-cloudtrail.jsonl", json_lines(trail), type="cloud-audit-log", description="CloudTrail records of the research account 123456789012 for 23 June 2026 and the morning of 24 June, one JSON object per line.", source="Bucket sbh-audit-logs, log files of research-trail", device="AWS account 123456789012", method="All log files of the period downloaded and joined with a script", tool="aws-cli 2.27.31 and jq 1.7.1", acquired=collected("09:36:00"), notes="The records stand in the order of the log files. The script added the field _file with the name of the log file that contained the record. It changed nothing else.", **common)
    directory = case.evidence("entra-signins.json", (json.dumps({"value": signins}, indent=1) + "\n").encode(), type="sign-in-log", description="Interactive user sign-ins to the mailbox and to the AWS research account, 22 to 24 June 2026, for the four users who worked with the account.", source="Microsoft Entra ID, sign-in logs", device="Tenant selatbiru.example", method="Export through Microsoft Graph", tool="Microsoft Graph PowerShell 2.29", acquired=collected("09:44:00"), notes="The newest entry is first. An empty displayName under deviceDetail means that the device is not registered in the directory.", **common)
    config = case.evidence("account-settings.json", (json.dumps(settings, indent=1) + "\n").encode(), type="configuration", description="Settings of the trail, the three buckets, two roles and one function, read on the morning of 24 June 2026.", source="AWS APIs of the research account", device="AWS account 123456789012", method="Script with a read-only role", tool="aws-cli 2.27.31", acquired=collected("09:52:00"), notes="Read after the access to sbh-genomics-raw had been removed. The newest PutEventSelectors call in the event history is from 14 April 2026.", **common)
    change = case.evidence("change-CHG-5587.txt", ticket, type="change-ticket", description="Text export of the change ticket CHG-5587.", source="Ticket system", device="-", method="Export as text", tool="Ticket system", acquired=collected("09:55:00"), notes="People write the comments by hand. The times are local time (WIB).", **common)
    addresses = case.evidence("egress-addresses.csv", table.getvalue().encode(), type="register", description="Public addresses of the hospital group with the networks behind them.", source="Network team", device="-", method="File copy", tool="-", acquired=collected("10:01:00"), notes="The network team keeps no record of single connections behind these addresses.", **common)
    function = case.evidence("policy-guard.jsonl", json_lines(guard_log), type="application-log", description="Log of the function policy-guard for 23 June 2026.", source="CloudWatch Logs, log group /aws/lambda/policy-guard", device="AWS account 123456789012", method="Export of the log group", tool="aws-cli 2.27.31", acquired=collected("10:06:00"), notes="Times are UTC. triggerEventID is the eventID of the CloudTrail event that started the function.", **common)
    case.handover(collected("10:15:00"), "transferred", ", ".join([log, directory, config, change, addresses, function]), "Dimas Arief", to="Independent examiner", purpose="Examination for the data protection officer")

    ref = lambda record: f"{log}#{lines(record)[0]}"  # noqa: E731
    both = [f"{log}#{line}" for line in lines(exposed)]
    sign_in, guard_delete, guard_skip = f"{directory}#{sign_line}", f"{function}#{guard_line(IMAGING, 'policy deleted')}", f"{function}#{guard_line(GENOMICS, 'policy written, bucket not checked')}"
    settings_line = lambda kind, name: f"{config}#L{next(n for n, item in enumerate(settings, 1) if (item['kind'], item['name']) == (kind, name))}"  # noqa: E731
    selectors = settings_line("trail", "research-trail")

    # -- questions ---------------------------------------------------------------------------------------------------------
    case.question("Which credentials changed the two bucket policies, and where did these credentials come from?", "From when to when was each bucket open to the foreign account, and what closed it?", "Were research data read?", "What does the evidence say about the accusation against Galih Pranoto?")
    case.task("t-coverage", "For which of the hospital's buckets does the trail record access to single objects? Give the bucket name.", panel="records", kind="text", accept=[IMAGING, f"arn:aws:s3:::{IMAGING}/", f"arn:aws:s3:::{IMAGING}"], hint="Read the event selectors of the trail in EV-003.", proof=("records.open", {"ref": config, "query": "kind=trail"}, ["rows", 0, "cells", "eventSelectors.0.DataResources.0.Values"]), equals=f"arn:aws:s3:::{IMAGING}/", why="Reading or listing objects is a data event. The trail selects them for one bucket only, and server access logging is off everywhere. For sbh-genomics-raw no source could record a read.")
    case.task("t-foreign", "Which AWS account number did the two policies let in?", panel="records", kind="text", accept=[FOREIGN, f"arn:aws:iam::{FOREIGN}:root"], hint="Read the Principal in requestParameters.bucketPolicy of the requests for sbh-imaging-share and sbh-genomics-raw.", proof=("records.open", {"ref": log, "query": f"eventName=PutBucketPolicy bucketName={IMAGING}"}, ["rows", 0, "cells", "requestParameters.bucketPolicy.Statement.0.Principal.AWS"]), equals=f"arn:aws:iam::{FOREIGN}:root", why="The number names an account. Who owns it is a question for AWS or for the partners of the group. The third policy of the day names the test account 999988887777 and belongs to the change ticket.")
    case.task("t-count", "How many different requests with the event name PutBucketPolicy does EV-001 contain? Count a record that was delivered twice only once.", panel="records", kind="number", accept=3, hint="Filter for the event name and count by eventID.", proof=("records.count", {"ref": log, "field": "eventID", "query": "eventName=PutBucketPolicy"}, ["length"]), equals=3, why="Four rows are three requests: the test on sbh-guard-test, the change of sbh-imaging-share, and the change of sbh-genomics-raw, which was delivered twice.")
    case.task("t-key", "Which temporary key ID signed the requests that opened sbh-imaging-share and sbh-genomics-raw?", panel="records", kind="text", accept=SECOND_KEY, hint="Look at userIdentity.accessKeyId.", proof=("records.open", {"ref": log, "query": f"eventName=PutBucketPolicy bucketName={GENOMICS}"}, ["rows", 0, "cells", "userIdentity.accessKeyId"]), why="Both requests carry the same key ID, so one session made them. This value leads back to the request that created the session.")
    case.task("t-role", "Which role did this session use?", panel="records", kind="text", accept=["research-pipeline", role_arn("research-pipeline")], hint="In the identity of an assumed role, sessionIssuer names the role. The text behind it is the session name.", proof=("records.open", {"ref": log, "query": f"eventName=PutBucketPolicy bucketName={GENOMICS}"}, ["rows", 0, "cells", "userIdentity.sessionContext.sessionIssuer.userName"]), why="The build runs use the same role with session names such as run-2291. The caller of AssumeRole types the session name, and AWS does not compare it with any user.")
    case.task("t-origin", "Follow the key back to its origin. Which directory account received the first session of this chain?", panel="records", kind="text", accept=["maya.sutanto@selatbiru.example", "maya.sutanto", "Maya Sutanto"], hint="Search for the key ID in the responses. The caller of that request used a key as well: search again.", proof=("records.open", {"ref": log, "query": f"eventName=AssumeRoleWithSAML accessKeyId={SESSION_KEY}"}, ["rows", 0, "cells", "userIdentity.userName"]), why="AssumeRole at 12:54:47 returned the second key and was signed with the first one. AssumeRoleWithSAML at 12:49:36 returned the first key to maya.sutanto. The directory shows a sign-in of this account three seconds earlier.")
    case.task("t-open", "At what UTC time was sbh-imaging-share opened to the foreign account?", panel="timeline", kind="time", accept=opened["eventTime"], tolerance=1, hint="The time in the name of a log file is the time of delivery.", proof=("records.open", {"ref": log, "query": f"eventName=PutBucketPolicy bucketName={IMAGING}"}, ["rows", 0, "utc"]), why="The record was delivered about 42 minutes after the request, in the file from 13:40 UTC, and carries the addendum DELIVERY_DELAY. eventTime says when the request was completed.")
    case.task("t-closer", "Which role deleted the policy of sbh-imaging-share at 13:01:07 UTC?", panel="records", kind="text", accept=["policy-guard", role_arn("policy-guard")], hint="Read the identity of DeleteBucketPolicy, and compare it with EV-004 and EV-006.", proof=("records.open", {"ref": log, "query": f"eventName=DeleteBucketPolicy bucketName={IMAGING}"}, ["rows", 0, "cells", "userIdentity.sessionContext.sessionIssuer.userName"]), why="The function from CHG-5587 did what it was built for. Its log names the eventID of the request that started it, so the order of the two events does not depend on any clock.")
    case.task("t-skip", "Why did the function leave the policy of sbh-genomics-raw in place?", panel="records", kind="choice", accept="tag", options=[("tag", "The bucket has no tag data-class, and the function checks only buckets with data-class=clinical."), ("late", "The record of the request arrived too late to start the function."), ("off", "The function had been switched off by then."), ("known", "The foreign account is on the list of accounts of the group.")], hint="Read the last line of EV-006.", proof=("records.open", {"ref": function, "query": f"bucket={GENOMICS}"}, ["rows", 0, "cells", "reason"]), equals="tag data-class not set", why="The function was started and decided not to act. The ticket names this limit under Scope. It explains why one bucket was open for three minutes and the other one for a night.")
    case.task("t-closed", "At what UTC time was the policy of sbh-genomics-raw removed?", panel="timeline", kind="time", accept=closed["eventTime"], tolerance=1, hint="The cloud team did this on the morning of 24 June. Filter for DeleteBucketPolicy and read eventTime.", proof=("records.open", {"ref": log, "query": f"eventName=DeleteBucketPolicy bucketName={GENOMICS}"}, ["rows", 0, "utc"]), why="From 12:59:02 UTC on 23 June to 02:14:36 UTC on 24 June are 13 hours, 15 minutes and 34 seconds.")
    case.task("t-address", "Galih's requests and the requests of the evening come from 203.0.113.50. What does this tell you?", panel="records", kind="choice", accept="shared", options=[("laptop", "Both came from the same laptop."), ("shared", "Both came from one of the networks on the main campus that share this address."), ("person", "Both were sent by the same person."), ("outside", "Both came from outside the hospital group.")], hint="EV-005 says who uses this address.", proof=("records.open", {"ref": addresses, "query": f"address={CAMPUS}"}, ["rows", 0, "cells", "used_by"]), equals="staff Wi-Fi, guest Wi-Fi and library", why="About 1,900 devices a day share the address, guests included. Maya's normal work comes from it as well. An address like this can support a link, but it cannot create one.")
    for name, count in ((IMAGING, 1), (GENOMICS, 2), (TRIAL, 1)):
        case.prove(f"rows of PutBucketPolicy for {name}", ("records.open", {"ref": log, "query": f"eventName=PutBucketPolicy bucketName={name}"}, ["matched"]), count)
    case.prove("one session was created with the second key", ("records.open", {"ref": log, "query": f"eventName=AssumeRole accessKeyId={SECOND_KEY}"}, ["matched"]), 1)
    case.prove("the caller of AssumeRole used the first key", ("records.open", {"ref": log, "query": f"eventName=AssumeRole accessKeyId={SECOND_KEY}"}, ["rows", 0, "cells", "userIdentity.accessKeyId"]), SESSION_KEY)
    case.prove("no download by the foreign account", ("records.open", {"ref": log, "query": f"eventName=GetObject accountId={FOREIGN}"}, ["matched"]), 0)
    case.prove("one listing by the foreign account", ("records.open", {"ref": log, "query": f"eventName=ListObjects accountId={FOREIGN}"}, ["matched"]), 1)
    case.prove("downloads by staff are recorded", ("records.open", {"ref": log, "query": "eventName=GetObject"}, ["matched"]), 4)
    case.prove("the function names the request that started it", ("records.open", {"ref": function, "query": f"bucket={IMAGING} level=WARN"}, ["rows", 0, "cells", "triggerEventID"]), opened["eventID"])
    case.prove("the evening sign-in has no registered device", ("records.open", {"ref": directory}, ["rows", f"id={sign_line}", "cells", "deviceDetail.displayName"]), "")

    # -- statements ----------------------------------------------------------------------------------------------------------
    case.claim("c-galih", "The two bucket policies were changed with credentials that had been issued to Galih Pranoto.", "contradicted", [ref(assumed), ref(saml), ref(opened), both[0]], why="The requests were signed with a key that AWS issued to a session of maya.sutanto. The name galih.pranoto is only the session name, a text that the caller typed. Galih's own sessions use the role BuildEngineer, the full address as session name and other keys.")
    case.claim("c-chain", "The session that changed both policies goes back to a sign-in with the directory account maya.sutanto.", "confirmed", [sign_in, ref(saml), ref(assumed)], why="Two issued key IDs connect the change with AssumeRole and with AssumeRoleWithSAML. The SAML record names the account, and the directory log shows its sign-in three seconds earlier.")
    case.claim("c-person", "Maya Sutanto opened the two buckets.", "inconclusive", [sign_in, ref(saml)], why="The records show an account and not a person. The sign-in came from an unregistered Linux device, while Maya's usual device is a registered Windows laptop, and the second factor was not asked for again. A stolen browser session fits, and so does a second computer of Maya's.")
    case.claim("c-cover", "Whoever opened sbh-imaging-share deleted the policy a few minutes later to hide the change.", "contradicted", [ref(cleaned), guard_delete, change], why="The function policy-guard deleted the policy automatically. Its log names the outside account and the eventID that started it. The ticket describes exactly this behaviour.")
    case.claim("c-late", "sbh-imaging-share was opened again at 13:40 UTC, after the automatic check, and stayed open.", "contradicted", [ref(opened), ref(cleaned), guard_delete], why="13:40 is the delivery time in the name of the log file. The request was completed at 12:58:21, before the deletion at 13:01:07. No other request opened this bucket.")
    case.claim("c-imaging", "The foreign account downloaded no object from sbh-imaging-share.", "supported", [selectors, ref(visitor), ref(cleaned)], why="The trail records object access for this bucket, and downloads by staff on the same day are in it. The foreign account has one listing of object names and no GetObject. A missing record supports this statement. It does not prove it, because CloudTrail does not guarantee delivery.")
    case.claim("c-genomics", "Nobody outside the hospital group read data from sbh-genomics-raw.", "inconclusive", [selectors, both[0], ref(closed), settings_line("bucket", GENOMICS)], why="The bucket was open for more than thirteen hours. The trail selects no data events for it, and server access logging is off. The logs would look the same with and without a download.")
    case.claim("c-length", "sbh-genomics-raw was open to the foreign account for more than thirteen hours.", "confirmed", [both[0], ref(closed)], why="The policy was written at 12:59:02 UTC on 23 June and deleted at 02:14:36 UTC on 24 June. Between the two no other request changed it.")

    # -- key evidence, timeline, procedures ------------------------------------------------------------------------------------
    case.key(ref(assumed), "AssumeRole with the session name galih.pranoto", "Shows who really asked for the role, and which key was issued for it.")
    case.key(ref(saml), "AssumeRoleWithSAML for maya.sutanto", "Origin of the first key of the chain.")
    case.key(sign_in, "Directory sign-in from an unregistered device", "The only record of how the session began, and of what differs from the usual sign-ins of this account.")
    case.key(ref(opened), "Late record: policy written on sbh-imaging-share", "The change itself, with the foreign account and the real time of the request.")
    case.key(both[0], "Policy written on sbh-genomics-raw", "The change that stayed for a night.", also=both[1:])
    case.key(ref(cleaned), "Policy deleted by policy-guard", "The event that looks like covering tracks and is the automatic correction.", also=[guard_delete])
    case.key(selectors, "Event selectors of the trail", "Decides for which bucket silence in the log has a meaning.")
    case.key(guard_skip, "policy-guard did not check sbh-genomics-raw", "Explains why one bucket was closed and the other one stayed open.")
    # The other records of the two sessions and of the function, the ticket and the table of addresses are sensible bookmarks too.
    sessions = [record for record in trail if record["userIdentity"].get("accessKeyId") in {SESSION_KEY, SECOND_KEY} or record["userIdentity"].get("accessKeyId") == guard["accessKeyId"]]
    case.acceptable(*dict.fromkeys(f"{log}#{line}" for record in [*sessions, visitor, trial, look, skipped, final_use, closed] for line in lines(record)))
    case.acceptable(*[f"{log}#L{n}" for n, record in enumerate(trail, 1) if record["eventTime"].startswith("2026-06-24") or record["userIdentity"].get("sessionContext", {}).get("sessionIssuer", {}).get("userName") in {"BuildEngineer", "policy-guard"} or record["userIdentity"].get("invokedBy") == "lambda.amazonaws.com" or record["eventName"] == "AssumeRoleWithSAML"])
    case.acceptable(change, addresses, function, config, directory)
    for record, label, also in (
        (saml, "First temporary key issued to maya.sutanto", None), (assumed, "Role research-pipeline assumed with the session name galih.pranoto", None), (opened, "sbh-imaging-share opened to the foreign account", None),
        (exposed, "sbh-genomics-raw opened to the foreign account", both[1:]), (visitor, "Foreign account lists the objects of sbh-imaging-share", None), (cleaned, "policy-guard deletes the policy of sbh-imaging-share", [guard_delete]), (closed, "Cloud team deletes the policy of sbh-genomics-raw", None),
    ):
        case.event(ref(record), at(record["eventTime"].replace("T", " ").rstrip("Z")), label, also=also)
    case.event(sign_in, at("2026-06-23 12:49:33"), "Sign-in of maya.sutanto from an unregistered device")
    case.truth["timeline"].sort(key=lambda event: event["utc"])
    case.procedure("Audit trail examined", ["records.open"], log)
    case.procedure("Records counted by a field, so that duplicates show", ["records.count"], log)
    case.procedure("Directory sign-ins compared", ["records.open"], directory)
    case.procedure("Logging settings checked", ["records.open"], config)
    case.procedure("Log of the function used as a second source", ["records.open"], function)
    case.procedure("Sources merged on one timeline", ["timeline.collect"])

    # -- guidance ------------------------------------------------------------------------------------------------------------
    case.objective("Say which log could have seen what", ["t-coverage", "c-imaging", "c-genomics"])
    case.objective("Follow the credentials from the change back to their origin", ["t-key", "t-role", "t-origin", "c-chain"])
    case.objective("Reconstruct when each bucket was open and what closed it", ["t-open", "t-closer", "t-skip", "t-closed", "c-late", "c-length"])
    case.objective("Test each reason that was given for the accusation", ["t-address", "c-galih", "c-person", "c-cover"])
    case.guide("Preserve first", "Verify the SHA-256 of all six items against the acquisition record, then make working copies. Everything after this uses the copies.", "register")
    case.guide("Make a coverage table", "List each source, what it records and for which period. EV-003 shows what the trail selects. Mark the events that no source could record.", "records", config)
    case.guide("Find the permission changes", "Filter EV-001 for PutBucketPolicy and DeleteBucketPolicy. Count by eventID, because one record was delivered twice.", "records", log)
    case.guide("Build the chain of keys", "Take the key ID that signed a change and search for the response that issued it. Repeat this with the caller of that request until you reach a sign-in.", "records", log)
    case.guide("Sort by the time of the event", "The field _file shows when a record was delivered. Put the events on the timeline and compare both orders.", "timeline")
    case.guide("Ask what is normal", "Compare the evening with the usual sign-ins, session names and addresses of the same accounts. Read the ticket for the function that acts by itself.", "records", directory)
    case.guide("Word your conclusions", "For each statement decide whether it is about a name, a credential or a person, and whether a log could have recorded the opposite.", "notes")
    case.hint("An identity in CloudTrail describes the credential that signed the request.", "Temporary key IDs are issued by AWS. Session names are chosen by the caller.", "A file name tells you when a record was delivered.", "No GetObject record means something only where data events were selected.")
    case.reflect(
        limitations=["No source recorded access to the objects in sbh-genomics-raw.", "The logs name accounts, devices and shared addresses. They do not show who sat at the keyboard.", "The sign-in log contains interactive sign-ins only, so the use of an existing token would not appear.", "The signatures of the log files were not part of the export."],
        alternatives=["The browser session of maya.sutanto may have been copied to another computer.", "Maya may have used a second computer, for example a shared one in the laboratory.", "Somebody who knows the build team may have chosen the session name on purpose, or a script may contain it."],
        lesson="The name in the record was free text, the deletion was a safety function, and the time in the file name was a delivery time. The issued key IDs led to another account, and even there the evidence stops before the person.",
        explanation="At 12:49:33 UTC on 23 June the directory account maya.sutanto signed in from an unregistered Linux device. The session received a temporary key and assumed the role research-pipeline at 12:54:47 with the session name galih.pranoto. The second key opened sbh-imaging-share at 12:58:21 and sbh-genomics-raw at 12:59:02 to the account 210987654321. The function policy-guard, deployed by Galih the same day, deleted the first policy at 13:01:07. It skipped the second bucket because its tag was missing, so this bucket stayed open until 02:14:36 UTC on 24 June. The trail records object access for sbh-imaging-share only: one listing and no download. Whether data left sbh-genomics-raw cannot be answered.")
    return case
