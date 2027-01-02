const { execFileSync } = require('node:child_process');
const path = require('node:path');

/**
 * electron-builder is configured with identity: null (no Developer ID in this
 * environment). Apply an ad-hoc signature so local macOS builds are sealed and
 * LaunchServices/Finder can launch the app consistently. This is NOT a
 * Developer ID signature and does not satisfy Gatekeeper for distribution.
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  console.log(`  • ad-hoc signed  ${appPath}`);
};
