import type { Editor } from '@tiptap/core'
import type { RibbonContext } from './ribbonTypes'
import { bindRibbonButton } from './ribbon'
import { ribbonIconSvg, type RibbonIconName } from './ribbonIcons'
import { findText, replaceMatches, searchDecoration, showMatch, type Match } from './documentSearch'

function button(label: string, run: () => void, icon?: RibbonIconName) {
  const el = document.createElement('button')
  el.type = 'button'
  el.setAttribute('aria-label', label)
  if (icon) el.innerHTML = ribbonIconSvg(icon)
  else el.textContent = label
  bindRibbonButton(el, run)
  return el
}

function input(label: string) {
  const el = document.createElement('input')
  el.setAttribute('aria-label', label)
  el.placeholder = label
  el.autocomplete = 'off'
  el.autocapitalize = 'off'
  el.spellcheck = false
  return el
}

function row(...items: HTMLElement[]) {
  const el = document.createElement('div')
  el.className = 'tools-row'
  el.append(...items)
  return el
}

function outline(editor: Editor, root: HTMLElement, close: () => void) {
  const title = document.createElement('strong')
  title.textContent = 'Índice de la nota'
  root.append(row(title, button('Cerrar', close, 'close')))
  const list = document.createElement('div')
  list.className = 'note-outline'
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'heading' || !node.textContent.trim()) return
    const item = button(node.textContent, () => {
      close()
      editor.chain().focus().setTextSelection(pos + 1).run()
      const target = editor.view.nodeDOM(pos)
      if (target instanceof HTMLElement) target.scrollIntoView?.({ block: 'start' })
    })
    item.style.paddingLeft = (Math.min(node.attrs.level, 4) * 14) + 'px'
    item.style.fontWeight = node.attrs.level === 1 ? 'bold' : '500'
    list.append(item)
  })
  if (!list.childElementCount) list.textContent = 'Usa H1, H2 o H3 en Inicio para añadir secciones a este índice.'
  root.append(list)
}

function search(editor: Editor, root: HTMLElement, close: () => void) {
  const query = input('Buscar en el texto')
  const replacement = input('Reemplazar por')
  const counter = document.createElement('small')
  counter.setAttribute('aria-live', 'polite')
  const prev = button('Anterior', () => move(-1), 'chevronUp')
  const next = button('Siguiente', () => move(1), 'chevronDown')
  const one = button('Reemplazar', () => replace(false))
  const all = button('Reemplazar todo', () => replace(true))
  all.textContent = 'Todo'
  root.append(row(query, counter, prev, next, button('Cerrar', close, 'close')), row(replacement, one, all))

  let matches: Match[] = []
  let index = 0
  function move(step: number) {
    index = matches.length ? (index + step + matches.length) % matches.length : 0
    counter.textContent = query.value ? (matches.length ? (index + 1) + '/' + matches.length : '0') : ''
    one.disabled = all.disabled = !matches.length
    prev.disabled = next.disabled = matches.length < 2
    showMatch(editor, matches[index])
  }
  function refresh(after = 0) {
    matches = findText(editor.state.doc, query.value)
    index = Math.max(0, matches.findIndex(match => match.from >= after))
    move(0)
  }
  function replace(every: boolean) {
    if (!matches[index]) return
    const after = every ? 0 : matches[index].from + replacement.value.length
    replaceMatches(editor, every ? matches : [matches[index]], replacement.value)
    refresh(after)
  }
  query.addEventListener('input', () => refresh())
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter') move(event.shiftKey ? -1 : 1)
  })
  replacement.addEventListener('keydown', event => {
    if (event.key === 'Enter') replace(false)
  })
  const { from, to } = editor.state.selection
  if (to > from && to - from < 160) query.value = editor.state.doc.textBetween(from, to)
  refresh(from)
  query.focus()
  query.select()
}

function link(editor: Editor, root: HTMLElement, close: () => void) {
  const url = input('https://ejemplo.com')
  url.type = 'url'
  url.value = editor.getAttributes('link').href ?? ''
  const error = document.createElement('small')
  error.setAttribute('role', 'alert')
  const apply = () => {
    try {
      const value = url.value.trim()
      const href = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : 'https://' + value)
      if (!['https:', 'http:', 'mailto:', 'tel:'].includes(href.protocol) ||
        href.username || href.password || /[\s\\]/.test(value)) throw new Error()
      const chain = editor.chain().focus()
      if (editor.isActive('link')) chain.extendMarkRange('link')
      if (editor.state.selection.empty && !editor.isActive('link')) {
        chain.insertContent({ type: 'text', text: value, marks: [{ type: 'link', attrs: { href: href.href } }] })
      } else chain.setLink({ href: href.href })
      if (!chain.run()) throw new Error()
      close()
    } catch {
      error.textContent = 'Escribe una dirección web, mailto: o tel: válida.'
    }
  }
  url.addEventListener('keydown', event => { if (event.key === 'Enter') apply() })
  const actions = row(url, button('Aplicar', apply), button('Cerrar', close, 'close'))
  if (editor.isActive('link')) actions.insertBefore(button('Quitar', () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    close()
  }), actions.lastChild)
  root.append(actions, error)
  url.focus()
  url.select()
}

export function bindDocumentTools(editor: Editor, ribbon: HTMLElement): RibbonContext['tools'] {
  const root = document.createElement('section')
  root.id = 'note-tools'
  root.hidden = true
  ribbon.before(root)
  editor.registerPlugin(searchDecoration)
  const close = () => {
    if (root.hidden) return
    root.hidden = true
    root.replaceChildren()
    ribbon.hidden = false
    showMatch(editor)
  }
  const open: RibbonContext['tools'] = mode => {
    close()
    root.hidden = false
    ribbon.hidden = true
    if (mode === 'search') search(editor, root, close)
    if (mode === 'outline') outline(editor, root, close)
    if (mode === 'link') link(editor, root, close)
    if (mode === 'focus') root.append(row(button('Mostrar herramientas', close)))
  }
  editor.on('focus', () => { if (root.childElementCount > 1) close() })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close()
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      open('search')
    }
  })
  return open
}
