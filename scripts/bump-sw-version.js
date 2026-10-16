// Bumps the SW_VERSION in public/sw.js to a timestamp-based string on every build.
// This forces the service worker to invalidate old caches when a new version deploys.
const fs = require('fs');
const path = require('path');

const swPath = path.join(__dirname, '..', 'public', 'sw.js');
const version = `dairiq-sw-${Date.now()}`;

let swContent = fs.readFileSync(swPath, 'utf8');
swContent = swContent.replace(
  /const SW_VERSION = ['"].*['"];/,
  `const SW_VERSION = '${version}';`
);
fs.writeFileSync(swPath, swContent);
console.log(`[bump-sw-version] Service worker version set to ${version}`);
