import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'

export type Match = { from: number; to: number }
const currentMatch = new PluginKey<DecorationSet>('currentMatch')

// No modificar la selección del editor mientras se escribe en el buscador.
export const searchDecoration = new Plugin({
  key: currentMatch,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, previous) {
      const range: Match | null | undefined = tr.getMeta(currentMatch)
      if (range === undefined) return tr.docChanged ? DecorationSet.empty : previous
      return range ? DecorationSet.create(tr.doc, [
        Decoration.inline(range.from, range.to, { class: 'note-match' }),
      ]) : DecorationSet.empty
    },
  },
  props: { decorations: state => currentMatch.getState(state) },
})

export function showMatch(editor: Editor, match?: Match) {
  editor.view.dispatch(editor.state.tr.setMeta(currentMatch, match ?? null))
  editor.view.dom.querySelector('.note-match')?.scrollIntoView?.({ block: 'center' })
}

// Los índices de ProseMirror son unidades UTF-16. Al eliminar tildes
// combinadas se mantiene la posición original, incluso después de un emoji.
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function findText(doc: Node, query: string): Match[] {
  const needle = fold(query)
  const matches: Match[] = []
  if (!needle) return matches
  const scan = (text: string, start: number) => {
    const folded = fold(text)
    const offsets: number[] = []
    if (folded.length !== text.length) {
      let offset = 0
      for (const char of text) {
        const length = fold(char).length
        for (let i = 0; i < length; i++) offsets.push(offset)
        offset += char.length
      }
      offsets.push(offset)
    }
    for (let i = folded.indexOf(needle); i !== -1; i = folded.indexOf(needle, i + needle.length)) {
      const next = i + needle.length
      const from = start + (offsets[i] ?? i)
      const to = start + (offsets[next] ?? next)
      if (from < to) matches.push({ from, to })
    }
  }
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return !node.isAtom
    let text = ''
    let start = pos + 1
    node.forEach((child, offset) => {
      if (child.isText) text += child.text
      else {
        scan(text, start)
        text = ''
        start = pos + 1 + offset + child.nodeSize
      }
    })
    scan(text, start)
    return false
  })
  return matches
}

// Una sola operación de deshacer. Recorremos de atrás hacia delante para
// conservar las posiciones originales y usamos texto literal, nunca HTML.
export function replaceMatches(editor: Editor, matches: Match[], value: string) {
  if (!matches.length) return
  const tr = closeHistory(editor.state.tr)
  for (let i = matches.length - 1; i >= 0; i--) {
    const { from, to } = matches[i]
    if (!value) tr.delete(from, to)
    else {
      const marks = editor.state.doc.resolve(from).nodeAfter?.marks
      tr.replaceWith(from, to, editor.schema.text(value, marks))
    }
  }
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
}
