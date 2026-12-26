/**
 * Evidence and virtual-disk containers: E01, VMDK and VHDX. Each opener decodes the medium once and hands it to the opener of
 * its content, so `EV-001:/p1:/path` works for an E01 exactly as for a raw image. `/$Image` is the decoded medium itself.
 */
import { readEwf } from './images-ewf.js'
import { asContainer } from './images-media.js'
import { compareImages, mapImage, overlayDelta, verifyImage } from './images-ops.js'
import { readVhdx } from './images-vhdx.js'
import { readVmdk } from './images-vmdk.js'
import { readVmsd } from './images-vmsd.js'

const opener = read => (bytes, name, { open } = {}) => asContainer(read(bytes), name, open)

export default {
  openers: { e01: opener(readEwf), vmdk: opener(readVmdk), vhdx: opener(readVhdx) },
  readers: { vmsd: readVmsd },
  views: { e01: ['image', 'layout'], vmdk: ['image', 'layout'], vhdx: ['image', 'layout'] },
  ops: { 'image.verify': verifyImage, 'image.map': mapImage, 'image.compare': compareImages, 'image.overlay': overlayDelta },
}
