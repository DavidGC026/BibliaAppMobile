// Temporary SDK 56 compatibility and hardening. See docs-mobile/42-seguridad-dependencias.md.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const modules = path.resolve(__dirname, '../node_modules');
const checkOnly = process.argv.includes('--check');
const hash = text => createHash('sha256').update(text).digest('hex');

function expectVersion(name, expected) {
  const actual = JSON.parse(fs.readFileSync(path.join(modules, name, 'package.json'), 'utf8')).version;
  assert.equal(actual, expected, `Revisar el parche de ${name} antes de cambiar su versión`);
}

function patch(relativePath, originalHash, replacements) {
  const file = path.join(modules, relativePath);
  const current = fs.readFileSync(file, 'utf8');
  if (hash(current) !== originalHash) {
    // Accept only our complete, already applied patch, not a partially edited file.
    let original = current;
    for (const [before, after] of replacements) {
      assert.equal(original.split(after).length, 2, `Parche incompleto o desconocido: ${relativePath}`);
      original = original.replace(after, before);
    }
    assert.equal(hash(original), originalHash, `Contenido inesperado: ${relativePath}`);
    return;
  }
  assert.ok(!checkOnly, `Falta aplicar el parche: ${relativePath}. Ejecutar npm run postinstall.`);
  let updated = current;
  for (const [before, after] of replacements) {
    assert.equal(updated.split(before).length, 2, `Ancla inesperada: ${relativePath}`);
    updated = updated.replace(before, after);
  }
  fs.writeFileSync(file, updated);
}

expectVersion('query-string', '7.1.3');
expectVersion('decode-uri-component', '0.5.1');
patch('query-string/index.js', 'caa3f2c8b45dfe1e91db22ae10743af68de8d96f26515132bb52485ec0f037fa', [
  ["const decodeComponent = require('decode-uri-component');", "const decodeComponent = require('decode-uri-component').default;"],
]);

// The published deepmerge 4.3.1 has no upstream fix. Protect both the target
// copy and source merge, including null-prototype and nested input objects.
expectVersion('deepmerge', '4.3.1');
const guard = [
  ['function propertyIsUnsafe(target, key) {', "function propertyIsUnsafe(target, key) {\n\tif (key === '__proto__' || key === 'constructor' || key === 'prototype') return true;"],
  ['getKeys(target).forEach(function(key) {', 'getKeys(target).forEach(function(key) {\n\t\t\tif (propertyIsUnsafe(target, key)) return;'],
];
for (const [file, sha] of [
  ['index.js', '12440c84957c1990ea2d5e33dc0091722dc1dc1585c6d20e0c780e568ffa9d30'],
  ['dist/cjs.js', '2e5160f84a1141bd927264afe4d15766f1e6cf07daef182b37ff53fea121de7d'],
  ['dist/umd.js', 'f33e6596482d1fb5c7c427f8ef92f2aa849eea9223acd974176b2fb27ddbf73a'],
]) patch(`deepmerge/${file}`, sha, guard);

console.log(checkOnly ? 'Parches de dependencias verificados.' : 'Compatibilidad ESM y protección de deepmerge aplicadas.');
