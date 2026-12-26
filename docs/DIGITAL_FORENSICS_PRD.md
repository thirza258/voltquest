# Product Requirements Document: VoltQuest Digital Forensics & Cyber Investigation Academy

> Source PRD as supplied on 2026-12-24 (stock image links and tracking parameters removed). What was built, and
> where it differs, is recorded in [`DIGITAL_FORENSICS.md`](DIGITAL_FORENSICS.md).

**Project:** [VoltQuest](https://github.com/thirza258/voltquest)  
**Feature:** Digital Forensics & Cyber Investigation Academy  
**Proposed route:** `/digital-forensics`  
**Course catalogue:** `/courses?track=digital-forensics`  
**Difficulty progression:** Beginner → Intermediate → Advanced → Expert  
**Document type:** Feature Expansion PRD

## **1. Executive Summary**

Expand VoltQuest with a comprehensive **Digital Forensics & Cyber Investigation Academy**, teaching learners how to investigate, preserve, analyze, reconstruct, and report digital evidence.

The academy should cover more than conventional cybersecurity. It should teach the scientific and technical process of investigating digital incidents using operating systems, filesystems, networks, memory, applications, mobile devices, cloud infrastructure, and embedded systems.

The central learning philosophy is:

> Don't just teach learners how digital forensics works. Give them a digital crime scene, provide realistic evidence, and make them investigate what happened using professional forensic methodologies.

The feature should integrate with VoltQuest's existing educational ecosystem:

- Structured courses, section checkpoints, and examinations.
- Interactive laboratories and editable workspaces.
- Simulated operating systems, network environments, and evidence.
- Guided investigations with progressively fewer hints.
- Evidence collection, chain of custody, and forensic reporting.
- XP, achievements, competencies, and learning paths.
- Downloadable artifacts, datasets, scripts, and investigation reports.

**Important distinction:** This is a defensive, educational forensic investigation platform. Learners investigate fictional incidents in isolated environments, not real people, devices, or systems without authorization.

## **2. Product Vision**

Create a digital forensics learning environment that can take someone from understanding basic digital evidence to independently conducting complex, multi-source forensic investigations.

The academy should develop four major capabilities:

1. **Technical competency:** Understand how operating systems, storage, networks, applications, and devices retain evidence.
2. **Investigation competency:** Identify relevant evidence, establish timelines, correlate artifacts, and reconstruct events.
3. **Analytical competency:** Distinguish facts from assumptions, detect inconsistencies, and validate findings.
4. **Professional competency:** Maintain evidence integrity, document investigative procedures, and produce defensible reports.

### **Target learners**

- Beginners interested in digital forensics.
- Computer science and information systems students.
- Cybersecurity enthusiasts.
- SOC analysts and incident responders.
- Digital forensic investigators.
- Malware analysts and reverse engineers.
- Security engineers and penetration-testing professionals transitioning into forensics.

## **3. Academy structure**

## **Four professional competency levels**

1. **Beginner — Digital Evidence Foundations**

   Foundation

   Understand evidence, storage, filesystems, metadata, hashing, and basic investigation procedures.
2. **Intermediate — Practical Forensic Investigation**

   Practitioner

   Investigate Windows/Linux systems, disk images, browser artifacts, network traffic, and application activity.
3. **Advanced — Specialized Forensic Analysis**

   Specialist

   Perform memory forensics, malware analysis, mobile forensics, cloud investigations, and incident reconstruction.
4. **Expert — Forensic Research & Complex Investigations**

   Expert

   Investigate multi-source incidents, develop forensic tooling, validate methodologies, and defend conclusions.

### **Recommended curriculum size**

| Level        | Courses | Lessons | Major investigations |
| ------------ | ------- | ------- | -------------------- |
| Beginner     | 10      | 40      | 5                    |
| Intermediate | 14      | 56      | 7                    |
| Advanced     | 16      | 64      | 8                    |
| Expert       | 12      | 48      | 6                    |
| **Total**    | **52**  | **208** | **26**               |

Each course should have four structured lessons, practical exercises, checkpoints, and a five-to-ten-question examination.

These numbers are initial content targets, not a requirement to release everything in one development cycle.

## **4. Curriculum: complete course catalogue**

The following is the proposed 52-course curriculum. Each course should be independently accessible, with recommended prerequisites and progressive practical work.

### **Level 1 — Beginner: Digital Evidence Foundations**

10 courses

40 lessons

| ID     | Course                                 | Main topics                                                         |
| ------ | -------------------------------------- | ------------------------------------------------------------------- |
| DF-101 | Introduction to Digital Forensics      | Forensic science, investigation lifecycle, evidence types           |
| DF-102 | Digital Evidence & Chain of Custody    | Evidence handling, acquisition records, custody logs                |
| DF-103 | Computer Hardware & Storage Forensics  | HDD, SSD, USB, storage controllers, logical vs physical acquisition |
| DF-104 | Filesystem Fundamentals                | FAT32, exFAT, NTFS, ext4, inode, directory structures               |
| DF-105 | File Metadata & Digital Fingerprinting | Timestamps, MIME types, metadata, SHA-256, MD5 limitations          |
| DF-106 | Operating System Forensics             | Windows, Linux, macOS artifacts and system logs                     |
| DF-107 | Command-Line Investigation             | PowerShell, Bash, file inspection, filtering, automation            |
| DF-108 | Digital Investigation Methodology      | Hypotheses, evidence correlation, investigative notes               |
| DF-109 | Introduction to Network Forensics      | Packets, protocols, IP addresses, DNS, HTTP, PCAP                   |
| DF-110 | Forensic Documentation & Reporting     | Findings, evidence references, reproducibility, report structure    |

**Hands-on laboratories**

1. Calculate SHA-256 fingerprints of files and verify integrity.
2. Identify suspicious files from a fictional evidence directory.
3. Inspect file metadata and compare timestamps.
4. Reconstruct a basic timeline from synthetic system logs.
5. Build a chain-of-custody record for an acquired USB image.
6. Identify protocols from a small packet capture.
7. Compare two file copies and determine whether their contents changed.
8. Write an initial forensic investigation report.

**Beginner capstone: The Missing Document**

Scenario: A fictional organization reports that an important document has disappeared from a shared workstation.

Learners receive:

- A synthetic filesystem directory.
- Document metadata.
- Application logs.
- File hashes.
- A collection of user activity events.

They must determine what happened, identify relevant evidence, build a timeline, and submit a report.

### **Level 2 — Intermediate: Practical Forensic Investigation**

14 courses

56 lessons

| ID     | Course                             | Main topics                                                 |
| ------ | ---------------------------------- | ----------------------------------------------------------- |
| DF-201 | Windows Forensics I                | Event Logs, Registry, Prefetch, Jump Lists                  |
| DF-202 | Windows Forensics II               | User profiles, NTFS artifacts, Recycle Bin, LNK             |
| DF-203 | Linux Forensics                    | Journals, auth logs, shell history, systemd                 |
| DF-204 | macOS Forensics                    | Unified Logs, plist, application artifacts                  |
| DF-205 | Disk Imaging & Acquisition         | RAW, E01 concepts, partitions, acquisition validation       |
| DF-206 | Deleted File & Data Recovery       | File carving, unallocated space, signatures                 |
| DF-207 | Browser Forensics                  | History, downloads, cookies, cache, sessions                |
| DF-208 | Email Forensics                    | Headers, MIME, attachments, routing metadata                |
| DF-209 | Network Packet Forensics           | Wireshark, TCP streams, DNS, HTTP, TLS metadata             |
| DF-210 | Timeline Reconstruction            | Super timelines, timestamp normalization, event correlation |
| DF-211 | Log Forensics & SIEM Investigation | Syslog, Windows logs, JSON events, correlation              |
| DF-212 | Database Forensics                 | SQLite, WAL, journals, transaction artifacts                |
| DF-213 | Application & Messaging Forensics  | App databases, local storage, messaging artifacts           |
| DF-214 | Practical Incident Investigation   | Evidence correlation, incident reconstruction, reporting    |

**Hands-on laboratories**

- Parse Windows EVTX-style event datasets.
- Inspect synthetic Windows Registry hives.
- Investigate Linux authentication events.
- Analyze browser history databases using SQLite.
- Recover deleted files from a teaching disk-image model.
- Reconstruct HTTP requests from PCAP files.
- Investigate suspicious DNS resolutions.
- Extract email headers and analyze message routing.
- Recover and interpret SQLite transaction artifacts.
- Correlate authentication, application, and network logs.
- Build a super timeline using multiple evidence sources.

**Intermediate capstone: Unauthorized Account Activity**

Scenario: A fictional employee account appears to have been accessed from an unfamiliar workstation.

Evidence package:

- Windows event logs.
- Linux authentication logs.
- Browser history.
- DNS records.
- Network packet captures.
- Application database.
- Synthetic file metadata.

Expected result: Determine the sequence of events, identify the relevant account activity, establish what the evidence supports, and distinguish confirmed findings from speculation.

### **Level 3 — Advanced: Specialized Forensic Analysis**

16 courses

64 lessons

| ID     | Course                                   | Main topics                                                                       |
| ------ | ---------------------------------------- | --------------------------------------------------------------------------------- |
| DF-301 | Memory Forensics I                       | RAM acquisition concepts, memory structures, processes                            |
| DF-302 | Memory Forensics II                      | Volatility 3 workflows, process analysis, modules                                 |
| DF-303 | Malware Forensics I                      | Static analysis, PE format, hashes, strings, imports                              |
| DF-304 | Malware Forensics II                     | Behavioral analysis, sandbox telemetry, persistence indicators                    |
| DF-305 | Reverse Engineering Fundamentals         | Assembly, control flow, debugging, disassembly                                    |
| DF-306 | Mobile Forensics: Android                | ADB concepts, SQLite, app artifacts, backups                                      |
| DF-307 | Mobile Forensics: iOS                    | Backups, plist, application containers, artifact interpretation                   |
| DF-308 | Cloud Forensics                          | Cloud audit logs, IAM events, object storage, API activity                        |
| DF-309 | Container & Kubernetes Forensics         | Container layers, logs, runtime events, Kubernetes audit records                  |
| DF-310 | Virtual Machine Forensics                | VMDK, VHDX, snapshots, virtual disk analysis                                      |
| DF-311 | Advanced Network Forensics               | Flow analysis, TLS metadata, DNS correlation                                      |
| DF-312 | IoT & Embedded Device Forensics          | Firmware structure, flash images, UART logs, device artifacts                     |
| DF-313 | Database & Distributed Systems Forensics | WAL, transaction logs, distributed event correlation                              |
| DF-314 | Advanced File System Forensics           | NTFS internals, journaling, metadata structures                                   |
| DF-315 | Anti-Forensics Detection & Validation    | Timestamp inconsistencies, artifact manipulation indicators, evidence limitations |
| DF-316 | Advanced Incident Reconstruction         | Multi-source investigations and competing hypotheses                              |

**Hands-on laboratories**

1. Inspect a synthetic memory image with a guided Volatility 3 workflow.
2. Identify suspicious processes in a prepared memory dataset.
3. Compare known-good and suspicious executable metadata.
4. Analyze static malware indicators without executing malware.
5. Interpret synthetic sandbox behavior reports.
6. Inspect Android application databases and backup artifacts.
7. Analyze fictional iOS backup structures.
8. Investigate cloud audit events and identify suspicious permission changes.
9. Inspect container image layers and application logs.
10. Compare virtual machine snapshots.
11. Analyze DNS and network flow datasets.
12. Inspect a simulated IoT firmware filesystem.
13. Reconstruct events from distributed application logs.
14. Identify timestamp inconsistencies and explain their possible causes.
15. Correlate multiple evidence sources into one incident timeline.

**Advanced capstone: Compromised Infrastructure**

A fictional organization has experienced a complex security incident.

Learners receive evidence from:

- Memory snapshots.
- Windows and Linux event logs.
- Cloud audit trails.
- Container logs.
- Network traffic.
- Browser artifacts.
- Application databases.

They must reconstruct the incident, establish a defensible timeline, identify affected assets, and produce a technical report.

### **Level 4 — Expert: Forensic Research & Complex Investigations**

12 courses

48 lessons

| ID     | Course                                         | Main topics                                                            |
| ------ | ---------------------------------------------- | ---------------------------------------------------------------------- |
| DF-401 | Advanced Forensic Acquisition Engineering      | Acquisition validation, bitstreams, evidence preservation              |
| DF-402 | Filesystem Internals & Artifact Research       | Filesystem structures, metadata recovery, parser validation            |
| DF-403 | Advanced Memory Research                       | Memory structures, custom analysis plugins, validation                 |
| DF-404 | Malware Reverse Engineering Research           | Advanced static analysis, unpacking concepts, code interpretation      |
| DF-405 | Advanced Mobile & Application Research         | Cross-application artifacts, database reconstruction                   |
| DF-406 | Cloud & Enterprise Forensic Architecture       | Multi-account audit correlation, distributed evidence                  |
| DF-407 | Network Protocol Forensic Research             | Protocol dissection, custom parsers, flow reconstruction               |
| DF-408 | Embedded & Firmware Forensic Research          | Firmware extraction concepts, filesystem reconstruction, UART evidence |
| DF-409 | Anti-Forensics & Evidence Reliability Research | Manipulation detection, clock drift, artifact reliability              |
| DF-410 | Forensic Tool Development                      | Python parsers, evidence pipelines, automated validation               |
| DF-411 | Expert Investigation & Expert Witness Practice | Methodology, uncertainty, peer review, defensible reporting            |
| DF-412 | Digital Forensic Research Capstone             | Independent multi-source forensic investigation                        |

**Expert-level practical assignments**

- Develop a Python forensic artifact parser.
- Validate parser output against known ground-truth datasets.
- Design an evidence acquisition and verification pipeline.
- Compare competing timeline reconstruction methodologies.
- Build a custom PCAP analysis utility.
- Create a memory-analysis extension for prepared datasets.
- Investigate evidence with inconsistent timestamps.
- Perform independent validation of another investigator's findings.
- Document false positives and limitations in an analytical method.
- Produce a complete forensic case report with supporting evidence.

**Expert capstone: Multi-Environment Digital Investigation**

Learners receive a large fictional evidence package spanning endpoint devices, cloud infrastructure, databases, network traffic, memory artifacts, and embedded devices.

They must:

1. Define investigative questions and scope.
2. Develop evidence acquisition and preservation procedures.
3. Establish evidence integrity.
4. Extract and normalize artifacts.
5. Develop independent analysis tools.
6. Reconstruct the incident across multiple systems.
7. Validate findings against ground truth where available.
8. Document alternative explanations.
9. Produce a complete technical report.
10. Defend their conclusions in a simulated peer-review session.

## **5. Additional specialist learning tracks**

The four levels above should be the main progression. However, the academy should also expose optional specialist domains that learners can explore without completing every other course.

**Computer & Disk Forensics**

Storage devices, partitions, deleted files, filesystems, acquisition and recovery.

**Network Forensics**

PCAP analysis, protocol reconstruction, DNS, HTTP, TLS metadata and traffic correlation.

**Memory & Malware Forensics**

Volatile evidence, process analysis, executable inspection and malware behavior.

**Mobile Device Forensics**

Android, iOS, backups, application databases and mobile artifacts.

**Cloud & Enterprise Forensics**

AWS/Azure/GCP audit events, containers, Kubernetes, identity and distributed systems.

**IoT & Embedded Forensics**

Firmware, microcontrollers, flash filesystems, serial logs and device behavior.

**Reverse Engineering & Forensic Tool Development**

Executable formats, disassembly, parsers, research and automated analysis.

## **6. Interactive forensic laboratory system**

This is the most important component of the expansion.

VoltQuest already has interactive engineering simulators and a separate cybersecurity investigation environment. Digital forensics should introduce a dedicated forensic workbench rather than trying to represent every investigation as a conventional multiple-choice quiz.

### **6.1 Forensic Investigation Workbench**

**Proposed route:** `/forensics-lab`

[belkasoft.com](https://belkasoft.com/belkasoftx_start)

The workbench should have a professional forensic-analysis layout.

| Panel               | Function                                                |
| ------------------- | ------------------------------------------------------- |
| Case Manager        | Create, open, and manage investigations                 |
| Evidence Browser    | Browse files, directories, and evidence artifacts       |
| Hex Viewer          | Inspect hexadecimal and ASCII representations           |
| Metadata Inspector  | View timestamps, permissions, hashes, and file metadata |
| Timeline Analyzer   | Visualize and correlate events chronologically          |
| Log Analyzer        | Search, filter, and correlate system logs               |
| Network Analyzer    | Inspect PCAP datasets and protocol summaries            |
| SQLite Viewer       | Explore database tables and records                     |
| Hash Utility        | Calculate and compare cryptographic fingerprints        |
| Evidence Register   | Record evidence identifiers and acquisition details     |
| Investigation Notes | Document observations and hypotheses                    |
| Report Builder      | Produce structured forensic reports                     |

### **6.2 Disk Forensics Simulator**

[eforensicsmag.com](https://eforensicsmag.com/how-to-investigate-files-with-ftk-imager/)

Learners should be able to load a fictional disk image and perform operations against a controlled filesystem model.

Features:

- Virtual HDD/SSD evidence images.
- Partition tables (MBR and GPT).
- Filesystem exploration.
- File signatures and extension identification.
- Metadata inspection.
- Deleted-file recovery exercises.
- Unallocated-space exploration.
- Hexadecimal inspection.
- Hash calculation.
- File carving against prepared data.
- Image acquisition and verification workflows.

Supported teaching formats:

| Format            | Learning objective                              |
| ----------------- | ----------------------------------------------- |
| RAW / DD          | Understand sector-by-sector images              |
| E01               | Understand forensic evidence container concepts |
| VHDX              | Understand virtual disk structures              |
| VMDK              | Understand virtual machine disk evidence        |
| ZIP evidence pack | Distribute portable teaching evidence           |

**Important implementation distinction:** RAW, E01, VHDX and VMDK should not be represented as fully supported parsers unless their actual format handling has been implemented and tested. Start with a documented internal evidence-image format and add genuine format support incrementally.

### **6.3 Memory Forensics Laboratory**

[nolliv22.com](https://nolliv22.com/writeups/qnqsec%20ctf%202025/shadow-cache)

Features:

- Synthetic memory image loader.
- Process tree visualization.
- Parent-child process relationships.
- Module and library inspection.
- Network connection artifacts.
- Process command-line examination.
- Memory region inspection.
- Suspicious behavior indicators.
- Memory timeline reconstruction.
- Volatility 3 workflow exercises.

The simulator should use deterministic memory fixtures and clearly distinguish real Volatility output from VoltQuest-generated teaching data.

### **6.4 Network Forensics Laboratory**

[inetdoc.developpez.com](https://inetdoc.developpez.com/tutoriels/analyse-reseau-wireshark/)

Features:

- PCAP and PCAPNG dataset loading where supported.
- Packet list and packet detail views.
- Protocol hierarchy.
- TCP stream reconstruction.
- DNS query analysis.
- HTTP request and response analysis.
- TLS metadata inspection.
- Source/destination filtering.
- Flow and conversation visualization.
- Timeline correlation.
- Exportable investigation findings.

### **6.5 Log Forensics Laboratory**

Features:

- Windows EVTX teaching datasets.
- Linux authentication and system logs.
- JSON application events.
- Web server access logs.
- Cloud audit events.
- Timestamp normalization.
- Search and filtering.
- Correlation rules.
- Suspicious activity indicators.
- Timeline generation.

### **6.6 Mobile & Application Forensics Laboratory**

Features:

- Synthetic Android backup explorer.
- Synthetic iOS backup explorer.
- SQLite application databases.
- Preferences and plist inspection.
- Messaging metadata.
- Browser artifacts.
- Application cache inspection.
- File metadata analysis.
- Cross-application timeline reconstruction.

The simulator must explicitly explain which artifacts are available in a particular backup and which require additional acquisition privileges or sources.

### **6.7 Firmware & Embedded Forensics Laboratory**

This should integrate particularly well with VoltQuest's existing PCB, Arduino, ESP32 and embedded engineering capabilities.

Features:

- Firmware image explorer.
- Partition table inspection.
- Binary and hex viewer.
- Strings extraction from prepared firmware.
- Filesystem image exploration.
- Configuration extraction.
- Serial log investigation.
- Device telemetry analysis.
- Firmware version comparison.
- Synthetic flash-memory evidence.

Learners should be able to investigate a fictional IoT device that has generated suspicious telemetry or experienced unauthorized configuration changes.

## **7. Investigation scenarios and practical missions**

The academy should have two different learning experiences:

1. Guided labs, where learners follow a specific forensic procedure.
2. Investigation missions, where learners receive incomplete information and must independently decide what evidence to inspect.

### **Proposed investigation mission catalogue**

| Mission                        | Difficulty   | Investigation                        |
| ------------------------------ | ------------ | ------------------------------------ |
| The Missing Document           | Beginner     | Filesystem and metadata              |
| The Unknown USB                | Beginner     | Removable storage                    |
| The Suspicious Login           | Beginner     | Authentication logs                  |
| The Browser Trail              | Beginner     | Browser artifacts                    |
| The Deleted Evidence           | Intermediate | File recovery                        |
| The Unauthorized Account       | Intermediate | Windows and Linux logs               |
| The Suspicious Email           | Intermediate | Email headers and attachments        |
| The DNS Mystery                | Intermediate | Network analysis                     |
| The Database Incident          | Intermediate | SQLite artifacts                     |
| The Compromised Workstation    | Advanced     | Memory and disk                      |
| The Cloud Identity Incident    | Advanced     | Cloud audit trails                   |
| The Container Intrusion        | Advanced     | Container and Kubernetes evidence    |
| The Mobile Application Mystery | Advanced     | Android/iOS artifacts                |
| The Firmware Anomaly           | Advanced     | Embedded systems                     |
| The Distributed Intrusion      | Expert       | Multi-source investigation           |
| The Forensic Tool Validation   | Expert       | Parser development and verification  |
| The Conflicting Evidence Case  | Expert       | Competing hypotheses and uncertainty |
| The Enterprise Incident        | Expert       | Full forensic investigation          |

### **Investigation scoring**

Scoring should reward investigative quality, not merely finding the expected answer.

| Criterion                            | Weight   |
| ------------------------------------ | -------- |
| Evidence identification              | 20%      |
| Correct analytical procedures        | 20%      |
| Evidence integrity and documentation | 15%      |
| Timeline accuracy                    | 15%      |
| Technical findings                   | 15%      |
| Reasoning and conclusions            | 10%      |
| Report quality                       | 5%       |
| **Total**                            | **100%** |

Penalties should apply for unsupported conclusions, missing evidence references, invalid hash verification, and failure to document uncertainty.

A learner should not receive full marks simply by clicking through every evidence item.

## **8. Hands-on lesson architecture**

Every course should use a consistent teaching structure.

### **Required structure per course**

1. Learning objectives.
2. Theory and technical explanations.
3. Architecture and internal mechanisms.
4. Relevant forensic artifacts.
5. Real-world investigation examples.
6. Guided hands-on laboratory.
7. Independent practical challenge.
8. Knowledge checkpoints.
9. Course examination.
10. Downloadable references and lab materials.

### **Required structure per practical laboratory**

| Component           | Requirement                                         |
| ------------------- | --------------------------------------------------- |
| Scenario            | Explain the fictional incident                      |
| Objectives          | Define what learners must discover                  |
| Initial evidence    | Supply the necessary evidence package               |
| Investigation guide | Explain the relevant methodology                    |
| Interactive tools   | Allow learners to examine artifacts                 |
| Evidence collection | Allow relevant artifacts to be recorded             |
| Findings            | Require evidence-backed observations                |
| Validation          | Compare results against expected ground truth       |
| Reflection          | Explain limitations and alternative interpretations |
| Submission          | Save an investigation report                        |

### **Example: Browser Forensics laboratory**

**LAB-DF-207-01**

Intermediate

**Scenario: Investigating Browser Activity**

A fictional company suspects that an employee accessed unauthorized websites and downloaded confidential-looking documents.

**Available evidence**

- Chromium History SQLite database.
- Downloads database.
- Cookies database.
- Browser cache index.
- Filesystem timestamps.
- Synthetic user activity logs.

**Investigation objectives**

- Identify browsing activity.
- Extract download metadata.
- Correlate timestamps.
- Determine whether downloaded files are present in the supplied evidence.
- Distinguish browsing evidence from proof of document access.
- Prepare a defensible timeline.

**Expected submission**

- Evidence register.
- Browser activity timeline.
- Relevant artifact references.
- SHA-256 verification records.
- Investigation report.

## **9. Forensic tool ecosystem and external software integration**

VoltQuest should teach professional workflows using established forensic tools, not create the impression that its own simulator replaces professional forensic suites.

| Tool                 | Primary educational use            |
| -------------------- | ---------------------------------- |
| Autopsy              | Disk and filesystem investigations |
| The Sleuth Kit       | Filesystem analysis                |
| Volatility 3         | Memory forensics                   |
| Wireshark            | Network packet analysis            |
| Eric Zimmerman Tools | Windows forensic artifacts         |
| ExifTool             | Metadata analysis                  |
| Plaso                | Timeline creation                  |
| ALEAPP               | Android artifact parsing           |
| iLEAPP               | iOS artifact parsing               |
| YARA                 | Pattern-based file identification  |
| Ghidra               | Reverse engineering                |
| CyberChef            | Data transformation and encoding   |

The platform should provide:

- Installation instructions.
- Version-specific setup guides.
- Sample evidence files.
- Guided tool exercises.
- Expected outputs.
- Troubleshooting instructions.
- Comparison between VoltQuest teaching models and actual external tool behavior.

For example, a learner can first investigate a prepared memory dataset in VoltQuest, then download the same compatible dataset and reproduce the analysis using Volatility 3 locally.

**Native tool execution should be optional.** Browser labs should remain usable without requiring installation of these tools.

## **10. Technical architecture and implementation requirements**

The existing VoltQuest architecture should be preserved wherever possible.

According to the repository documentation, VoltQuest currently uses React 18, Tailwind, Zustand, FastAPI, PostgreSQL/SQLite, JSON-based educational content, and browser-side simulation engines.

The existing cybersecurity track is an especially useful implementation reference: it uses a separate frontend content catalogue, a deterministic local model, guided labs, and independent progress behavior.

### **10.1 Proposed repository structure**

```plaintext
voltquest/
├── content/
│   └── digital-forensics/
│       ├── courses.json
│       ├── competencies.json
│       ├── learning-paths.json
│       ├── investigations.json
│       ├── scenarios/
│       │   ├── beginner/
│       │   ├── intermediate/
│       │   ├── advanced/
│       │   └── expert/
│       └── datasets/
│           ├── manifests/
│           └── fixtures/
│
├── frontend/src/
│   ├── features/
│   │   └── digital-forensics/
│   │       ├── components/
│   │       ├── pages/
│   │       ├── workbench/
│   │       ├── evidence/
│   │       ├── timeline/
│   │       ├── disk/
│   │       ├── memory/
│   │       ├── network/
│   │       ├── logs/
│   │       ├── mobile/
│   │       ├── firmware/
│   │       ├── reports/
│   │       └── investigations/
│   │
│   └── engine/
│       └── forensics/
│           ├── evidence/
│           ├── hashing/
│           ├── filesystem/
│           ├── metadata/
│           ├── hex/
│           ├── timeline/
│           ├── logs/
│           ├── sqlite/
│           ├── network/
│           ├── memory/
│           ├── validation/
│           └── reports/
│
└── docs/
    └── DIGITAL_FORENSICS.md
```

This is a proposed logical organization. Existing module naming and ownership conventions should be checked before implementation.

### **10.2 Core data models**

**Course**

```typescript
interface ForensicCourse {
  id: string;
  version: number;
  level: "beginner" | "intermediate" | "advanced" | "expert";
  specialization: string;
  order: number;
  title: string;
  summary: string;
  difficulty: string;
  minutes: number;
  prerequisites: string[];

  lessons: ForensicLesson[];
  lab: ForensicLab;
  challenge: ForensicChallenge;
  practice: Question[];
  exam: {
    passPercent: number;
    questions: Question[];
  };

  competencies: string[];
  sources: {
    title: string;
    url: string;
  }[];
}
```

**Evidence artifact**

```typescript
interface EvidenceArtifact {
  id: string;
  caseId: string;
  evidenceId: string;

  name: string;
  type: string;
  source: string;

  acquisition: {
    method: string;
    acquiredAt: string;
    acquiredBy: string;
  };

  integrity: {
    algorithm: "SHA-256";
    originalHash: string;
    verified: boolean;
  };

  metadata: {
    size?: number;
    createdAt?: string;
    modifiedAt?: string;
    accessedAt?: string;
  };

  tags: string[];
  notes: string[];
}
```

**Investigation finding**

```typescript
interface ForensicFinding {
  id: string;
  caseId: string;

  title: string;
  description: string;

  evidenceReferences: string[];

  classification:
    | "confirmed"
    | "supported"
    | "inconclusive"
    | "contradicted";

  confidence: "low" | "medium" | "high";

  methodology: string;
  limitations: string[];

  createdAt: string;
}
```

These interfaces are initial contracts; exact fields should be aligned with the existing TypeScript conventions and persistence model.

### **10.3 Evidence integrity and chain of custody**

This is a non-negotiable requirement.

Implement:

- SHA-256 verification.
- Original evidence preservation.
- Working-copy separation.
- Acquisition metadata.
- Evidence identification numbers.
- Custody transfer records.
- Access and modification logs.
- Verification before and after analysis.
- Exportable evidence manifests.

The platform must distinguish between:

- Original evidence.
- Forensic working copies.
- Derived artifacts.
- Investigator notes.
- Analytical findings.

An investigator must never be able to silently overwrite the original evidence through normal laboratory interactions.

### **10.4 Dataset architecture**

Build a reusable dataset format for all forensic laboratories.

```json
{
  "id": "case-browser-001",
  "version": 1,
  "title": "Browser Activity Investigation",
  "difficulty": "intermediate",
  "environment": "isolated",
  "evidence": [
    {
      "id": "ev-001",
      "type": "sqlite",
      "name": "History.db",
      "fixture": "browser/history.db",
      "sha256": "GENERATED_AT_BUILD_TIME"
    }
  ],
  "objectives": [
    {
      "id": "obj-001",
      "description": "Identify relevant browsing activity",
      "requiredFindings": ["finding-001"]
    }
  ],
  "validation": {
    "mode": "ground-truth",
    "requiredEvidenceReferences": true,
    "requireReport": true
  }
}
```

The SHA-256 value must be generated from the actual fixture during dataset packaging and verified automatically. It must never be a placeholder in published datasets.

Each dataset should have:

- Versioning.
- Provenance and source documentation.
- License information.
- File manifests.
- Ground-truth labels.
- Expected analytical outputs.
- Dataset integrity tests.
- Synthetic-data disclosure where applicable.

### **10.5 Processing architecture**

Keep computationally expensive parsing away from the UI thread.

Recommended architecture:

```plaintext
              React Application
                     |
              Forensic Workbench
                     |
             Investigation Store
                     |
          Web Worker Processing Layer
                     |
       +-------------+-------------+
       |             |             |
    Evidence       Parsers       Analysis
    Manager       & Extractors    Engines
       |             |             |
       +-------------+-------------+
                     |
              Findings Engine
                     |
               Report Builder
```

Initial implementation should favor deterministic, bounded browser-side analysis.

For large forensic datasets, introduce optional local processing companions or isolated backend workers rather than attempting to load multi-gigabyte evidence files directly into browser memory.

## **11. Safety, authorization, and forensic correctness**

The academy must teach ethical and scientifically defensible investigation practices.

### **Mandatory safeguards**

1. All default scenarios must use synthetic or appropriately licensed datasets.
2. Learners must not investigate devices or accounts without authorization.
3. Original evidence must be immutable within the normal workflow.
4. No laboratory should execute unknown binaries.
5. Malware exercises should prioritize static analysis and prepared behavioral telemetry.
6. Network labs should analyze offline captures or isolated synthetic networks.
7. No external scanning or real-world exploitation should be necessary.
8. No actual personal communications, credentials, or private user data should be included in default scenarios.
9. The platform must clearly identify simulated, emulated, and native tool outputs.
10. Investigative conclusions must be traceable to evidence.

### **Forensic correctness**

The academy should also avoid teaching incorrect assumptions:

- File modification timestamps are not automatically proof of user activity.
- A file's extension does not establish its actual format.
- A matching hash establishes content identity, not authorship or authenticity.
- Browser history does not establish that a person actually read a page.
- A suspicious process name alone does not prove malware.
- Deleted data recovery is not guaranteed, particularly on SSDs with TRIM.
- Clock drift and timezone conversion can materially affect timelines.
- Absence of an artifact does not necessarily prove an event never occurred.

These distinctions should be included in course assessments and laboratory feedback.

## **12. Learning paths and competency system**

Digital forensics should integrate with VoltQuest's existing `/paths` and competency framework.

### **Proposed career-oriented learning paths**

| Learning path                 | Focus                                          |
| ----------------------------- | ---------------------------------------------- |
| Digital Forensic Analyst      | General computer and disk investigations       |
| Windows Forensic Investigator | Windows artifacts and event reconstruction     |
| Linux Forensic Investigator   | Linux systems and authentication               |
| Network Forensic Analyst      | PCAP, protocols and network events             |
| Memory Forensic Analyst       | Volatile memory and process investigation      |
| Malware Forensic Analyst      | Static analysis and behavior interpretation    |
| Mobile Forensic Analyst       | Android and iOS evidence                       |
| Cloud Forensic Investigator   | Cloud and enterprise investigations            |
| IoT Forensic Investigator     | Firmware and embedded evidence                 |
| Forensic Research Engineer    | Tool development and methodological validation |

### **Competencies**

Create independently assessable competencies such as:

- Evidence preservation.
- Chain of custody.
- Cryptographic hashing.
- Filesystem interpretation.
- Metadata analysis.
- Windows artifact analysis.
- Linux artifact analysis.
- Network packet analysis.
- Memory analysis.
- Malware analysis.
- Mobile artifact analysis.
- Cloud audit investigation.
- Timeline reconstruction.
- SQLite analysis.
- Firmware analysis.
- Forensic scripting.
- Evidence validation.
- Technical reporting.

Each competency should have:

- Defined proficiency criteria.
- Required courses.
- Required practical exercises.
- Assessment criteria.
- A mastery threshold.
- Demonstrable evidence of achievement.

Do not award expert competency simply for passing a beginner multiple-choice examination.

## **13. Examination and certification**

Use the existing VoltQuest certificate mechanism where appropriate.

### **Course assessments**

- Section-level checkpoints.
- Practice questions.
- Five-question course exams.
- Minimum passing score: 80%.
- Unlimited retries.
- Best score preservation.

### **Practical investigation assessments**

Practical examinations should be separate from theory exams.

| Assessment              | Evaluation                       |
| ----------------------- | -------------------------------- |
| Evidence acquisition    | Correct procedure and integrity  |
| Artifact identification | Correctly identify evidence      |
| Analysis                | Valid interpretation             |
| Timeline                | Correct correlation              |
| Findings                | Evidence-supported conclusions   |
| Reporting               | Completeness and reproducibility |

### **Advanced certification tiers**

**Digital Forensics Foundation**

Level 1

Beginner coursework and a basic evidence investigation.

**Digital Forensics Practitioner**

Level 2

Intermediate courses and multiple completed investigations.

**Digital Forensics Specialist**

Level 3

Advanced specialization and a technically validated capstone.

**Digital Forensics Research Expert**

Level 4

Expert capstone, original tooling or research, and independent peer review.

These should be labeled as VoltQuest self-study achievement credentials, not accredited professional qualifications or legally recognized forensic examiner certifications.

## **14. UI/UX requirements**

The academy should feel like a professional technical training environment, not just another course listing.

### **Academy landing page**

**Route:** `/digital-forensics`

Required sections:

1. Academy introduction.
2. Four-level learning progression.
3. Specialist domains.
4. Featured investigation scenarios.
5. Practical laboratory showcase.
6. Learning paths.
7. Competency progress.
8. Recently studied courses.
9. Recommended next course.

### **Course discovery**

**Route:** `/courses?track=digital-forensics`

Required filters:

- Difficulty.
- Specialization.
- Operating system.
- Forensic tool.
- Practical vs theoretical.
- Estimated duration.
- Prerequisites.
- Completion status.

### **Course detail page**

**Route:** `/digital-forensics/:courseId`

Required layout:

- Course overview.
- Learning objectives.
- Prerequisites.
- Lesson navigation.
- Technical diagrams.
- Practical laboratory.
- Independent challenge.
- Practice assessment.
- Final examination.
- References.
- Related courses.

### **Workbench layout**

The workbench should use a dark, information-dense technical interface with resizable panels, keyboard shortcuts, persistent investigation tabs, and a clear distinction between evidence and analytical results.

Avoid overwhelming beginners: progressively expose advanced tools as they advance through their learning paths.

## **15. Implementation roadmap**

Do not implement all 52 courses and all forensic engines simultaneously. Build the shared foundation first.

## **Development phases**

1. **Phase 1 — Academy Foundation**

   Priority: P0
   - Course catalogue and 10 beginner courses.
   - Learning progression and course discovery.
   - Evidence manager.
   - SHA-256 utility.
   - Chain-of-custody records.
   - Basic metadata and file inspector.
   - Five beginner investigation scenarios.

   **Deliverable:** Functional beginner academy.
2. **Phase 2 — Intermediate Forensics**

   Priority: P0
   - 14 intermediate courses.
   - Disk and filesystem simulator.
   - Browser and SQLite analysis.
   - Windows/Linux log analysis.
   - PCAP investigation.
   - Timeline reconstruction.
   - Seven intermediate scenarios.

   **Deliverable:** Complete practical forensic investigation workflow.
3. **Phase 3 — Advanced Forensics**

   Priority: P1
   - 16 advanced courses.
   - Memory forensics workbench.
   - Malware static-analysis laboratory.
   - Mobile evidence analysis.
   - Cloud and container forensics.
   - Firmware investigation.
   - Eight advanced scenarios.

   **Deliverable:** Specialized forensic investigation environment.
4. **Phase 4 — Expert Research**

   Priority: P1
   - 12 expert courses.
   - Python forensic development laboratory.
   - Custom parser development.
   - Ground-truth validation.
   - Advanced reporting.
   - Peer-review investigations.
   - Six expert scenarios.

   **Deliverable:** Expert-level research and investigation academy.
5. **Phase 5 — Professional Ecosystem**

   Priority: P2
   - Optional external tool integrations.
   - Advanced downloadable datasets.
   - Native analysis companion.
   - More investigation scenarios.
   - Cross-specialization learning paths.
   - Expanded practical credentials.

   **Deliverable:** Comprehensive digital forensics learning ecosystem.

## **16. Acceptance criteria**

The expansion is considered complete when the following conditions are satisfied.

### **Academy and curriculum**

- Four difficulty levels are implemented.
- All 52 courses are available.
- Every course has four lessons.
- Every course has checkpoints and examinations.
- All course IDs are unique.
- Prerequisites and specialist paths are valid.
- English and Indonesian content are supported.
- Existing VoltQuest courses remain functional.

### **Laboratory**

- Evidence manager supports multiple evidence artifacts.
- SHA-256 is calculated from actual file bytes.
- Evidence integrity verification works.
- Original evidence is protected.
- Chain-of-custody records are exportable.
- Hex viewer displays correct byte offsets.
- Metadata inspector reports actual fixture metadata.
- Timeline supports timezone normalization.
- SQLite laboratory supports real SQLite datasets within documented limits.
- Network analysis produces verifiable results.
- Findings reference specific evidence.
- Investigation reports can be exported.

### **Investigation system**

- All 26 scenarios have complete evidence packages.
- Every scenario has ground-truth expectations.
- Learners can save investigation progress.
- Investigation results survive reloads.
- Reports preserve evidence references.
- Scoring evaluates analytical quality.
- Invalid conclusions are identified.
- Scenario datasets are versioned and integrity-checked.

### **Engineering and quality**

- No arbitrary binary execution in the browser.
- Heavy parsing runs outside the main UI thread.
- Large datasets have memory and resource limits.
- Dataset fixtures have automated tests.
- Parser output is validated against ground truth.
- Existing `make check` passes.
- No existing course progress is lost.
- Responsive layouts work on desktop and mobile.

## **17. Suggested official references and learning resources**

The course authors should use primary documentation and established forensic research resources.

| Resource                                                                                               | Purpose                              |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| [NIST Digital Evidence](https://www.nist.gov/digital-evidence)                  | Digital evidence guidance            |
| [NIST Cybersecurity](https://www.nist.gov/cybersecurity)                        | Investigation and incident response  |
| [SWGDE](https://www.swgde.org/)                                                 | Forensic best practices and guidance |
| [The Sleuth Kit](https://www.sleuthkit.org/)                                    | Filesystem forensics                 |
| [Volatility 3](https://volatility3.readthedocs.io/)                             | Memory analysis                      |
| [Wireshark Documentation](https://www.wireshark.org/docs/)                      | Network investigation                |
| [Autopsy](https://www.autopsy.com/)                                             | Digital forensic investigation       |
| [ExifTool](https://exiftool.org/)                                               | Metadata extraction                  |
| [Plaso](https://plaso.readthedocs.io/)                                          | Timeline analysis                    |
| [Ghidra](https://ghidra-sre.org/)                                               | Reverse engineering                  |
| [NIST Mobile Threat Catalogue](https://pages.nist.gov/mobile-threat-catalogue/) | Mobile security research             |

Use these as references rather than claiming that VoltQuest's teaching models are equivalent to certified forensic tools or procedures.

## **18. Final product direction**

My strongest recommendation is to make Digital Forensics one of VoltQuest's major educational pillars rather than simply adding another course category.

The distinction should be:

| Existing VoltQuest capability    | Digital forensics expansion                                    |
| -------------------------------- | -------------------------------------------------------------- |
| Cybersecurity vulnerability labs | Evidence-based investigations                                  |
| PCB engineering simulator        | Firmware and embedded evidence analysis                        |
| Computer architecture            | Filesystem and memory internals                                |
| Networking courses               | Network packet investigation                                   |
| Programming courses              | Forensic scripting and parser development                      |
| AI agents                        | Optional AI-assisted evidence organization and report drafting |

### **Three features that deserve the highest development priority**

**1. Unified Forensic Workbench**

One environment for disk evidence, metadata, hashes, logs, timelines, and investigation reports. This is the foundation for the entire academy.

**2. Realistic Investigation Scenarios**

Learners should investigate incidents using interconnected evidence rather than simply answering questions about forensic terminology.

**3. Forensic Engineering Laboratory**

Let advanced learners write Python parsers, validate evidence, develop analysis tools, and investigate complex datasets.

**The most important architectural decision:** Build the evidence-management and investigation engine as a reusable foundation. Do not build ten isolated forensic simulators that each implement their own evidence storage, hashing, timeline, and reporting logic.

That reusable foundation will allow future VoltQuest expansions into incident response, malware research, threat intelligence, security operations, and forensic engineering without rebuilding the underlying platform.

*Implementation reference: [VoltQuest README](https://github.com/thirza258/voltquest), [Course architecture](https://github.com/thirza258/voltquest/blob/main/docs/COURSES.md), [Cybersecurity learning path](https://github.com/thirza258/voltquest/blob/main/docs/CYBERSECURITY.md), and [Module contracts](https://github.com/thirza258/voltquest/blob/main/docs/CONTRACTS.md).*

I recommend saving this as `docs/DIGITAL_FORENSICS_PRD.md` and treating Phase 1 as the first implementation milestone.
