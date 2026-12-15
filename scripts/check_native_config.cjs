#!/usr/bin/env node
/*
 * Compara la configuración de Expo con la carpeta nativa `android/` ya
 * generada.
 *
 *   node scripts/check_native_config.cjs
 *
 * Por qué existe: los APK locales se compilan con gradle sobre `android/`, que
 * NO se regenera en cada build (`expo prebuild` es manual). Así que esa carpeta
 * puede quedarse atrás respecto a app.json / app.config.ts sin que nada avise,
 * y el resultado es un APK que dice una cosa y un bundle que dice otra.
 *
 * Ya ha pasado tres veces:
 *  - versionCode: app.json en 37 y build.gradle en 38, subido a mano.
 *  - esquema/paquete: el bundle se creía la variante interna y el manifiesto
 *    registraba la pública, lo que congelaba el OAuth de Google tras elegir
 *    cuenta.
 *  - wrapper de gradle: un prebuild lo devolvió a 9.3.1 y el build ni arrancó
 *    (`JvmVendorSpec IBM_SEMERU`), con el ajuste a 8.14.3 perdido sin avisar.
 *
 * Versión y versionCode son errores (rompen las subidas a Play). El paquete y
 * el esquema salen como avisos, porque dependen de la variante con la que se
 * compile y de si ya se ha hecho prebuild con ella.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const APP_JSON = path.join(ROOT, 'app.json')
const APP_CONFIG = path.join(ROOT, 'app.config.ts')
const GRADLE = path.join(ROOT, 'android/app/build.gradle')
const MANIFEST = path.join(ROOT, 'android/app/src/main/AndroidManifest.xml')
const WRAPPER = path.join(ROOT, 'android/gradle/wrapper/gradle-wrapper.properties')
const GRADLE_PROPS = path.join(ROOT, 'android/gradle.properties')

// Gradle 9.x no arranca con este proyecto: el resolutor de toolchains pide
// vendors que el JDK no expone. android/ no está en el repo, así que cada
// prebuild devuelve la versión por omisión de Expo y hay que volver a fijarla.
const GRADLE_OK = '8.14.3'

const errors = []
const warnings = []

function fail(msg, hint) {
  errors.push(hint ? `${msg}\n   → ${hint}` : msg)
}
function warn(msg, hint) {
  warnings.push(hint ? `${msg}\n   → ${hint}` : msg)
}

const app = JSON.parse(fs.readFileSync(APP_JSON, 'utf8')).expo

if (!fs.existsSync(GRADLE)) {
  if (process.env.BIBLIA_DVG_APK === '1') {
    console.error('Genera android/ con el perfil de distribución directa antes de verificar el APK.')
    process.exit(1)
  }
  console.log('No hay carpeta android/ generada: nada que comparar.')
  console.log('Genérala con:  npm run prebuild:android')
  process.exit(0)
}

const gradle = fs.readFileSync(GRADLE, 'utf8')
const { BUNDLE_INPUTS } = require('../plugins/withDependencyBundleInputs')
if (!gradle.includes(BUNDLE_INPUTS.trim())) {
  fail('El bundle no invalida su caché cuando cambian las dependencias',
    'Aplicar el plugin plugins/withDependencyBundleInputs antes de compilar')
}
const pick = (re, what) => {
  const m = gradle.match(re)
  if (!m) fail(`No se pudo leer ${what} de android/app/build.gradle`)
  return m ? m[1] : null
}

const nativeVersionCode = pick(/versionCode\s+(\d+)/, 'versionCode')
const nativeVersionName = pick(/versionName\s+"([^"]+)"/, 'versionName')
const nativeApplicationId = pick(/applicationId\s+'([^']+)'/, 'applicationId')

// — Versión y versionCode: tienen que cuadrar —

if (nativeVersionCode !== null) {
  const expected = app.android?.versionCode
  if (expected === undefined) {
    fail(
      'app.json no declara expo.android.versionCode',
      `android/ usa ${nativeVersionCode}; añádelo a app.json para que un prebuild no lo pierda`,
    )
  } else if (String(expected) !== nativeVersionCode) {
    fail(
      `versionCode desfasado: app.json dice ${expected} y android/ dice ${nativeVersionCode}`,
      'manda el nativo al compilar con gradle, así que un prebuild lo cambiaría bajo tus pies. ' +
        'Iguala app.json al valor que de verdad publicas.',
    )
  }
}

if (nativeVersionName !== null && app.version !== nativeVersionName) {
  fail(
    `versión desfasada: app.json dice ${app.version} y android/ dice ${nativeVersionName}`,
    'el nombre de versión que ve el usuario sale del nativo',
  )
}

// — Wrapper de gradle: el build ni arranca si vuelve a 9.x —

let wrapperVersion = null
if (fs.existsSync(WRAPPER)) {
  const wrapper = fs.readFileSync(WRAPPER, 'utf8')
  const m = wrapper.match(/gradle-([\d.]+)-bin\.zip/)
  wrapperVersion = m ? m[1] : null
  if (wrapperVersion && wrapperVersion !== GRADLE_OK) {
    fail(
      `gradle ${wrapperVersion} en el wrapper; este proyecto compila con ${GRADLE_OK}`,
      `con 9.x el build falla al configurar («JvmVendorSpec IBM_SEMERU»). Arréglalo con: ` +
        `sed -i 's/gradle-${wrapperVersion}-bin/gradle-${GRADLE_OK}-bin/' android/gradle/wrapper/gradle-wrapper.properties`,
    )
  }
}

// — SDK de Android: gradle ni evalúa el proyecto sin él —

// Está en /etc/profile.d/android-sdk.sh, que solo se lee en sesiones de
// inicio: una consola cualquiera o una tarea en segundo plano se quedan sin
// ANDROID_HOME y el build cae al configurar, no al compilar.
const LOCAL_PROPS = path.join(ROOT, 'android/local.properties')
let sdkDir = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || null
let sdkFrom = sdkDir ? 'ANDROID_HOME' : null
if (fs.existsSync(LOCAL_PROPS)) {
  const m = fs.readFileSync(LOCAL_PROPS, 'utf8').match(/^\s*sdk\.dir\s*=\s*(.+)$/m)
  if (m) {
    sdkDir = m[1].trim().replace(/\\:/g, ':')
    sdkFrom = 'android/local.properties'
  }
}
if (!sdkDir || !fs.existsSync(sdkDir)) {
  fail(
    sdkDir ? `el SDK de Android no está en ${sdkDir}` : 'no hay SDK de Android a la vista',
    'gradle falla al evaluar el proyecto («SDK location not found»). Exporta la ruta antes de compilar: ' +
      'export ANDROID_HOME=/opt/android-sdk',
  )
}

if (fs.existsSync(GRADLE_PROPS)) {
  const props = fs.readFileSync(GRADLE_PROPS, 'utf8')
  if (!/org\.gradle\.jvm\.toolchain\.foojay\.enabled\s*=\s*false/.test(props)) {
    fail(
      'falta org.gradle.jvm.toolchain.foojay.enabled=false en android/gradle.properties',
      'sin eso el resolutor de toolchains busca un JDK por vendor y rompe la configuración del build',
    )
  }
}

// — Firma de release: un APK con la llave de debug no actualiza la app —

// La plantilla de Expo firma el release con la keystore de debug, y `android/`
// se regenera entera en cada prebuild: sin el plugin `withReleaseSigning` el
// cableado se pierde sin avisar y el APK siguiente ya no vale como
// actualización de lo publicado (Android lo rechaza por firma distinta).
const SIGNING_CANDIDATES = [
  process.env.DVGUZMAN_KEYSTORE_PROPERTIES,
  path.join(os.homedir(), '.dvguzman/keystore.properties'),
  path.join(ROOT, 'keystore.properties'),
]

function releaseKeystore() {
  for (const candidate of SIGNING_CANDIDATES) {
    if (!candidate || !fs.existsSync(candidate)) continue
    const props = Object.fromEntries(
      fs
        .readFileSync(candidate, 'utf8')
        .split('\n')
        .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
        .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
    )
    if (props.storeFile && fs.existsSync(props.storeFile)) return { from: candidate, ...props }
  }
  return null
}

const signingWired = /signingConfig\s+dvguzmanSigning\s*!=\s*null/.test(gradle)
const keystore = signingWired ? releaseKeystore() : null

if (!signingWired) {
  fail(
    'el buildType release firma con la keystore de debug',
    'un prebuild se llevó por delante el cableado de la firma. Vuelve a generarlo con ' +
      '`npm run prebuild:android` (el plugin plugins/withReleaseSigning lo repone), ' +
      'o el APK no se podrá instalar encima de la app publicada',
  )
} else if (!keystore) {
  fail(
    'no se encontró la llave de firma: no se permite compilar release',
    'copia keystore.properties y el .jks a ~/.dvguzman/ (ver docs-mobile/40-firma-de-release.md)',
  )
}

// — Paquete y esquema: dependen de la variante —

const variant = process.env.APP_VARIANT ?? process.env.EXPO_PUBLIC_APP_VARIANT ?? null

function expectedFromAppConfig() {
  if (!fs.existsSync(APP_CONFIG)) return null
  for (const id of ['jiti', path.resolve(ROOT, '../node_modules/jiti')]) {
    try {
      const jiti = require(id)(__filename, { interopDefault: true })
      const mod = jiti(APP_CONFIG)
      const factory = typeof mod === 'function' ? mod : mod?.default
      if (typeof factory !== 'function') return null
      const resolved = factory({ config: {} })
      if (!resolved) return null
      return { package: resolved.android?.package, scheme: resolved.scheme }
    } catch {
      // sin jiti o la config exige variables que no están: se avisa abajo
    }
  }
  return null
}

const expected = expectedFromAppConfig()
const directApk = process.env.BIBLIA_DVG_APK === '1'
const identityMismatch = directApk ? fail : warn
if (directApk && (variant !== 'internal' || process.env.EXPO_PUBLIC_APP_VARIANT !== 'internal')) {
  fail('La identidad de distribución directa requiere la variante interna en Expo y en el bundle',
    'Usa npm run check:native:dvg o npm run build:android:dvg')
}

if (expected?.package && nativeApplicationId && expected.package !== nativeApplicationId) {
  identityMismatch(
    `paquete desfasado: la variante ${variant ?? 'por omisión'} espera ${expected.package} y android/ tiene ${nativeApplicationId}`,
    'gradle no vuelve a hacer prebuild, así que hoy se compila con el paquete nativo. ' +
      'Si algún día se regenera android/, la app cambiará de identidad (otra instalación, otra firma OAuth).',
  )
}

if (expected?.scheme) {
  const manifest = fs.existsSync(MANIFEST) ? fs.readFileSync(MANIFEST, 'utf8') : ''
  const schemes = Array.isArray(expected.scheme) ? expected.scheme : [expected.scheme]
  for (const scheme of schemes) {
    if (!manifest.includes('android:scheme="' + scheme + '"')) {
      identityMismatch('el manifiesto no registra el esquema ' + scheme,
        'el enlace o retorno de inicio de sesión no tendría quién lo recoja')
    }
  }
}

if ((directApk || fs.existsSync(APP_CONFIG)) && !expected) {
  identityMismatch(
    'no se pudo evaluar app.config.ts',
    'con jiti instalado se comprobarían también el paquete y el esquema de la variante',
  )
}

// — Informe —

console.log('Configuración de Expo frente a android/ ya generado:\n')
console.log(`  versión          app.json ${app.version}  ·  android/ ${nativeVersionName}`)
console.log(`  versionCode      app.json ${app.android?.versionCode}  ·  android/ ${nativeVersionCode}`)
console.log(`  paquete          esperado ${expected?.package ?? '(sin app.config.ts)'}  ·  android/ ${nativeApplicationId}`)
console.log(`  variante         ${variant ?? '(sin APP_VARIANT: app.config.ts usa internal)'}`)
console.log(`  gradle           wrapper ${wrapperVersion ?? '(sin wrapper)'}  ·  compatible ${GRADLE_OK}`)
console.log(`  firma release    ${signingWired ? (keystore ? `${keystore.keyAlias} · ${keystore.from}` : 'cableada, pero sin llave a mano') : 'keystore de debug'}`)
console.log(`  sdk android      ${sdkDir ?? '(sin ruta)'}  ·  según ${sdkFrom ?? 'nada'}`)

if (warnings.length) {
  console.log('\nAvisos:')
  for (const w of warnings) console.log(` ! ${w}`)
}

if (errors.length) {
  console.log('\nDesfases que hay que arreglar:')
  for (const e of errors) console.log(` ✗ ${e}`)
  console.log('')
  process.exit(1)
}

console.log(warnings.length ? '\nSin desfases que rompan el build.\n' : '\nTodo cuadra.\n')
