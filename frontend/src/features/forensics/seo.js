/**
 * Titles and descriptions of the academy pages that are not courses, shared by the prerendered metadata
 * (vite-prerender.js), the in-app title (ui/SeoManager.jsx) and the pages themselves. Course pages use their own
 * title and summary.
 */
export const FORENSICS_HUB_PAGE = {
  title: 'Learn Digital Forensics from Beginner to Expert — VoltQuest',
  description: 'Investigate fictional incidents with real file formats. Preserve evidence, read disks, logs, packets, databases, memory, mobile backups, cloud records and firmware, rebuild the timeline and write a report that others can check.',
}

export const FORENSICS_PAGES = {
  '/digital-forensics/beginner': {
    title: 'Beginner Digital Forensics — VoltQuest',
    description: 'Evidence, storage, filesystems, metadata, hashing, basic network traffic and the procedure of an investigation, from first principles.',
  },
  '/digital-forensics/intermediate': {
    title: 'Intermediate Digital Forensics — VoltQuest',
    description: 'Windows, Linux and macOS systems, disk images, deleted files, browsers, email, packet captures, logs, databases and timelines.',
  },
  '/digital-forensics/advanced': {
    title: 'Advanced Digital Forensics — VoltQuest',
    description: 'Memory, malware, reverse engineering, mobile devices, cloud, containers, virtual machines, firmware, filesystem internals and anti-forensics.',
  },
  '/digital-forensics/expert': {
    title: 'Expert Digital Forensics — VoltQuest',
    description: 'Acquisition engineering, artifact research, parser development and validation, evidence reliability, expert testimony and a research capstone.',
  },
  '/digital-forensics/tools': {
    title: 'Digital Forensics Tool Guides — VoltQuest',
    description: 'Twelve guides to established forensic tools: install them, open the same evidence as in the browser lab, compare the output and learn where the results differ.',
  },
  '/digital-forensics/python': {
    title: 'Forensic Python Lab — VoltQuest',
    description: 'Write parsers and checks in real Python in the browser: read evidence as bytes, handle damaged input and measure your results against known data.',
  },
  '/forensics-lab': {
    title: 'Digital Forensics Workbench — VoltQuest',
    description: 'Synthetic evidence in real file formats: verify hashes, work on copies, read disks, logs, packets, databases and memory, build a timeline and write a scored report.',
  },
}
