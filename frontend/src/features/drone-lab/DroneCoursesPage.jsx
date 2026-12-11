import { Link } from 'react-router-dom'
import content from '@content/drone-engineering.json'
import { useI18n } from '../../i18n/index.jsx'
import ReadingTrack from '../courses/ReadingTrack.jsx'

function CourseLab() {
  const { t } = useI18n()
  return <div className="space-y-3 border-t border-line pt-5">
    <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{t('Studio laboratory')}</p>
    <p className="text-sm leading-6 text-ink-secondary">{t('Open the Drone Engineering Lab for this course. Use the PID, sensor, mission, diagnostics and telemetry tools named in the steps; save the experiment report and telemetry as the challenge evidence. The sandbox drone builder remains available for full assembly and flight.')}</p>
    <div className="flex flex-wrap gap-2"><Link className="rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white" to="/drone-lab">{t('Open the drone lab')}</Link><Link className="rounded-md border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700" to="/sandbox?bench=drone">{t('Open the full drone sandbox')}</Link><Link className="rounded-md border border-line px-4 py-2 text-sm font-semibold text-slate-700" to="/drone-engineering">{t('All drone courses')}</Link></div>
  </div>
}

const track = {
  base: '/drone-engineering',
  courses: content.courses,
  reviewedAt: content.reviewedAt,
  tag: 'Drone Engineering',
  difficulties: ['Fundamental', 'Intermediate', 'Advanced'],
  haystack: 'drone quadcopter multirotor frame motor propeller esc battery pid control mixer imu gyro accelerometer barometer receiver gps mission waypoint telemetry blackbox fault failsafe hil px4 ardupilot esp32 sensor fusion ekf madgwick',
  eyebrow: 'Drone Engineering · Build, tune, fly and diagnose',
  title: 'Drone Engineering Studio Curriculum',
  intro: 'Learn the complete quadcopter stack: frames, motors and propellers; ESC, battery and power distribution; ESP32 flight-controller architecture; IMU, barometer and receiver integration; 6-DOF flight dynamics; motor mixing; PID tuning; sensor fusion; mission planning; telemetry; fault diagnosis; failsafe and HIL contracts.',
  metrics: '{courses} courses · {lessons} section checkpoints · {courses} lab briefs · {exams} exams',
  continueLabel: 'Continue the drone path',
  capstoneId: 'drone-capstone',
  capstoneLabel: 'Jump to the drone capstone',
  allLabel: 'All drone courses',
  searchLabel: 'Search drone courses',
  benchHref: '/drone/lab',
  benchLabel: 'Open the drone engineering lab',
  disclosure: 'The lab is a deterministic teaching environment: a single-axis cascaded PID model, sensor-fusion filters, a mission-layer state machine and rule-based diagnostics. The full quadcopter physics and firmware remain in the Rotor Rising sandbox. Nothing here certifies real flight, real hardware or a real flight-controller configuration.',
  labNote: 'Work through the steps in the Drone Engineering Lab or the full Rotor Rising sandbox, whichever the step names. A step that names a bench instrument, a real flight controller or a future HIL adapter is external to both; do not mistake the teaching model for hardware. The checkboxes record your own progress; the lab’s response metrics, telemetry, mission events and diagnostic reports are the real evidence.',
  langNote: 'Drone course narratives and questions are currently in English. Interface controls and learning rewards support Indonesian.',
  reviewedNote: 'Drone content reviewed on {date}. The simulator is educational; use manufacturer datasheets and local regulations for real aircraft.',
  Lab: CourseLab,
}

export default function DroneCoursesPage() { return <ReadingTrack track={track} /> }