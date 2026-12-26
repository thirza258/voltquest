# VoltQuest — Module Contracts (v2, post-review)

All shapes are plain JS objects / JSON. Files are ES modules. Names below are **binding**: other packages import
exactly these exports from exactly these paths. Where a stub exists in the scaffold, keep the export names.

---------------------------------------------------------------------------------------------------------------
## 1. Identifiers & units

- Component ids: `c_<6 alnum>`; wire ids `w_<6>`; breadboard ids `bb1`, `bb2`. (`frontend/src/lib/ids.js` → `newId(prefix)`.) Quest content may use readable ids (`c_uno`, `c_led1`).
- **TerminalRef** (string): `"<ownerId>:<pinName>"`. Owner is a breadboard (`bb1:e12`, `bb1:TP7`) or a component (`c_ab12cd:anode`, `c_uno:D13`).
- **PinName** = `PinDef.name` (§2), e.g. `'D13'`, `'A0'`, `'GPIO4'`, `'5V'`, `'3V3'`, `'GND'`, `'VIN'`. **Every pin-keyed field in this document** — MCU footprint pin `id`s, TerminalRef pinName for MCU components, `pinNet`, `mcuPinVoltages`, `pinCurrents`, `dynamicState.mcuPins`, `burntPins`, every `pin` field in runtime messages, `SimState.mcuPins/tones`, Trace, `PeripheralBinding.pins` values, and every quest rule `pin`/`mcuPin`/`mcuPins` — is a PinName. Sketch pin numbers/aliases are converted by the runtime (`resolvePinNumber`) before anything is posted. Labels ('D4') and aliases ('T0') never appear in data.
- Ground: a board's ground pins are named `GND`, `GND2`, `GND3` (silkscreen order). The circuit engine merges all `kind:'ground'` pins into one net with fixed id `n_gnd` and label `'GND'` (the MNA reference). Quest selectors always write `{ "mcuPin": "GND" }`.
- World coordinates are px at zoom 1. **PITCH = 24 px** = 0.1 in. Export `PITCH` from `frontend/src/engine/components/breadboard.js`.
- Electrical units SI (V, A, Ω); UI formats mA/kΩ. Interpreter/runtime time = virtual **microseconds** (integer). Messages carry `t` = virtual µs.
- `registry` and `boards` parameters anywhere below are **module namespaces** (`import * as registry from 'engine/components/registry.js'`, `import * as boards from 'engine/boards/index.js'`); they are optional and default to those modules (they exist for test injection).

```js
/** @typedef Placement */ { anchor: { board: 'bb1', hole: 'e12' }, rotation?: 0|90|180|270 }   // mount:'board'
                        | { position: { x, y }, rotation?: 0|90|180|270 }                     // mount:'free'
```

---------------------------------------------------------------------------------------------------------------
## 2. Boards — `frontend/src/engine/boards/index.js` (package C)

```js
export const BOARDS = { uno, nano, esp32, esp32s3, raspberrypi4, raspberrypi5 }
export const BOARD_IDS = ['uno','nano','esp32','esp32s3','raspberrypi4','raspberrypi5']
export function getBoard(boardId) → BoardProfile
export function resolvePinNumber(board, n) → PinDef|null      // Arduino number → pin (Uno 14 → A0; ESP32 4 → GPIO4)
export function resolvePinName(board, nameOrAlias) → PinDef|null   // 'D13' | 'LED_BUILTIN' | 'A0' | 'T0' → pin
export function pinLabel(board, pinName) → string
```
```js
/** @typedef BoardProfile */
{
  id: 'uno', name: 'Arduino Uno R3', family: 'avr' | 'esp32' | 'raspberrypi', componentType: 'uno',
  vcc: 5 | 3.3, gpioMaxV: 5.5 | 3.6, adcBits: 10 | 12, intBits: 16 | 32, statementCostUs: 1 | 0.25,
  pinOutputResistance: 25 | 40, pinMaxSourceMa: 40, pullupOhms: 35000 | 45000, usbSupplyMaxMa: 500,
  ledBuiltin: 'D13' | 'GPIO2', i2c: { sda: 'A4', scl: 'A5' } | { sda: 'GPIO21', scl: 'GPIO22' } | { sda:'GPIO8', scl:'GPIO9' },
  pins: PinDef[],                    // ALL header pins incl. power, in silkscreen order (this order is also the MCU footprint pin order, §4.2)
  pwmDefault: { freqHz: 490 | 1000, bits: 8 },
  libraries: string[],               // headers available: uno/nano: ['Servo.h','LiquidCrystal_I2C.h','Wire.h','Adafruit_NeoPixel.h','DHT.h','Adafruit_SSD1306.h','Adafruit_GFX.h','Adafruit_BME280.h','Adafruit_Sensor.h'] ; esp32: those + ['WiFi.h','WebServer.h','PubSubClient.h','ESP32Servo.h']
  notes: string[]
}
/** @typedef PinDef */
{ name: PinName, label: string, kind: 'digital'|'analog'|'power'|'ground'|'other', number: number|null,
  aliases: string[], caps: ('digital'|'pwm'|'adc'|'dac'|'touch'|'input_only'|'i2c_sda'|'i2c_scl'|'interrupt'|'serial')[],
  adcChannel: number|null, touchChannel: number|null, dacChannel: number|null, volts: number|null, side: 'left'|'right'|'top'|'bottom', index: number }
```
**Uno** (free-mounted): top header left→right: `SCL, SDA, AREF, GND, D13, D12, D11, D10, D9, D8, D7, D6, D5, D4, D3, D2, D1, D0`; bottom header left→right: `IOREF, RESET, 3V3, 5V, GND2, GND3, VIN, A0, A1, A2, A3, A4, A5`. D3,D5,D6,D9,D10,D11 pwm; D2,D3 interrupt; A0–A5 numbers 14–19 (also digital); A4 i2c_sda, A5 i2c_scl; D0/D1 serial. `ledBuiltin='D13'`.
**Nano** (board-mounted, two rows of 15, second row dy=+6): row 1 (dy=0), dx 0..14: `D13, 3V3, AREF, A0, A1, A2, A3, A4, A5, A6, A7, 5V, RESET, GND, VIN`; row 2 (dy=6), dx 0..14: `D12, D11, D10, D9, D8, D7, D6, D5, D4, D3, D2, GND2, RESET2, D0, D1`. A6/A7 adc only.
**ESP32 DevKit V1** (board-mounted, 30 pins, two rows of 15, second row dy=+10): row 1 (dy=0), dx 0..14: `3V3, GND, GPIO15, GPIO2, GPIO4, GPIO16, GPIO17, GPIO5, GPIO18, GPIO19, GPIO21, GPIO3, GPIO1, GPIO22, GPIO23` (labels: 3V3, GND, D15, D2, D4, RX2, TX2, D5, D18, D19, D21, RX0, TX0, D22, D23); row 2 (dy=10), dx 0..14: `VIN, GND2, GPIO13, GPIO12, GPIO14, GPIO27, GPIO26, GPIO25, GPIO33, GPIO32, GPIO35, GPIO34, GPIO39, GPIO36, EN` (labels VIN, GND, D13, D12, D14, D27, D26, D25, D33, D32, D35, D34, VN, VP, EN). Touch: T0=GPIO4,T2=GPIO2,T3=GPIO15,T4=GPIO13,T5=GPIO12,T6=GPIO14,T7=GPIO27,T8=GPIO33,T9=GPIO32. ADC1 (usable with WiFi): 32,33,34,35,36,39; ADC2: 2,4,12,13,14,15,25,26,27. DAC 25,26. Input-only 34,35,36,39. GPIO1/3 serial. VIN volts 5 (USB-powered), 3V3 3.3. `ledBuiltin='GPIO2'`.
**ESP32-S3 DevKitC-1** (board-mounted, 44 pins, two rows of 22, dy=+10): row 1: `3V3, 3V3_2, RST, GPIO4, GPIO5, GPIO6, GPIO7, GPIO15, GPIO16, GPIO17, GPIO18, GPIO8, GPIO3, GPIO46, GPIO9, GPIO10, GPIO11, GPIO12, GPIO13, GPIO14, 5V, GND`; row 2: `GND2, GPIO43, GPIO44, GPIO1, GPIO2, GPIO42, GPIO41, GPIO40, GPIO39, GPIO38, GPIO37, GPIO36, GPIO35, GPIO0, GPIO45, GPIO48, GPIO47, GPIO21, GPIO20, GPIO19, GND3, GND4`. Touch T1–T14 = GPIO1–14; ADC 12-bit on GPIO1–20; no DAC; i2c sda GPIO8 scl GPIO9; `ledBuiltin='GPIO48'`; 5V volts 5.
Nano/ESP32 `5V`/`VIN` pins are `kind:'power'` with `volts: 5`; `3V3` volts 3.3.

---------------------------------------------------------------------------------------------------------------
## 3. Breadboard geometry — `frontend/src/engine/components/breadboard.js` (package C)

Long axis horizontal. Rows `1..N` left→right (N = 30 half, 63 full). Columns (letters) top→bottom `a b c d e` (upper block) and `f g h i j` (lower block). Rails: `TP` (red +) and `TN` (blue −) above; `BN` (blue −) and `BP` (red +) below.
Hole center (local px): `x = (1.5 + (row-1)) * PITCH`, `y = yIdx * PITCH`, `yIdx = {a:4,b:5,c:6,d:7,e:8, f:11,g:12,h:13,i:14,j:15}` (a→j = 11 pitches, as on real boards). Rails: `TP` yIdx 1, `TN` yIdx 2, `BN` yIdx 17, `BP` yIdx 18; rail holes in groups of 5 aligned to rows `2..6, 8..12, 14..18, …` (half: 5 groups = 25 holes/rail; full: 10 groups = 50); rail hole `k` (1-based) has the x of row `2 + 6*floor((k-1)/5) + ((k-1) % 5)`. Board size `width = (N + 2) * PITCH`, `height = 20 * PITCH`. Rails are electrically continuous along the whole board.
Strips: `"row<r>:upper"` (a–e), `"row<r>:lower"` (f–j), `"TP"`, `"TN"`, `"BN"`, `"BP"` (prefix with `<bb>:` when global).

```js
export const PITCH = 24
export const BREADBOARD_TYPES = { half: { rows: 30, tiePoints: 400 }, full: { rows: 63, tiePoints: 830 } }
export function boardSize(type) → { width, height }
export function boardHoles(type) → Hole[]            // memoized; Hole = { name:'e12'|'TP7', x, y, strip:'row12:upper'|'TP', kind:'main'|'rail', rail:'+'|'-'|null }
export function holeByName(type, name) → Hole|null
export function holeAt(type, localX, localY, tolerance = PITCH*0.45) → Hole|null
export function stripOf(type, holeName) → string
export function holesInStrip(type, strip) → Hole[]
export function layoutBreadboards(boardMode) → Breadboard[]    // 'half' → [bb1 half (0,0)]; 'full' → [bb1 full]; 'dual' → [bb1 half (0,0), bb2 half (0, 21*PITCH)]  (bb1 row j → bb2 row a = 10 pitches)
export function holeWorldPosition(doc, boardId, holeName) → {x,y}|null
export function terminalPosition(doc, terminalRef, registry?) → {x,y}|null   // holes AND component pins (uses registry.resolvePins)
export function holeAtWorld(doc, x, y, tolerance?) → { board: 'bb1', hole: Hole }|null
```

---------------------------------------------------------------------------------------------------------------
## 4. Circuit document & component registry (package C, consumed by everyone)

### 4.1 CircuitDoc (persisted JSON; `documentStore.doc`)
```js
{
  version: 1,
  boardMode: 'half' | 'full' | 'dual',
  breadboards: [ { id:'bb1', type:'half'|'full', x:0, y:0 }, ... ],   // = layoutBreadboards(boardMode)
  mcu: 'uno' | 'nano' | 'esp32' | 'esp32s3' | 'raspberrypi4' | 'raspberrypi5' | null,
  components: [ Component ],
  wires: [ { id:'w_x', from: TerminalRef, to: TerminalRef, color: 'red'|'black'|'yellow'|'green'|'blue'|'orange'|'white'|'purple' } ],
  meta: { name?: string }
}
/** @typedef Component */ { id, type, props: {...}, rotation: 0|90|180|270, anchor?: { board, hole }, position?: { x, y } }   // exactly one of anchor/position
```
At most one MCU component (category 'mcu'). Board-mounted components must have every footprint pin on a hole (canvas refuses invalid drops). Wires reference any TerminalRef; several wires may share a terminal.

### 4.2 Footprint geometry (binding for C, G1, G2, D)
- **Board mount**: origin `O` = world center of the anchor hole. Pin *i* world position = `O + R(rot)·(dx_i·PITCH, dy_i·PITCH)` with `R(0)(x,y)=(x,y)`, `R(90)(x,y)=(−y,x)`, `R(180)=(−x,−y)`, `R(270)=(y,−x)` (SVG screen convention, y down — identical to `rotate(rot)`). `footprint.pins[0]` is at `(0,0)` (the anchor pin). Un-rotated local body bbox = `[−PITCH/2, −PITCH/2] … [(width−0.5)·PITCH, (height−0.5)·PITCH]`; `componentBounds` = axis-aligned bbox of its 4 corners after `R(rot)`, translated by `O`.
- **Free mount**: `O` = `position` (top-left of the un-rotated body). Pins at `(dx_i·PITCH, dy_i·PITCH)` from `O` (fractional allowed, pin[0] need not be (0,0)); rotation about `O` with the same `R`; local bbox `[0,0] … [width·PITCH, height·PITCH]`.
- The renderer (§10) is mounted at `<g transform="translate(Ox,Oy) rotate(rot)">` and draws pin *i* at `(dx_i·PITCH, dy_i·PITCH)` — for both mounts.
- G1 validates drops/moves ONLY by building a candidate Component and calling `registry.resolvePins(candidate, doc).valid`.

### 4.3 Registry — `frontend/src/engine/components/registry.js`
```js
export const REGISTRY = { [type]: ComponentDef }
export function getDef(type) → ComponentDef
export function listDefs({ category?, board? } = {}) → ComponentDef[]
export function createComponent(type, placement: Placement, propsOverride?) → Component
export function resolvePins(component, doc) → { pins: { [pinId]: { terminal: TerminalRef, hole: TerminalRef|null, x, y } }, valid: boolean, invalidPins: string[] }
     // board mount: terminal === hole ref (`bb1:e12`) — the pin and the hole are the same electrical point; the engine also aliases `${comp.id}:${pinId}` onto the same net.
     // free mount: terminal = `${comp.id}:${pinId}`, hole = null.
export function pinPositions(component) → { [pinId]: { x, y } }        // world px (rotation applied), both mounts
export function componentBounds(component, doc) → { x, y, width, height }
export function defaultMcuPlacement(boardId, boardMode) → Placement    // uno → { position: { x: 0, y: -(504 + 2*PITCH) } } (above bb1); nano → { anchor:{board:'bb1', hole:'b1'} }; esp32 → half/full: { anchor:{board:'bb1', hole:'a1'} } ; dual: { anchor:{board:'bb1', hole:'j1'} }; esp32s3 same as esp32
export function describeValue(type, props) → string                    // '220 Ω', 'Red LED', '10 kΩ pot'
export function resistorBands(ohms) → [c1, c2, c3, 'gold']             // 4-band; 100 Ω..1 MΩ
export const RESISTOR_VALUES = [100,220,330,470,1000,2200,4700,10000,22000,47000,100000]
export const WIRE_COLORS = ['red','black','yellow','green','blue','orange','white','purple']   // hotkeys 1..5 = first five
```
```js
/** @typedef ComponentDef */
{
  type, name, category: 'mcu'|'output'|'input'|'passive'|'module', mount: 'board'|'free',
  recommendedBoards: BoardId[],                                     // grouping only, never blocks placement
  footprint: { pins: [ { id, label, dx, dy } ], width, height },     // pitch units; see §4.2
  props: { [key]: { type:'enum'|'number'|'boolean', label, options?, default, unit?, min?, max?, step?, format?: 'ohms' } },
  model: ModelElement[],                                            // §5.2 — every element names its pins by footprint pin id
  control: null | { kind:'momentary', field:'pressed' } | { kind:'knob', field:'value', min:0, max:1, default:0.5, label }
                | { kind:'slider', field, min, max, step, default, unit, label } | { kind:'toggle', field, label },
  peripheral: null | { protocol, roles: { [pinId]: Role }, i2cAddress?: number },   // §7.3
  learn: { summary, pinout: string[], tips: string[], formulas?: string[], pitfalls?: string[] },
  bom: { partName, catalogId }
}
```
**Required types, pin ids (binding for quest content) and footprints** (dx along rows/x, dy along columns/y):
| type | mount | pins (id@dx,dy) | props | model (§5.2) | control / peripheral |
| --- | --- | --- | --- | --- | --- |
| `uno` | free (27×21 pitch = 648×504 px) | ids = BOARDS.uno.pins[].name in that order; top header at dy=0.5, dx = 2.5 + i for i=0..17; bottom header at dy=20.5, dx = 8.5 + i for i=0..12 | — | mcu (engine adds sources/drivers) | — |
| `nano` | board (15×7) | ids = BOARDS.nano.pins[].name; row1 dy=0 dx 0..14, row2 dy=6 dx 0..14 | — | mcu | — |
| `esp32` | board (15×11) | ids = BOARDS.esp32.pins[].name; row1 dy=0, row2 dy=10 | — | mcu | — |
| `esp32s3` | board (22×11) | ids = BOARDS.esp32s3.pins[].name; row1 dy=0, row2 dy=10 | — | mcu | — |
| `resistor` | board (5×1) | p1@0,0 p2@4,0 | ohms (enum RESISTOR_VALUES, 220) | `[{kind:'resistor', pins:{a:'p1',b:'p2'}, ohms:'$props.ohms'}]` | — |
| `led` | board (2×1) | anode@0,0 cathode@1,0 | color (red/green/blue/yellow/white) | `[{kind:'diode', pins:{anode:'anode',cathode:'cathode'}, led:true, vf:'$color', rOn:'$color', ratedMa:20, maxMa:30}]` (vf/rOn by color: red 1.8/10, yellow 2.0/10, green 2.1/10, blue 2.7/20, white 2.8/20) | — |
| `rgb_led` | board (4×1) | r@0,0 cathode@1,0 g@2,0 b@3,0 | — | 3 diodes r/g/b → cathode (vf 1.8/2.1/2.7, rOn 10/10/20) | — |
| `capacitor` | board (2×1) | pos@0,0 neg@1,0 | uF (number, 100) | `[{kind:'capacitor', pins:{a:'pos',b:'neg'}}]` | — |
| `diode` | board (5×1) | anode@0,0 cathode@4,0 | — | diode vf 0.7 rOn 1 maxMa 1000 | — |
| `transistor_npn` | board (3×1) | e@0,0 b@1,0 c@2,0 | — | `[{kind:'npn', pins:{e:'e',b:'b',c:'c'}, beta:100}]` | — |
| `pushbutton` | board (3×2) | a1@0,0 a2@0,1 b1@2,0 b2@2,1 (a-group in row r, b-group in row r+2 — never the same strip) | — | `[{kind:'switch', pins:{a:'a1',b:'b1'}, closedWhen:{control:'pressed'}, rOn:0.1, bonds:[['a1','a2'],['b1','b2']]}]` | momentary pressed |
| `potentiometer` | board (3×1) | end1@0,0 wiper@1,0 end2@2,0 | ohms (10000) | `[{kind:'pot', pins:{end1:'end1',wiper:'wiper',end2:'end2'}, ohms:'$props.ohms', wiper:{control:'value'}}]` | knob value 0..1 |
| `ldr` | board (3×1) | p1@0,0 p2@2,0 | — | `[{kind:'resistor', pins:{a:'p1',b:'p2'}, ohms:{fromControl:'lightLevel', curve:'ldr'}}]` (0 % → 200 kΩ, 100 % → 1 kΩ, log) | slider lightLevel 0..100 % (default 60) |
| `buzzer` | board (3×1) | pos@0,0 neg@2,0 | — | resistor 1 kΩ | peripheral buzzer roles {pos:'signal', neg:'gnd'} |
| `servo` | board (3×1) | signal@0,0 vcc@1,0 gnd@2,0 | — | `[{kind:'module_power', pins:{vcc:'vcc',gnd:'gnd'}, minV:4.5}]` | peripheral servo {signal, vcc, gnd} |
| `lcd16x2_i2c` | board (4×1) | gnd@0,0 vcc@1,0 sda@2,0 scl@3,0 | addr (0x27) | module_power minV 4.5 | peripheral lcd_i2c {sda, scl, vcc, gnd} |
| `oled_ssd1306` | board (4×1) | vcc@0,0 gnd@1,0 scl@2,0 sda@3,0 | addr (0x3C) | module_power minV 3.0 | peripheral oled_i2c |
| `seven_segment` | board (5×4) | top dy=0: seg_g@0 seg_f@1 com@2 seg_a@3 seg_b@4; bottom dy=3: seg_e@0 seg_d@1 com2@2 seg_c@3 seg_dp@4 | — | 8 diodes `{anode: seg_x, cathode:'com'}` (vf 1.8, rOn 10, ratedMa 20, maxMa 30) + `bonds:[['com','com2']]` | — (componentStates.segments) |
| `neopixel_ring` | board (3×1) | din@0,0 vcc@1,0 gnd@2,0 | count (12) | module_power minV 4.5 | peripheral neopixel {din:'din'} |
| `ultrasonic_hcsr04` | board (4×1) | vcc@0,0 trig@1,0 echo@2,0 gnd@3,0 | — | module_power minV 4.5 + `{kind:'logic_out', pins:{out:'echo'}, highV:'vcc', rOut:50, level:{moduleOutput:'echo'}}` | slider distanceCm 2..400 (default 50); peripheral ultrasonic {trig, echo} |
| `pir` | board (3×1) | vcc@0,0 out@1,0 gnd@2,0 | — | module_power minV 4.5 + logic_out {out:'out'} highV 3.3 level {moduleOutput:'out'} | toggle motion; peripheral pir {out:'signal'} |
| `dht22` | board (3×1) | vcc@0,0 data@1,0 gnd@2,0 | — | module_power minV 3.0 + logic_out {out:'data'} highV 'vcc' level {moduleOutput:'data'} | sliders temperatureC −10..50 (24.5), humidity 0..100 (55); peripheral dht {data} |
| `bme280` | board (4×1) | vin@0,0 gnd@1,0 scl@2,0 sda@3,0 | addr (0x76) | module_power minV 3.0 | sliders temperatureC, pressureHpa 950..1050 (1013), humidity; peripheral bme280_i2c |
| `touch_pad` | board (1×2) | pad@0,0 | — | none (high-Z) | toggle touched; peripheral touch {pad:'signal'} |
| `level_shifter` | board (6×4) | top dy=0: hv@0 hv1@1 hv2@2 hv3@3 hv4@4 gnd_h@5; bottom dy=3: lv@0 lv1@1 lv2@2 lv3@3 lv4@4 gnd_l@5 | — | `[{kind:'level_shifter', pins:{hv:'hv',lv:'lv',gnd_h:'gnd_h',gnd_l:'gnd_l'}, channels:[['hv1','lv1'],['hv2','lv2'],['hv3','lv3'],['hv4','lv4']]}]` | — |
| `relay_5v` | board (6×1) | vcc@0,0 gnd@1,0 in@2,0 com@3,0 no@4,0 nc@5,0 | — | module_power minV 4.5 + `{kind:'switch', pins:{a:'com',b:'no'}, closedWhen:{relayOn:true}}` + `{kind:'switch', pins:{a:'com',b:'nc'}, closedWhen:{relayOn:false}}`; relayOn = powered && V(in)−V(gnd) > 0.6·Vmodule | — (componentStates.state on/off) |
| `dc_motor` | board (3×1) | p1@0,0 p2@2,0 | — | resistor 20 Ω, maxMa 1000 | — (spins ∝ current) |
Wire endpoints in content use these pin ids (`c_r1:p1`). Standard footprints above are what quest solutions assume.
**Invariant** (registry test): for every `mount:'board'` def, no two pins belonging to different internal groups (different model elements' terminals, or different `bonds` groups) may resolve to the same breadboard strip at any valid anchor/rotation.

### 4.4 Catalog — `content/catalog.json` (package B writes; C & backend read)
`{ "<catalogId>": { "name", "unitPriceUsd", "vendors": [ { "name", "url" } ], "notes" } }` with ids: `resistor_<ohms>` for every RESISTOR_VALUES entry, `led_<color>`, `rgb_led`, `capacitor`, `diode_1n4007`, `transistor_2n2222`, `pushbutton`, `potentiometer_10k`, `ldr`, `buzzer`, `servo_sg90`, `lcd16x2_i2c`, `oled_ssd1306`, `seven_segment`, `neopixel_ring_12`, `hcsr04`, `pir`, `dht22`, `bme280`, `touch_pad`, `level_shifter`, `relay_5v`, `dc_motor`, `arduino_uno`, `arduino_nano`, `esp32_devkit_v1`, `esp32_s3`, `breadboard_half`, `breadboard_full`, `jumper_wires`.

### 4.5 Cosmetics — `content/cosmetics.json`
`{ "skins": [ { "id":"classic","name":"Classic","unlockLevel":1,"description" }, { "id":"mint",…,"unlockLevel":3 }, { "id":"slate",…,"unlockLevel":6 } ], "wirePalettes": [ { "id":"standard","unlockLevel":1 }, { "id":"neon","unlockLevel":4 } ] }`. Unlocked when `unlockLevel <= player.level`.

---------------------------------------------------------------------------------------------------------------
## 5. Circuit engine — `frontend/src/engine/circuit/index.js` (package D)

```js
export function compileCircuit(doc, registry?, boards?) → CompiledCircuit
export function evaluateCircuit(compiled, dynamicState) → Evaluation
export function findPath(compiled, fromTerminal, toTerminal, opts?) → { nets: netId[], components: [{ id, type, props }] } | null
export function describeNet(compiled, netId) → { id, label, terminals, componentPins: [{componentId, pinId}] }
export function terminalsOfComponent(compiled, componentId) → { [pinId]: netId }
```
### 5.1 CompiledCircuit
```js
{ nets: [ { id, terminals: TerminalRef[], label: 'GND'|'5V'|'3V3'|'VIN'|PinName|null } ],   // n_gnd always exists when an MCU is present; power labels win over pin names
  terminalToNet: { [TerminalRef]: netId },        // holes, `${comp}:${pin}` aliases, MCU pins
  mcu: null | { componentId, board: BoardProfile, pinNet: { [PinName]: netId } },
  elements: Element[],                            // static elements from registry models (pins resolved to netIds)
  peripheralMap: PeripheralBinding[],             // §7.3
  issues: [ { code: 'no_mcu'|'unplaced_pin'|'vcc_gnd_short'|'floating_component', message, componentIds?, terminals?, severity } ] }
```
### 5.2 Model elements (`def.model[]` → `Element`s). Every element names footprint pin ids under `pins`.
```
{ kind:'resistor', pins:{a,b}, ohms: number | { fromControl:'lightLevel', curve:'ldr' } | '$props.ohms' }
{ kind:'diode', pins:{anode,cathode}, vf, rOn, ratedMa, maxMa, led?: true }      // LED vf/rOn by color: red 1.8/10, yellow 2.0/10, green 2.1/10, blue 2.7/20, white 2.8/20 (low-current knee values so LEDs light on 3.3 V boards). PWL: off = open, on = Vf source + rOn. Blow when iMa >= maxMa.
{ kind:'switch', pins:{a,b}, closedWhen: { control:'pressed' } | { relayOn: true|false }, rOn: 0.1, bonds?: [[pinId,pinId],...] }   // closed = rOn (0.1 Ω), open = absent; bonds = permanently joined pins
{ kind:'pot', pins:{end1,wiper,end2}, ohms, wiper: { control:'value' } }         // end1–wiper = max(ohms*(1−w), 1); wiper–end2 = max(ohms*w, 1). No element may contribute more than 1e3 S.
{ kind:'capacitor', pins:{a,b} }                                                   // DC open (info warning 'dc_only' once)
{ kind:'npn', pins:{e,b,c}, beta:100, vbeOn:0.7, vceSat:0.2, maxMa:800 }          // three-region: off (open) / active (B–E: 0.7 V + 10 Ω; Ic = beta·Ib current source, Ic ≥ 0) / saturated (B–E as above; C–E: 0.2 V source + 1 Ω, Ic clamped ≥ 0)
{ kind:'logic_out', pins:{out}, highV: number | 'vcc', rOut:50, level: { moduleOutput: pinId } }   // 'vcc' = operating-point voltage of the module's vcc net (0 when unpowered → high-Z); level from dynamicState.moduleOutputs[componentId][pinId]. hcsr04.echo highV 'vcc'; pir.out 3.3; dht22.data 'vcc'.
{ kind:'module_power', pins:{vcc,gnd}, minV }                                     // powered = V(vcc)−V(gnd) ≥ minV; no current draw
{ kind:'level_shifter', pins:{hv,lv,gnd_h,gnd_l}, channels:[[hvPin,lvPin],...] }  // two-pass: pass 1 — each channel side has a 10 kΩ pull-up to its own reference (hv / lv) and no driver; pass 2 — a side that pass 1 shows < 0.3·V(ref) (externally driven LOW) drives the opposite side LOW through 50 Ω; otherwise both sides idle HIGH via their pull-ups (a 5 V HIGH on HVn appears as V(lv) on LVn). Unpowered (hv or lv < 1 V) → channels open + 'unpowered_module'. Shifter outputs are never forced in the stress solve.
MCU (added by the engine when dynamicState.powered): power pins → { kind:'power_source', volts, rSeries: 0.1 } to n_gnd; GPIO by mcuPins[pin].mode:
   'output' → Thevenin V = level ? vcc : 0, R = board.pinOutputResistance; 'pwm' → discrete-state averaging (below); 'dac' → V = value; 'input' → none (high-Z);
   'input_pullup' → pullupOhms to vcc; 'input_pulldown' → pullupOhms to GND. Burnt pins → high-Z regardless of mode.
```
Every net gets `gmin = 1e-12` S to ground. A net with no path to any source or pull is `floating`.
**PWM**: for k ≤ 3 PWM pins enumerate the 2^k HIGH/LOW combinations (each pin at vcc or 0 through pinOutputResistance), weight each solve by Π duty_i / (1−duty_i), and report time-averaged node voltages and currents (brightness from I_avg); `overcurrent_*` and blow use the worst case (all HIGH). For k > 3: per-pin two-solve `I_avg = d·I_HIGH + (1−d)·I_LOW` with other PWM pins at their average voltage. `mcuPinVoltages` for PWM pins are averages.
**PWL iteration**: state vector s (diode off|on; npn off|active|sat) warm-started from the previous evaluation (all-off on the first solve). Loop ≤ 64: solve the linear system; violations: diode off & Vak > vf → on; diode on & I < 0 → off; npn off & Vbe > 0.7 → active; active & Vce < 0.2 → sat; sat & (Ic > β·Ib or Ic < 0) → active; active/sat & Ib ≤ 0 → off. Flip only the single largest violator per iteration; keep visited state vectors; on revisit or cap return the solution with the smallest total violation, `converged:false`, and warning `solver_unstable`.
### 5.3 dynamicState
```js
{ powered: boolean,                                                 // false → no sources/drivers at all (nets 0 V; only structural issues/warnings)
  mcuPins: { [PinName]: { mode:'input'|'input_pullup'|'input_pulldown'|'output'|'pwm'|'dac', level:0|1, duty:0..1, value: volts } },   // unlisted pins = 'input'
  controls: { [componentId]: { pressed?, value?, lightLevel?, distanceCm?, temperatureC?, humidity?, pressureHpa?, motion?, touched? } },
  damaged: { [componentId]: true }, burntPins: { [PinName]: true },
  moduleOutputs: { [componentId]: { [pinId]: 0|1 } } }              // derived by the controller (§8): pir.out = motion?1:0; dht22.data = 1 (idle high); hcsr04.echo = 0; absent → 0
```
### 5.4 Evaluation
```js
{ ok, converged, nodeVoltages: { [netId]: V }, mcuPinVoltages: { [PinName]: V }, supplyCurrentA,
  componentStates: { [componentId]: { voltage, current, power, brightness: 0..1, state: 'ok'|'blown'|'on'|'off', powered?: bool, segments?: { [segPinId]: bool }, channels?: { r, g, b }, warnings: string[] } },
  pinCurrents: { [PinName]: A },   // positive = sourcing
  warnings: Warning[], events: Event[] }
/** Warning */ { code, message, hint, componentIds?, pinNames?, terminals?, severity:'error'|'warning'|'info' }
/** Event */ { type:'blow', componentId, reason:'overcurrent', currentMa } | { type:'burnt_pin', pinName, volts } | { type:'short' }
```
brightness for LEDs = `min(1, iMa / ratedMa) ** 0.5` with iMa = current·1000 (0 when blown or iMa < 0.1): 220 Ω from a 5 V pin → 12.5 mA → 0.79; 1 kΩ → 3.2 mA → 0.40; ESP32 + 220 Ω blue → 2.2 mA → 0.33. Learn-card formula: `I = (Vsrc − Vf) / (R + Rpin + rOn)`. Warning codes (exact): `solver_unstable`, `divider_too_weak`, `short_circuit`, `power_overload`, `overcurrent_component`, `overcurrent_pin`, `overvoltage_gpio`, `floating_input`, `no_ground`, `unpowered_module`, `reverse_led`, `led_no_resistor`, `adc2_wifi` (from runtime, not D), `input_only_pin` (runtime), `dc_only`.
Overvoltage uses **two solves**: operating point, then a stress solve with every `logic_out` whose resolved highV > board.gpioMaxV forced HIGH (never shifter outputs); any ESP32 GPIO net > `gpioMaxV` in either → `overvoltage_gpio` + `burnt_pin` event. Damage is sticky via dynamicState (controller adds events → re-evaluates).
Expected numbers (tests): 5V→LED(red) direct→GND: (5−1.8)/(10+0.1) ≈ 317 mA → blow; 5V→220Ω→LED→GND: ≈ 13.9 mA; D13(HIGH, 25 Ω)→220Ω→LED: ≈ 12.5 mA; D13→LED direct: ≈ 91 mA → blow + overcurrent_pin; 5V→1kΩ→node→2.2kΩ→GND: 3.44 V (from an HC-SR04 echo with rOut 50: 3.38 V; safe for ESP32 < 3.6); ESP32 GPIO wired to VIN: burnt; red LED direct on an ESP32 GPIO (3.3−1.8)/(40+10) = 30.0 mA → blows (>= maxMa).
### 5.5 findPath
`findPath(compiled, from, to, { through: [{ type, props? }], exact?: false, maxHops: 6 })` — BFS across two-terminal edges: resistor, led/diode (each rgb/7-seg anode→cathode is an edge), switch (regardless of state), capacitor, ldr, buzzer, dc_motor, pot end↔wiper and end↔end; returns the first path whose component sequence contains `through` in order (extra components allowed unless `exact`).

---------------------------------------------------------------------------------------------------------------
## 6. Interpreter core — `frontend/src/engine/interpreter/index.js` (package E1)

```js
export function compile(source, { intBits }) → { ok, program?, errors: Diagnostic[], warnings: Diagnostic[], includes: string[], macros: {}, classesUsed: string[], globalsUsed: string[] }
export function createVM(program, host) → VM
export function formatValue(value, type, base?) → string      // char → character, float → 2 decimals (or `base` digits), ints DEC/HEX/OCT/BIN (base 10/16/8/2), bool → 1/0, String → text, object → obj.__toString?.() ?? '[object]'
```
Language subset: comments; `#include` (recorded); object-like `#define`; `#ifdef/#ifndef/#if defined()/#else/#endif/#undef`; types `void bool boolean char byte word int unsigned int short long unsigned long float double uint8_t int8_t uint16_t int16_t uint32_t int32_t size_t String`, `const static volatile unsigned`; `T*`/`const T*` parameter and variable types (treated as array/String values); 1-D/2-D arrays with initializers + `sizeof`; block scoping; functions in any order (hoisted), prototypes accepted, recursion; `if/else for while do…while switch/case/default break continue return`; all C operators incl. ternary, comma, compound assignment, bitwise/shifts; C-style and functional casts (`int(x)`, `String(x)`, `String(x, HEX)`, `String(f, decimals)`); string/char literals with escapes; raw string literals `R"delim(...)delim"`; `PROGMEM` and `F(x)` as no-ops; lambdas `[](){…}`/`[&](){…}` (by reference) and `[=](){…}` (by value snapshot); function names as values; object declarations `Ident name(args);`/`Ident name;` for classes in `host.classes`; member call `obj.method(args)`; basic `struct` and `enum`.
Integer semantics: the result of every arithmetic/bitwise operator (`+ - * / % << >> ~` unary −, compound assignment, `++/--`) wraps to the static result type's width (8-bit types promote to int per C rules) AND numbers wrap on store per declared type (`int` = intBits signed, `long` 32 signed, `unsigned int` intBits unsigned, `unsigned long` 32 unsigned, `byte/uint8_t/char` 0..255, int16_t/uint16_t, int32_t/uint32_t, `bool` 0/1). Integer/integer division truncates; `%` on ints; division by zero → runtime error. Static expression types (literals, declarations, return types, operator rules) are exposed as `ctx.argTypes`.
**String is language-level (E1)**: JS primitive strings; `+` concatenation with numbers/chars (formatted like Arduino: float 2 decimals, char as character), and ALL String methods (`length charAt indexOf lastIndexOf substring toInt toFloat equals equalsIgnoreCase toUpperCase toLowerCase trim startsWith endsWith replace concat c_str compareTo isEmpty remove setCharAt reserve`) are implemented by E1 in `values.js`.
```js
/** host */ { intBits, statementCostUs, natives: { [fn]: NativeFn }, globals: { [name]: any }, classes: { [className]: NativeClass }, onError(err) }
/** NativeFn */ ((args, ctx) => any|Generator) | { fn: (args, ctx) => any|Generator, returns: CType, params?: CType[] }     // CType ∈ the §6 type list; plain functions have unknown return type → fallback formatting: Number.isInteger(v) ? integer : 2 decimals, never char
/** NativeClass */ { construct: (args, ctx) => object /* with __class */, methods: { [name]: NativeFn }, fields?: (self) => object }
// IMPORTANT (as implemented): a class method's NativeFn is invoked as `fn.call(self, args, ctx)` — i.e. the
// signature is `(args, ctx)`, exactly like a global native, with the receiver available as `this` and as
// `ctx.self`. Do NOT write `(self, args, ctx)`. `ctx.argTypes` are the static types of `args`.
/** NativeCtx */ { vm, argTypes: string[], now(): µs, sleep(us): Yield, invoke(callable, args): Generator, line }
/** VM */ { start(), step(maxStatements) → { status:'running'|'sleeping'|'halted'|'error', wakeAtUs?, error?:{message,line} }, now(), advanceTo(us), call(callable, args) → { status, value?, error? } /* run to completion at a safe point */, getGlobal(name), setGlobal(name, v), halted, lastLine }
```
Yields: `{type:'sleep', untilUs}` and `{type:'tick'}` (at least every 64 statements). `step` never exceeds `maxStatements`. Virtual time is an integer: keep a statement counter and `now = floor(count × statementCostUs) + sleeps`; all `t` fields are integers. Tests must include: `int a = 40; Serial.println(a * 1000);` → -25536 on intBits 16 (40000 on 32); `long big = 1000 * 1000;` → 16960 on 16 (1000000 on 32); `float f = 3.0; Serial.print(f)` → "3.00"; `char c = 65; Serial.print(c)` → "A". Missing `setup`/`loop` → compile error. Runtime errors carry the line. Performance ≥ 2 M statements/s in Node.

---------------------------------------------------------------------------------------------------------------
## 7. Runtime (Arduino API + libraries) — `frontend/src/engine/runtime/index.js` (package E2)

```js
export function createRuntime({ board: BoardProfile, post, realtime = true, now? }) → Runtime
/** Runtime */ { load(source) → { ok, errors, warnings }, start(), stop(), reset(), handle(msg), advance(ms) /* realtime:false only, synchronous */, getPinStates(), getSnapshot() }
```
`load()` cross-checks `compile().includes/classesUsed/globalsUsed` against `board.libraries` and emits: `"'<Class>' does not name a type; did you forget #include <X.h>?"` and, for avr boards, `"'WiFi' was not declared in this scope — WiFi.h is not available on Arduino Uno"` (same for WebServer/PubSubClient/touchRead/ledc*).
Raspberry Pi extension: `board.language === 'python'` selects the restricted Python GPIO frontend
and adapters documented in `RASPBERRY_PI.md`. Its header model, approximation limits, supported
syntax, source-line mapping and persistence requirements are binding additions to §2/§4/§7.
Other profiles default to Arduino C++. Raspberry Pi has `adcBits: 0`, `ledBuiltin: null`, no
Arduino libraries, and software PWM. `getSnapshot()` includes `status`, `error`, `millis`,
`running`, `tones` and `wifi`; `getPinStates()` returns detached copies.

### 7.1 Inbound (main → worker)
```js
{ type:'load', source, board: BoardId } | { type:'start' } | { type:'stop' } | { type:'reset' }
{ type:'env', digital: { [PinName]: 0|1 }, analog: { [PinName]: volts }, touch: { [PinName]: number }, peripherals: { [componentId]: {...controls} }, peripheralMap: PeripheralBinding[], wifiAllowed: boolean }
{ type:'serialInput', text } | { type:'httpRequest', id, method, path, body?, headers? } | { type:'mqttInbound', topic, payload }
```
### 7.2 Outbound (worker → main); every message has `t` (virtual µs at post time)
```js
{ type:'compiled', ok, errors, warnings }
{ type:'status', status:'running'|'stopped'|'halted'|'error', error? }
{ type:'pins', changes: [ { t, pin, mode?, level?, duty?, freq?, value? } ] }   // ONE entry per actual change, in execution order, each with its own t (a write to the current level produces no entry); at most one 'pins' message per 4 ms slice
{ type:'read', reads: [ { t, kind:'analog'|'touch', pin, value } ] }              // every analogRead/touchRead call (batched per slice)
{ type:'serial', text } | { type:'serialBegin', baud }
{ type:'tone', pin, freq }                                                        // 0 = noTone
{ type:'peripheral', componentId: string|null, protocol, data }                   // worker resolves componentId via env.peripheralMap (null when unbound → controller logs once and drops). data: servo {angle}; lcd_i2c {lines:[..], backlight}; oled_i2c {width:128,height:64, pixels: number[] /* 1024 bytes, SSD1306 page layout */}; neopixel {pixels:[[r,g,b],…], brightness}
{ type:'wifi', status:'idle'|'connecting'|'connected'|'failed'|'ap', ssid, ip, rssi, mode }
{ type:'http', event:'serverStarted'|'route', port, routes: string[] } | { type:'httpResponse', id, status, contentType, headers: {}, body }
{ type:'mqtt', event:'connect'|'disconnect'|'publish'|'subscribe'|'deliver', host?, topic?, payload?, clientId?, ok? }
{ type:'interrupt', pin, mode } | { type:'tick', millis } | { type:'log', level:'info'|'warn', code?: 'adc2_wifi'|'input_only_pin'|'unbound_device'|..., message }
```
### 7.3 PeripheralBinding (produced by D; sent to the worker inside `env`)
```js
{ componentId, type, protocol, pins: { [role]: PinName|null }, powered: boolean, i2cAddress?: number, props: {} }
```
Role table (binding): servo → `signal`; buzzer → `signal` (pos); touch → `signal` (pad); pir → `signal` (out); neopixel → `din`; dht → `data`; ultrasonic → `trig`, `echo`; lcd_i2c / oled_i2c / bme280_i2c → `sda`, `scl` + `i2cAddress`. Power roles `vcc`/`gnd` → `powered`. Binding rule: for each role pin search `findPath(rolePin, mcuPin, { maxHops: 2 })` across resistors and level_shifter channels (0 hops = same net). Module INPUT roles (signal, din, trig, in, sda, scl) bind to the MCU pin reached. Module OUTPUT roles (echo, out, data) are confirmed electrically: force that logic_out HIGH (stress solve) and bind to the input-mode MCU pin whose net rises ≥ 0.6·vcc and falls ≤ 0.3·vcc when forced LOW (1 kΩ/2.2 kΩ divider → 3.38 V ✓; a 10 kΩ/1 kΩ divider → 0.45 V → unbound + warning `divider_too_weak`). `dc_motor`, `seven_segment`, `relay_5v`, `level_shifter` produce no binding. Libraries find devices by pin (`Servo.attach(9)` → binding with `pins.signal === resolvePinNumber(9).name`) or by I2C address (sda/scl on the board's `i2c` pins and matching address). Unbound/unpowered → calls still run, one `log` warn, sensors return error values (DHT → NaN; BME `begin()` → false; LCD/OLED/NeoPixel draw nothing).
### 7.4 API surface — required
Core: `pinMode digitalWrite digitalRead analogRead analogWrite analogReadResolution analogWriteResolution delay delayMicroseconds millis micros tone noTone pulseIn map constrain min max abs pow sqrt sq round floor ceil sin cos tan random randomSeed bit bitRead bitWrite bitSet bitClear lowByte highByte isDigit isAlpha isSpace attachInterrupt detachInterrupt digitalPinToInterrupt interrupts noInterrupts yield`; constants `HIGH LOW INPUT OUTPUT INPUT_PULLUP INPUT_PULLDOWN LED_BUILTIN A0..A7 T0..T9 PI HALF_PI TWO_PI DEG_TO_RAD RAD_TO_DEG RISING FALLING CHANGE DEC HEX OCT BIN`.
`Serial` (`begin print println write available read peek readString readStringUntil parseInt parseFloat flush setTimeout`, `printf` on the esp32 family) — printing via `formatValue`. `Serial.begin` posts `serialBegin`. **UART timing**: a 64-byte TX FIFO drained at 10 bits/baud per byte (1.04 ms/char at 9600, 87 µs at 115200; default 9600 when begin was never called); print/write enqueue and `yield ctx.sleep` only while the FIFO is full — so print-heavy loops run at realistic speed. `serial` messages are coalesced per slice into one text chunk. Also `snprintf sprintf dtostrf itoa` writing into `char[]` buffers (char arrays coerce to String when passed to natives), `WiFiClient.print/println`.
Libraries: `Servo`, `LiquidCrystal_I2C`, `Wire` (no-op), `Adafruit_NeoPixel`, `DHT` (+ constants DHT11/DHT22), `Adafruit_BME280`, `Adafruit_SSD1306` (+ `Adafruit_GFX` colours `WHITE BLACK SSD1306_WHITE`), `WiFi` (+ WL_* / WIFI_* constants), `WebServer(port)` (`on(path, handler)`, `on(path, method, handler)`, `onNotFound`, `begin`, `handleClient`, `send(code, type, body)`, `sendHeader(name, value)`, `setContentLength` no-op, `arg`, `argName`, `args`, `hasArg`, `uri`, `method`, `client`), `HTTP_GET HTTP_POST HTTP_ANY`, `WiFiClient`, `PubSubClient`, ESP32 extras `touchRead ledcSetup ledcAttachPin ledcWrite ledcAttach ledcDetach dacWrite hallRead analogSetAttenuation analogSetPinAttenuation analogReadMilliVolts ESP.getFreeHeap ESP.getChipModel ESP.restart esp_random`, constants `ADC_0db ADC_2_5db ADC_6db ADC_11db` (full scale 1.1/1.5/2.2/3.3 V, default 11 dB). `IPAddress` prints "192.168.4.1".
Semantics: network per v1 (SSIDs `VoltNet`/`VoltNet-Guest`, 500 ms connect, ip 192.168.4.1, wrong SSID → `WL_NO_SSID_AVAIL` after 3 s; `softAP` immediate 'ap'; MQTT connect 200 ms; retained topics; inbound delivered in `loop()` via callback `(topic: String, payload: byte[], length)`). `handleClient()` pops queued requests, invokes the handler via `yield* ctx.invoke`, `send()` posts `httpResponse` with collected `sendHeader`s (no send → 500; unmatched → onNotFound or 404). `delay(ms)` sleeps; `pulseIn(pin, level, timeout=1e6)`: echo of an `ultrasonic` binding → sleep then return `round(distanceCm*58.3)` µs; else wait until the env level matches, then return the duration until it changes back (from subsequent env updates) or 0 at timeout. `analogRead` → `round(min(v,fs)/fs · (2^adcBits−1))` (fs = vcc on AVR; attenuation full scale on ESP32); non-ADC pin → 0 + log; ADC2 while WiFi connected → 0 + `log code 'adc2_wifi'`. `touchRead` → `touch[pin] ?? 70`. AVR `analogWrite` on a non-PWM pin → `digitalWrite(value < 128 ? LOW : HIGH)` + log; ESP32 `analogWrite` supported (ledc). `INPUT_PULLDOWN` on AVR → posts mode 'input' + log. `tone(pin, f, duration?)`. `attachInterrupt` ISRs run at the next slice after a matching env edge via `vm.call`. `random()` seedable (mulberry32).

---------------------------------------------------------------------------------------------------------------
## 8. Worker & SimulationController — `frontend/src/engine/sim/` (package F)

`sim.worker.js`: thin wrapper (only file allowed to use `self`): on `load` create `createRuntime({ board: getBoard(msg.board), post })`, then `runtime.load(source)`; forward other messages to `runtime.handle`.

```js
// frontend/src/engine/sim/index.js
export { createSimulation, createTrace, deriveEnv }
export function createSimulation({ createWorker?, inline? }) → Simulation
/** Simulation */ {
  setDocument(doc), setCode(source),                                // board is derived from compiled.mcu.board (run() fails with diagnostics 'no_mcu' when absent)
  run() → Promise<{ ok, errors }>,                                  // run() performs an implicit reset() first and increments runId
  stop(), reset(),                                                  // reset: clears damaged, burntPins, events, warningCodesSeen, trace, serial, tones, peripherals, wifi/http/mqtt state, runtime; keeps doc/code/controls
  setControl(componentId, patch), setPowered(bool),                 // powered default true when an MCU exists ("USB is plugged in"); the sandbox toolbar toggles it
  serialWrite(text), httpRequest({ method, path, body?, headers? }) → Promise<{ status, contentType, headers, body }> /* rejects { status:0, error:'timeout' } after 3000 ms wall */, mqttPublish(topic, payload),
  advance(ms) /* inline only */, getState() → SimState, subscribe(listener) → unsubscribe, dispose()
}
/** SimState (immutable snapshot) */
{ status: 'idle'|'compiling'|'running'|'stopped'|'error', runId, diagnostics: Diagnostic[], runtimeError: {message,line}|null, millis,
  powered: boolean, compiled: CompiledCircuit, evaluation: Evaluation,
  mcuPins: { [PinName]: { mode, level, duty, freq, value, voltage } }, controls, damaged: { [id]: true }, burntPins: { [PinName]: true },
  warnings: Warning[]  /* = evaluation.warnings, current */, warningCodesSeen: { [code]: count } /* since reset */, events: Event[] /* since reset, max 200 */,
  serial: [ { t, text } ] /* ring 2000 */, serialSeq: number, serialBaud: number|null, tones: { [PinName]: freq },
  peripherals: { [componentId]: { protocol, data } },
  wifi: { status, ssid, ip, mode, rssi }, http: { started: boolean, routes: string[], log: [ { t, method, path, status, contentType, body /* ≤16 kB */ } ] },
  mqtt: { connected, topics: { [topic]: { value, t, count } }, log: [ { t, dir:'pub'|'sub'|'in', topic, payload } ] },
  trace: Trace }
```
`Trace` (`sim/trace.js`): `createTrace()` → `{ pinEvents: [{t,pin,level|duty}], analogReads: [{t,pin,value}], touchReads: [{t,pin,value}], serialText /* tail-capped at 64 kB */, record(msg), edgesOf(pin, sinceUs?) → n, periodOf(pin) → µs|null (mean of the last ≤8 rising-edge intervals), distinctDuties(pin) → number[], segmentsOf(pin) → [{ level, fromUs, toUs }], reset() }`; ring max 20 000 pin events.
Env derivation (`deriveEnv(compiled, evaluation, controls, board, prevEnv)`): input-mode pins: `digital = v > 0.6·vcc ? 1 : v < 0.3·vcc ? 0 : prev ?? 0`; `analog` = voltage for adc pins; `touch[pin]` = 15 if a bound touch_pad is touched else 70; `peripherals[id]` = control values; `moduleOutputs` per §5.3. Send `env` only when changed — but clear the cache on load/start/reset and always send one full `env` immediately after `start` (before the first VM slice; synchronously in inline mode). Pins on a `floating` net get `digital[pin]` from a seeded PRNG re-drawn on every `tick` so a button without a pull visibly flickers until a pull is added.
Publication cadence: evaluate on every `pins`/env/control/doc change, but notify subscribers at most once per animation frame (rAF in browsers, 16 ms timer in Node) with the latest snapshot. Trace records every edge regardless.
`setDocument` while running keeps running (recompile, drop damaged/burnt entries of removed parts, re-send env + peripheralMap).

---------------------------------------------------------------------------------------------------------------
## 9. Validator — `frontend/src/engine/validator/index.js` (package F)

```js
export function evaluateObjectives(level, ctx) → { objectives: [ { id, text, passed, rules: [ { rule, passed, detail } ] } ], allPassed, stars: 0..3, starReasons: string[], efficiency: { codeLines, componentCount } }
export function evaluateRule(rule, ctx) → { passed, detail? }
/** ctx */ { doc, compiled, sim: SimState, code, board, sticky: { [objectiveId]: true } }
```
Sticky semantics: while `sim.status === 'running'` a passed objective stays passed (caller keeps `sticky`, cleared on `run()`/`reset()`); while idle objectives are recomputed live (sticky ignored). Rules that need firmware (`pin_*`, `pwm_*`, `analog_read_seen`, `serial_matches`, `wifi_*`, `http_*`, `mqtt_*`, `touch_used`, `peripheral_state`) can only pass while running. Wiring/electrical rules work at idle too because power is on.
Stars: 1 = allPassed; 2 = 1 and (`level.starCriteria.damageExpected` or (no `blow`/`burnt_pin` events and `!warningCodesSeen.short_circuit` in this run)); 3 = 2 and all `starCriteria.three` rules pass. Hints never affect stars. Rule types: see QUEST_SCHEMA.md (incl. `pin_pattern`, `warning_seen`).

---------------------------------------------------------------------------------------------------------------
## 10. Canvas — `frontend/src/canvas/` (G1 core, G2 renderers)

Sandbox adds an optional 3D viewer over the same document and simulation; see
[SANDBOX_3D.md](SANDBOX_3D.md) for view lifecycle and the eight additional registry parts.
The SVG stays mounted for viewport preservation and PNG exports; canvas keyboard handling must
ignore an `inert` ancestor while another view is active.

```jsx
<BreadboardCanvas doc readOnly simState ghost highlights selectedIds tool wireColor
  onSelect onAddComponent(type, placement: Placement) onMoveComponent(id, placement) onRotateComponent(id) onRemove(ids)
  onAddWire(from,to,color) onRemoveWire(id) onControl(componentId, patch) onWireColorChange(color) onDropRejected(reason) onEspNeedsDualBoard()
  cosmetics={{ skin, wirePalette }} />
```
- Root: `<div tabIndex={0} role="application" aria-label="Breadboard canvas" data-canvas-root>` containing `<svg data-canvas-svg>`. Canvas hotkeys (`V` select, `W` wire, `R` rotate, `Delete/Backspace`, `1–5` wire colors → `onWireColorChange`, `Esc`, `+/-/0` zoom, `F` fit) fire only when focus is inside the canvas root or on `body`.
- `readOnly`: no add/move/rotate/delete/wire/drops (`onDropRejected('readOnly')`), but hover tooltips and `onControl` (buttons/knobs/sliders) stay live.
- Device drags preserve the grab offset and update previews at most once per animation frame. Free-mounted previews follow the pointer continuously, with the final position snapped to a half-pitch grid; board-mounted previews snap to the nearest valid anchor in the local search area. Resolve and validate the release coordinates again before committing one move. Only the initiating pointer owns a gesture; Escape, pointer cancellation/lost capture and window blur cancel it and clear queued previews. Wheel and viewport hotkeys do not move the view during a drag.
- Tooltips show voltages whenever `simState.evaluation` exists (power is on at idle); "—" when `!simState.powered`.
- Renderer mounting per §4.2. Missing renderer → `GenericPartRenderer` (labelled box + pin pads). `React.memo` every renderer; pass only its own slices. Hole layers memoized per board type; hover highlight via CSS classes on a single overlay, not React state per hole.
- Tone for a component: `simState.tones[binding.pins.signal] ?? 0` where `binding` is the component's entry in `compiled.peripheralMap`.
- ESP32 drop on a non-dual board → place if valid and call `onEspNeedsDualBoard()`.
```jsx
<Renderer comp def state peripheral control running powered selected ghost damaged burntPins board tone onControl interactive />
```
Effects (`canvas/effects/index.js`, G2): `<SmokePuff x y onDone/>`, `<CrackOverlay width height/>`, `<GlowFilter id/>`, `<Sparkle x y/>`. `exportCanvasPng(svgElement, scale=2) → Promise<Blob>` (G1, `canvas/exportPng.js`).

---------------------------------------------------------------------------------------------------------------
## 11. Stores, routes & app glue (package H1) — `frontend/src/store/*.js`

### 11.1 Routes (react-router-dom, `App.jsx`)
`/` campaign map · `/play/:levelId` · `/sandbox` (new; `?from=<levelId>` seeds from the level draft) · `/sandbox/:projectId` · `/showcase` · `/showcase/:slug` (public read-only interactive preview) · `/community` · `/community/:threadId` · `/profile` · `/leaderboard` · `*` NotFound. All modes share the header shell: logo (→ `/`), nav SegmentedControl "Campaign · Sandbox · Showcase", mode-specific centre, right cluster, avatar chip menu (Profile, Claim account / Log in, Log out, Audio, Shortcuts `?`).
Community extension: `/community` and `/community/:threadId` are lazy chunks sharing the header
shell, which gains a fifth nav item "Community". That fifth segment does not fit in a 640 px header,
so the header `SegmentedControl` starts at `md:` and 640–767 px uses the native section select.
 Their data, deletion and rendering contracts are in
[COMMUNITY.md](COMMUNITY.md). Discussions grant no campaign XP and touch no CircuitDoc.
Tutorial extension: `/tutorials` and `/tutorials/:tutorialId?board=<boardId>` share the header shell.
The header adds a Tutorials navigation item. The content, filters, difficulty progression, runnable
examples and derived wiring-guide contract live in `TUTORIALS.md`. Tutorials do not grant campaign XP.
Courses use `/courses` and `/courses/:courseId` under Tutorials navigation. The shared curriculum,
assessment and progress contracts are in `COURSES.md` (server copy: §34). They also grant no campaign XP.
The programming track adds optional complete code examples with supported board/lab references,
literal expected output, copy/download and explicit learner-controlled pasting into existing labs.
It does not extend the firmware language subset or course progress schema.
`content/tutorial-fundamentals.json` supplies one explanatory guide per firmware/robotics/vision
tutorial, plus canonical course-section references. Its shape and browser-only scope are in
`COURSES.md`. Courses and tutorial pages render the same guide; locale changes retain lab state.

### 11.2 Stores
```js
useDocumentStore: { doc, selectedIds, past, future, setDoc, load(doc), clear(), setBoardMode(mode) /* refuses shrink when parts sit on bb2 → returns { ok:false, blocking:[ids] } */,
  setMcu(boardId|null) → { removedWires, remapped } /* replaces the MCU at registry.defaultMcuPlacement; keeps wires whose pin name exists on the new board; maps 5V↔VIN, A0..A5 → first ADC pins; removes the rest */,
  addComponent(type, placement, props?) → id, updateComponent, setProps, moveComponent, rotateComponent, removeComponents, addWire → id, updateWire, removeWires, select, undo, redo }
useSimStore: { sim, state, objectives, run, stop, reset, setControl, setPowered, serialWrite }   // subscribes to controller; validator run in campaign mode after each notify; sticky map cleared on run/reset
usePlayerStore: { player, token, progress, online, pendingOps, settings: { audio, skin, wirePalette, monitorBaud }, seenWorlds, ensureGuest(), login, claim, logout, completeLevel(levelId, payload) → { xpGained, levelUp, unlocked }, recordAttempt, setSettings, refresh() }
   // offline-first: everything mirrored to localStorage 'vq.player'; failed complete/attempt/settings calls are queued in pendingOps and flushed on load, on 'online', and after any successful call; `online` = last call ok (health poll every 30 s while offline); 401 for a guest → new guest + replay; for a claimed user → clear token + toast
useWorkspaceStore: { mode:'campaign'|'sandbox'|'showcase', levelId, code, editorMode:'text'|'blocks', blocklyXml, leftTab:'objectives'|'parts'|'inspect'|'learn', rightTab:'code'|'phone'|'iot', tool, wireColor,
  hintTier: { [objectiveId]: 0..3 }, showGhost, hintTargets, requestHint() /* first unpassed objective, tier++ */, resetHints(), setCode, setEditorMode, setTool, setWireColor, setLeftTab, setRightTab, drafts }
```
Drafts: `vq.draft.<levelId>` / `vq.draft.sandbox` (new) / `vq.draft.sandbox.<projectId>` (saved projects) = `{ doc, code, blocklyXml, editorMode, savedAt }` debounced 1 s; offered on open for explicit Resume / Start fresh, then shown with a Callout "Resumed your work · Start over". Header sim button is "Reset sim"; overflow menu "Restart level" restores starterCircuit/starterCode.
Level gating: available if first in LEVEL_ORDER or `progress[prev].stars ≥ 1`; locked cards offer "Skip ahead". Briefing auto-opens on first open (`vq.player.seenLevels`); header ⓘ reopens. Success modal opens once per `runId` on the false→true `allPassed` transition; "Replay" = Restart level; last level → "Back to map". `ensureGuest()` is fire-and-forget.
`lib/xp.js`: `xpForLevel(n) = 100·(n−1)·n/2` cumulative; `levelForXp(xp)`; `xpForCompletion(level, stars, prevStars) = round(level.xp · (1 + 0.25·(stars−1))) − round(level.xp · (1 + 0.25·(prevStars−1)))` (prevStars 0 → full). Backend `xp.py` mirrors both.
`frontend/src/api/client.js`: `api.get/post/put/del`, `ApiError { status, detail }`, base `import.meta.env.VITE_API_URL ?? '/api'`, helpers `api.players.guest/me/update/claim`, `api.auth.login`, `api.quests.list/get`, `api.progress.list/complete/attempt`, `api.projects.list/create/get/update/remove/publish`, `api.showcase.list/get/fork`, `api.community.list/get/create/update/remove/reply/updateReply/removeReply/markAnswer`, `api.exports.bom/bomJson`, `api.leaderboard`, `api.health`.
`frontend/src/content/index.js`: `WORLDS, LEVELS, LEVEL_ORDER, CATALOG, COSMETICS, getLevel, getWorld, nextLevelId, prevLevelId`.
Project file (`features/sandbox`): `{ format:'voltquest-project', version:1, name, board, boardMode, circuit, code, blocklyXml, editorMode, exportedAt }`.
Blockly policy: in `blocks` mode every change regenerates `code` (Monaco read-only with banner "Generated from blocks"); text→blocks when `code !== generated` asks to confirm; blocks→text silent.

---------------------------------------------------------------------------------------------------------------
## 12. UI kit — `frontend/src/ui/index.js` (package J)
`Button({ variant:'primary'|'secondary'|'ghost'|'danger'|'success', size:'sm'|'md'|'lg', icon, iconRight, loading, disabled, block })`, `IconButton({ icon, label, size, variant, active })`, `Panel({ title, subtitle, actions, children, className, padded, collapsible, defaultOpen, footer })`, `Tabs({ tabs:[{id,label,icon,badge}], value, onChange, size })`, `Modal({ open, onClose, title, description, size, children, footer, closeOnOverlay })` (focus trap, Esc, aria-labelledby, restore focus), `Tooltip({ content, children, side })`, `Badge({ tone:'neutral'|'brand'|'success'|'warning'|'danger'|'volt'|'info', children, dot })`, `ProgressBar({ value, max, tone, label, showValue, size })`, `Toaster()` (`role="status"`) + `useToast()`, `Kbd`, `Stat({ label, value, unit, hint, tone })`, `EmptyState({ icon, title, description, action })`, `Spinner`, `Switch({ checked, onChange, label })`, `Select({ value, onChange, options, label, size, disabled })`, `NumberField`, `Slider({ value, onChange, min, max, step, label, unit, marks })`, `TextInput`, `Field({ label, hint, error, children })`, `Stars({ value, max=3, size, animated })` (aria-label "2 of 3 stars"), `ChipMascot({ mood:'happy'|'thinking'|'alert'|'celebrate'|'sleepy', size, className })`, `SpeechBubble({ children, tone })`, `Card({ children, className, hover, onClick })`, `Divider`, `SegmentedControl({ options:[{value,label,icon}], value, onChange, size })`, `Callout({ tone, title, children, icon, action })`, `Menu({ trigger, items:[{label, icon, onSelect, danger}] })`.
Informational text uses `#64748B` (slate-500) minimum; `#94A3B8` only decorative/disabled.

---------------------------------------------------------------------------------------------------------------
## 13. Deferred (explicitly out of scope for this build)
Educator Portal (classes/assignments), Custom Component Creator, virtual oscilloscope, ESP32-S3 camera/AI levels, cloud compilation. README lists them.

## 14. Localization and circuit assistant extension (2026-09-12)

`i18n/index.jsx` exports `LocaleProvider`, `useI18n() → { locale, setLocale, t }`, `LanguageSelect`,
`translate(locale, message, values?)`, and `LOCALES`. Default is `en`; supported alternative is `id`
(six locales and language URLs since §38).
The provider persists the choice in `vq.locale`, updates HTML `lang`, and never remounts a workspace
on a language change. Source content and engine data stay locale-neutral. UI labels, including
accessible canvas names, are translated at rendering; identifiers/code/output are preserved.

`features/assistant/context.js` exports `buildAssistantContext({ mode, title, doc, code, selectedIds,
state, lesson, objectives, completedSteps })`. It returns `{ mode, title, board, code, circuit,
selection, simulation, lesson, truncated }` from the current implementation, with resolved pins,
live values and visible learning goals. Hidden solutions/hints and credentials must not be included.
The frontend targets an 80,000-byte UTF-8 snapshot; the API rejects contexts over 96 KiB.

`AssistantPanel` accepts these same props; it builds context when sending or explicitly sharing.
`useWorkspaceStore.leftTab` additionally accepts `assistant`. Campaign/sandbox/showcase mount the
panel inside the circuit sidebar, retaining chat while switching to Inspect. Tutorials render it
below the canvas; read-only selection and live controls remain available. `WorkspacePage.projectName`
supplies the unsaved sandbox or public project's name independently of its rendered header title.

`api.assistant` exports `status`, `chat(body, {signal})`, `mcpAccess`, `mcpToken`, `revokeMcp`,
`shareContext(context)`; `mcpUrl()` resolves the API's `/mcp/` endpoint. Request cancellation/deadlines
remain active through response-body consumption. Chat does not edit code or circuits. MCP exposes
only catalog/context and owned project creation/update tools; it never executes firmware or publishes.
Wire protocol, credentials and limits are binding in `API.md`; usage is described in `ASSISTANT.md`.

## 15. Custom Drone Builder extension (2026-09-12)

`engine/drone/{config,document,electrical,dynamics,rules,bom,examples}.js` defines the quad-X teaching
subsystem. The complete schema, units, coefficients, firmware subset and verification limits are in
[DRONE.md](DRONE.md). These additions extend §§3–9 and §11; existing breadboard shapes remain valid.

- `CircuitDoc.kind` is optional (`breadboard` by default) or `drone`. Drone docs retain `version:1`,
  matching `mcu`/`droneConfig.fc.board`, and `boardMode:'half'` as a storage compatibility marker.
  Empty `breadboards`/`wires` accompany `mounts:[{componentId,mount}]`, typed
  `links:[{id,from,to,kind,awg,lengthM}]`, a version-1 `droneConfig`, `course:[{x,y,z,radius}]`,
  and `flight:{seed,bench,wind:[x,y,z]}`. No new board id exists. Limit: 32 parts, 100 links, 24 gates.
- `listDefs({bench:'drone'})` selects frame, brushless motor, prop, ESC, LiPo and sensor/receiver
  definitions; default `listDefs()` remains breadboard-only. `getDef` resolves either kind.
  `resolvePins` uses named mounts and component terminals for drones, never synthetic breadboard holes.
  `createDroneDoc`, `validateDroneDoc`, `deriveConfig`, `feasibility`, `CONFIG_FIELDS`, `PRESETS` and
  `DEFAULT_CONFIG` are named exports from their respective document/config modules.
- Link kinds are `power|phase|signal|i2c|uart`; phase is one bundle. Existing terminal-net and
  PeripheralBinding resolution adds ESC (`signal,vbat,gnd`), IMU/baro (`sda,scl,vcc,gnd`, addresses
  0x68/0x76), receiver and optional GPS connector roles (`tx,rx,vcc,gnd`). The analytical drone power
  branch runs on this compiled topology; breadboard MNA and its timing are unchanged.
- Electrical → dynamics: `V_bus` in V, `escEnabled[4]` booleans, FC rail/brownout/cutoff.
  Dynamics → electrical: `motorCurrentA[4]` in A. Physics fixes its step at 1000 µs, owns the seed/PRNG,
  and is pumped at scheduler event boundaries during firmware sleeps. UI interpolation never drives it.
- Runtime accepts optional `droneDoc` at construction/load. Inbound messages add `sticks`,
  `flightTimeline`, `benchTilt`, `disturbance`, `flightSpeed`. `env` adds `imu`, `baro`, `rc`, `rpm`
  (reserved optional `gps`). ESC writes use the existing `peripheral` message with protocol `esc`,
  componentId and `{us}`. Sensor APIs require actual binding/power and board-correct I²C pins.
- Outbound `{type:'flight',t,state}` carries bounded deltas at ≤50 Hz. `SimState.flight` merges them
  into immutable telemetry: µs `t`, SI `position/velocity`, quaternion, rad/s body `rates`, degree
  `attitude`, RPM, µs pulses, currents/thrust, electrical state, RC, armed/crashed/landed/gates,
  sensor snapshots, damage/events, blackbox (3000 rows) and inputs (10000 rows). Inputs have monotonic
  ids and virtual `atMs`, with `sticks`, `tilt` or `disturbance`. Replay requires complete input history.
- `Simulation.run({flightTimeline}?)` still implies reset; `replayFlight()` captures the current
  recording and starts it before execution. `setSticks`, `setFlightTimeline`, `setBenchTilt`, `disturb`
  and `setSpeed(.25|.5|1)` are additive methods. Drone assembly edits stop firmware, invalidate replay,
  recompile topology and retain damage until explicit repair/reset; changing code invalidates replay.
- Warning vocabulary adds `reverse_polarity`, `esc_overcurrent`, `motor_overheat`, `wire_overcurrent`,
  `bec_overload`, `brownout`, `lipo_overdischarge`, `prop_direction_mismatch`, `no_prop_guard`, `desync`,
  `crash`, `receiver_loss`, `arm_throttle_high`; all have corrective explanations. Pack shorts use
  `short_circuit`. Reverse/short abort; brownout resets firmware at the current virtual time.
- Scalar unary address expressions (`&ax`) can be passed as writable one-element references to
  teaching native libraries; existing array-address behavior remains unchanged. This does not add
  general pointer arithmetic or arbitrary native memory access.
- `/sandbox?bench=drone` uses the existing project/draft/save/import/showcase flows. Imports accept a
  complete project or standalone validated drone specification; code examples replace code only with
  confirmation. The build ZIP contains project/config JSON, BOM CSV, wiring PNG/SVG, `.ino`, checklist.
  `ProjectSummary.drone_config` is nullable; all displayed estimates remain derived, never persisted.
- Assistant snapshots add allowlisted drone specification, mounts, connectors, course and flight
  telemetry. MCP guide/component metadata describes the same drone schema, with the same existing
  ownership and private-project/timestamp constraints. No firmware executes on the backend.

Custom numeric parameters of known drone parts are in scope. The deferred Custom Component Creator
in §13 still means authoring entirely new part definitions; this feature does not implement it.

## 16. Self-study robotics and computer vision

See [ROBOTICS.md](ROBOTICS.md) and [VISION.md](VISION.md) for binding formats and model limits.
`/robotics` + `/robotics/:lessonId` offer five ROS 2 concept lessons; `/vision` + `/vision/:lessonId`
offer six computer-vision courses/labs. `/sandbox?bench=robotics|vision` routes to their independent
browser sandboxes; optional `lesson` selects a preset. These formats do not extend CircuitDoc or the
six supported board ids, backend project records, MCP project API, firmware language support or showcase.

Since 2026-11-09 the vision catalogue has twelve courses, and `processOpenCv` adds six classical modes:
morphology, contours, histogram (Otsu), perspective, hough and template. Each returns a mask, metrics,
an RGBA frame and mode `details`. Version-1 settings files written before the extra keys still load,
because `VISION_V1_ADDITIONS` supplies the defaults.

`engine/robotics/model.js` and `engine/vision/{model,opencv}.js` run in plain Node with no DOM/timers.
Robotics scheduling and OpenCV script loading belong to feature UI adapters. The vision integration bench
uses the existing simulation Worker for its IoT/drone devices and the same deterministic robot model.
All code execution remains client-side and restricted to existing firmware or fixed authored algorithms.
OpenCV is a pinned local prebuilt asset loaded only for vision; transformer attention uses fixed teaching
features and is explicitly not pretrained inference. Neither changes the Pi camera-support boundary.

Both content catalogues use three lesson sections, formula cards, guided steps, 2 practice/5 exam
questions, sources and versioned presets. Assessments use the COURSES.md local progress contract.
Robotics/vision imports validate their distinct schemas and confirm replacement. They cannot be loaded
through the saved-circuit project API. No project autosave overwrites another sandbox's work.

## 17. High-performance computing learning path

`/hpc`, `/hpc/:lessonId` and `/sandbox?bench=hpc&lesson=<courseId>` use the independent
[HPC.md](HPC.md) contract. Ten C17/C++17 courses share existing self-study assessment/progress
behavior. `content/hpc.json` remains frontend-only lazy learning content. `engine/hpc/model.js`
performs bounded numerical experiments and explicitly labeled performance models; a feature Worker
owns scheduling, cancellation and disposal. Native source is edited/downloaded and tested locally,
never compiled or executed by the app. Project format `voltquest-hpc` has separate browser storage
and validated import/export; it does not extend CircuitDoc, board ids, account APIs, MCP or showcase.

## 18. Cybersecurity learning path

`/cybersecurity`, `/cybersecurity/:lessonId` and `/sandbox?bench=cybersecurity&lesson=<courseId>`
follow [CYBERSECURITY.md](CYBERSECURITY.md). Ten frontend-only courses reuse course assessments
and progress. `engine/cybersecurity/{model,scenarios}.js` implements bounded local request handlers,
fictional account state, defenses and isolated regression cases. No request causes network access,
host filesystem operations, backend execution or HTML/script execution. The independent notebook
format saves drafts/controls/notes, while separate evidence reports capture executed exchanges.
The sandbox bench renders `CyberConsole` (a security workbench: Packet Tracer-style topology, a curl
terminal and a DevTools inspector); the course page keeps `CyberLab`. Both share `useCyberNotebook`,
so defenses, verification, save/load/import, reports and all boundaries are identical. `curl.js`,
`topology.js` and `inspectHtml.js` are pure and tested; the Elements view is an inert DOM tree that
never creates real elements or runs scripts, and the terminal is ephemeral scrollback that does not
change the saved notebook. See CYBERSECURITY.md.

Confirmed replacements start fresh fixtures. No CircuitDoc, board id, account project, public
course API, MCP or showcase contract changes. Model and curriculum chunks load lazily.

## 19. MATLAB learning path

`/matlab`, `/matlab/:lessonId` and `/sandbox?bench=matlab&lesson=<courseId>` follow
[MATLAB.md](MATLAB.md). Eighteen frontend-only courses have four sections with individual
checkpoints and five-question exams using the existing course progress contract. The pure
`engine/matlab/{parser,numeric,functions,model}.js` modules interpret a documented finite-real
MATLAB-style subset, with strict work/allocation bounds and no host execution bridge. Feature
Workers own timeouts, cancellation and lifecycle. Editing source invalidates prior results.

`runMatlab(source)` returns `{source,output,outputTruncated,workspace,plots,labels,operations}`;
workspace previews carry full dimensions, up to 256 column-major values and a truncation marker.
Plot series retain complete bounded x/y data. `SIGNATURES` defines the exact 73 supported calls.
The separate function directory also describes desktop-only MATLAB/toolbox capabilities.
`voltquest-matlab` notebooks store versioned course id, source and notes under `vq.matlab.v1.*`.
Imports discard claimed results and confirm replacement. No CircuitDoc, board, backend project,
public course API, assistant, MCP or showcase contract changes. See MATLAB.md for all limits.
Script downloads use valid MATLAB names (`scriptFileName`: `matlab-start` → `matlab_start.m`, companions
`desktopFileName` → `matlab_ode_desktop.m`). The sandbox desktop's Command Window replays the last-run
source plus earlier successful commands through `runMatlab`; the engine contract is unchanged.

## 20. AI agent learning path

`/ai-agents`, `/ai-agents/:lessonId`, `/ai-agents/:lessonId/tutorial` and
`/sandbox?bench=ai-agents&lesson=<id>` follow [AI_AGENTS.md](AI_AGENTS.md). Twenty
frontend-only courses share existing section progress and five-question 80% exam grading.
Each has four independently graded checkpoints and a standalone guided tutorial.

`engine/agents/model.js` exports `parseConfig`, `initialState`, `stepAgent`, `runUntilPause`,
`contextTokens`, `estimateTokens`, `tokenCost`, `lintSkill`, `evaluateHarness`, `TOOLS`, `SCOPES`
and limits/default skill constants. The model is a scripted fixture; execution is bounded,
deterministic and in memory. No arbitrary code, host files, network or paid inference exists
in the browser harness. Approval/question resumes retain the same turn and cost entry.
JSON or skill edits invalidate evidence. Native JavaScript/Python source edits affect
downloads only. Companions execute locally, with separately opted-in model/GitHub transport.

`voltquest-ai-agents` notebooks contain version, lesson, exact source, skill, javascript,
python and notes. Confirmed import/load/reset/preset replacement discards execution claims.
Storage is `vq.ai-agents.v1.<lesson>`; public project/API/MCP/circuit contracts are unchanged.
The curriculum, native text and engine remain lazy. See AI_AGENTS.md for scope and limits.

## 21. Computer architecture and assembly

`/computer-architecture`, `/computer-architecture/:lessonId`, `?stage=assembly` and
`/sandbox?bench=computer&lesson=<id>` follow [COMPUTER_ARCHITECTURE.md](COMPUTER_ARCHITECTURE.md).
Eighteen frontend-only courses share existing section checks and five-question exams. Eight
courses emphasize gates; six focus on assembly. The independent pure `engine/computer` boundary
exports bounded gate parsing/evaluation, simultaneous DFF clocking, NOR latch state, truth tables,
and an assembler plus fetch/decode/execute model for the original VQ4 teaching ISA.

`voltquest-computer` notebooks preserve exact source, named input bits and notes under
`vq.computer.v1.<lesson>`. Confirmed replacement clears execution evidence; source edits invalidate
results. The models compute ideal digital behavior, not analog timing, Minecraft mechanics or a
native processor ISA. No CircuitDoc, board, backend, public course API, MCP or showcase changes.
Keep `ComputerPage` and `computer-model` lazy.

## 22. Shared course learning rewards

[LEARNING_REWARDS.md](LEARNING_REWARDS.md) defines `vq.learning.v1`: browser-local reward keys,
active study days, current/best streak, at most two automatic freezes and bounded daily history.
`saveCourseProgress` records successful section/exam transitions; `Assessment` records completed
practice. Incomplete or duplicate submissions award nothing. XP milestones are one-time; completed
practice/exams may count once per local calendar day for activity. All course paths share the panel.

Freeze reconciliation runs on activity, view, focus and date refresh and persists consumed freezes.
Historical undated course checks/scores receive milestone XP without invented study dates. Storage
failures leave lessons usable with a notice. These rewards are independent of player/account XP,
leaderboards and certification; no backend schema or existing course progress version changes.

## 23. Course certificates

`/certificates` and `/certificates/:certificateId` follow [CERTIFICATES.md](CERTIFICATES.md).
The shared `Assessment` accepts optional `course` metadata and exposes certificate issuance only
after a complete passing exam. Submitted answer ids are graded again by the backend for every
course in `content/course-catalog.json` (§32). A learner-chosen name and explicit public-link consent precede issuance. Certificates
describe an unproctored self-study pass, with a self-declared name, not accredited qualifications.

Player-authenticated issuance/listing and public UUID verification/PDF download use the separate
`/api/certificates` API and additive `course_certificates` table. Each player/course/version has
one immutable record and exact PDF. SHA-256 supports local file comparison in the verifier;
`PUBLIC_APP_URL` is the trusted link origin. Existing rewards, progress, public catalogue discovery,
CircuitDoc, simulation and account XP contracts are unchanged. See API.md for request/response shapes.

## 24. C++ / WinUI desktop app courses

`/winui` and `/winui/:lessonId` follow [WINUI.md](WINUI.md). Thirteen lazy-loaded courses
provide four sections/checkpoints, guided Windows labs, source packs and five-question
80% exams. Existing course progress, rewards and certificates apply. The certificate
catalogue adds `winui.json`; the standard public course discovery API stays unchanged.

`features/winui/samples.js` exports `getWinuiFiles(course)`, returning exact filename-to-text
entries for a packaged C++ WinUI template's MainWindow replacement files and supporting
headers/instructions. Browser copying and downloads never execute that source. Native
compilation and launch require the learner's Windows toolchain. No CircuitDoc, board,
sandbox, project, simulation, assistant, MCP or showcase contract is extended.

---------------------------------------------------------------------------------------------------------------
## 25. Community discussions (2026-09-21)

`/community` and `/community/:threadId` follow [COMMUNITY.md](COMMUNITY.md). Two additive tables,
`discussion_threads` and `discussion_posts`, are created by the existing startup `create_all()`;
no migration tool is introduced. Reading is public, writing needs the player token the app already
issues to guests — the rule certificates and the assistant use, and the identity that may already
publish to the showcase.

Sections are fixed in `app/domain/community.py`, not authored content: `help`, `builds`, `hardware`,
`firmware`, `courses`, `ideas`. `app/domain/community.py` also owns the text limits and the
normalizers, and stays framework independent so schemas and services share one definition of an
acceptable post. `PermissionDenied` is added to the shared error taxonomy and maps to **403**:
discussions are publicly readable, so a non-author write must not be answered with 404.

`is_deleted` means *withdrawn by its author* and is the only deletion. A withdrawn reply keeps its
place without its text; a withdrawn question with no replies returns 404; one that already has
replies stays readable with an empty body and takes no new replies. `reply_count` and
`last_activity_at` are denormalized and maintained by every reply create and withdrawal.

`features/community/PostBody.jsx` renders a post as React elements — code fences, inline backticks
and validated `http(s)` links only. No `dangerouslySetInnerHTML` and no Markdown engine: a post body
is untrusted text. `services/community.py` carries a per-process `WriteBudget` mirroring the
assistant's limiter; it is not moderation, and there is no moderation, report or notification path.

No CircuitDoc, board, simulation, sandbox, project, certificate, assistant, MCP or showcase contract
is extended. The showcase detail page gains one link to `/community?project=<slug>`.

## 26. Sandbox bench shell (2026-09-28)

`features/sandbox/sandboxDirectory.js` is the single list of benches. Each entry has an `id`, a short
`name` for the rail and footer, a page `title`, a `description` of only what the bench executes, a
`path`, a `bench` query value, an `icon` and a `saving` mode. `saving` is `'draft'` for the circuit
and drone workspaces, which autosave, and `'manual'` for everything else. The exported counts
(`CIRCUIT_PART_TYPES`, `MATLAB_BROWSER_FUNCTIONS`, `CYBER_DEFENSES`, `HPC_LABS`) are asserted against the
registry and content in `sandboxNav.test.jsx`.

`SandboxBenchLayout({ bench, description, courseLink, courseLinkLabel, localeNotice, actions, variant })`
renders the shared shell. Its title always comes from the directory. `variant` is `'page'` (default)
or `'app'`, the viewport-height body used by IDE benches. It imports `workspace.css`.

`benchGuard.js` exports `useUnsavedBenchWork(unsaved, what)` and `unsavedBenchWork()`. A bench registers
its unsaved explicit-save work, and `SandboxNavSidebar` confirms before navigating away.
`useWorkspaceStore().saveDraft()` is called only when leaving the circuit or drone bench.
`LEFT_TABS` no longer contains `sandboxes`.

The notebook hooks `useMatlabNotebook`, `useAgentNotebook` and `useHpcNotebook` own each notebook's
state and actions for both the course lab and the sandbox IDE. Each hook also exposes the `baseline`
last opened or saved, which drives per-file modified markers and the unsaved-work guard. The shared
editor is `features/sandbox/ide/CodeEditor.jsx`: a labelled native textarea over a highlighted copy,
with the tokenizers in `tokenizers.js` and `matlabSyntax.js`.

## 27. AVR assembly and the reading-only tracks

The AVR assembly track (`/avr`, in-browser assembler + ATmega simulator and a retrofit of the Computer
Architecture sandbox at `/sandbox?bench=computer&asm=1`) follows [AVR.md](AVR.md). Eight reading-only tracks
share one shell: CUDA C++ (`/cuda`), PyTorch (`/pytorch`), Linux kernel (`/kernel`), load balancing
(`/loadbalancer`), distributed systems (`/distributed`), Kubernetes (`/kubernetes`), Game Modding
(`/game-modding`), and Embedded IoT in C (`/iot-c`), in `content/{cuda,pytorch,kernel,loadbalancer,distributed,kubernetes,gamemodding,iot-c}.json`
and documented in [CUDA.md](CUDA.md), [PYTORCH.md](PYTORCH.md), [KERNEL.md](KERNEL.md),
[LOADBALANCER.md](LOADBALANCER.md), [DISTRIBUTED.md](DISTRIBUTED.md), [KUBERNETES.md](KUBERNETES.md),
[GAMEMODDING.md](GAMEMODDING.md) and [IOT_C.md](IOT_C.md).

`features/courses/ReadingTrack.jsx` is a shared, content-driven hub/course shell for reading-only tracks.
A `track` config object carries the route `base`, the `courses` array, a `tag`, a default `codeExt`, an
optional `codeNote`, the search `haystack`, the `difficulties`, and the translated hub chrome (`eyebrow`,
`title`, `intro`, `metrics`, `continueLabel`, `capstoneId`, `capstoneLabel`, `allLabel`, `searchLabel`,
`disclosure`, `langNote`, `reviewedNote`). Each course supplies four `lessons` (each with a `question`),
guided `steps`, an `expected` result, a single self-contained `code` artifact, a `challenge` and a
five-question 80% `exam`. The download filename is `<id>.<course.codeExt ?? track.codeExt>`, so a track whose
courses mix file types (load balancing: `conf`/`cfg`/`yaml`) sets `codeExt` per course; the artifact is never
executed in the browser. Progress, rewards and certificates reuse the existing `vq.courses.v1` system; the
certificate catalogue adds `avr.json`, `cuda.json`, `pytorch.json`, `kernel.json`, `loadbalancer.json`,
`distributed.json`, `kubernetes.json`, `gamemodding.json` and `iot-c.json`. `CudaPage.jsx`, `PytorchPage.jsx`, `KernelPage.jsx`,
`LoadBalancerPage.jsx`, `DistributedPage.jsx`, `KubernetesPage.jsx`, `GameModdingPage.jsx` and `IotCPage.jsx` are thin wrappers that import their
JSON and render `ReadingTrack`; a `hardware` domain in `coursesDirectory.js` hosts the Embedded IoT in C card. No board, simulation, sandbox,
assistant, MCP or showcase contract is extended; the course discovery API is unchanged.


## 28. Microsoft Excel & Data Analytics track and spreadsheet simulator (2026-10-29)

`/excel` and `/excel/:lessonId` follow [EXCEL.md](EXCEL.md). Ten comprehensive courses provide forty
substantive lessons with section questions, ten guided business dataset labs, applied challenges, and ten
five-question 80% certification exams issuing verifiable server-signed PDF certificates. Existing course
progress, learning rewards (`vq.learning.v1`), and certificate issuance apply. The certificate catalogue
adds `excel.json` (`content/course-catalog.json`, total certificate courses bumped from 244 to 254).

`engine/excel/` implements a complete in-browser spreadsheet calculation engine:
- `formulaParser.js` tokenizes literals, cell references (`A1`, `$A$1`), ranges (`A1:C10`), operators,
  and built-in Excel functions for Math, Statistics, Logic, Lookup (`VLOOKUP`, `INDEX/MATCH`, `XLOOKUP`),
  Text (`TRIM`, `CONCAT`, `TEXTJOIN`), Date/Time (`DATEDIF`, `EDATE`), and Analytics (`CORREL`, `PERCENTILE`).
  It performs topological calculation with cycle detection returning `#CIRCULAR!`.
- `sheetModel.js` manages a 2D sparse cell grid with formatting (`currency`, `percent`, `number`, `integer`),
  styling, CSV import/export, descriptive statistics profiling (`computeDescriptiveStats`), and pivot table
  cross-tabulation (`computePivotTable`).
- `features/excel/` provides the interactive Excel simulator IDE: `ExcelRibbon`, `ExcelFormulaBar`,
  `ExcelGrid` (sticky headers, inline cell editing, range selection, keyboard navigation), `ExcelStatusBar`,
  `ExcelPivotModal`, `ExcelStatsModal`, `ExcelChartModal` (SVG Column, Line, and Pie charts), and
  `ExcelFunctionDirectoryModal`.
- `/sandbox?bench=excel` opens the standalone Microsoft Excel IDE in `SandboxBenchLayout`, registered as
  the eleventh sandbox bench in `sandboxDirectory.js`. An `ai-math` domain in `coursesDirectory.js` hosts the
  course card (total courses bumped from 19 to 20). No external runtime, Python environment, or Microsoft Office
  software is required; all evaluations execute deterministically in the client browser.

## 29. Connected learning map (2026-11-09)

`frontend/src/features/courses/learningMap.js` owns the cross-track connections of the hardware family
(see COURSES.md, "Connected learning map"). Exports:
- `MAP_TOPICS`, each `{ id, layer, title, short, hub, start, bench, benchLabel, deeper? }`. `layer` is
  `'applied'` (robotics, vision, iot, drone), `'foundation'` (electronics, programming) or
  `'security'` (networking, cybersecurity; not drawn on the hardware square).
- `SECURITY_BRIDGES`, with the same shape as `MAP_BRIDGES`. They link networking and web-security
  courses course by course; all have `joined: false`.
- `MAP_BRIDGES`, each `{ id, between: [a, b], joined, title, flow, summary, steps, tryIt }`.
- `FOUNDATION_LINKS`, each `{ foundation, topic, course, lesson, note }`.
- `STEP_KIND_LABELS`.
- Helpers: `getTopic`, `isAppliedTopic`, `otherEnd`, `bridgesOf`, `bridgeBetween`, `foundationLinksOf`,
  `topicForTrack`, `connectionsAt(route)` → `{ bridges, usedIn, builtOn }`, and `hasConnections(route)`.

A step or lesson reference is `{ kind: 'course'|'robotics'|'vision'|'tutorial'|'networking'|'cyber', id, title, href }`.
`connectionsAt` covers both bridge lists.
`title` must equal the authored content title, so hubs never import each other's curricula. Every pair
of applied topics has exactly one bridge. `joined` is true only where one lab passes data from one side into the
other; today that is `vision-integration`. `ConnectedMap` (hubs) and `LessonConnections` (lesson pages) are views on
this module. They change no route, progress, exam, certificate, reward or sandbox contract.

## 30. Networking track and network simulator (2026-11-09)

`/networking` and `/networking/:lessonId` follow [NETWORKING.md](NETWORKING.md). They use `ReadingTrack`
with these optional slots, which every other reading track simply omits:
- `track.Lab` renders inside the guided-lab section;
- `track.hubExtra` renders below the disclosure;
- `track.benchHref` and `track.benchLabel` add a hub button;
- `track.labNote` replaces the default note in the guided-lab section;
- the source section renders only when the course has `code`.

`ReadingTrack` also mounts `LessonConnections` for every course; it renders nothing for courses off the map.

`/sandbox?bench=network` is the twelfth bench (`saving: 'manual'`, `vq.network.project.v1`).
`content/networking.json` is `{ reviewedAt, courses }`. Its course shape:
- the reading-track fields;
- `lessons[].exampleDevice` (`router|switch|pc|none`);
- `lab: { title, brief, topology, goals, solution }`.

The certificate catalogue adds `networking.json` (now registered in `content/course-catalog.json`, §32).

`engine/network/` is plain JavaScript (no DOM, timers or randomness). Its exports:
- `addr.js`: IPv4 and MAC helpers.
- `model.js`: `DEVICE_TYPES`, `validateProject`, `parseProject`, the editing helpers and `hostAddressing`.
- `sim.js`: `buildNetwork`, `routingTable`, `ospfNeighbors`, `ping`, `traceroute`, `httpGet`, `nslookup`,
  `dhcpRenew` and `emptyState`.
- `cli.js`: `createSession`, `execute → { project, session, output, events }`, `promptFor`, `cliError`
  and `runningConfig`.
- `desktop.js`: `runDesktop` and `browse`.
- `checks.js`: `checkGoals` and `applySolution`.
- `lab.js`: `labProject`.

Every operation returns its event list for the step-by-step view. Runtime tables (`arp`, `mac`, `nat`,
`hits`, `bindings`) live in a separate state object that is never saved. Projects do not extend
CircuitDoc, the saved-circuit API, showcase or campaign contracts.

## 31. Label Studio track and labeling studio (2026-12-07)

`/label-studio` and `/label-studio/:lessonId` follow [LABEL_STUDIO.md](LABEL_STUDIO.md). They use
`ReadingTrack` with the §30 slots: `Lab` (lab files and the practice studio), `hubExtra` (the stage
overview), `benchHref`, `benchLabel` and `capstoneId: 'ls-capstone'`.

`/sandbox?bench=label-studio` is the thirteenth bench (`saving: 'manual'`). `&lesson=<id>` opens that
course's preset.

`content/label-studio.json` is `{ title, reviewedAt, versions, stages, courses }`:
- `versions`: `{ labelStudio, sdk, dockerImage }`;
- `stages[]`: `{ id, range, title, summary }`;
- each course has the reading-track fields plus `stage`, `steps[4]`, `expected`, `practice[3]` and
  `challenge { task, acceptance }`. Lessons carry `example` and `pitfall` strings.

The track is registered in `content/course-catalog.json` (§32), which adds it to certificates.

`engine/labeling/` is plain JavaScript and runs in Node. Randomness comes only from seeded
`createRandom`. Its exports:
- `xml.js`: `parseXml`, `XML_LIMITS`, `XmlError`, `walk`, `textContent`.
- `config.js`: `OBJECT_TAGS`, `CONTROL_TAGS`, `STUDIO_TAGS`, `analyzeConfig → { ok, rejections, warnings,
  objects, controls, relations, dataKeys, unsupported, root }`, `checkTasks`, `resolvePath`.
- `tasks.js`: `parseTasks(text, report) → { tasks | null, findings }`, `TASK_LIMITS`, `localFilesUrl`.
- `results.js`: the result builders, `REGION_TYPES`, `validateResults`, `toPercent`, `toPixels`.
- `convert.js`: `exportJsonMin`, `exportCsv`, `exportYolo`, `exportCoco`, `exportVoc`, `exportConll`,
  `availableExports`, `pythonFloat`.
- `agreement.js`: `cohenKappa`, `fleissKappa`, `iou`, `matchBoxes`, `boxAgreement`, `spanAgreement`,
  `choiceAgreement`, `majorityVote`, `goldAccuracy`.
- `model.js`: `trainNaiveBayes`, `predictProba`, `evaluate`, `STRATEGIES`, `rankByUncertainty`,
  `stratifiedSplit`, `simulateLearningCurve`, `predictionFor`, `suspiciousLabels`.
- `presets.js`: `PRESET_IDS`, `presetFor(id, variant)`, `CONFIGS`, `ANNOTATORS`, `LEARNER`, `GOLD`.

Tasks, annotations, predictions and results use Label Studio's JSON shapes, so a studio project
exports the same JSON as Label Studio. Notebooks are `{ format: 'voltquest-labeling', version: 1,
lesson, variant, config, tasks, notes }` under `vq.label-studio.v1.<lesson>` (1.5 MiB). They do not
extend CircuitDoc, the saved-circuit API, showcase or campaign contracts. `engine/labeling/golden/`
holds real Label Studio exports; `convert.test.js` compares against them, so do not edit them by hand.

## 32. Course catalogue registry (2026-12-07)

`content/course-catalog.json` is the single list of course tracks: `{ version: 1, tracks: [{ id, title,
label, hubTitle, domain, route, file, key }] }`. `file` is a content file and `key` the array inside it
(`courses`, or `tutorials` for robotics and vision). Course ids are unique across all tracks.

Readers:
- backend `services/catalog.py`: `load_catalog(content_path) → { tracks, courses }`, each course with
  `track` and `path`; certificates (`certificate_courses`) and later server features resolve course ids
  here. Duplicate ids raise.
- `frontend/courseCatalog.js`: `readCourseCatalog`, `trackStats`, `clientCatalog` and the Vite plugin
  that serves `virtual:vq-course-catalog` (`TRACKS`: id, title, label, hubTitle, domain, route and
  computed `courses`, `lessons`, `exams`). `src/content/tracks.js` wraps it (`trackById`,
  `trackForPath`, `metricsValues`).
- `vite-sitemap.js` (hub and course routes), `vite-prerender.js` (titles `<course> — <label> — VoltQuest`),
  `SeoManager.jsx` (hub titles and section labels), `AppHeader.jsx` (navigation section),
  `coursesDirectory.js` cards (metrics are templates such as `{courses} Courses · {lessons} Checkpoints`,
  filled from `TRACKS`) and `catalogDoc.js`, which writes `docs/CATALOG.md`.

`frontend/courseCatalog.test.js` fails when a track or course is incomplete, an id repeats, a
prerequisite does not resolve or forms a cycle, a track lacks an app route, directory card, sitemap entry
or title, a card types its own counts, or `docs/CATALOG.md` is stale (`npm run catalog:doc`).

Adding a track: add its content file and registry entry, an App route and page, a directory card, and
interface translations. Certificates, sitemap, prerendering, titles, navigation and counts follow.

## 33. Security foundation: migrations, limits, audit, revocation, backups (2026-12-07)

Schema changes go through Alembic (`backend/app/db/migrations`, `alembic.ini`). `create_all()` keeps its
name and runs `upgrade head`; revision `0001_baseline` is idempotent and adopts databases created by the
old `create_all`. Startup takes a PostgreSQL advisory lock (`7316204511`) or, on SQLite, a file lock
beside the database, so several workers can start together. CLI: `python -m app.db.migrate
upgrade|current|heads`. New tables or columns need a new revision; `tests/test_migrations.py` fails when
the migrated schema and the models differ. SQLite connections run `PRAGMA foreign_keys=ON`.

Tokens: `create_token(player_id, version)` adds `ver`; `decode_token` returns `(player_id, version)` or
`None`; `auth.resolve_player` rejects a version different from `players.token_version`.
`players.sign_out_everywhere` increments it.

Rate limits: `services/rate_limits.py`. `SharedBudget(scope, per_subject, overall, window_seconds,
error).spend(db, subject)` counts fixed windows in `rate_limit_buckets` and raises `TooManyRequests(error)`.
Spend before changing anything: counting commits the session. Budgets: login (10 per username and 100
per client address / 15 min), guest creation (200 per address / hour; neither has an overall cap, which
would let anyone lock every learner out), claim
(10 per player / 15 min), certificates (20 per player, 2000 overall / 10 min), community threads (5 / 120
per 10 min) and replies (30 / 600), assistant (10 per player, 60 overall / min, plus one request in
flight per player and four per process). Client addresses are hashed (`request_context.client_key`).
`TRUST_PROXY_HEADERS=true` takes the address from `X-Real-IP`, else the last `X-Forwarded-For` hop; set
it only when the API is reachable solely through the proxy (as in both compose files).

Audit: `services/audit.py`. `record(db, action, actor_id, target_type, target_id, detail)` adds an
`audit_events` row to the caller's transaction; `action` must be in `ACTIONS`. Details hold identifiers
and outcomes only, never passwords, tokens, message bodies or exam answers. `actor_id` becomes null when
the player is deleted. Recorded today: login and failed login, claim, rename, sign-out-everywhere,
certificate issued, project published/unpublished/deleted, community thread and reply withdrawn, answer
marked, MCP token created and revoked.

Requests: `RequestContextMiddleware` (pure ASGI) sets `request_id_var` and `client_ip_var`, adds
`X-Request-ID`, writes one `voltquest.access` log line per request and answers unhandled exceptions with
500 `{detail: "internal_error", request_id}`. `LOG_FORMAT=json` selects `core/logging.JsonFormatter`.

Secrets: `Settings.jwt_secret_problem()` flags a missing, published (`KNOWN_PUBLIC_SECRETS`) or
shorter-than-32-byte secret; `warn_insecure()` warns, or raises when `APP_ENV=production`.

Backups: `python -m app.db.backup export|restore <file.json.gz>` (`app/db/backup.py`). Tables are
reflected from the database, so both work at any schema revision. Export writes every table except
`rate_limit_buckets`, parents first, with the schema revision, in one transaction (REPEATABLE READ on
PostgreSQL). Restore refuses a database with rows; it migrates an empty database up or down to the
backup's revision, loads every row in one transaction, then upgrades to head, so older backups restore
into the current version. `tests/test_backup.py` (SQLite) and `make check-postgres`
(`backend/scripts/verify_postgres.py`: legacy adoption with concurrent upgrades, exact concurrent
rate-limit counts, backup round trip, older-revision restore, PostgreSQL to SQLite) cover it.

Startup: several workers start together. Migrations take the lock above; showcase seeding treats a
unique-key conflict as "another worker seeded first" (`showcase.seed_showcase_projects`).

## 34. Server-side course progress (2026-12-07)

Tables (migration `0003_course_progress`): `course_progress` (primary key `player_id, course_id`;
`course_version`, `read_lessons` JSON, `attempts`, `best_percent`, `last_percent`, `imported_attempts`,
`imported_best_percent`, `updated_at`) and `course_exam_attempts` (`id`, `player_id`, `course_id`,
`course_version`, `percent`, `passed`, `created_at`; no answers). Both cascade with the player.

`services/course_progress.py`: `list_progress`, `set_reads`, `record_attempt` (rate limited, graded by
`catalog.grade_exam`, which certificates also use) and `import_browser_progress`. A row at an older
course version resets on next use; `list_progress` omits it. Only server-graded attempts set `passed`.

Frontend: `features/courses/progressSync.js`:
- `pushCourseReads` — debounced; called by `saveCourseProgress` when the read set changes.
- `submitExamAttempt` — called by `Assessment` for exams with a `course`. Without a session, or on a
  network/5xx/429 failure, the attempt is queued in `vq.courses.pending.v1` (at most 50).
- `mergeServerProgress` — pure merge (reads combined, larger counts and best scores kept).
- `syncCourseProgress({ id, username })` — called from `App.jsx` when the signed-in player changes.
  For a guest only, imports the browser record once (`vq.courses.sync.v1`). Then sends queued
  attempts, pulls and merges into `vq.courses.v1`, fires `vq:course-progress`, and sends read sets
  the account lacks (always a superset of the account's).
- `forgetCourseProgress` — `playerStore.login` and `logout` call it: an identity switch clears
  `vq.courses.v1`, the sync marks and the queue, as the campaign store does with its progress.

Course pages hold progress through `useCourseProgress(course)` and hubs call
`useCourseProgressUpdates()` (`progress.js`); both re-read on `vq:course-progress` and on `storage`
events, so a page opened before the merge never saves stale reads over the account's. New course
shells must use them instead of `useState(() => readCourseProgress(course))`.

## 35. Learning paths and competencies (2026-12-07)

`content/paths.json` holds `competencies` and `paths` over courses in `course-catalog.json`.
`services/paths.py` validates the whole document against the catalogue when it loads it; any problem
serves no paths at all (logged), and `backend/tests/test_paths.py` keeps the shipped file valid.

Document rules (`paths.validate`):
- Ids are lowercase slugs, unique among paths, among competencies, and among a path's modules.
- A path has `version` (positive integer), `title`, `category`, `summary`, `introduction`, a non-empty
  `objectives` list, `nextSteps` (other path ids) and at least one required module.
- A module has `title`, `summary`, `optional`, `courses` (catalogue ids with a gradable exam) and
  `requires` (ids of *earlier* modules of the same path, so there are no cycles). A course appears once
  per path. A required module never requires an optional one.
- Every prerequisite of a course is in the same module or in a module reachable through `requires`.
- A competency has `title`, `description`, `difficulty` (Fundamental, Intermediate, Advanced or Expert),
  `assessmentCriteria`, `masteryThreshold` (1–100), `courses` (catalogue ids with a gradable exam) and
  `requiredSkills` (other competency ids, no cycles).

Progress rules (computed on every read from `course_progress.current_rows`; nothing is stored but the
enrollment):
- A course is passed when its best exam score at the current course version is at least 80%:
  `passed_by: "server"` when graded here, `"self_reported"` when it only comes from imported browser
  history.
- A module is `completed` when all its courses are passed (either source) and every module it requires
  is completed; `available` when every module it requires is completed; otherwise `locked`. A pass in a
  locked module is kept and counts once the module unlocks.
- A path is complete when every required module is completed; *verified* when, in addition, every
  required course has a server-graded pass.
- A competency is `mastered` when every related course has a server-graded best score at or above its
  `masteryThreshold`, `in_progress` when the learner has read a lesson or taken an exam in one of its
  courses, otherwise `not_started`. Self-reported scores never count toward mastery or certificates.
  `requiredSkills` is advice on what to study first and does not gate mastery.
- A course version change resets that course's pass, so module, path and competency status can move
  back; there is no stored completion date to contradict it.

What the server enforces is path credit and its order. It does not lock course pages, exams or
certificates: PRD 3.1-AC7 keeps the original catalogue open.

Table (migration `0004_path_enrollments`): `path_enrollments` (primary key `player_id, path_id`;
`path_version`, `enrolled_at`; cascades with the player). Enrolling stays idempotent when two requests race: the
losing insert is rolled back and the existing enrollment returned. Leaving deletes with one statement
and records `path.left` only when a row was removed. Endpoints: API.md "Learning paths and
competencies".

Frontend: `features/paths/` — `PathsPage` (`/paths`), `PathPage` (`/paths/:pathId`), and `YourPaths` /
`YourCompetencies` (also on `/profile`). Status comes only from the API; `pathsModel.js` labels it and
never re-implements a rule. `PathPage` reloads progress on `vq:course-progress`. The sitemap,
prerendered metadata and `SeoManager` list `/paths` and each path when `paths.json` has paths.

## 36. Global search (2026-12-07)

`GET /api/search` and `GET /api/search/suggest` (API.md "Global search") search public material only.
`services/search.py` holds the rules; `domain/search.py` holds the pure text functions.

Sources:
- **Content index** (in memory, one per content directory): learning paths (title, summary, introduction,
  objectives, module titles and summaries), competencies as `topic` (title, description, assessment
  criteria, related course titles; each links to its first path containing one of its courses at
  `/paths/{path}#competency-{id}`), catalogue courses (title, summary, track, lesson titles, outcomes,
  lesson text), tutorials (title, summary, concepts, challenge, steps) and campaign levels in world order
  (title, summary, concepts). Exam and practice questions, answers, explanations and level solutions are
  never read into the index. The index is derived data: it is built on the first search after start-up
  and rebuilt after `catalog.clear_cache()` (which also clears the paths and search caches); it never
  writes to `content/`.
- **Database, on every search**: projects with `is_public` and a `share_slug`, and discussions in
  `community.LIVE_THREADS` (not withdrawn, or withdrawn with replies). A withdrawn opening post is never
  matched and its summary is empty — the same `community.thread_text_matches` rule as the community
  search, so the two cannot disagree. Private projects, player data and AI conversations are not searched.

Matching and ranking:
- Text is normalised to lowercase ASCII words (`[a-z0-9]+` plus trailing `+`/`#`, so `C++` and `C#`
  survive). A query keeps its first 8 distinct words, each cut to 40 characters; every word must match.
- Content: a word matches the start of a word. Points: whole title word 12, title word prefix 9,
  keyword prefix 4, body prefix 1; the whole query as a phrase in the title +15, at the start of the
  title +5. Ties go by type (path, course, topic, tutorial, level, project, thread), then content order.
- Database: each word is a `LIKE` on `lower(column)` with `%`, `_` and `\` escaped, so it matches
  anywhere in the text and keeps accents. Matched rows are ordered with the same scoring (at least 1
  point). Each community type contributes its 530 most recent matches (`MAX_OFFSET + MAX_LIMIT`) to the
  ranking; `total` and the facets use SQL counts.
- `sort=recent` puts dated results (projects, discussions) first, newest first, then relevance.
- A difficulty filter leaves out community results (they have no difficulty). Facets count with every
  filter except their own. With no results, up to six learning paths are recommended.

Limits: 120 searches per client address per minute (`rate_limits.SEARCH`, shared across workers, no
overall cap); suggestions read the content index only and are not limited. Offsets stop at 480 with
at most 50 per page, so the first 530 results can be paged (the interface pages the first 500).

Frontend: `features/search/` — `SearchPage` (`/search`) keeps the query, types, difficulty, category,
sort and page in the address; typing updates it after 350 ms. Suggestions are plain links. The header
links to `/search` from 640 px; below that it is an entry in the section menu. `/search` is in
`robots.txt` `Disallow` and not in the sitemap (its results are pages that are). `PathPage` gives each
competency an `id="competency-{id}"` anchor, scrolls to it and opens its details.

## 37. PCB Engineering Studio and Drone Engineering Lab (2026-12-10)

### Routes and content

- `/pcb` and `/pcb/studio` render `features/pcb/PcbStudioPage.jsx`. `/pcb-engineering` and
  `/pcb-engineering/:lessonId` render the 36-course track on the shared `ReadingTrack` shell.
- `/drone-lab` renders `features/drone-lab/DroneLabPage.jsx`. `/drone`, `/drone-engineering` and
  `/drone-engineering/:lessonId` render the 20-course drone track.
- `content/pcb-engineering.json` and `content/drone-engineering.json` are registered entries in
  `content/course-catalog.json` with `route`/`file`/`key`. They are therefore part of the backend
  certificate/progress/search catalogue. Do not add a route without the registry entry.
- **Mechanical courses (2026-12-24).** PCB courses 21–28 (`Advanced`) and 29–36 (`Expert`) teach mechanical
  engineering for electronics. They are generated: edit `scripts/pcb_courses/` and run
  `python3 scripts/generate_pcb_mechanical_json.py`; never edit them in the JSON. The generator leaves
  courses 1–20 untouched, runs every calculator and rejects a printed number that the course text does not
  contain. Extra fields: `tags` (searchable, on the hub and in `/api/search`), `studioLab` (`circuit` = the
  studio solves an equivalent circuit, `board` = its board tools are used, `calculator` = no studio solver),
  `code` and `codeExt: "py"` (a standard-library program) and a per-course `reviewedAt`.
- **Difficulty scale.** `Fundamental` 1, `Intermediate` 2, `Advanced` 3, `Expert` 4, in both
  `frontend/courseCatalog.js` and `backend/app/services/catalog.py`. An unknown label ranks as Intermediate,
  so add a level in both files, in `services/search.py`, `services/paths.py` and `searchModel.js`.

### PCB engine contracts (`frontend/src/engine/pcb/`)

- **Units:** all physical project/simulation/layout data is SI, including footprint `heightM` (metres). Symbol geometry is millimetres on a
  1.27 mm grid. `formatSI`/`parseSI` are display helpers only.
- **Project:** `createPcbProject`, `validatePcbProject`, `importPcbProject`, `exportPcbProject`,
  `refreshProject`, `storeValidation`, `addExperiment`, `checkpoint`, `restoreCheckpoint`,
  `duplicateProject`, `submissionSnapshot`. Schema version 1, import limit 2 MB, experiment limit 60,
  checkpoint limit 20.
- **Schematic/netlist:** `createSchematic`, `addComponent`, `addWire`, `addJunction`, `addLabel`,
  `moveComponent`, `rotateComponent`, `mirrorComponent`, `buildNetlist`, `netlistToSpice`.
  Connectivity is global by label/power name; crossings need an explicit junction; conflicting names
  are errors.
- **Simulation:** `runOperatingPoint`, `runTransient`, `runAc`, `runMonteCarlo`, `spectrum`,
  `responseMetrics`, `summarizeTransient`. Inputs: `temperatureC`, `seed`, `faults`, mode options,
  optional `cancel`/`progress`. Results include `inputs`; element results are keyed by reference and
  carry `elementId`. Supported models and limits are in `docs/PCB.md §5`.
- **Layout/validation/export:** `syncLayout`, `boardPads`, `computeAirwires`, `addTrace`, `addVia`,
  `runErc`, `runDrc`, `validateDesign`, `manufacturingPackage`, `checkManufacturingOutputs`.
  Findings always carry severity/category/message/explanation/recommendation/location/target.
- **Assistant:** `assistantContext`, `reviewDesign`, `applyProposal`, `explainCircuit`. The reviewer
  never mutates a project; only `applyProposal` returns a new project after explicit approval.

### Drone lab contracts (`frontend/src/engine/drone-lab/`)

- **Control:** `simulateTuning`, `tuningMetrics`, `explainTuning`, `PID`, `PRESETS`; deterministic for
  a seed.
- **Estimation:** `simulateImu`, `calibrate`, `complementaryFilter`, `madgwickFilter`,
  `kalmanFilter`, `compareFusion`.
- **Mission:** `MISSION_STATES`, `TRANSITIONS`, `createMission`, `validateMission`,
  `simulateMission`; planned vs flown paths and event timeline.
- **Faults/telemetry:** `FAULTS`, `simulateFaultRun`, `diagnose`, `diagnosticReport`,
  `compareDiagnostic`, `analyzeTelemetry`, `detectAnomalies`, `telemetryCsv`, `compareFlights`.
- **HIL:** `HIL_ENABLED` is false; profiles are never `verified`; compatibility is contract-level only
  and always `realHardwareCompatible: false`. Do not present these helpers as flight firmware.

### Assessment

`engine/engineering/assessment.js` exports `DEFAULT_WEIGHTS` (15/20/20/20/10/15),
`assessPcbLab`, `assessDroneLab`, `weightedScore`, `attemptSummary`. Scores come from project,
netlist, ERC/DRC, simulation, mission, diagnostic and saved-artifact evidence. Any failed critical
check returns `score: 0`, `safetyBlocked: true`, `passed: false`.

### Persistence boundaries

PCB projects and drone lab runs/checklists are local browser storage (`vq.pcb.*`,
`vq.drone-lab.v1`), not account storage. Autosave is per-browser; JSON export is the durable copy.
Server-backed engineering projects, submission uploads and a server assessment endpoint are not
implemented. Imported PCB projects are schema-checked and bounded before load.

### Verification

See `docs/ENGINEERING_STUDIO.md §6` for the exact test files. Full-suite, lint, build and backend
results are recorded in `AGENTS.md` when that verification is run. The studio is not a fabrication or
flight certification, and the lab is not PX4/ArduPilot.

## 38. Languages and language URLs (2026-12-14)

Six locales: `en` (default, source text), `id`, `es`, `ja`, `ru`, `zh-CN`. `frontend/localeRoutes.js` is the
single list, shared by the app and the build: `LOCALES`, `LOCALE_NAMES`, `LOCALE_PREFIX`, `OG_LOCALE`,
`splitLocale(pathname) → { locale, path }`, `localizePath(path, locale)`, `alternateLinks(path, origin)` and
`localizeTitle(title, translate)`.

**Dictionaries.** `src/i18n/locales/<locale>.json` maps English display text to a translation, one flat
object per locale, all with the same keys (the old `src/i18n/id.json` is gone; its curated Indonesian
won where both had a key). `es`, `ja`, `ru` and `zh-CN` are machine translations; `id` is curated for the
6,940 strings the old file had and machine-translated for the rest. English needs no file. Each locale
loads in two steps: `loadLocaleCore(locale)` imports `<locale>.json?core`, which `vite-locales.js` builds
from the same file with only the keys that are string literals in non-test source plus every page title
and description segment (`routeMetadataStrings`), and `src/main.jsx` waits for that before the first
paint; `loadLocale(locale)` imports the whole file, which `LocaleProvider` starts as soon as a locale is
active and re-renders on arrival (a `revision` in `t`'s dependencies). Chunks are named
`locale-core-<locale>` and `locale-<locale>`; `scripts/check.sh` fails if one loads eagerly or if the
initial payload plus the largest core chunk exceeds the budget. A dictionary key never has edge whitespace (`translate`
trims before lookup), placeholders (`{name}`) appear in the translation unchanged, and
`i18n/codeGuard.js` `codeDamage(source, translated)` must report nothing: code-like entries stay English,
and identifiers, calls, member access, file names and code keywords inside statements appear verbatim.
`i18n.test.jsx` holds every file to these rules; `sourceStrings.test.js` requires every literal
`t('…')` message in the source to be a key in every file, and `vite-locales.test.js` requires every page
title segment and description to be translated in every file. A new English string goes into all five files; the
English text itself is an allowed value until someone translates it.

**URLs.** English pages have no prefix and are `x-default`. Other languages use `/id`, `/es`, `/ja`, `/ru`,
`/zh-cn` before the same path (`/ja/courses`, `/zh-cn` for the home page). `src/i18n/localeHistory.js`
`createLocaleHistory` wraps the browser history so the router and every route see unprefixed paths and
every link, `navigate()` and `useHref` gets the current prefix. Changing language replaces the current
URL in place (`history.replaceState`): nothing remounts and unsaved editor text survives. Back/Forward
into an entry of another language switch the language to match. On start-up the URL prefix wins over
the stored `vq.locale`; an unprefixed URL with a stored non-English choice is replaced client-side by
the prefixed one. There is no server or `Accept-Language` redirect, so crawlers always get the URL they asked for.

**SEO.** `SeoManager` sets the translated title (`localizeTitle`: segments around ` — ` are dictionary
keys, `VoltQuest` stays, `Level <id>` uses `Level {id}`), the canonical URL of the page in its own
language, `og:url`, `og:locale` and seven `<link rel="alternate" hreflang>` (six locales plus
`x-default`). `vite-prerender.js` writes the same head into static HTML for every route and language
(`localizeMetadata`): English as before; other languages once as `dist/<prefix>/<path>.html`, which nginx
serves for `/<prefix>/<path>` via `try_files $uri.html`, plus `<path>/index.html` where the path has child
pages (otherwise `/ja/courses/` would hit a directory without an index and return 403), and
`dist/<prefix>.html` and `dist/<prefix>/index.html` for each home page; each with `<html lang>`. Strings without a translation
fall back to English. The sitemap lists every route in every language, each `<url>` with all seven
`xhtml:link` alternates (including itself). `robots.txt` repeats the per-player, user-generated and
search `Disallow` rules under every prefix.


## 39. Cryptography Engineering Academy (2026-12-21)

The binding specification is [`docs/CRYPTOGRAPHY.md`](CRYPTOGRAPHY.md); this section lists the contracts
other parts of the platform rely on.

- **Routes.** `/cryptography` (hub), `/cryptography/<level>` for `beginner`, `intermediate`, `advanced`,
  `expert`, `/cryptography/:courseId` (one `<Route path="/cryptography/:courseId">`; level ids are
  resolved first, so no course id may equal a level id) and `/sandbox?bench=cryptography` with optional
  `&lesson=<courseId>` (the course's lab preset) or `&tool=<toolId>`. All under the language prefixes of
  §38. `features/cryptography/CryptographyPage.jsx` is one lazy chunk; the engine is the
  `cryptography-model` chunk and `@noble/*` the `noble-crypto` chunk, and `scripts/check.sh` fails the
  build if any of them is requested eagerly.
- **Content.** `content/cryptography.json` (32 courses, `{ title, reviewedAt, levels, badges, library,
  courses }`) is generated by `scripts/generate_cryptography_json.py` from
  `scripts/cryptography_courses/*.py` and registered in `content/course-catalog.json` as track
  `cryptography` (domain `security-hpc`), so the backend grades its exams, issues certificates, syncs
  progress and indexes it for search; it brought the catalogue to 361 courses (377 since §37's mechanical courses). `content/cryptography-code.json`
  (exercises and companions) is loaded only by the code playground and is not part of the catalogue.
  Courses keep the platform `difficulty` scale; the academy's four-step `level` is an extra field.
- **Progression.** Level status, badges and the recommended course are pure functions of course
  progress (`features/cryptography/academy.js`); nothing new is stored server-side. Level locking is
  advisory: no course page, exam or certificate is gated. The `cryptography-engineer` learning path
  (`content/paths.json`, 9 paths) enforces order where paths do. Applied challenges are self-assessed in
  `vq.crypto.challenges.v1` (this browser only). Learning XP follows LEARNING_REWARDS.md unchanged.
- **Browser storage.** `vq.crypto.experiments.v1` (saved lab settings, ≤ 30), `vq.crypto.notebook.v1`
  (run history: tool, settings, summary, ≤ 100), `vq.crypto.code.v1` (exercise drafts per course and
  mode), `vq.crypto.challenges.v1`. None holds a generated key, shared secret or result marked secret.
- **Secrets.** Lab tools run in the browser and never call the backend. Real keys (Web Crypto,
  `@noble/post-quantum`, `@noble/hashes`) are generated per run; private Web Crypto keys are
  non-extractable; result items marked `secret` are shown but stripped from exports
  (`lab/experiments.js` `publicResult`), and `lab/tools.test.js` checks every tool's export against
  its `result.secrets`.
- **Learner code.** Only JavaScript runs, in a module Web Worker per run with network and storage APIs
  removed, terminated after 4 s (`playground/runner.js`). Python and C companions are downloads; the
  backend test suite runs them (`backend/tests/test_cryptography_content.py`), so `backend/requirements.txt`
  includes `cryptography` 50.x.
- **SEO.** Hub and level titles and descriptions live in `features/cryptography/seo.js`, shared by
  `vite-prerender.js` and `SeoManager`. Course pages use the catalogue rule (`<title> — Cryptography —
  VoltQuest`, summary as description). The sitemap lists the hub, level pages, courses, the bench and one
  bench preset per course. Course and level pages add schema.org `Course` and `BreadcrumbList` JSON-LD in
  the browser, with no ratings, prices or accreditation.

## 40. Digital Forensics & Cyber Investigation Academy (2026-12-25)

The binding specification is [`docs/DIGITAL_FORENSICS.md`](DIGITAL_FORENSICS.md); this section lists the contracts
other parts of the platform rely on.

- **Routes.** `/digital-forensics` (hub), `/digital-forensics/:courseId` (level ids, `tools` and `python` are resolved first, so
  no course id may equal one of them), `/digital-forensics/:courseId/:itemId` (one tool guide or Python exercise) and
  `/forensics-lab` with `?case=<id>` and, for a guided pack, `&course=<courseId>`. `/sandbox?bench=forensics` redirects to
  the workbench. `/courses?track=digital-forensics` is the track's own catalogue page with filters. All under the language prefixes of §38.
- **Content.** `content/digital-forensics.json` (52 courses, plus levels, domains, tiers, competencies, tool guides and library) is generated by
  `scripts/generate_forensics_json.py` from `scripts/forensics_courses/` and registered in `content/course-catalog.json` as track
  `digital-forensics` (domain `security-hpc`), so the backend grades its exams, issues certificates, syncs progress and indexes it for
  search; it brings the catalogue to 429 courses. The same run merges ten learning paths and eighteen competencies into
  `content/paths.json` (19 paths) and writes `content/digital-forensics-python.json`. A partial run never touches `paths.json`.
- **The client never downloads the whole course file.** `frontend/vite-forensics.js` serves it as virtual modules: a small index and one lazy
  chunk per course (`forensics-course-<id>`) and for the tool guides (`forensics-tools`). Pages, engine (`forensics-model`) and these chunks
  must stay out of the initial payload; `scripts/check.sh` fails the build otherwise.
- **Evidence.** `content/digital-forensics/packs/<case>.zip` holds real files in real formats, all synthetic. The bytes are parsed in a module worker
  (`features/forensics/lab/`); the page gets slices and records and has no operation that writes an original. The engine
  (`src/engine/forensics/`) is plain JavaScript without DOM, timers or randomness and never executes a file. Packs are binary in `.gitattributes`.
- **Ground truth.** `content/digital-forensics/truth/<case>.json` is loaded only when a learner checks or submits work. Every answer, event and key fact has a
  proof query that `cases.test.js` runs against the packed bytes, and the reference solution of every mission scores 100.
- **Practical results are local.** Case work, scores, laboratory results, tiers, competencies and Python results live in this browser and are labelled so. Exams, certificates,
  `/paths` mastery and XP follow the existing server rules unchanged.
- **Browser storage.** `vq.forensics.case.<id>` (work on one case: references, notes, answers and report text, never evidence bytes),
  `vq.forensics.results`, `vq.forensics.python`, `vq.forensics.python.drafts`, `vq.forensics.investigator`, `vq.forensics.display`,
  `vq.forensics.recent`. The case manager exports and imports case work as JSON.
- **Learner code.** Python runs in Pyodide (pinned npm package, served from `/pyodide/<version>/` by `vite-pyodide.js`, cached as immutable by
  `nginx.conf`) in a worker without network or storage access and with a time limit. It loads only when the learner presses Run.
- **Languages.** Interface strings, titles and summaries follow §38. Bodies are English with Indonesian overlays in
  `content/digital-forensics/id/`, managed by `scripts/forensics_i18n.py`; the other four languages show English bodies with a notice.
- **SEO.** Hub, level, tool, Python and workbench titles live in `features/forensics/seo.js`; courses use the catalogue rule. Pages add schema.org `Course`
  and `BreadcrumbList` JSON-LD without ratings, prices or accreditation.
