// Los dos repos nativos también se compilan por separado. Versionar una
// copia de la lógica pura permite ejecutar sus pruebas fuera del árbol web.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const check = process.argv.includes('--check');

for (const [name, target] of [['verse-fragments', 'verseFragments'], ['bible-url', 'bibleUrl']]) {
  const source = path.join(root, 'lib', name + '.ts');
  const destination = path.resolve(__dirname, '../lib', target + '.ts');
  if (check && !fs.existsSync(source) && !fs.existsSync(path.join(root, 'lib/bible.ts'))) {
    if (!fs.existsSync(destination)) throw new Error('Falta ' + destination);
    continue;
  }
  let text = fs.readFileSync(source, 'utf8');
  if (name === 'bible-url') {
    // Excluir la navegación web y sessionStorage.
    const end = text.indexOf('export function buildHomeReaderQuery');
    if (end < 0 || !text.slice(0, end).includes('export function parseTextReference')) {
      throw new Error('Revisar la separación de las funciones web en lib/bible-url.ts');
    }
    text = text.slice(0, end).trimEnd() + '\n';
  }
  const content = '// Fuente web lib/' + name + '.ts. Regenerar con node scripts/sync_bible.cjs.\n' + text;
  if (fs.existsSync(destination) && fs.readFileSync(destination, 'utf8') === content) continue;
  if (check) throw new Error('Ejecuta node scripts/sync_bible.cjs para actualizar ' + target);
  fs.writeFileSync(destination, content);
}
