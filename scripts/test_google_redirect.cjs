const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const path = require('node:path');
const Module = require('node:module');

// El navegador y Expo Router reciben el mismo enlace de Android.
function loadLogin(variant) {
  let response;
  const browser = {
    maybeCompleteAuthSession() {},
    async openAuthSessionAsync(start, callback) {
      assert.equal(new URL(start).searchParams.get('variant'), variant);
      return response(callback);
    },
  };
  const compiled = new Module(__filename, module);
  compiled.require = id => id === 'expo-web-browser' ? browser : require(id);
  const output = buildSync({
    stdin: {
      contents: `export * from './app/+native-intent';
        export * from './lib/googleAuth';
        export * from './lib/groupInvite';`,
      resolveDir: path.resolve(__dirname, '..'), loader: 'ts',
    },
    define: { 'process.env.EXPO_PUBLIC_APP_VARIANT': JSON.stringify(variant) },
    bundle: true, platform: 'node', format: 'cjs', write: false,
    external: ['expo-web-browser'],
  });
  compiled._compile(output.outputFiles[0].text, __filename);
  return {
    ...compiled.exports,
    signInWith(result) {
      response = result;
      return compiled.exports.signInWithGoogle();
    },
  };
}

for (const variant of ['internal', 'public']) {
  const scheme = variant === 'internal' ? 'bibliaapp-internal' : 'bibliaapp';
  const base = scheme + '://auth/google';
  const { redirectSystemPath, parseGroupJoinCode, signInWith } = loadLogin(variant);

  test(variant + ' · solo la sesión recibe el resultado de Google', async () => {
    const session = await signInWith(callback => {
      assert.equal(callback, base);
      const url = callback + '?token=prueba%2B1&code=A7F3B2C1';
      assert.equal(redirectSystemPath({ path: url, initial: false }), null);
      assert.equal(parseGroupJoinCode(url), null);
      return { type: 'success', url };
    });
    assert.equal(session, 'prueba+1');
    for (const suffix of ['', '/', '?error=Cancelado', '?token=prueba#fin']) {
      assert.equal(redirectSystemPath({ path: base + suffix, initial: true }), null);
    }
  });

  test(variant + ' · cancelación y error quedan en el formulario', async () => {
    await assert.rejects(signInWith(() => ({ type: 'cancel' })), /cancelado/);
    await assert.rejects(signInWith(callback => {
      const url = callback + '?error=Acceso%20cancelado';
      assert.equal(redirectSystemPath({ path: url, initial: false }), null);
      return { type: 'success', url };
    }), /Acceso cancelado/);
    await assert.rejects(signInWith(() => ({
      type: 'success', url: base + '-otra?token=prueba',
    })), /No se pudo completar/);
  });

  test(variant + ' · los otros destinos y las invitaciones siguen funcionando', () => {
    const invite = scheme + '://join-group?code=A7F3B2C1';
    assert.equal(parseGroupJoinCode(invite), 'A7F3B2C1');
    for (const url of [invite, '/', '/login', base + '/otra', base + '-otra', 'https://example.test/auth/google', 'otra://auth/google']) {
      for (const initial of [true, false]) {
        assert.equal(redirectSystemPath({ path: url, initial }), url);
      }
    }
  });
}
