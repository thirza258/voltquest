import { Link } from 'react-router-dom'
import content from '@content/pcb-engineering.json'
import { useI18n } from '../../i18n/index.jsx'
import ReadingTrack from '../courses/ReadingTrack.jsx'

function CourseLab({ course }) {
  const { t } = useI18n()
  return <div className="space-y-3 border-t border-line pt-5">
    <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Studio laboratory')}</p>
    <p className="text-sm leading-6 text-ink-secondary">{t('Open the PCB Engineering Studio for this course. The studio starts with a working LED circuit; replace or extend it with the parts named in the steps. ERC, DRC, simulation and the manufacturing package are the evidence for the challenge.')}</p>
    <div className="flex flex-wrap gap-2"><Link className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white" to={`/pcb?course=${encodeURIComponent(course.id)}`}>{t('Open the studio for this lab')}</Link><Link className="rounded-md border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700" to="/pcb-engineering">{t('All PCB courses')}</Link></div>
  </div>
}

const track = {
  base: '/pcb-engineering',
  courses: content.courses,
  reviewedAt: content.reviewedAt,
  tag: 'PCB Engineering',
  difficulties: ['Fundamental', 'Intermediate', 'Advanced'],
  haystack: 'pcb schematic netlist spice simulation layout routing trace via copper gerber excellon drc erc footprint soldermask silkscreen signal integrity power integrity thermal assembly esp32 battery iot manufacturing bom pick place',
  eyebrow: 'PCB Engineering · Design, simulate, validate and fabricate',
  title: 'PCB Engineering Studio Curriculum',
  intro: 'Progress from voltage and current through component selection, analog and digital design, schematic capture, simulation, placement and routing, design rules, signal and power integrity, and manufacturing. Every course ends in the studio: build a circuit, simulate it, lay it out, pass ERC/DRC and export a fabrication package.',
  metrics: '{courses} courses · {lessons} section checkpoints · {courses} studio labs · {exams} exams',
  continueLabel: 'Continue the PCB path',
  capstoneId: 'pcb-capstone',
  capstoneLabel: 'Jump to the PCB capstone',
  allLabel: 'All PCB courses',
  searchLabel: 'Search PCB courses',
  benchHref: '/pcb',
  benchLabel: 'Open the PCB studio',
  disclosure: 'The studio runs a deterministic browser MNA solver and a teaching two-/four-layer layout editor. It is not KiCad, ngspice, a fabricator DFM check or a hardware certification. Gerber, Excellon, BOM, pick-and-place, PDF and 3D outputs are generated and format-checked, but a real fabricator still reviews the design.',
  labNote: 'Work through the steps in the PCB Studio. When a step names KiCad, a field solver, a thermal calculator or a bench instrument, perform that part in that external tool; the studio covers the core schematic, simulation, layout, validation and export workflow. The checkboxes record your own progress; the studio’s ERC, DRC, simulation and export results are the real evidence.',
  langNote: 'PCB course narratives and questions are currently in English. Interface controls and learning rewards support Indonesian.',
  reviewedNote: 'PCB content reviewed on {date}. Equations use SI units; layout dimensions are shown in millimetres for readability.',
  Lab: CourseLab,
}

export default function PcbCoursesPage() { return <ReadingTrack track={track} /> }