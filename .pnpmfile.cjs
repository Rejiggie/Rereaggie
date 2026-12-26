/** Reaggie is a whole site. Only its files are used here, so nothing that the site itself needs is installed. */
function readPackage(manifest) {
  if (manifest.name === 'reaggie') {
    manifest.dependencies = {};
    manifest.devDependencies = {};
  }

  return manifest;
}

module.exports = { hooks: { readPackage } };
