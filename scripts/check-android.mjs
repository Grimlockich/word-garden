import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
assert(!manifest.includes('android.permission.INTERNET'), 'APK must not request Internet permission');
assert(!manifest.includes('com.google.android.gms.ads'), 'Ads SDK must not be registered');
assert(existsSync('android/gradle/wrapper/gradle-wrapper.jar'), 'Gradle wrapper jar missing');
assert(existsSync('android/app/src/main/assets/public/index.html'), 'Bundled index.html missing: run android:sync');
const config = JSON.parse(readFileSync('android/app/src/main/assets/capacitor.config.json', 'utf8'));
assert(!config.server?.url, 'Remote web application is forbidden');
assert.equal(config.webDir, 'dist');
console.log('Android static checks OK: local web assets, wrapper, no remote server / Internet permission.');

if (process.argv.includes('--merged')) {
  function collect(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? collect(path) : entry.name === 'AndroidManifest.xml' ? [path] : [];
    });
  }
  const manifests = collect('android/app/build/intermediates/merged_manifests');
  assert(manifests.length > 0, 'No merged manifests found after assembleDebug');
  for (const path of manifests) {
    assert(!readFileSync(path, 'utf8').includes('android.permission.INTERNET'), `INTERNET in merged manifest: ${path}`);
  }
  console.log(`Merged manifest checks OK (${manifests.length} files).`);
}
