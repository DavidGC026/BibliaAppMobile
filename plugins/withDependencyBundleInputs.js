const { withAppBuildGradle } = require('@expo/config-plugins')

// Gradle's default React Native input filter excludes lockfiles and node_modules.
// A dependency security fix must invalidate the embedded JavaScript as well.
const BUNDLE_INPUTS = `
// bibliaDependencyBundleInputs: maintained by plugins/withDependencyBundleInputs.js.
tasks.configureEach { task ->
    if (task.name.startsWith('createBundle') && task.name.endsWith('JsAndAssets')) {
        task.inputs.files(
            rootProject.file('../package.json'),
            rootProject.file('../package-lock.json'),
            rootProject.file('../app.json'),
            rootProject.file('../scripts/patch_dependencies.cjs')
        ).withPropertyName('bibliaDependencyBundleInputs')
    }
}
`

function applyDependencyBundleInputs(contents) {
  if (contents.includes(BUNDLE_INPUTS.trim())) return contents
  if (contents.includes('bibliaDependencyBundleInputs')) {
    throw new Error('withDependencyBundleInputs: revisar el bloque existente antes de modificarlo')
  }
  return contents.trimEnd() + '\n' + BUNDLE_INPUTS
}

module.exports = function withDependencyBundleInputs(config) {
  return withAppBuildGradle(config, result => {
    result.modResults.contents = applyDependencyBundleInputs(result.modResults.contents)
    return result
  })
}
module.exports.applyDependencyBundleInputs = applyDependencyBundleInputs
module.exports.BUNDLE_INPUTS = BUNDLE_INPUTS
