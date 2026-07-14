import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));

if (manifest.manifest_version !== 3) {
  throw new Error('manifest.json must use Manifest V3');
}

const requiredFiles = [
  ...manifest.content_scripts.flatMap((entry) => entry.js ?? []),
  manifest.background?.service_worker,
  ...Object.values(manifest.icons ?? {}),
].filter(Boolean);

for (const relativePath of requiredFiles) {
  await readFile(path.join(root, relativePath));
}

const forbidden = [
  /C:\\Users\\/i,
  /AIza[0-9A-Za-z_-]{20,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(fullPath));
    else files.push(fullPath);
  }
  return files;
}

for (const file of await walk(root)) {
  if (/\.(png|ico|jpg|jpeg|webp)$/i.test(file)) continue;
  const contents = await readFile(file, 'utf8');
  for (const pattern of forbidden) {
    if (pattern.test(contents)) {
      throw new Error(`Public-release check failed for ${path.relative(root, file)}: ${pattern}`);
    }
  }
}

console.log(`Validated ${requiredFiles.length} manifest assets and public-release safeguards.`);
