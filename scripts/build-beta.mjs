import { readFile, writeFile, mkdir, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

// Explicit allowlist only. Never recursively archive the repository or evidence.
export const EXTENSION_FILES = Object.freeze([
  'manifest.json', 'launcher.js', 'school-panel.js', 'workspace.html',
  'workspace.css', 'controls.css', 'controls.mjs', 'refraction.mjs', 'wallpaper-tone.mjs', 'workspace.mjs', 'features.mjs', 'shell.mjs', 'school.mjs', 'storage.mjs',
  'attachments.mjs', 'uploads.mjs', 'submissions.mjs', 'reminders.mjs',
  'icon-16.png','icon-32.png','icon-48.png','icon-128.png',
  'mark.svg','morning.svg','twilight.svg','wallpaper-yuxia.jpg','wallpaper-yuxia-thumb.jpg',
  'wallpaper-forest.jpg','wallpaper-forest-thumb.jpg','wallpaper-witcher.jpg','wallpaper-witcher-thumb.jpg',
  'wallpaper-himalaya.jpg','wallpaper-himalaya-thumb.jpg','wallpaper-countryside.jpg','wallpaper-countryside-thumb.jpg',
  'download.html','download.mjs','download.css','downloads.mjs',
  'ui.mjs','dashboard.mjs','library.mjs','assistant.mjs','assistant.css',
  'assignment.mjs','assignment.css','academic.mjs','academic.css','reminder-options.mjs','reminder-options.css',
  'README.md', 'NOTICE.md'
]);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function makeZip(entries) {
  if (!Array.isArray(entries) || entries.length > 65535) throw new Error('Invalid ZIP entry count');
  const localParts = [], directoryParts = [], names = new Set();
  let offset = 0;
  for (const entry of entries) {
    if (!entry.name || !/^[A-Za-z0-9._/-]+$/.test(entry.name) || entry.name.startsWith('/') || entry.name.split('/').some(part => !part || part === '.' || part === '..') || names.has(entry.name)) throw new Error('Unsafe or duplicate archive path');
    names.add(entry.name);
    const name = Buffer.from(entry.name, 'utf8'), bytes = Buffer.from(entry.bytes);
    const compressed = deflateRawSync(bytes, { level: 9 }), crc = crc32(bytes);
    if ([bytes.length, compressed.length, offset].some(size => size > 0xffffffff)) throw new Error('ZIP64 is not supported');
    // Fixed 1980-01-01 ZIP metadata makes identical inputs reproducible.
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6); local.writeUInt16LE(8, 8); local.writeUInt16LE(33, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(33, 14);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    localParts.push(local, name, compressed); directoryParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(directoryParts), end = Buffer.alloc(22);
  if (offset + directory.length > 0xffffffff) throw new Error('ZIP64 is not supported');
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, directory, end]);
}
export async function buildBeta(root) {
  root = path.resolve(root);
  const load = async relative => {
    let current = root;
    for (const part of relative.split('/')) {
      current = path.join(current, part);
      if ((await lstat(current)).isSymbolicLink()) throw new Error(`Symlink not allowed: ${relative}`);
    }
    if (!(await lstat(current)).isFile()) throw new Error(`Not a regular file: ${relative}`);
    return readFile(current);
  };
  const manifest = JSON.parse((await load('extension/manifest.json')).toString('utf8'));
  const version = manifest.version_name;
  if (manifest.manifest_version !== 3 || !/^\d+\.\d+\.\d+(?:-(?:(?:beta|a)[.-]\d+|b\d+))?$/.test(version) || manifest.version !== version.split('-')[0]) throw new Error('Expected matching MV3 version label');
  const mappings = [
    ...EXTENSION_FILES.map(name => [`extension/${name}`, `extension/${name}`]),
    ['LICENSE', 'LICENSE'],
    ['docs/INTERNAL_BETA.md', 'docs/INTERNAL_BETA.md'],
    ['docs/INTERNAL_BETA.md', 'START-HERE.md']
  ];
  const entries = [];
  for (const [source, name] of mappings) entries.push({ name, bytes: await load(source) });
  const release = { name: manifest.name, version, manifestVersion: manifest.version, packagePolicy: 'Explicit runtime and documentation allowlist; no HAR, cookies, private evidence, test fixtures, dependencies or repository archive.', files: entries.map(entry => ({ path: entry.name, bytes: entry.bytes.length, sha256: sha256(entry.bytes) })) };
  entries.push({ name: 'RELEASE.json', bytes: Buffer.from(JSON.stringify(release, null, 2) + '\n') });
  const checksums = entries.map(entry => `${sha256(entry.bytes)}  ${entry.name}`).join('\n') + '\n';
  entries.push({ name: 'SHA256SUMS.txt', bytes: Buffer.from(checksums) });
  const zip = makeZip(entries), basename = `assosar-${version}`;
  const outDir = path.join(root, 'dist');
  try { if ((await lstat(outDir)).isSymbolicLink()) throw new Error('Output directory cannot be a symlink'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await mkdir(outDir, { recursive: true });
  const outputs = [`${basename}.zip`, `${basename}.zip.sha256`, `${basename}.manifest.json`];
  for (const output of outputs) {
    try { const stat = await lstat(path.join(outDir, output)); if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Unsafe output target'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  await writeFile(path.join(outDir, outputs[0]), zip);
  await writeFile(path.join(outDir, outputs[1]), `${sha256(zip)}  ${outputs[0]}\n`);
  await writeFile(path.join(outDir, outputs[2]), JSON.stringify(release, null, 2) + '\n');
  return { version, files: entries.length, bytes: zip.length, sha256: sha256(zip), zip: path.join(outDir, outputs[0]), manifest: path.join(outDir, outputs[2]) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  console.log(JSON.stringify(await buildBeta(fileURLToPath(new URL('../', import.meta.url))), null, 2));
}
