const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const project = path.resolve(__dirname, '..');
const query = require('query-string');
const merge = require('deepmerge');

test('Router: conserva caracteres, parámetros repetidos y enlaces de navegación', () => {
  assert.deepEqual({ ...query.parse('book=G%C3%A9nesis&tag=fe&tag=amor&empty=&flag&space=a+b') }, {
    book: 'Génesis', tag: ['fe', 'amor'], empty: '', flag: null, space: 'a b',
  });
  assert.equal(query.stringify({ book: 'Génesis', chapter: 1 }, { sort: false }), 'book=G%C3%A9nesis&chapter=1');
  const { getStateFromPath } = require('expo-router/build/react-navigation/core/getStateFromPath');
  const { getPathFromState } = require('expo-router/build/react-navigation/core/getPathFromState');
  const config = { screens: { games: 'games' } };
  const state = getStateFromPath('/games?book=G%C3%A9nesis&chapter=1', config);
  assert.equal(state.routes[0].name, 'games');
  assert.equal(state.routes[0].params.book, 'Génesis');
  assert.equal(getPathFromState(state, config), '/games?book=G%C3%A9nesis&chapter=1');
});

test('URI malformada: los dos patrones de agotamiento terminan dentro del límite', () => {
  const script = `
    const assert = require('node:assert/strict');
    const query = require('query-string');
    let payload = '';
    for (let i = 0; i < 32000; i++) payload += '%' + Math.floor(i / 256).toString(16).padStart(2, '0') + '%' + (i % 256).toString(16).padStart(2, '0') + 'x';
    for (const input of [payload + '%zz', '%01'.repeat(20000) + '%FE']) {
      const result = query.parse('value=' + input);
      assert.equal(typeof result.value, 'string');
      assert.ok(result.value.length <= input.length);
    }
  `;
  execFileSync(process.execPath, ['--max-old-space-size=128', '-e', script], { cwd: project, timeout: 3000, stdio: 'pipe' });
});

for (const build of ['deepmerge', 'deepmerge/dist/umd.js']) {
  test(`${build}: bloquea contaminación desde origen, destino y objetos anidados`, () => {
    const deepmerge = require(build);
    const attack = () => JSON.parse('{"__proto__":{"isAdmin":true},"safe":"ok"}');
    const results = [
      deepmerge(Object.create(null), attack()),
      deepmerge(attack(), {}),
      deepmerge({ nested: null }, { nested: attack() }).nested,
      deepmerge({ nested: attack() }, { nested: { safe: 'ok' } }).nested,
      deepmerge(JSON.parse('{"__proto__":null}'), attack()),
    ];
    for (const result of results) {
      assert.equal(result.isAdmin, undefined);
      assert.equal(Object.getPrototypeOf(result), Object.prototype);
      assert.equal(Object.hasOwn(result, '__proto__'), false);
      assert.equal(result.safe, 'ok');
    }
    assert.equal({}.isAdmin, undefined);
  });
}

test('Merge: conserva configuración, arrays, símbolos y opciones de SVGR/Expo', () => {
  const symbol = Symbol('metadata');
  const source = { plugins: [{ name: 'svg' }], nested: { second: 2 }, [symbol]: 'value' };
  const result = merge({ plugins: ['expo-router'], nested: { first: 1 } }, source);
  assert.deepEqual(result, { plugins: ['expo-router', { name: 'svg' }], nested: { first: 1, second: 2 }, [symbol]: 'value' });
  assert.notEqual(result.plugins[1], source.plugins[0]);
  assert.deepEqual(merge.all([{ a: 1 }, { b: 2 }]), { a: 1, b: 2 });
  assert.deepEqual(merge({ plugins: ['old'] }, { plugins: ['new'] }, { arrayMerge: (_, next) => next }), { plugins: ['new'] });
});

test('Expo CLI: los esquemas de plugins y comandos siguen validando con Zod corregido', () => {
  const expoRequire = createRequire(require.resolve('expo/package.json'));
  const cli = path.dirname(expoRequire.resolve('@expo/cli/package.json'));
  const schemas = require(path.join(cli, 'build/src/start/server/DevToolsPlugin.schema.js'));
  const { createMCPDevToolsExtensionSchema } = require(path.join(cli, 'build/src/start/server/createMCPDevToolsExtensionSchema.js'));
  const plugin = { packageName: 'test-tools', packageRoot: '/tmp/test-tools', cliExtensions: {
    description: 'Test', entryPoint: 'index.js', commands: [{ name: 'read', title: 'Read', environments: ['cli', 'mcp'], parameters: [
      { name: 'book', type: 'text' }, { name: 'chapter', type: 'number' }, { name: 'confirm', type: 'confirm' },
    ] }],
  } };
  assert.equal(schemas.PluginSchema.safeParse(plugin).success, true);
  assert.equal(schemas.PluginSchema.safeParse({ ...plugin, packageName: '' }).success, false);
  assert.equal(schemas.DevToolsPluginOutputSchema.safeParse([{ type: 'text', text: 'Ready', level: 'info' }]).success, true);
  assert.equal(schemas.DevToolsPluginOutputSchema.safeParse([{ type: 'audio', url: 'invalid' }]).success, false);
  const command = createMCPDevToolsExtensionSchema(plugin);
  assert.equal(command.safeParse({ command: 'read', book: 'Juan', chapter: 3, confirm: true }).success, true);
  assert.equal(command.safeParse({ command: 'read', chapter: 'invalid' }).success, false);
  assert.equal(command.safeParse({ command: 'unknown' }).success, false);
  assert.equal(command.safeParse({ command: 'read', extra: true }).success, false);
});

test('Glob y minimatch: búsqueda de archivos, exclusiones y cancelación', async () => {
  const { glob } = require('glob');
  const { minimatch } = require('minimatch');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblia-dependency-'));
  try {
    fs.mkdirSync(path.join(temp, 'nested'));
    fs.writeFileSync(path.join(temp, 'root.ts'), '');
    fs.writeFileSync(path.join(temp, 'nested/child.ts'), '');
    fs.writeFileSync(path.join(temp, 'nested/ignore.js'), '');
    assert.deepEqual((await glob('**/*.ts', { cwd: temp, ignore: 'nested/**' })).sort(), ['root.ts']);
    assert.equal(minimatch('app/(tabs)/index.tsx', '**/*.{ts,tsx}'), true);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(glob('**/*', { cwd: temp, signal: controller.signal }), { name: 'AbortError' });
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

test('El optimizador y el transformador de iconos resuelven clases y selectores anidados', () => {
  const { parse, stringify } = require('css-what')
  const { optimize } = require('svgo')
  const { transform } = require('@svgr/core')
  const query = 'svg > g.icon path[data-x="hi"]:not(.other)'
  assert.equal(stringify(parse(query)), query)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><style>.mark{fill:#123456}g>path{stroke:#abc}</style><g><path class="mark" d="M2 2h8v4z"/></g></svg>'
  const result = optimize(svg).data
  assert.match(result, /#123456/)
  assert.match(result, /#abc/)
  const native = transform.sync(svg, { plugins: ['@svgr/plugin-svgo', '@svgr/plugin-jsx'], native: true }, { componentName: 'Icon' })
  assert.match(native, /<Path/)
  assert.match(native, /#123456/)
  assert.match(native, /#abc/)
})
