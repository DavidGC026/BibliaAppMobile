// La copia móvil se versiona para poder compilar sin el repositorio web.
const fs = require('node:fs')
const path = require('node:path')
const web = path.resolve(__dirname, '../../lib')
const mobile = path.resolve(__dirname, '../lib')
const check = process.argv.includes('--check')
const sync = (name) => {
  const src = path.join(web, name)
  const dest = path.join(mobile, name)
  if (check && !fs.existsSync(src) && !fs.existsSync(path.join(web, 'bible.ts'))) {
    if (!fs.existsSync(dest)) throw new Error('Falta ' + name)
    return
  }
  const code = '// Fuente web lib/' + name + '. Regenerar con node scripts/sync_notes.cjs.\n' + fs.readFileSync(src, 'utf8')
  if (fs.existsSync(dest) && fs.readFileSync(dest, 'utf8') === code) return
  if (check) throw new Error('Ejecuta node scripts/sync_notes.cjs para actualizar ' + name)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, code)
}
sync('note-workspace.ts')
const folder = path.join(web, 'note-files')
if (fs.existsSync(folder)) {
  for (const file of fs.readdirSync(folder)) {
    if (file.endsWith('.ts') && !file.endsWith('.test.ts')) sync('note-files/' + file)
  }
} else sync('note-files/index.ts')
