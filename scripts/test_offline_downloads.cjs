const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');

async function main() {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'biblia-downloads-'));
  const bridge = path.join(temporary, 'sqlite.py');
  const sqlite = path.join(temporary, 'sqlite.cjs');
  const api = path.join(temporary, 'api.cjs');
  const native = path.join(temporary, 'native.cjs');
  const react = path.join(temporary, 'react.cjs');
  const bundle = path.join(temporary, 'downloads.cjs');
  fs.writeFileSync(bridge, `
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1], isolation_level=None)
db.row_factory = sqlite3.Row
for line in sys.stdin.buffer:
    request = json.loads(line)
    try:
        if request['method'] == 'exec':
            db.executescript(request['sql'])
            result = None
        else:
            cursor = db.execute(request['sql'], request['params'])
            if request['method'] == 'all': result = [dict(row) for row in cursor.fetchall()]
            elif request['method'] == 'first':
                row = cursor.fetchone()
                result = dict(row) if row else None
            else: result = {'changes': cursor.rowcount, 'lastInsertRowId': cursor.lastrowid}
        print(json.dumps({'result': result}), flush=True)
    except Exception as error:
        print(json.dumps({'error': str(error)}), flush=True)
db.close()
  `);
  fs.writeFileSync(sqlite, `
    const { spawn } = require('node:child_process');
    const { createInterface } = require('node:readline');
    const worker = spawn('python3', [${JSON.stringify(bridge)}, ${JSON.stringify(path.join(temporary, 'downloads.db'))}]);
    const pending = [];
    let failure;
    function fail(error) {
      failure ??= error;
      for (const task of pending.splice(0)) task.reject(failure);
    }
    worker.once('error', fail);
    worker.stdin.on('error', fail);
    const closed = new Promise(resolve => worker.once('close', (code, signal) => {
      if (code !== 0 || pending.length) fail(new Error('El puente SQLite terminó antes de tiempo: ' + (signal || code)));
      resolve();
    }));
    createInterface({ input: worker.stdout }).on('line', line => {
      const reply = JSON.parse(line), task = pending.shift();
      reply.error ? task.reject(new Error(reply.error)) : task.resolve(reply.result);
    });
    const query = (method, sql, params = []) => new Promise((resolve, reject) => {
      if (failure) return reject(failure);
      if (global.failWrite?.(sql, params)) { reject(new Error('Disco lleno')); return; }
      pending.push({ resolve, reject });
      worker.stdin.write(JSON.stringify({ method, sql, params }) + '\\n');
    });
    const db = {
      execAsync: sql => query('exec', sql),
      runAsync: (sql, params) => query('run', sql, params),
      getFirstAsync: (sql, params) => query('first', sql, params),
      getAllAsync: (sql, params) => query('all', sql, params),
      withTransactionAsync: async task => {
        await query('run', 'BEGIN');
        try { await task(); await query('run', 'COMMIT'); }
        catch (error) { await query('run', 'ROLLBACK'); throw error; }
      },
    };
    exports.openDatabaseAsync = async () => db;
    exports.close = async () => {
      worker.stdin.end();
      await closed;
      if (failure) throw failure;
    };
  `);
  fs.writeFileSync(api, `
    const request = async (kind, page, response) => {
      global.requests.push([kind, page]);
      await global.beforeRequest?.(kind, page);
      return response;
    };
    exports.listBibles = async () => ({ bibles: [{ bibleId: 149, abbr: 'RVR', name: 'Biblia', canDownload: true }] });
    exports.listBooks = async () => ({ books: [1, 2].map(bookId => ({ bookId, bookName: 'Libro ' + bookId, chapters: 1 })) });
    exports.getVersesBulk = async (_bible, bookId) => request('bible', bookId, { verses: [{ id: bookId, bookId, chapter: 1, verse: 1, text: 'Texto' }] });
    exports.getVerses = async (_bible, bookId) => request('chapter', bookId, { verses: [] });
    exports.exportDictionary = async (_dict, page) => request('dictionary', page, { rows: [['H' + page, 'Palabra', '', 'Definición']], page, totalPages: 2, total: 2 });
    exports.exportCrossReferences = async page => request('references', page, { rows: [[page, page + 1, 1]], page, totalPages: 2, total: 2 });
    exports.getInterlinear = async () => ({ words: [] });
    exports.getCommentaries = async () => ({ commentaries: [] });
  `);
  fs.writeFileSync(native, `
    exports.backgroundDownloads = {
      start() { global.starts++; if (global.startError) throw global.startError; },
      isRunning() { return global.serviceRunning; },
      update(...progress) { global.notifications.push(progress); },
    };
  `);
  fs.writeFileSync(react, `
    const listeners = new Set();
    exports.AppState = {
      currentState: 'active',
      addEventListener(_event, callback) { listeners.add(callback); return { remove: () => listeners.delete(callback) }; },
    };
    exports.changeState = state => {
      exports.AppState.currentState = state;
      listeners.forEach(listener => listener(state));
    };
    exports.reset = () => listeners.clear();
  `);
  try {
    await esbuild.build({
      stdin: { contents: `export * from './lib/offlineDownloadManager'; export * from './lib/offline/bibleStore';
        export * from './lib/offline/studyStore'; export * from './lib/db';`,
      resolveDir: path.resolve(__dirname, '..'), loader: 'ts' },
      outfile: bundle, bundle: true, platform: 'node', format: 'cjs',
      plugins: [{ name: 'download-test-ports', setup(build) {
        for (const [filter, replacement] of [
          [/^expo-sqlite$/, sqlite], [/^@\/lib\/api$/, api],
          [/^@\/lib\/offline\/backgroundDownloads$/, native], [/^react-native$/, react],
        ]) build.onResolve({ filter }, () => ({ path: replacement, external: true }));
      } }],
    });
    let downloads = require(bundle);
    const appState = require(react);
    global.requests = [];
    global.notifications = [];
    global.starts = 0;
    global.serviceRunning = true;
    const disconnectSecondPage = async (_kind, page) => { if (page === 2) throw new Error('Sin red'); };

    global.beforeRequest = disconnectSecondPage;
    await assert.rejects(downloads.downloadDictionary(), /Sin red/);
    assert.equal(JSON.parse(await downloads.getMeta('dict_download_page_v1:strong')).nextPage, 2);
    assert.equal(await downloads.getDictionaryDownloadInfo(), null);
    global.beforeRequest = null;
    global.requests = [];
    await downloads.downloadDictionary();
    assert.deepEqual(global.requests, [['dictionary', 2]]);
    assert.equal((await downloads.getFirst('SELECT COUNT(*) AS count FROM dictionary_entries')).count, 2);
    await downloads.deleteDictionary();

    // Una escritura de checkpoint fallida debe revertir también las filas.
    global.failWrite = (sql, params) => sql.includes('INSERT OR REPLACE INTO meta') && params[0] === 'crossrefs_download_page_v1';
    await assert.rejects(downloads.downloadCrossReferences(), /Disco lleno/);
    assert.equal((await downloads.getFirst('SELECT COUNT(*) AS count FROM cross_references')).count, 0);
    assert.equal(await downloads.getMeta('crossrefs_download_page_v1'), null);
    global.failWrite = null;
    global.beforeRequest = disconnectSecondPage;
    await assert.rejects(downloads.downloadCrossReferences(), /Sin red/);
    global.beforeRequest = null;
    global.requests = [];
    await downloads.downloadCrossReferences();
    assert.deepEqual(global.requests, [['references', 2]]);
    assert.equal((await downloads.getFirst('SELECT COUNT(*) AS count FROM cross_references')).count, 2);
    await downloads.deleteCrossReferences();

    global.beforeRequest = disconnectSecondPage;
    await assert.rejects(downloads.downloadBible(149), /Sin red/);
    assert.deepEqual(JSON.parse(await downloads.getMeta('bible_download_books_v1:149')), [1]);
    assert.equal(await downloads.isBibleDownloaded(149), false);
    global.beforeRequest = null;
    global.requests = [];
    await downloads.downloadBible(149);
    assert.deepEqual(global.requests, [['bible', 2]]);
    assert.equal(await downloads.getDownloadedSize(149), 2);
    assert.equal(await downloads.getMeta('bible_download_books_v1:149'), null);
    await downloads.deleteDownloadedBible(149);

    // La escritura de otra sección no debe quedar dentro de un rollback.
    let releaseTransaction;
    const entered = new Promise(resolve => {
      releaseTransaction = resolve;
    });
    const failingTransaction = downloads.withWriteTransaction(async db => {
      await db.runAsync('INSERT INTO meta (key, value) VALUES (?, ?)', ['rolled-back', 'value']);
      releaseTransaction();
      await new Promise(resolve => setTimeout(resolve, 10));
      throw new Error('rollback');
    });
    const rejection = assert.rejects(failingTransaction, /rollback/);
    await entered;
    await downloads.setMeta('independent', 'saved');
    await rejection;
    assert.equal(await downloads.getMeta('rolled-back'), null);
    assert.equal(await downloads.getMeta('independent'), 'saved');

    await Promise.all([downloads.enqueueStudyDownload('dictionary'), downloads.enqueueStudyDownload('references')]);
    await downloads.enqueueStudyDownload('dictionary');
    assert.equal(global.starts, 1);
    assert.equal(JSON.parse(await downloads.getMeta('offline_download_queue_v1')).length, 2);
    appState.changeState('background');
    await Promise.all([downloads.runOfflineDownloadsInBackground(), downloads.runOfflineDownloadsInBackground()]);
    assert.deepEqual(downloads.getOfflineDownloadSnapshot().map(task => task.status), ['done', 'done']);
    assert.deepEqual(JSON.parse(await downloads.getMeta('offline_download_queue_v1')), []);
    assert.ok(global.notifications.some(([, , current, total]) => current === 2 && total === 2));

    // Interrupción del servicio: conserva páginas y vuelve a encolar.
    await downloads.deleteDictionary();
    appState.changeState('active');
    await downloads.enqueueStudyDownload('dictionary');
    global.beforeRequest = async () => { global.serviceRunning = false; };
    await downloads.runOfflineDownloadsInBackground();
    assert.equal(downloads.getOfflineDownloadSnapshot().find(task => task.kind === 'dictionary').status, 'queued');
    assert.equal(JSON.parse(await downloads.getMeta('dict_download_page_v1:strong')).nextPage, 2);

    // Recrear JS simula abrir la app después de perder el proceso.
    appState.reset();
    appState.changeState('background');
    delete require.cache[bundle];
    downloads = require(bundle);
    const startsBeforeRestore = global.starts;
    await downloads.hydrateOfflineDownloads();
    assert.equal(global.starts, startsBeforeRestore);
    appState.changeState('active');
    assert.equal(global.starts, startsBeforeRestore + 1);
    global.beforeRequest = null;
    global.serviceRunning = true;
    global.requests = [];
    await downloads.runOfflineDownloadsInBackground();
    assert.deepEqual(global.requests, [['dictionary', 2]]);
    assert.equal(downloads.getOfflineDownloadSnapshot()[0].status, 'done');
    // Sin módulo Android (desktop/iOS/Expo Go), la cola se ejecuta por sí sola.
    await downloads.deleteDictionary();
    await downloads.deleteCrossReferences();
    require(native).backgroundDownloads = null;
    appState.reset();
    delete require.cache[bundle];
    downloads = require(bundle);
    global.requests = [];
    const fallbackStarts = global.starts;
    let unsubscribe = () => {};
    const completed = new Promise(resolve => {
      unsubscribe = downloads.subscribeOfflineDownloads(tasks => {
        if (tasks.length === 2 && tasks.every(task => task.status === 'done')) resolve();
      });
    });
    await Promise.all([downloads.enqueueStudyDownload('dictionary'), downloads.enqueueStudyDownload('references')]);
    await completed;
    await downloads.runOfflineDownloadsInBackground();
    unsubscribe();
    assert.equal(global.starts, fallbackStarts);
    assert.deepEqual(global.requests, [['dictionary', 1], ['dictionary', 2], ['references', 1], ['references', 2]]);
    console.log('Descargas: reanudación por libro/página, rollback, cola única, segundo plano, reinicio y alternativa sin módulo nativo correctos.');
  } finally {
    // Windows bloquea el archivo de SQLite hasta que termina el proceso de Python.
    try {
      await require.cache[sqlite]?.exports.close();
    } finally {
      await fs.promises.rm(temporary, { recursive: true, force: true, maxRetries: 4 });
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
