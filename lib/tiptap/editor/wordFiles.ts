import type { Editor } from '@tiptap/core'
import { exportDocx, importDocx } from '../../note-files'
import { MIME } from '../../note-files/word'
import type { RibbonContext } from './ribbonTypes'

type Post = RibbonContext['post']

/** El navegador lee el archivo elegido. No recibe acceso al resto del dispositivo. */
export function insertDocx(editor: Editor, post: Post) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = MIME + ',.docx'
  input.hidden = true
  const cleanup = () => input.remove()
  input.addEventListener('cancel', cleanup)
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    cleanup()
    if (!file) return
    try {
      const { html, warnings } = await importDocx(file)
      // Se inserta al final para que una selección previa nunca se pierda.
      const end = editor.isEmpty ? 0 : editor.state.doc.content.size
      const position = end || { from: 0, to: editor.state.doc.content.size }
      if (!editor.chain().insertContentAt(position, html).run()) throw new Error('No se pudo añadir el documento.')
      post({ type: 'wordImported', title: file.name.replace(/\.docx$/i, ''), warnings })
    } catch (error) {
      post({ type: 'wordError', message: error instanceof Error ? error.message : 'No se pudo leer el documento.' })
    }
  })
  document.body.append(input)
  input.click()
}

export async function shareDocx(editor: Editor, title: string, post: Post) {
  try {
    const { blob, warnings } = await exportDocx(title, editor.getHTML())
    const reader = new FileReader()
    reader.onload = () => post({ type: 'wordFile', title, base64: String(reader.result).split(',')[1], warnings })
    reader.onerror = () => post({ type: 'wordError', message: 'No se pudo leer el archivo generado.' })
    reader.readAsDataURL(blob)
  } catch (error) {
    post({ type: 'wordError', message: error instanceof Error ? error.message : 'No se pudo crear el documento.' })
  }
}
