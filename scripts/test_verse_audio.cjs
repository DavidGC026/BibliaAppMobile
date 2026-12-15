const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const path = require('node:path');

const src = buildSync({
  entryPoints: [path.resolve(__dirname, '../lib/verseAudio.ts')],
  write: false, platform: 'node', format: 'cjs', bundle: true,
  external: ['expo-audio', 'expo-speech'],
}).outputFiles[0].text;

function setup() {
  const calls = [];
  const voice = [];
  const players = [];
  const timers = new Set();
  const speech = {
    speak(text, callbacks) { voice.push({ text, ...callbacks }); },
    async stop() { calls.push('speech.stop'); },
  };
  const audio = {
    createAudioPlayer({ uri }) {
      const player = {
        uri,
        addListener(event, cb) {
          assert.equal(event, 'playbackStatusUpdate');
          this.emit = cb;
          return { remove: () => calls.push('unsubscribe') };
        },
        pause() { calls.push('pause'); },
        remove() { calls.push('remove'); },
        play() { calls.push('play'); },
      };
      players.push(player);
      return player;
    },
  };
  const mod = { exports: {} };
  const requireMock = id => ({ 'expo-audio': audio, 'expo-speech': speech })[id];
  const set = cb => { timers.add(cb); return cb; };
  new Function('module', 'require', 'setTimeout', 'clearTimeout', src)(mod, requireMock, set, t => timers.delete(t));
  function start(url = 'https://example.invalid/audio') {
    return mod.exports.playVerse({
      url, rate: 1.25, text: 'Texto de prueba',
      onReady: () => calls.push('ready'), onBackup: () => calls.push('backup'),
      onEnd: () => calls.push('end'), onError: () => calls.push('error'),
    });
  }
  return { players, timers, calls, voice, start };
}

test('una voz que tarda demasiado continúa en el dispositivo sin saltar texto', () => {
  const { start, players, timers, voice, calls } = setup();
  start();
  for (const timer of timers) timer();
  assert.equal(voice[0].text, 'Texto de prueba');
  assert.equal(voice[0].rate, 1.125);
  assert.ok(calls.includes('remove'));
  players[0].emit({ didJustFinish: true });
  assert.ok(!calls.includes('end'));
  voice[0].onDone(); voice[0].onDone();
  assert.equal(calls.filter(x => x === 'end').length, 1);
});

test('un error no se confunde con haber terminado un versículo', () => {
  const { start, players, voice, calls } = setup();
  start();
  players[0].emit({ error: 'sin conexión' });
  players[0].emit({ error: 'otro error' });
  assert.equal(voice.length, 1);
  voice[0].onError();
  assert.ok(calls.includes('error'));
  assert.ok(!calls.includes('end'));
});

test('pausar, reanudar y cerrar descartan el temporizador y los eventos anteriores', () => {
  const { start, players, timers, voice, calls } = setup();
  const item = start();
  item.pause();
  assert.equal(timers.size, 0);
  item.resume();
  players[0].emit({ playing: true });
  assert.equal(timers.size, 0);
  item.cancel();
  players[0].emit({ didJustFinish: true }); players[0].emit({ error: 'cancelado' });
  assert.ok(!calls.includes('end'));
  assert.equal(voice.length, 0);
});

test('la voz local reanuda el mismo texto y no avanza al cancelar', () => {
  const { start, voice, calls } = setup();
  const item = start('');
  item.pause(); item.resume();
  voice[0].onDone();
  assert.equal(voice[0].text, voice[1].text);
  item.cancel();
  voice[1].onDone();
  assert.ok(!calls.includes('end'));
});
