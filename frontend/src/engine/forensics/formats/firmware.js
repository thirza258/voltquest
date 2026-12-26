/** ESP32 flash images, NVS, LittleFS and U-Boot images. */
import { compareFirmware } from './firmware-compare.js'
import { espAppReader, espFlashReader, openEspApp, openEspFlash, otadataReader } from './firmware-esp.js'
import { littlefsReader, openLittlefs } from './firmware-littlefs.js'
import { nvsReader } from './firmware-nvs.js'
import { uartLog, uartReader } from './firmware-uart.js'
import { openUimage, ubootEnvReader } from './firmware-uboot.js'

export default {
  openers: { 'esp-flash': openEspFlash, 'esp-app': openEspApp, littlefs: openLittlefs, uimage: openUimage },
  readers: { 'esp-flash': espFlashReader, 'esp-app': espAppReader, 'esp-otadata': otadataReader, 'esp-nvs': nvsReader, littlefs: littlefsReader, 'uboot-env': ubootEnvReader, 'esp-uart': uartReader },
  // Partitions of a flash dump are known by their `open` hint. `fs.stat` looks for a reader by content only, so the table is named here.
  views: { 'esp-nvs': ['records'], 'esp-otadata': ['records'], 'esp-uart': ['serial'], 'esp-app': ['firmware'], 'esp-flash': ['firmware'] },
  ops: { 'firmware.uart': uartLog, 'firmware.compare': compareFirmware },
}
