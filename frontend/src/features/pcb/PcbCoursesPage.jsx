import { Link } from 'react-router-dom'
import content from '@content/pcb-engineering.json'
import { useI18n } from '../../i18n/index.jsx'
import ReadingTrack from '../courses/ReadingTrack.jsx'

const primaryLink = 'rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white'
const secondaryLink = 'rounded-md border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700'

/** Mechanical courses (21 to 36) use the studio as an equivalent circuit, as a board tool, or not at all. */
function labText(course, t) {
  if (course.studioLab === 'circuit') return t('Replace the starter LED circuit in the PCB Engineering Studio with the parts named in the steps. Voltage, current and resistance stand for the mechanical or thermal quantities given there. The studio solves that equivalent circuit; it does not simulate heat, force or vibration in the board itself.')
  if (course.studioLab === 'board') return t('Use the board, manufacturing and 3D tools of the PCB Engineering Studio for the steps that name it, and the downloadable calculator for the numbers. Component heights come from the footprint library; confirm the final fit in mechanical CAD.')
  if (course.studioLab === 'calculator') return t('This lab runs in the downloadable Python calculator below. The PCB Engineering Studio has no solver for this subject, so use it only where a step names it.')
  return t('Open the PCB Engineering Studio for this course. The studio starts with a working LED circuit; replace or extend it with the parts named in the steps. ERC, DRC, simulation and the manufacturing package are the evidence for the challenge.')
}

function CourseLab({ course }) {
  const { t } = useI18n()
  const calculatorFirst = course.studioLab === 'calculator'
  return <div className="space-y-3 border-t border-line pt-5">
    <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Studio laboratory')}</p>
    <p className="text-sm leading-6 text-ink-secondary">{labText(course, t)}</p>
    <div className="flex flex-wrap gap-2">
      {course.code && <a className={calculatorFirst ? primaryLink : secondaryLink} href="#source">{t('Get the calculator')}</a>}
      <Link className={calculatorFirst ? secondaryLink : primaryLink} to={`/pcb?course=${encodeURIComponent(course.id)}`}>{t('Open the studio for this lab')}</Link>
      <Link className={secondaryLink} to="/pcb-engineering">{t('All PCB courses')}</Link>
    </div>
  </div>
}

const mechanical = content.courses.filter(course => course.tags?.includes('mechanical engineering'))

function MechanicalPath() {
  const { t } = useI18n()
  const advanced = mechanical.filter(course => course.difficulty === 'Advanced').length
  return <section aria-labelledby="mechanical-path" className="mb-6 min-w-0 rounded-lg border border-line bg-white p-5 sm:p-6">
    <h2 id="mechanical-path" className="text-lg font-semibold">{t('Mechanical engineering for electronics')}</h2>
    <p className="mt-2 text-sm leading-6 text-ink-secondary">{t('{advanced} Advanced and {expert} Expert courses on what happens to a board outside the schematic: load, heat, tolerance, vibration, shock, fatigue and sealing. Each one includes a Python calculator that prints the results quoted in its lessons.', { advanced, expert: mechanical.length - advanced })}</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Link className={primaryLink} to={`/pcb-engineering/${mechanical[0].id}`}>{t('Start with board mechanics')}</Link>
      <Link className={secondaryLink} to="/pcb-engineering?q=mechanical+engineering">{t('Show the mechanical courses')}</Link>
      <Link className={secondaryLink} to="/pcb-engineering/pcb-mech-capstone">{t('Jump to the expert capstone')}</Link>
    </div>
  </section>
}

const track = {
  base: '/pcb-engineering',
  courses: content.courses,
  reviewedAt: content.reviewedAt,
  tag: 'PCB Engineering',
  difficulties: ['Fundamental', 'Intermediate', 'Advanced', 'Expert'],
  haystack: 'pcb schematic netlist spice simulation layout routing trace via copper gerber excellon drc erc footprint soldermask silkscreen signal integrity power integrity thermal assembly esp32 battery iot manufacturing bom pick place',
  eyebrow: 'PCB Engineering · Design, simulate, validate and fabricate',
  title: 'PCB Engineering Studio Curriculum',
  intro: 'Progress from voltage and current through component selection, analog and digital design, schematic capture, simulation, placement and routing, design rules, signal and power integrity, and manufacturing. Then treat the board as a mechanical product: stiffness, tolerances, enclosures, heat, vibration, shock, solder fatigue, flex and finite elements. Every course has a guided lab in the studio or in a downloadable calculator.',
  metrics: '{courses} courses · {lessons} section checkpoints · {courses} guided labs · {exams} exams',
  continueLabel: 'Continue the PCB path',
  capstoneId: 'pcb-capstone',
  capstoneLabel: 'Jump to the PCB capstone',
  allLabel: 'All PCB courses',
  searchLabel: 'Search PCB courses',
  benchHref: '/pcb',
  benchLabel: 'Open the PCB studio',
  disclosure: 'The studio runs a deterministic browser MNA solver and a teaching two-/four-layer layout editor. It is not KiCad, ngspice, a fabricator DFM check or a hardware certification. Gerber, Excellon, BOM, pick-and-place, PDF and 3D outputs are generated and format-checked, but a real fabricator still reviews the design.',
  labNote: 'Work through the steps in the PCB Studio, or in the downloadable calculator when a step says so. When a step names KiCad, a field solver, a thermal calculator or a bench instrument, perform that part in that external tool; the studio covers the core schematic, simulation, layout, validation and export workflow. The checkboxes record your own progress; the studio’s ERC, DRC, simulation and export results are the real evidence.',
  codeNote: 'Download this Python 3 program and run it with python3. It uses only the standard library, prints the results quoted in the lessons and ends with its own checks. VoltQuest does not run it in the browser.',
  langNote: 'PCB course narratives and questions are currently in English. Interface controls and learning rewards support Indonesian.',
  reviewedNote: 'PCB content reviewed on {date}. Equations use SI units; layout dimensions are shown in millimetres for readability.',
  hubExtra: <MechanicalPath />,
  Lab: CourseLab,
}

export default function PcbCoursesPage() { return <ReadingTrack track={track} /> }