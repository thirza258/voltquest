# Drone Engineering Lab

Open `/drone-lab`, or the sandbox bench `/sandbox?bench=drone-lab`; the 20-course track is `/drone-engineering`. The lab adds control, estimation,
mission, diagnostics and telemetry tools beside the existing Rotor Rising builder (`/sandbox?bench=drone`),
which remains the full 6-DOF/ESC/blackbox simulator. Read [ENGINEERING_STUDIO.md](ENGINEERING_STUDIO.md)
for the shared contracts and [ENGINEERING_STUDIO_PRD.md](ENGINEERING_STUDIO_PRD.md) for requirements.

## 1. Module map

| Module | Responsibility |
| --- | --- |
| `engine/drone-lab/control.js` | Cascaded PID model, anti-windup, presets, response metrics |
| `engine/drone-lab/sensorFusion.js` | IMU simulation, calibration, complementary, Madgwick, EKF |
| `engine/drone-lab/mission.js` | Mission schema, state machine, geofence/obstacles/failsafe/replay |
| `engine/drone-lab/faults.js` | 12 fault scenarios, feature extraction, rule-based diagnosis |
| `engine/drone-lab/telemetry.js` | Analysis, anomalies, event markers, CSV, comparison |
| `engine/drone-lab/hil.js` | Compatibility profiles, message contract, bench checklist |
| `features/drone-lab/DroneLabPage.jsx` | Seven-tab lab UI and local saved runs |
| `features/drone-lab/DroneCoursesPage.jsx` | Curriculum hub/course shell |

## 2. Why a separate reduced model

The existing `engine/drone/` is a detailed quad-X model with typed wiring, electrical/thermal
effects, firmware, gates and a blackbox. Reusing it for every tuning experiment would be slow and
would hide the control concept under full-system complexity. The lab therefore uses a documented
single-axis reduced model for PID teaching and separate reduced models for sensor estimation and
mission sequencing. It does **not** replace the full simulator, and it does not claim its results
transfer unchanged to the full model or a real aircraft.

## 3. Flight-controller laboratory

The plant is a rigid inertia with damping:

```
I·dω/dt = τ_motor + τ_disturbance − b·ω
dθ/dt   = ω
```

The outer angle loop produces a rate setpoint (`kpAngle`), clamped to `rateLimit`. The inner rate PID
produces torque. Torque saturation, first-order motor lag (`motorTau`), derivative filtering and
conditional-integration anti-windup are explicit. A disturbance pulse is injected at
`disturbanceAt`. `simulateTuning(params)` returns time, target, angle, rate, torque command, motor
torque and measurement arrays plus events and metrics.

Metrics: rise time (10–90%), settling time into a 2% band, overshoot, steady-state error, oscillation
count/standard deviation, disturbance peak and recovery, maximum rate and saturation percentage.
`explainTuning` returns why the response is sluggish, aggressive or unstable. Presets are Sluggish,
Balanced, Aggressive and Unstable (high gains with a slow motor response). Runs are deterministic for
the same seed.

## 4. Sensor fusion

`simulateImu` generates roll/pitch truth plus gyro (deg/s) and accelerometer (g) samples, with a
stationary lead-in for calibration, configurable noise/bias/vibration and an accelerometer-failure
mode. The accelerometer convention matches the Madgwick gravity model:
`ax=-sin(pitch), ay=sin(roll)cos(pitch), az=cos(roll)cos(pitch)`.

- `calibrate` estimates stationary gyro bias and accelerometer offset from the first window.
- `complementaryFilter` uses gyro integration corrected by the accelerometer angle.
- `madgwickFilter` is the 6-axis quaternion gradient filter from Madgwick's report.
- `kalmanFilter` is a two-state (angle, gyro bias) filter with a covariance update.
- `compareFusion` returns every estimate, RMSE/max/final error against truth and the calibration.

The accel-failure preset demonstrates that all filters remain finite but cannot correct drift without
a gravity reference. The lab does not model magnetometer yaw, vibration-induced aliasing, temperature
bias or a full EKF with 3-axis attitude.

## 5. Mission planner

`MISSION_STATES`: preflight, takeoff, navigation, waypointReached, paused, landing, completed, failed,
failsafe, returnToHome, emergencyLanding. `TRANSITIONS` documents the allowed edges. A mission holds
up to 24 waypoints (x, y, altitude, speed, hold), a geofence (radius, max/min altitude), up to 20
obstacles, battery minutes, wind and optional receiver-loss/pause/resume times.

`simulateMission` runs a deterministic mission-layer model: preflight checks, takeoff, waypoint
sequencing, holds, landing, pause/resume, receiver loss, GPS loss, geofence breach, obstacle
collision, battery drain, return-to-home and emergency landing. It returns the state timeline, planned
path, flown path, samples and metrics (completion, waypoints reached, duration, distance, battery,
failsafe reason, geofence/collision, event count). The mission path is planned vs flown; the chart
shows both.

The model is not the full flight dynamics, does not execute PX4/ArduPilot missions and does not
certify a real mission. A real mission needs a flight controller, a validated airframe, local
regulations and a site risk assessment.

## 6. Fault injection and diagnostics

Twelve faults: IMU bias, gyro noise, accelerometer failure, motor failure, ESC communication failure,
incorrect motor mapping, battery voltage sag, receiver signal loss, GPS signal loss, I2C failure,
excessive vibration and incorrect PID configuration. Each has a description, severity and
corrective action.

`simulateFaultRun` generates deterministic hover/attitude telemetry and applies one fault (or a
`corrected` run with no fault signature). `extractFeatures` derives observable evidence: signal/GPS
loss, bus errors, voltage/current, motor means/asymmetry/dropouts, gyro noise/high-frequency energy,
accelerometer health, attitude error/oscillation/crossings, yaw drift and vibration. `diagnose` ranks
rule matches from those features; `diagnosticReport` adds a root cause, confidence, evidence and
correction. The tests require every authored fault to be diagnosed as itself. This is a transparent
teaching classifier, not a production health-monitoring or manufacturer fault-code system.

## 7. Telemetry and blackbox analysis

`analyzeTelemetry` summarises sample rate, attitude error, voltage/current, motor saturation and
signal/GPS/bus health. `detectAnomalies` emits deduplicated event markers for attitude error, voltage
sag, over-current, motor saturation, receiver loss, GPS loss, I2C errors, missing barometer data and
vibration. `telemetryCsv` exports the full channel list; `compareFlights` compares two runs;
`eventMarkers` merges anomalies and explicit events. The UI provides a run selector, CSV/JSON export
and a multi-flight comparison. Saved runs are local to the browser (maximum 8, 800 samples each).

## 8. Hardware-in-the-loop

`HIL_ENABLED` is false. The browser does not open serial ports, send MAVLink or command motors. Four
explicit profiles (ESP32, ESP32-S3, PX4 SITL, ArduPilot SITL) list transport, rate, declared messages,
requirements and verification status. All have `verified: false`; PX4/ArduPilot are `contract-only`.
`validateHilMessage` checks message shape/units; `compatibilityCheck` returns contract-level
compatibility and always `realHardwareCompatible: false`. The bench checklist is a local record only.
Any real integration must happen in an external bridge with props off, a current-limited supply, a
clamped stand and independent verification. Simulator-only firmware helpers are not real flight
firmware.

## 9. Curriculum integration

The 20 drone courses are in `content/drone-engineering.json`, registered in the catalogue and
rendered on `ReadingTrack` at `/drone-engineering`. Each has three learning objectives, prerequisite knowledge, four checkpointed lessons, four guided
steps, a challenge, two sources and a five-question 80% exam. The course lab links to `/drone-lab`.
The catalogue is now 329 courses; the backend certificate/progress tests were updated accordingly.
The reusable assessment engine (`engine/engineering/assessment.js`) can score PID, mission,
diagnostic, failsafe and documentation evidence; the Assessment tab exposes it with the current lab
state.

## 10. Verification and limits

`frontend/src/engine/drone-lab/droneLab.test.js` (19 tests) covers PID stability/presets/anti-windup,
seeded repeatability, fusion RMSE/calibration/failure, mission completion/geofence/obstacle/receiver
loss/pause, all 12 diagnoses, telemetry anomalies/CSV/comparison and HIL contracts.
`droneLabUi.test.jsx` covers the main tabs. Not verified: real flight, real hardware, PX4/ArduPilot
SITL lockstep, ESC telemetry, GPS accuracy, frame vibration modes, control latency, cross-browser
performance or screen readers. Use manufacturer datasheets and local regulations for real aircraft.