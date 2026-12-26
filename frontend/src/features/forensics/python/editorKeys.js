import { applyLineEdit, indentLine, outdentLine } from '../../sandbox/ide/textEdits.js'

/** Replaces the selection through the textarea's own undo stack where the browser supports it. */
function insert(box, text) {
  let done = false
  try { done = typeof document.execCommand === 'function' && document.execCommand('insertText', false, text) } catch { done = false }
  if (done) return
  box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end')
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

/**
 * Editing keys for Python: Tab and Shift+Tab change the indentation, Enter keeps it and adds a level after a colon.
 * Escape hands the next Tab back to the browser, so keyboard users can leave the editor (WCAG 2.1.2).
 */
export function createEditorKeys(width = 4) {
  let leaving = false
  return event => {
    const box = event.target
    if (event.key === 'Escape') { leaving = true; return }
    if (event.key === 'Tab') {
      if (leaving) { leaving = false; return }
      event.preventDefault()
      if (event.shiftKey || box.selectionStart !== box.selectionEnd) applyLineEdit(box, event.shiftKey ? outdentLine(width) : indentLine(width))
      else insert(box, ' '.repeat(width - (box.selectionStart - box.value.lastIndexOf('\n', box.selectionStart - 1) - 1) % width))
      return
    }
    if (event.key !== 'Shift') leaving = false
    if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent?.isComposing) return
    const line = box.value.slice(box.value.lastIndexOf('\n', box.selectionStart - 1) + 1, box.selectionStart)
    const indent = /^ */.exec(line)[0] + (/:\s*(#.*)?$/.test(line) ? ' '.repeat(width) : '')
    if (!indent) return
    event.preventDefault(); insert(box, `\n${indent}`)
  }
}
