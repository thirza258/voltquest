"""Academy-wide data: levels, specialist domains, tiers, competencies, correctness rules, PRD laboratory coverage, library."""

TITLE = "Digital Forensics & Cyber Investigation Academy"
REVIEWED_AT = "2026-12-25"
DISCLAIMER = "VoltQuest tiers and certificates are self-study achievements. They are not accredited qualifications and not a legally recognised forensic examiner certification."

LEVELS = [
    {"id": "beginner", "title": "Digital Evidence Foundations", "label": "Foundation", "capstone": "missing-document",
     "summary": "Evidence, storage, filesystems, metadata, hashing, basic network traffic and the procedure of an investigation, from first principles.",
     "outcome": "Preserve an item, prove that a copy is unchanged, read its basic artifacts and write a short report that separates facts from assumptions.",
     "completion": ["Pass the exams of the ten beginner courses.", "Pass one beginner investigation with at least 80 of 100 points.", "Finish the capstone investigation The Missing Document."]},
    {"id": "intermediate", "title": "Practical Forensic Investigation", "label": "Practitioner", "capstone": "unauthorized-account",
     "summary": "Windows, Linux and macOS systems, disk images, deleted files, browsers, email, packet captures, logs, databases and timelines.",
     "outcome": "Examine one system end to end, recover what can be recovered, and merge several sources into one timeline in UTC.",
     "completion": ["Pass the exams of the fourteen intermediate courses.", "Pass three intermediate investigations.", "Finish the capstone investigation The Unauthorized Account."]},
    {"id": "advanced", "title": "Specialized Forensic Analysis", "label": "Specialist", "capstone": "compromised-infrastructure",
     "summary": "Memory, malware, reverse engineering, mobile devices, cloud, containers, virtual machines, firmware, filesystem internals and anti-forensics.",
     "outcome": "Specialise in a domain, test competing explanations and reconstruct an incident that crosses several systems.",
     "completion": ["Pass the exams of at least one specialist domain at this level.", "Pass two advanced investigations.", "Finish the capstone investigation Compromised Infrastructure."]},
    {"id": "expert", "title": "Forensic Research & Complex Investigations", "label": "Expert", "capstone": "multi-environment",
     "summary": "Acquisition engineering, artifact research, parser development and validation, evidence reliability, expert testimony and a research capstone.",
     "outcome": "Build and validate your own tools, measure how reliable a method is and defend a conclusion under peer review.",
     "completion": ["Pass the exams of the twelve expert courses.", "Pass one Python lab exercise including its hidden checks.", "Finish the capstone investigation Multi-Environment Digital Investigation and its peer review session."]},
]

DOMAINS = [
    {"id": "foundations", "title": "Foundations & Method", "summary": "Evidence handling, investigation method, timelines, reporting and expert testimony."},
    {"id": "disk", "title": "Computer & Disk Forensics", "summary": "Storage devices, partitions, filesystems, deleted files, operating system artifacts, acquisition and recovery."},
    {"id": "network", "title": "Network Forensics", "summary": "Packet captures, protocol reconstruction, DNS, HTTP, TLS metadata, email routing and traffic correlation."},
    {"id": "memory-malware", "title": "Memory & Malware Forensics", "summary": "Volatile evidence, process analysis, static inspection of executables and recorded behaviour."},
    {"id": "mobile", "title": "Mobile Device Forensics", "summary": "Application databases, messaging, Android and iOS backups and mobile artifacts."},
    {"id": "cloud", "title": "Cloud & Enterprise Forensics", "summary": "Audit logs of cloud providers, identity events, containers, Kubernetes, SIEM and distributed systems."},
    {"id": "embedded", "title": "IoT & Embedded Forensics", "summary": "Firmware, flash memory, partition tables, serial logs, configuration storage and device telemetry."},
    {"id": "engineering", "title": "Reverse Engineering & Tool Development", "summary": "Command line work, executable formats, disassembly, parser development and automated validation."},
]

TIERS = [
    {"id": "foundation", "title": "Digital Forensics Foundation", "level": "beginner", "requires": ["All ten beginner exams passed", "One beginner investigation passed"]},
    {"id": "practitioner", "title": "Digital Forensics Practitioner", "level": "intermediate", "requires": ["Digital Forensics Foundation", "All fourteen intermediate exams passed", "Three intermediate investigations passed"]},
    {"id": "specialist", "title": "Digital Forensics Specialist", "level": "advanced", "requires": ["Digital Forensics Practitioner", "All advanced exams of one specialist domain passed", "The advanced capstone Compromised Infrastructure passed"]},
    {"id": "research-expert", "title": "Digital Forensics Research Expert", "level": "expert", "requires": ["Digital Forensics Specialist", "All twelve expert exams passed", "The expert capstone passed, including its peer review session", "One expert Python lab exercise passed with its hidden checks"]},
]

# PRD §11 "Forensic correctness". Every rule is tested by at least one exam question; the generator enforces it.
CORRECTNESS = {
    "mtime-not-activity": "File modification timestamps are not automatically proof of user activity.",
    "extension-not-format": "A file's extension does not establish its actual format.",
    "hash-not-authorship": "A matching hash establishes content identity, not authorship or authenticity.",
    "history-not-reading": "Browser history does not establish that a person actually read a page.",
    "name-not-malware": "A suspicious process name alone does not prove malware.",
    "recovery-not-guaranteed": "Deleted data recovery is not guaranteed, particularly on SSDs with TRIM.",
    "clocks-matter": "Clock drift and timezone conversion can materially affect timelines.",
    "absence-not-proof": "Absence of an artifact does not necessarily prove an event never occurred.",
}


def competency(id, title, difficulty, courses, practicals, description, criteria, needs=()):
    return {"id": id, "title": title, "difficulty": difficulty, "description": description, "criteria": criteria, "courses": courses, "practicals": practicals, "needs": list(needs), "examThreshold": 80, "practicalThreshold": 80}


COMPETENCIES = [
    competency("evidence-preservation", "Evidence preservation", "Intermediate", ["DF-101", "DF-102", "DF-205"], ["lab-usb-custody/evidence-and-chain-of-custody", "lab-acquisition/disk-imaging-and-acquisition"],
               "Acquire and protect digital evidence so that later analysis works on verified copies.",
               ["Chooses an acquisition method that fits the device and says what it cannot capture.", "Verifies hashes before and after analysis and documents every mismatch.", "Keeps originals, working copies and derived files apart."]),
    competency("chain-of-custody", "Chain of custody", "Fundamental", ["DF-102", "DF-110"], ["lab-usb-custody/evidence-and-chain-of-custody", "altered-invoice"],
               "Record who held which item, when and why, without gaps.",
               ["Records every transfer with time, people, item and purpose.", "Finds and explains a gap or a conflict in a custody record.", "Exports a manifest that another examiner can check."]),
    competency("forensic-hashing", "Cryptographic hashing for evidence", "Fundamental", ["DF-105", "DF-102"], ["lab-file-room/file-metadata-and-hashing", "altered-invoice"],
               "Use hash values to establish content identity, and know what they do not establish.",
               ["Calculates and compares SHA-256 values of files and images.", "Explains why MD5 is still seen and when it is not enough.", "Does not present a matching hash as proof of authorship or authenticity."], ["evidence-preservation"]),
    competency("filesystem-interpretation", "Filesystem interpretation", "Advanced", ["DF-104", "DF-206", "DF-314"], ["lab-filesystems/filesystem-fundamentals", "lab-carving/deleted-file-and-data-recovery", "deleted-evidence"],
               "Read FAT, NTFS and ext4 structures and explain what a deletion leaves behind.",
               ["Relates directory entries, metadata records and data clusters.", "Recovers deleted content and states whether it is complete.", "Explains filesystem timestamps with their resolution and time zone."]),
    competency("metadata-analysis", "Metadata analysis", "Intermediate", ["DF-105", "DF-207", "DF-208"], ["lab-file-room/file-metadata-and-hashing", "suspicious-email"],
               "Extract embedded and filesystem metadata and judge how far it can be trusted.",
               ["Identifies a format from content and not from its extension.", "Separates embedded times from filesystem times.", "States which metadata fields an author can edit."]),
    competency("windows-artifact-analysis", "Windows artifact analysis", "Intermediate", ["DF-201", "DF-202"], ["lab-windows/windows-forensics-1", "lab-windows/windows-forensics-2"],
               "Interpret event logs, registry hives, Prefetch, shortcuts, jump lists and the Recycle Bin.",
               ["Links an account, a session and a program execution.", "Uses at least two artifacts before calling an execution confirmed.", "Knows the retention and overwrite behaviour of each artifact."]),
    competency("linux-artifact-analysis", "Linux artifact analysis", "Intermediate", ["DF-203", "DF-211"], ["lab-linux/linux-forensics", "midnight-job"],
               "Reconstruct activity on Linux systems from logs, sessions and scheduled work.",
               ["Reads authentication logs, sudo records and the journal with the right clock.", "Finds persistence in cron and systemd units.", "Explains why shell history is weak evidence of time and order."]),
    competency("network-packet-analysis", "Network packet analysis", "Advanced", ["DF-109", "DF-209", "DF-311"], ["lab-packets/network-packet-forensics", "dns-mystery"],
               "Reconstruct communication from packet captures and flow records.",
               ["Follows a TCP stream and extracts a transferred file with its hash.", "Interprets DNS and TLS metadata without claiming to know encrypted content.", "Separates an address from a device and from a person."]),
    competency("memory-forensics", "Memory analysis", "Advanced", ["DF-301", "DF-302"], ["lab-memory/memory-forensics-1", "lab-memory/memory-forensics-2"],
               "Examine processes, modules and memory regions in a memory image.",
               ["Compares linked and scanned process lists and explains differences.", "Finds unusual parent processes and executable private memory, with innocent explanations.", "Reproduces a finding with Volatility 3."]),
    competency("malware-forensics", "Malware analysis", "Advanced", ["DF-303", "DF-304", "DF-305"], ["lab-malware/malware-forensics-1", "lab-malware/malware-forensics-2", "compromised-workstation"],
               "Assess suspicious programs by static analysis and recorded behaviour, without running them.",
               ["Describes headers, sections, imports and strings of an executable.", "Writes a YARA rule and measures its false positives.", "Separates observed behaviour from capability and from intent."]),
    competency("mobile-artifact-analysis", "Mobile artifact analysis", "Advanced", ["DF-306", "DF-307"], ["lab-mobile/android-forensics", "lab-mobile/ios-forensics"],
               "Interpret Android and iOS backups and application data.",
               ["States what a backup contains and what needs another acquisition method.", "Decodes application databases and property lists.", "Merges artifacts of several apps into one timeline."], ["sqlite-forensics"]),
    competency("cloud-audit-investigation", "Cloud audit investigation", "Advanced", ["DF-308", "DF-309"], ["lab-cloud/cloud-forensics", "cloud-identity"],
               "Investigate identity, API and container activity from audit records.",
               ["Follows a credential from its creation to its use.", "Identifies permission changes and their effect.", "Names the logs that were not enabled and what that hides."]),
    competency("forensic-timelines", "Timeline reconstruction", "Advanced", ["DF-210", "DF-316"], ["lab-timeline/timeline-reconstruction", "unauthorized-account"],
               "Normalise times from several sources and reconstruct a sequence of events.",
               ["Converts every source to UTC with a documented offset and skew.", "Marks which events are recorded and which are inferred.", "Tests the sequence against at least one competing explanation."]),
    competency("sqlite-forensics", "SQLite analysis", "Intermediate", ["DF-212", "DF-213"], ["lab-sqlite/database-forensics", "lab-sqlite/application-and-messaging-forensics"],
               "Examine application databases including write-ahead logs and deleted rows.",
               ["Reads schema, rows and time columns in their stored units.", "Explains how a write-ahead log changes what a database shows.", "Reports recovered rows with their uncertainty."]),
    competency("firmware-analysis", "Firmware analysis", "Expert", ["DF-312", "DF-408"], ["lab-firmware/iot-and-embedded-forensics", "firmware-anomaly"],
               "Examine flash images, firmware versions, stored settings and serial logs of embedded devices.",
               ["Maps a flash dump from its partition table.", "Compares firmware versions and stored settings.", "Anchors device uptime to real time before building a timeline."]),
    competency("forensic-scripting", "Forensic scripting", "Expert", ["DF-107", "DF-410"], ["lab-file-room/command-line-investigation", "python/artifact-parser"],
               "Write scripts and parsers that are bounded, tested and reproducible.",
               ["Processes evidence read-only and records tool versions and hashes.", "Handles damaged input without inventing data.", "Tests a parser against ground truth."]),
    competency("evidence-validation", "Evidence validation", "Expert", ["DF-315", "DF-401", "DF-409"], ["lab-timestamps/anti-forensics-detection", "tool-validation", "conflicting-evidence"],
               "Judge how reliable an artifact, a tool or a method is, and detect manipulation.",
               ["Finds inconsistent timestamps and lists innocent and deliberate causes.", "Measures the errors of a tool against known data.", "Reports a conflict in the evidence instead of hiding it."], ["filesystem-interpretation"]),
    competency("forensic-reporting", "Technical reporting", "Expert", ["DF-110", "DF-411"], ["lab-file-room/forensic-documentation-and-reporting", "second-opinion"],
               "Write reports that another examiner can reproduce and that hold up under questions.",
               ["Ties every conclusion to evidence references.", "States limitations, alternatives and confidence.", "Reviews another examiner's report fairly and precisely."], ["chain-of-custody"]),
]

# PRD §4 laboratories and expert assignments -> the exercise that implements each of them.
PRD_LABS = [
    ("beginner", "Calculate SHA-256 fingerprints of files and verify integrity", "lab-file-room/file-metadata-and-hashing"),
    ("beginner", "Identify suspicious files from a fictional evidence directory", "lab-file-room/introduction-to-digital-forensics"),
    ("beginner", "Inspect file metadata and compare timestamps", "lab-file-room/file-metadata-and-hashing"),
    ("beginner", "Reconstruct a basic timeline from synthetic system logs", "lab-file-room/digital-investigation-methodology"),
    ("beginner", "Build a chain-of-custody record for an acquired USB image", "lab-usb-custody/evidence-and-chain-of-custody"),
    ("beginner", "Identify protocols from a small packet capture", "lab-first-capture/introduction-to-network-forensics"),
    ("beginner", "Compare two file copies and determine whether their contents changed", "altered-invoice"),
    ("beginner", "Write an initial forensic investigation report", "lab-file-room/forensic-documentation-and-reporting"),
    ("intermediate", "Parse Windows EVTX-style event datasets", "lab-windows/windows-forensics-1"),
    ("intermediate", "Inspect synthetic Windows Registry hives", "lab-windows/windows-forensics-1"),
    ("intermediate", "Investigate Linux authentication events", "lab-linux/linux-forensics"),
    ("intermediate", "Analyze browser history databases using SQLite", "confidential-downloads"),
    ("intermediate", "Recover deleted files from a teaching disk-image model", "lab-carving/deleted-file-and-data-recovery"),
    ("intermediate", "Reconstruct HTTP requests from PCAP files", "lab-packets/network-packet-forensics"),
    ("intermediate", "Investigate suspicious DNS resolutions", "dns-mystery"),
    ("intermediate", "Extract email headers and analyze message routing", "lab-mail/email-forensics"),
    ("intermediate", "Recover and interpret SQLite transaction artifacts", "lab-sqlite/database-forensics"),
    ("intermediate", "Correlate authentication, application, and network logs", "unauthorized-account"),
    ("intermediate", "Build a super timeline using multiple evidence sources", "lab-timeline/timeline-reconstruction"),
    ("advanced", "Inspect a synthetic memory image with a guided Volatility 3 workflow", "lab-memory/memory-forensics-2"),
    ("advanced", "Identify suspicious processes in a prepared memory dataset", "lab-memory/memory-forensics-1"),
    ("advanced", "Compare known-good and suspicious executable metadata", "lab-malware/malware-forensics-1"),
    ("advanced", "Analyze static malware indicators without executing malware", "lab-malware/malware-forensics-1"),
    ("advanced", "Interpret synthetic sandbox behavior reports", "lab-malware/malware-forensics-2"),
    ("advanced", "Inspect Android application databases and backup artifacts", "lab-mobile/android-forensics"),
    ("advanced", "Analyze fictional iOS backup structures", "lab-mobile/ios-forensics"),
    ("advanced", "Investigate cloud audit events and identify suspicious permission changes", "lab-cloud/cloud-forensics"),
    ("advanced", "Inspect container image layers and application logs", "lab-containers/container-and-kubernetes-forensics"),
    ("advanced", "Compare virtual machine snapshots", "lab-acquisition/virtual-machine-forensics"),
    ("advanced", "Analyze DNS and network flow datasets", "lab-packets/advanced-network-forensics"),
    ("advanced", "Inspect a simulated IoT firmware filesystem", "lab-firmware/iot-and-embedded-forensics"),
    ("advanced", "Reconstruct events from distributed application logs", "lab-containers/distributed-systems-forensics"),
    ("advanced", "Identify timestamp inconsistencies and explain their possible causes", "lab-timestamps/anti-forensics-detection"),
    ("advanced", "Correlate multiple evidence sources into one incident timeline", "lab-timeline/advanced-incident-reconstruction"),
    ("expert", "Develop a Python forensic artifact parser", "python/artifact-parser"),
    ("expert", "Validate parser output against known ground-truth datasets", "tool-validation"),
    ("expert", "Design an evidence acquisition and verification pipeline", "python/acquisition-pipeline"),
    ("expert", "Compare competing timeline reconstruction methodologies", "python/timeline-methods"),
    ("expert", "Build a custom PCAP analysis utility", "python/pcap-utility"),
    ("expert", "Create a memory-analysis extension for prepared datasets", "python/memory-plugin"),
    ("expert", "Investigate evidence with inconsistent timestamps", "conflicting-evidence"),
    ("expert", "Perform independent validation of another investigator's findings", "second-opinion"),
    ("expert", "Document false positives and limitations in an analytical method", "python/carving-errors"),
    ("expert", "Produce a complete forensic case report with supporting evidence", "multi-environment"),
]

LIBRARY = [
    {"title": "NIST Digital Evidence", "url": "https://www.nist.gov/digital-evidence", "purpose": "Guidance, tool testing and reference data for digital evidence"},
    {"title": "NIST Cybersecurity", "url": "https://www.nist.gov/cybersecurity", "purpose": "Incident response and investigation guidance"},
    {"title": "SWGDE", "url": "https://www.swgde.org/", "purpose": "Best practice documents of the Scientific Working Group on Digital Evidence"},
    {"title": "The Sleuth Kit", "url": "https://www.sleuthkit.org/", "purpose": "Filesystem analysis tools and their documentation"},
    {"title": "Volatility 3", "url": "https://volatility3.readthedocs.io/", "purpose": "Memory analysis framework documentation"},
    {"title": "Wireshark Documentation", "url": "https://www.wireshark.org/docs/", "purpose": "Packet analysis user guide and display filter reference"},
    {"title": "Autopsy", "url": "https://www.autopsy.com/", "purpose": "Open source digital investigation platform"},
    {"title": "ExifTool", "url": "https://exiftool.org/", "purpose": "Metadata extraction and tag reference"},
    {"title": "Plaso", "url": "https://plaso.readthedocs.io/", "purpose": "Super timeline creation"},
    {"title": "Ghidra", "url": "https://ghidra-sre.org/", "purpose": "Reverse engineering suite"},
    {"title": "NIST Mobile Threat Catalogue", "url": "https://pages.nist.gov/mobile-threat-catalogue/", "purpose": "Threats to mobile devices and applications"},
]

TOOL_IDS = ["autopsy", "sleuthkit", "volatility", "wireshark", "ez-tools", "exiftool", "plaso", "aleapp", "ileapp", "yara", "ghidra", "cyberchef"]
OTHER_TOOLS = ["python", "shell", "powershell", "sqlite3", "kubectl", "docker", "aws", "esptool", "tcpdump", "macos", "openssl"]

try:
    from .tools import TOOLS
except ImportError:  # the tool guides are authored separately
    TOOLS = []
