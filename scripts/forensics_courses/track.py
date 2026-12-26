"""The 52 courses of the academy: identity, order, prerequisites, filters and the evidence each one works with.

This table is the one place for these facts; course modules hold only teaching content. ``topics`` are the PRD's "main
topics" (docs/DIGITAL_FORENSICS_PRD.md §4): the generator refuses a course whose text never mentions one of them.
A topic written ``a|b`` is satisfied by either wording.
"""

from __future__ import annotations

from typing import NamedTuple

DIFFICULTY = {"beginner": "Fundamental", "intermediate": "Intermediate", "advanced": "Advanced", "expert": "Expert"}
DOMAINS = ["foundations", "disk", "network", "memory-malware", "mobile", "cloud", "embedded", "engineering"]
SYSTEMS = ["any", "windows", "linux", "macos", "android", "ios", "embedded"]
MODES = ["concepts", "balanced", "hands-on"]


class Row(NamedTuple):
    code: str
    id: str
    title: str
    needs: list[str]
    domain: str
    os: list[str]
    tools: list[str]
    mode: str
    minutes: int
    pack: str        # evidence pack of the guided laboratory
    challenge: str   # investigation used by the independent challenge
    topics: list[str]

    @property
    def level(self) -> str:
        return ["beginner", "intermediate", "advanced", "expert"][int(self.code[3]) - 1]


TRACK = [
    # -- Beginner: Digital Evidence Foundations
    Row("DF-101", "introduction-to-digital-forensics", "Introduction to Digital Forensics", [], "foundations", ["any"], ["autopsy", "cyberchef"], "concepts", 70, "lab-file-room", "missing-document",
        ["forensic science", "lifecycle", "evidence types|types of evidence|kinds of evidence"]),
    Row("DF-102", "evidence-and-chain-of-custody", "Digital Evidence & Chain of Custody", ["DF-101"], "foundations", ["any"], ["cyberchef"], "concepts", 70, "lab-usb-custody", "altered-invoice",
        ["evidence handling|handling evidence", "acquisition record", "custody log"]),
    Row("DF-103", "storage-forensics", "Computer Hardware & Storage Forensics", ["DF-102"], "disk", ["any"], ["sleuthkit", "autopsy"], "balanced", 75, "lab-usb-custody", "unknown-usb",
        ["HDD|hard disk", "SSD", "USB", "controller", "logical", "physical acquisition|physical image"]),
    Row("DF-104", "filesystem-fundamentals", "Filesystem Fundamentals", ["DF-103"], "disk", ["windows", "linux"], ["sleuthkit", "autopsy"], "balanced", 80, "lab-filesystems", "unknown-usb",
        ["FAT32", "exFAT", "NTFS", "ext4", "inode", "directory"]),
    Row("DF-105", "file-metadata-and-hashing", "File Metadata & Digital Fingerprinting", ["DF-102"], "disk", ["any"], ["exiftool", "cyberchef"], "hands-on", 75, "lab-file-room", "altered-invoice",
        ["timestamp", "MIME type", "metadata", "SHA-256", "MD5"]),
    Row("DF-106", "operating-system-forensics", "Operating System Forensics", ["DF-105"], "disk", ["windows", "linux", "macos"], ["ez-tools", "autopsy"], "balanced", 80, "lab-three-systems", "suspicious-login",
        ["Windows", "Linux", "macOS", "system log"]),
    Row("DF-107", "command-line-investigation", "Command-Line Investigation", ["DF-105"], "engineering", ["windows", "linux", "macos"], ["exiftool", "yara"], "hands-on", 80, "lab-file-room", "suspicious-login",
        ["PowerShell", "Bash", "filter", "automat"]),
    Row("DF-108", "digital-investigation-methodology", "Digital Investigation Methodology", ["DF-102"], "foundations", ["any"], ["plaso"], "concepts", 70, "lab-file-room", "browser-trail",
        ["hypothes", "correlat", "investigative notes|investigation notes"]),
    Row("DF-109", "introduction-to-network-forensics", "Introduction to Network Forensics", ["DF-101"], "network", ["any"], ["wireshark"], "balanced", 80, "lab-first-capture", "dns-mystery",
        ["packet", "protocol", "IP address", "DNS", "HTTP", "PCAP"]),
    Row("DF-110", "forensic-documentation-and-reporting", "Forensic Documentation & Reporting", ["DF-108"], "foundations", ["any"], ["autopsy"], "concepts", 65, "lab-file-room", "missing-document",
        ["finding", "evidence reference", "reproducib", "report structure"]),
    # -- Intermediate: Practical Forensic Investigation
    Row("DF-201", "windows-forensics-1", "Windows Forensics I: Events, Registry and Execution", ["DF-106"], "disk", ["windows"], ["ez-tools", "autopsy"], "hands-on", 95, "lab-windows", "unauthorized-account",
        ["Event Log", "Registry", "Prefetch", "Jump List"]),
    Row("DF-202", "windows-forensics-2", "Windows Forensics II: Profiles, NTFS and User Files", ["DF-201"], "disk", ["windows"], ["ez-tools", "sleuthkit"], "hands-on", 95, "lab-windows", "deleted-evidence",
        ["user profile", "NTFS", "Recycle Bin", "LNK"]),
    Row("DF-203", "linux-forensics", "Linux Forensics", ["DF-106"], "disk", ["linux"], ["plaso", "sleuthkit"], "hands-on", 90, "lab-linux", "midnight-job",
        ["journal", "auth log|auth.log|authentication log", "shell history", "systemd"]),
    Row("DF-204", "macos-forensics", "macOS Forensics", ["DF-106"], "disk", ["macos"], ["plaso", "autopsy"], "balanced", 85, "lab-three-systems", "conflicting-evidence",
        ["Unified Log", "plist", "application"]),
    Row("DF-205", "disk-imaging-and-acquisition", "Disk Imaging & Acquisition", ["DF-103"], "disk", ["any"], ["sleuthkit", "autopsy"], "hands-on", 90, "lab-acquisition", "deleted-evidence",
        ["RAW", "E01", "partition", "validat"]),
    Row("DF-206", "deleted-file-and-data-recovery", "Deleted File & Data Recovery", ["DF-104"], "disk", ["any"], ["sleuthkit", "autopsy"], "hands-on", 90, "lab-carving", "deleted-evidence",
        ["carving", "unallocated", "signature"]),
    Row("DF-207", "browser-forensics", "Browser Forensics", ["DF-106"], "disk", ["any"], ["autopsy", "plaso"], "hands-on", 90, "confidential-downloads", "browser-trail",
        ["history", "download", "cookie", "cache", "session"]),
    Row("DF-208", "email-forensics", "Email Forensics", ["DF-105"], "network", ["any"], ["cyberchef", "exiftool"], "hands-on", 85, "lab-mail", "suspicious-email",
        ["header", "MIME", "attachment", "Received|routing"]),
    Row("DF-209", "network-packet-forensics", "Network Packet Forensics", ["DF-109"], "network", ["any"], ["wireshark"], "hands-on", 95, "lab-packets", "dns-mystery",
        ["Wireshark", "TCP stream", "DNS", "HTTP", "TLS"]),
    Row("DF-210", "timeline-reconstruction", "Timeline Reconstruction", ["DF-108"], "foundations", ["any"], ["plaso", "autopsy"], "hands-on", 90, "lab-timeline", "unauthorized-account",
        ["super timeline|super-timeline", "normaliz|normalis", "correlat"]),
    Row("DF-211", "log-forensics-and-siem", "Log Forensics & SIEM Investigation", ["DF-106"], "cloud", ["windows", "linux"], ["plaso", "ez-tools"], "hands-on", 90, "lab-linux", "midnight-job",
        ["syslog", "Windows", "JSON", "correlat", "SIEM"]),
    Row("DF-212", "database-forensics", "Database Forensics with SQLite", ["DF-105"], "mobile", ["any"], ["autopsy", "aleapp"], "hands-on", 95, "lab-sqlite", "database-incident",
        ["SQLite", "WAL", "journal", "transaction"]),
    Row("DF-213", "application-and-messaging-forensics", "Application & Messaging Forensics", ["DF-212"], "mobile", ["any"], ["aleapp", "ileapp"], "hands-on", 90, "lab-sqlite", "database-incident",
        ["app database|application database", "local storage", "messag"]),
    Row("DF-214", "practical-incident-investigation", "Practical Incident Investigation", ["DF-210", "DF-211"], "foundations", ["windows", "linux"], ["plaso", "wireshark"], "hands-on", 100, "lab-timeline", "unauthorized-account",
        ["correlat", "reconstruct", "report"]),
    # -- Advanced: Specialized Forensic Analysis
    Row("DF-301", "memory-forensics-1", "Memory Forensics I: Structures and Processes", ["DF-106"], "memory-malware", ["windows"], ["volatility"], "balanced", 95, "lab-memory", "compromised-workstation",
        ["RAM|random-access memory", "acquisition", "structure", "process"]),
    Row("DF-302", "memory-forensics-2", "Memory Forensics II: Volatility Workflows", ["DF-301"], "memory-malware", ["windows"], ["volatility", "yara"], "hands-on", 100, "lab-memory", "compromised-workstation",
        ["Volatility 3", "process", "module"]),
    Row("DF-303", "malware-forensics-1", "Malware Forensics I: Static Analysis", ["DF-201"], "memory-malware", ["windows"], ["yara", "ghidra"], "hands-on", 95, "lab-malware", "compromised-workstation",
        ["static analysis", "PE format|PE file|Portable Executable", "hash", "string", "import"]),
    Row("DF-304", "malware-forensics-2", "Malware Forensics II: Behaviour and Persistence", ["DF-303"], "memory-malware", ["windows"], ["yara", "ez-tools"], "hands-on", 95, "lab-malware", "compromised-workstation",
        ["behaviour|behavioural", "sandbox", "persistence"]),
    Row("DF-305", "reverse-engineering-fundamentals", "Reverse Engineering Fundamentals", ["DF-303"], "engineering", ["windows", "linux"], ["ghidra"], "hands-on", 100, "lab-malware", "lab-malware",
        ["assembly", "control flow", "debug", "disassembl"]),
    Row("DF-306", "android-forensics", "Mobile Forensics: Android", ["DF-213"], "mobile", ["android"], ["aleapp", "autopsy"], "hands-on", 95, "lab-mobile", "mobile-mystery",
        ["ADB", "SQLite", "app artifact|application artifact", "backup"]),
    Row("DF-307", "ios-forensics", "Mobile Forensics: iOS", ["DF-213"], "mobile", ["ios"], ["ileapp", "autopsy"], "hands-on", 95, "lab-mobile", "mobile-mystery",
        ["backup", "plist", "container", "artifact"]),
    Row("DF-308", "cloud-forensics", "Cloud Forensics", ["DF-211"], "cloud", ["any"], ["plaso"], "hands-on", 95, "lab-cloud", "cloud-identity",
        ["audit log", "IAM", "object storage", "API"]),
    Row("DF-309", "container-and-kubernetes-forensics", "Container & Kubernetes Forensics", ["DF-203"], "cloud", ["linux"], ["plaso", "yara"], "hands-on", 95, "lab-containers", "container-intrusion",
        ["layer", "log", "runtime", "Kubernetes audit|audit log"]),
    Row("DF-310", "virtual-machine-forensics", "Virtual Machine Forensics", ["DF-205"], "disk", ["any"], ["sleuthkit", "autopsy"], "hands-on", 90, "lab-acquisition", "rolled-back-machine",
        ["VMDK", "VHDX", "snapshot", "virtual disk"]),
    Row("DF-311", "advanced-network-forensics", "Advanced Network Forensics", ["DF-209"], "network", ["any"], ["wireshark"], "hands-on", 95, "lab-packets", "compromised-infrastructure",
        ["flow", "TLS", "DNS", "correlat"]),
    Row("DF-312", "iot-and-embedded-forensics", "IoT & Embedded Device Forensics", ["DF-205"], "embedded", ["embedded"], ["cyberchef", "ghidra"], "hands-on", 100, "lab-firmware", "firmware-anomaly",
        ["firmware", "flash", "UART", "device"]),
    Row("DF-313", "distributed-systems-forensics", "Database & Distributed Systems Forensics", ["DF-212"], "cloud", ["linux"], ["plaso"], "balanced", 95, "lab-containers", "compromised-infrastructure",
        ["WAL", "transaction log", "distributed", "correlat"]),
    Row("DF-314", "advanced-filesystem-forensics", "Advanced File System Forensics", ["DF-206"], "disk", ["windows", "linux"], ["sleuthkit", "ez-tools"], "hands-on", 100, "lab-filesystems", "rewritten-clock",
        ["NTFS", "journal", "metadata"]),
    Row("DF-315", "anti-forensics-detection", "Anti-Forensics Detection & Validation", ["DF-314"], "disk", ["windows"], ["ez-tools", "sleuthkit"], "hands-on", 95, "lab-timestamps", "rewritten-clock",
        ["timestamp", "manipulat", "limit"]),
    Row("DF-316", "advanced-incident-reconstruction", "Advanced Incident Reconstruction", ["DF-214"], "foundations", ["any"], ["plaso", "volatility", "wireshark"], "hands-on", 100, "lab-timeline", "compromised-infrastructure",
        ["multi-source|several sources|multiple sources", "competing hypothes"]),
    # -- Expert: Forensic Research & Complex Investigations
    Row("DF-401", "forensic-acquisition-engineering", "Advanced Forensic Acquisition Engineering", ["DF-205"], "disk", ["any"], ["sleuthkit"], "hands-on", 105, "lab-acquisition", "tool-validation",
        ["validat", "bitstream|bit stream|bit-stream", "preserv"]),
    Row("DF-402", "filesystem-internals-research", "Filesystem Internals & Artifact Research", ["DF-314"], "engineering", ["windows", "linux"], ["sleuthkit"], "hands-on", 110, "lab-filesystems", "tool-validation",
        ["structure", "metadata", "recover", "parser", "validat"]),
    Row("DF-403", "advanced-memory-research", "Advanced Memory Research", ["DF-302"], "memory-malware", ["windows"], ["volatility"], "hands-on", 110, "lab-memory", "distributed-intrusion",
        ["structure", "plugin", "validat"]),
    Row("DF-404", "malware-reverse-engineering-research", "Malware Reverse Engineering Research", ["DF-304", "DF-305"], "engineering", ["windows"], ["ghidra", "yara"], "hands-on", 110, "lab-malware", "distributed-intrusion",
        ["static analysis", "unpack", "code"]),
    Row("DF-405", "mobile-and-application-research", "Advanced Mobile & Application Research", ["DF-306", "DF-307"], "mobile", ["android", "ios"], ["aleapp", "ileapp"], "hands-on", 105, "lab-mobile", "multi-environment",
        ["cross-application|across applications", "database", "reconstruct"]),
    Row("DF-406", "cloud-and-enterprise-forensic-architecture", "Cloud & Enterprise Forensic Architecture", ["DF-308"], "cloud", ["any"], ["plaso"], "balanced", 105, "lab-cloud", "enterprise-incident",
        ["multi-account|several accounts", "audit", "distributed"]),
    Row("DF-407", "network-protocol-forensic-research", "Network Protocol Forensic Research", ["DF-311"], "network", ["any"], ["wireshark"], "hands-on", 110, "lab-packets", "distributed-intrusion",
        ["dissect", "parser", "flow"]),
    Row("DF-408", "embedded-and-firmware-forensic-research", "Embedded & Firmware Forensic Research", ["DF-312"], "embedded", ["embedded"], ["ghidra", "cyberchef"], "hands-on", 110, "lab-firmware", "multi-environment",
        ["extract", "filesystem", "UART"]),
    Row("DF-409", "evidence-reliability-research", "Anti-Forensics & Evidence Reliability Research", ["DF-315"], "foundations", ["any"], ["plaso", "ez-tools"], "balanced", 105, "lab-timestamps", "conflicting-evidence",
        ["manipulat", "clock drift", "reliab"]),
    Row("DF-410", "forensic-tool-development", "Forensic Tool Development", ["DF-107", "DF-210"], "engineering", ["any"], ["plaso", "yara"], "hands-on", 115, "lab-linux", "tool-validation",
        ["Python", "parser", "pipeline", "automated validation|automated test"]),
    Row("DF-411", "expert-witness-practice", "Expert Investigation & Expert Witness Practice", ["DF-316"], "foundations", ["any"], ["autopsy"], "concepts", 100, "second-opinion", "second-opinion",
        ["methodology", "uncertaint", "peer review", "defensible"]),
    Row("DF-412", "digital-forensic-research-capstone", "Digital Forensic Research Capstone", ["DF-410", "DF-411"], "foundations", ["any"], ["plaso", "volatility", "wireshark", "sleuthkit"], "hands-on", 120, "multi-environment", "multi-environment",
        ["independent", "multi-source|several sources|multiple sources"]),
]
BY_CODE = {row.code: row for row in TRACK}
BY_ID = {row.id: row for row in TRACK}
