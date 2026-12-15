import { shareDocx } from './wordFiles'
import { bindDocumentTools } from './documentTools'
import { Editor } from '@tiptap/core'
import { buildNoteExtensions } from '../extensions'
import { Ribbon } from './ribbon'
import { ribbonTabs } from './tabs'
import { ColorWheel } from './colorWheel'
import { bindImageDrag } from './imageCommands'
import type { RibbonContext } from './ribbonTypes'
import { setBackgroundMode } from './backgroundMode'
import { TextSelection } from '@tiptap/pm/state'

/**
 * Arranque del editor dentro del WebView y puente con React Native.
 *
 * El protocolo de mensajes es el mismo que el del editor anterior, así que la
 * pantalla de la nota no tiene que saber qué motor hay debajo: sigue pidiendo
 * `getHtml`, mandando `insertVerse` y recibiendo `onChange`.
 */

/** El teclado se va animado: un segundo repaso recoge el alto ya asentado. */
const VIEWPORT_SETTLE_MS = 300

type Boot = {
  content: string
  colors: string[]
  font: string
}

declare global {
  interface Window {
    __NOTE_BOOT__?: Boot
    /** El editor, para depurar desde el inspector y para las pruebas. */
    __noteEditor?: Editor
    handleAction?: (json: string) => void
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

function post(message: Record<string, unknown>) {
  window.ReactNativeWebView?.postMessage(JSON.stringify(message))
}

function fontStack(font: string) {
  if (!font || font === 'Default') return 'system-ui, sans-serif'
  if (font === 'serif' || font === 'monospace') return font
  return `'${font}', sans-serif`
}

function buildFontFaces(fonts: Record<string, string>) {
  return Object.entries(fonts)
    .filter(([, base64]) => !!base64)
    .map(
      ([id, base64]) => `@font-face { font-family: '${id}';
        src: url('data:font/ttf;base64,${base64}') format('truetype');
        font-weight: normal; font-style: normal; }`,
    )
    .join('\n')
}

export function startNoteEditor() {
  const boot: Boot = window.__NOTE_BOOT__ ?? { content: '', colors: [], font: 'Default' }
  const host = document.getElementById('editor') as HTMLElement
  const ribbonRoot = document.getElementById('ribbon') as HTMLElement
  if (!host || !ribbonRoot) return

  host.style.fontFamily = fontStack(boot.font)

  let dirtySince = 0
  let notifyTimer: ReturnType<typeof setTimeout> | null = null
  const postHtmlNow = () => {
    if (notifyTimer) {
      clearTimeout(notifyTimer)
      notifyTimer = null
    }
    dirtySince = 0
    post({ type: 'onChange', html: editor.getHTML(), original: editor.state.doc.eq(originalDoc) })
  }
  // Con retardo: cruzar el puente con todo el HTML en cada tecla se nota en
  // notas largas. El guardado real usa getHtml, que lee el documento al vuelo.
  const postHtmlSoon = () => {
    if (notifyTimer) clearTimeout(notifyTimer)
    dirtySince ||= Date.now()
    notifyTimer = setTimeout(postHtmlNow, Math.max(0, Math.min(250, dirtySince + 1500 - Date.now())))
  }

  const editor = new Editor({
    element: host,
    extensions: buildNoteExtensions(),
    content: boot.content || '',
    autofocus: false,
    onUpdate: postHtmlSoon,
    onTransaction: () => ribbon.render(),
  })

  const originalDoc = editor.state.doc
  window.addEventListener('pagehide', () => { if (notifyTimer) postHtmlNow() })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && notifyTimer) postHtmlNow()
  })
  const colorWheel = new ColorWheel((hex) => {
    editor.chain().focus().setColor(hex).run()
    ribbon.render()
  })

  const context: RibbonContext = {
    editor,
    post,
    tools: bindDocumentTools(editor, ribbonRoot),
    colors: boot.colors ?? [],
    openColorWheel: () => colorWheel.open(editor.getAttributes('textStyle').color),
    clearSelection: () => {
      // Deshacer una selección de nodo: el cursor queda justo después, así que
      // la pestaña contextual se cierra y se puede seguir escribiendo.
      editor.chain().focus().setTextSelection(editor.state.selection.to).run()
      ribbon.render()
    },
  }

  const ribbon = new Ribbon(ribbonRoot, ribbonTabs, context)
  ribbon.render()
  bindImageDrag(editor)
  window.__noteEditor = editor

  /**
   * Fija el alto de la página al alto que de verdad se ve.
   *
   * `height: 100%` mide contra el viewport de maqueta, y al abrirse el teclado
   * Chromium encoge solo el viewport visual: la maqueta se queda con el alto de
   * antes y lo que va pegado al fondo —la cinta— acaba debajo del teclado.
   * `visualViewport` es lo único que sabe cuánto se ve de verdad.
   *
   * Si el motor sí redimensiona la maqueta, los dos altos coinciden y esto no
   * cambia nada.
   */
  const applyViewportHeight = () => {
    const viewport = window.visualViewport
    const height = Math.round(viewport ? viewport.height : window.innerHeight)
    if (height > 0) {
      document.documentElement.style.setProperty('--app-height', `${height}px`)
    }
  }
  /**
   * Vuelve a medir cuando el teclado se va.
   *
   * Al bajar el teclado el viewport visual crece otra vez, pero no siempre llega
   * un `resize`: si el WebView pierde el foco, el motor puede quedarse con el
   * alto de antes y la página se queda a media pantalla. El teclado además se va
   * animado, así que un segundo repaso recoge el alto final.
   */
  const remeasureViewportHeight = () => {
    applyViewportHeight()
    window.setTimeout(applyViewportHeight, VIEWPORT_SETTLE_MS)
  }

  applyViewportHeight()
  window.addEventListener('resize', applyViewportHeight)
  window.visualViewport?.addEventListener('resize', applyViewportHeight)
  // Al desplazarse el viewport visual cambia lo que se ve sin cambiar de alto,
  // pero en Android llega antes que el «resize» y adelanta la corrección.
  window.visualViewport?.addEventListener('scroll', applyViewportHeight)
  window.addEventListener('focusout', remeasureViewportHeight)

  // El documento se desplaza dentro de su caja, no la página: el teclado ya
  // encoge el WebView desde React Native.
  const keepCaretVisible = () => {
    // Una imagen es un nodo, no un caret. Intentar «ver el cursor» durante su
    // selección restaura a veces la posición de texto anterior (normalmente el
    // final de la nota) y rompe el origen del arrastre.
    if (!editor.isFocused || !(editor.state.selection instanceof TextSelection)) return
    window.requestAnimationFrame(() => {
      // Desplazar exige que el documento ya esté maquetado; justo tras montar,
      // o si el nodo aún no tiene caja, ProseMirror lanza al medir.
      try {
        editor.commands.scrollIntoView()
      } catch {
        // Sin caja que medir todavía: el siguiente foco lo vuelve a intentar.
      }
    })
  }

  window.handleAction = (json: string) => {
    try {
      const action = JSON.parse(json) as { type: string; value?: any; covered?: number; key?: number }

      if (action.type === 'exportWord') {
        void shareDocx(editor, String(action.value ?? ''), post)
        return
      }
      if (action.type === 'openTool' && ['search', 'outline', 'focus'].includes(action.value)) {
        context.tools(action.value)
        return
      }

      if (action.type === 'getHtml') {
        if (notifyTimer) {
          clearTimeout(notifyTimer)
          notifyTimer = null
        }
        dirtySince = 0
        post({ type: 'getHtmlResponse', key: action.key, original: editor.state.doc.eq(originalDoc), html: editor.getHTML() })
        return
      }
      if (action.type === 'updateContent') {
        setBackgroundMode(false)
        editor.commands.setContent(action.value ?? '', { emitUpdate: false })
        return
      }
      if (action.type === 'updateColors') {
        context.colors = Array.isArray(action.value) ? action.value : []
        ribbon.render()
        return
      }
      if (action.type === 'loadFonts') {
        let style = document.getElementById('dynamic-fonts')
        if (!style) {
          style = document.createElement('style')
          style.id = 'dynamic-fonts'
          document.head.appendChild(style)
        }
        style.textContent = buildFontFaces(action.value ?? {})
        return
      }
      if (action.type === 'setFont') {
        host.style.fontFamily = fontStack(String(action.value ?? 'Default'))
        return
      }
      if (action.type === 'setKeyboardInset') {
        // `covered` es lo que el teclado tapa del WebView pese al relleno que
        // ya puso React Native; casi siempre 0. Cuando no lo es, la cinta se
        // quedaba a medias debajo del teclado.
        const covered = Math.max(0, Number(action.covered ?? 0))
        document.documentElement.style.setProperty('--kb-cover', `${covered}px`)
        if ((action.value ?? 0) > 0) keepCaretVisible()
        // Sin teclado la pantalla vuelve a ser toda de la página: se remide por
        // si el motor no avisó de que el viewport visual creció.
        else remeasureViewportHeight()
        return
      }
      if (action.type === 'blurEditor') {
        editor.commands.blur()
        return
      }
      if (action.type === 'insertVerse') {
        editor
          .chain()
          .focus()
          .insertContent({ type: 'verseBlock', attrs: { html: String(action.value ?? '') } })
          .run()
        return
      }
      if (action.type === 'insertDictionary') {
        editor.chain().focus().insertContent(String(action.value ?? '')).run()
        return
      }
      if (action.type === 'insertImage') {
        editor
          .chain()
          .focus()
          .insertContent({ type: 'imageBlock', attrs: { src: String(action.value ?? '') } })
          .run()
        return
      }
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  editor.on('focus', keepCaretVisible)
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      post({ type: 'saveNote' })
    }
  })
  post({ type: 'editorReady' })
}

startNoteEditor()
