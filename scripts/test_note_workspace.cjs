const path = require('node:path')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { unzipSync } = require('fflate')
const { JSDOM } = require('jsdom')
const jiti = require('jiti')(__filename, { interopDefault: true, alias: { '@': path.resolve(__dirname, '..') } })
const { getEditorHtml } = jiti('../lib/editorHtml.ts')
const { noteTemplates, countTasks } = jiti('../lib/note-workspace.ts')
const { indexNote, filterNotes, noteExcerpt } = jiti('../lib/noteLibrary.ts')
const { noteTextForShare } = jiti('../lib/notebookCovers.ts')
const { NoteWriter, noteHasContent } = jiti('../lib/noteWriter.ts')
const colors = { background: '#fff', text: '#111', primary: '#92700c', card: '#fff', border: '#ddd' }

function mount(t, content) {
  const messages = []
  const page = new JSDOM(getEditorHtml(colors, content, 'Default', {}, false, ['#334455']), {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(win) {
      win.ReactNativeWebView = { postMessage: raw => messages.push(JSON.parse(raw)) }
      win.TextEncoder = TextEncoder
      win.TextDecoder = TextDecoder
      const measure = () => ({ top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 })
      for (const prototype of [win.Text.prototype, win.Range.prototype, win.Element.prototype]) {
        prototype.getClientRects = () => []
        prototype.getBoundingClientRect = measure
      }
    },
  })
  const win = page.window
  const editor = win.__noteEditor
  assert.ok(editor)
  t.after(() => { editor.destroy(); win.close() })
  const doc = win.document
  const send = action => win.handleAction(JSON.stringify(action))
  const click = label => {
    const el = doc.querySelector('button[aria-label="' + label + '"]')
    assert.ok(el, label)
    el.click()
  }
  const input = (label, text) => {
    const el = doc.querySelector('input[aria-label="' + label + '"]')
    assert.ok(el, label)
    el.value = text
    el.dispatchEvent(new win.Event('input'))
  }
  const tab = label => [...doc.querySelectorAll('.ribbon-tab')].find(el => el.textContent === label).click()
  return { win, doc, editor, send, messages, click, tab, input }
}

test('las cinco plantillas se abren y las tareas sobreviven a marcar, deshacer y releer', t => {
  for (const item of noteTemplates) {
    const { doc, editor, send, messages } = mount(t, item.html)
    const old = countTasks(item.html)
    assert.ok(old.total > 0)
    const task = doc.querySelector('li[data-type="taskItem"] input')
    assert.ok(task)
    task.click()
    assert.equal(countTasks(editor.getHTML()).done, 1)
    send({ type: 'getHtml', key: 43 })
    assert.equal(messages.at(-1).key, 43)
    assert.equal(messages.at(-1).original, false)
    assert.equal(countTasks(messages.at(-1).html).done, 1)
    assert.match(noteTextForShare(messages.at(-1).html), /☑/)
    editor.commands.undo()
    assert.deepEqual(countTasks(editor.getHTML()), old)
    const preview = new JSDOM(getEditorHtml(colors, item.html, 'Default', {}, true), { runScripts: 'dangerously' })
    assert.ok(preview.window.document.querySelector('input').disabled)
    preview.window.close()
  }
})

test('búsqueda literal en texto con formato, tildes descompuestas y bloques protegidos', t => {
  const verse = '<blockquote class="biblia-verse-quote"><strong>Juan 1:1</strong> Canción</blockquote>'
  const strong = '<aside class="biblia-dict-entry" data-strong="G3056">Canción</aside>'
  const { tab, input, click, editor, doc } = mount(t, '<h1>Inicio</h1><p>📌 <strong>Can</strong>ción y cancio\u0301n</p>' + verse + strong)
  tab('Revisar')
  click('Buscar y reemplazar')
  input('Buscar en el texto', 'cancion')
  assert.equal(doc.querySelector('#note-tools small').textContent, '1/2')
  click('Siguiente')
  assert.equal(doc.querySelector('#note-tools small').textContent, '2/2')
  input('Reemplazar por', '<b>voz</b>')
  click('Reemplazar todo')
  assert.match(editor.getHTML(), /<strong>&lt;b&gt;voz&lt;\/b&gt;<\/strong> y &lt;b&gt;voz&lt;\/b&gt;/)
  assert.ok(editor.getHTML().includes(verse + strong))
  assert.ok(!editor.getHTML().includes('note-match'))
  click('Cerrar')
  editor.commands.undo()
  assert.match(editor.getHTML(), /<strong>Can<\/strong>ción/)
  click('Índice')
  click('Inicio')
  assert.equal(editor.state.selection.from, 1)
  click('Concentración')
  assert.ok(doc.querySelector('#ribbon').hidden)
  click('Mostrar herramientas')
  assert.equal(doc.querySelector('#ribbon').hidden, false)
})

test('reemplazar una coincidencia y borrar las restantes, sin atravesar párrafos', t => {
  const { input, click, editor, doc, send } = mount(t, '<p>uno dos uno</p><p>dos</p>')
  send({ type: 'openTool', value: 'search' })
  input('Buscar en el texto', 'uno dos')
  assert.equal(doc.querySelector('#note-tools small').textContent, '1/1')
  input('Buscar en el texto', 'uno')
  input('Reemplazar por', 'tres')
  click('Reemplazar')
  assert.match(editor.getHTML(), /tres dos uno/)
  input('Reemplazar por', '')
  click('Reemplazar todo')
  assert.ok(!editor.getHTML().includes('uno'))
})

test('el formato persiste y el botón de enlace rechaza direcciones no válidas', t => {
  const { tab, input, click, editor, doc, send, messages } = mount(t, '<p>apunte</p>')
  send({ type: 'getHtml', key: 9 })
  assert.ok(messages.at(-1).original)
  editor.commands.selectAll()
  click('Resaltar en amarillo')
  const line = doc.querySelector('select[aria-label="Interlineado"]')
  line.value = '2'
  line.dispatchEvent(new doc.defaultView.Event('change'))
  click('Justificar')
  assert.match(editor.getHTML(), /background-color/)
  assert.match(editor.getHTML(), /line-height: 2/)
  assert.match(editor.getHTML(), /text-align: justify/)
  tab('Insertar')
  click('Enlace')
  input('https://ejemplo.com', 'javascript:alert(1)')
  click('Aplicar')
  assert.ok(!editor.getHTML().includes('href'))
  input('https://ejemplo.com', 'ejemplo.com')
  click('Aplicar')
  assert.match(editor.getHTML(), /href="https:\/\/ejemplo.com\//)
})

test('una búsqueda transversal encuentra el título, el cuaderno, etiquetas, tareas y el texto visible', () => {
  const base = { title: 'Reunión', notebookId: 1, updatedAt: new Date().toISOString(), content: '<p>Objetivo</p>' }
  const notes = [
    indexNote({ ...base, id: 1, tags: '["__pinned","acción"]' }, 'Trabajo'),
    indexNote({ ...base, title: 'Clases', id: 2, content: '<p>El <i>método</i> del día</p>' + noteTemplates[0].html }, 'Escuela'),
  ]
  for (const query of ['reunion', 'trabajo', 'ACCION', 'objetivo']) {
    assert.deepEqual(filterNotes(notes, query, 'all').map(note => note.id), [1])
  }
  assert.deepEqual(filterNotes(notes, '', 'pinned').map(note => note.id), [1])
  assert.deepEqual(filterNotes(notes, 'metodo', 'pending').map(note => note.id), [2])
  assert.equal(filterNotes(notes, 'data-checked', 'all').length, 0)
  assert.match(noteExcerpt(notes[1], 'metodo'), /método/)
})

test('altas y guardados concurrentes se serializan, incluidos fallos y reintentos', async () => {
  const writes = []
  const empty = { title: '', html: '' }
  const first = { ...empty, html: '<p>Mi idea</p>' }
  const last = { ...empty, html: '<p>Última pulsación</p>' }
  const writer = new NoteWriter(null, empty, async (id, title, html) => {
    writes.push({ id, title, html })
    await new Promise(resolve => setTimeout(resolve, 2))
    return 15
  })
  await writer.save(empty)
  assert.equal(writes.length, 0)
  assert.equal(noteHasContent('<p></p>'), false)
  assert.equal(noteHasContent('<img src="imagen.png"/>'), true)
  await Promise.all([writer.save(first), writer.save(last), writer.save(last)])
  assert.deepEqual(writes.map(({ id, title }) => [id, title]), [[null, 'Mi idea'], [15, 'Última pulsación']])
  assert.equal(writer.dirty(last), false)
  let count = 0
  const retry = new NoteWriter(5, first, async id => {
    if (++count === 1) throw Error('Red')
    return id
  })
  await assert.rejects(retry.save(last))
  assert.ok(retry.dirty(last))
  await retry.save(last)
  assert.equal(retry.dirty(last), false)
})

test('el WebView exporta y vuelve a insertar un DOCX sin sobrescribir la nota', async t => {
  const { win, editor, messages, send, tab, click, doc } = mount(t, '<p><strong>Contenido</strong></p>' + noteTemplates[1].html)
  send({ type: 'exportWord', value: 'Reunión privada' })
  const waitFor = async type => {
    for (let i = 0; i < 100; i++) {
      const msg = messages.find(item => [type, 'wordError'].includes(item.type))
      if (msg) {
        assert.equal(msg.type, type, msg.message)
        return msg
      }
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.fail('Falta mensaje ' + type)
  }
  const { base64 } = await waitFor('wordFile')
  const bytes = Buffer.from(base64, 'base64')
  const zip = unzipSync(bytes)
  const xml = new TextDecoder().decode(zip['word/document.xml'])
  assert.match(xml, /Reunión privada/)
  assert.match(xml, /<w:tbl>/)
  assert.match(xml, /☐/)
  editor.commands.selectAll()
  tab('Insertar')
  click('Añadir documento de Word al final de la nota')
  const file = doc.querySelector('input[type="file"]')
  Object.defineProperty(file, 'files', { value: [{ name: 'Plan.docx', size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer }] })
  file.dispatchEvent(new win.Event('change'))
  await waitFor('wordImported')
  assert.equal((editor.getHTML().match(/Contenido/g) || []).length, 2)
  assert.equal(countTasks(editor.getHTML()).total, 2)
  editor.commands.undo()
  assert.equal((editor.getHTML().match(/Contenido/g) || []).length, 1)
})

test('un informe largo conserva el final, la búsqueda, la cita y el texto de imágenes no exportables', async t => {
  const paragraph = '<p>' + 'Un plan bien preparado permite organizar las ideas del grupo. '.repeat(5) + '</p>'
  const report = '<h1>Informe</h1>' + paragraph.repeat(400) +
    '<blockquote class="biblia-verse-quote" data-reference="JHN.3.16">Juan 3:16</blockquote>' +
    '<div class="note-image-block"><img src="https://example.invalid/external.png" alt="Descripción conservada"></div>' +
    '<p>Conclusión final.</p>'
  const { send, input, click, editor, messages } = mount(t, report)
  send({ type: 'openTool', value: 'search' })
  input('Buscar en el texto', 'conclusion')
  input('Reemplazar por', 'Resumen')
  click('Reemplazar')
  click('Cerrar')
  editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' Fin')
  send({ type: 'getHtml', key: 501 })
  const result = messages.at(-1)
  assert.equal(result.key, 501)
  assert.ok(result.html.includes('Resumen final. Fin'))
  assert.ok(result.html.includes('data-reference="JHN.3.16"'))
  assert.equal(result.html.split('Un plan').length, 2001)
  send({ type: 'exportWord', value: 'Informe' })
  for (let i = 0; i < 100; i++) {
    if (messages.some(msg => msg.type.startsWith('word'))) break
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  const file = messages.find(msg => msg.type.startsWith('word'))
  assert.equal(file?.type, 'wordFile', file?.message)
  assert.ok(file.warnings.length)
  const zip = unzipSync(Buffer.from(file.base64, 'base64'))
  const xml = new TextDecoder().decode(zip['word/document.xml'])
  assert.match(xml, /Descripción conservada/)
  assert.match(xml, /Resumen final. Fin/)
  assert.equal(xml.split('Un plan').length, 2001)
})
