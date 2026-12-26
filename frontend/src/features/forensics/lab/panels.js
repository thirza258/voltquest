/** Names of the places a guide step or a question can point at: bench tools, viewer tabs and the evidence tree. */
export const TOOL_LABELS = { register: 'Evidence register', timeline: 'Timeline', hash: 'Hash utility', decode: 'Decoder', notes: 'Notes and findings', report: 'Report', python: 'Python lab' }
export const VIEW_LABELS = {
  overview: 'Overview', records: 'Records', packets: 'Packets', tables: 'Tables', registry: 'Registry', processes: 'Memory', program: 'Program',
  message: 'Message', layers: 'Layers', image: 'Image', layout: 'Disk layout', serial: 'Device starts', firmware: 'Compare', text: 'Text', hex: 'Hex', strings: 'Strings', entropy: 'Entropy',
}
export const PANEL_LABELS = { ...TOOL_LABELS, ...VIEW_LABELS, tree: 'Evidence tree' }
