import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));

if (manifest.manifest_version !== 3) {
  throw new Error('manifest.json must use Manifest V3');
}

const requiredFiles = [
  ...manifest.content_scripts.flatMap((entry) => entry.js ?? []),
  manifest.background?.service_worker,
  ...Object.values(manifest.icons ?? {}),
  'docs/screenshots/duplicate-review.png',
  'docs/screenshots/selection-export.png',
].filter(Boolean);

for (const relativePath of requiredFiles) {
  await readFile(path.join(root, relativePath));
}

const approvedScreenshotHashes = {
  'docs/screenshots/duplicate-review.png': '303baa3ed93aef1890693d00989b8ca95e565a12514251b4af212901832d776d',
  'docs/screenshots/selection-export.png': '7beaed57dd672b8ddd3c9b5c2c6804ced047bd22ee7f3ec721592afd818cc8b2',
};
const forbidden = [
  /C:\\Users\\/i,
  /AIza[0-9A-Za-z_-]{20,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];

const listed = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
});
if (listed.status !== 0) {
  throw new Error(`Unable to enumerate public release files:\n${listed.stderr}`);
}

for (const relativePath of listed.stdout.trim().split(/\r?\n/).filter(Boolean)) {
  const file = path.join(root, relativePath);
  if (/\.(png|ico|jpg|jpeg|webp)$/i.test(file)) continue;
  const contents = await readFile(file, 'utf8');
  for (const pattern of forbidden) {
    if (pattern.test(contents)) {
      throw new Error(`Public-release check failed for ${path.relative(root, file)}: ${pattern}`);
    }
  }
}

for (const [screenshot, approvedHash] of Object.entries(approvedScreenshotHashes)) {
  const hash = createHash('sha256').update(await readFile(path.join(root, screenshot))).digest('hex');
  if (hash !== approvedHash) {
    throw new Error('Public screenshot requires privacy and accuracy review: ' + screenshot);
  }
}

const readme = await readFile(path.join(root, 'README.md'), 'utf8');
for (const screenshot of requiredFiles.filter((file) => file.startsWith('docs/screenshots/'))) {
  if (!readme.includes(screenshot)) {
    throw new Error(`README.md must display ${screenshot}`);
  }
}

console.log(`Validated ${requiredFiles.length} manifest assets and public-release safeguards.`);
