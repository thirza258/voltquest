/** A small well-formed XML reader for metadata files (OOXML properties, plists, Android preferences). No DTDs or entities beyond the five built in. */
import { FormatError } from './bytes.js'

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
export const decodeEntities = value => value.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, name) => name[0] === '#' ? String.fromCodePoint(name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : ENTITIES[name] ?? match)

/** Returns `{ name, attributes, children, text }` for the root element. */
export function parseXml(source) {
  const root = { name: '#root', attributes: {}, children: [], text: '' }, stack = [root]
  const pattern = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let last = 0
  for (const match of source.matchAll(pattern)) {
    if (match.index !== last) throw new FormatError(`XML is not well formed near offset ${last}`)
    last = match.index + match[0].length
    const parent = stack.at(-1)
    if (match[1] !== undefined) parent.text += match[1]
    else if (match[2]) {
      if (stack.length < 2 || parent.name !== match[2]) throw new FormatError(`XML closes ${match[2]} inside ${parent.name}`)
      stack.pop()
    } else if (match[3]) {
      const attributes = {}
      for (const [, key, value] of match[4].matchAll(/([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)) attributes[key] = decodeEntities(value.slice(1, -1))
      const node = { name: match[3], attributes, children: [], text: '' }
      parent.children.push(node)
      if (!match[5]) stack.push(node)
      if (stack.length > 200) throw new FormatError('XML is nested too deeply')
    } else if (match[6]) parent.text += decodeEntities(match[6])
  }
  if (last !== source.length || stack.length !== 1 || root.children.length !== 1) throw new FormatError('XML is not well formed')
  return root.children[0]
}
export const childNamed = (node, name) => node.children.find(child => child.name === name || child.name.endsWith(`:${name}`))
export function innerText(node) { return node.text + node.children.map(innerText).join('') }
