import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { makeZip, crc32, buildBeta, EXTENSION_FILES } from '../scripts/build-beta.mjs';

function unpack(zip) {
  const entries = new Map();
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(offset + 8), 8);
    const crc = zip.readUInt32LE(offset + 14), compressedSize = zip.readUInt32LE(offset + 18), size = zip.readUInt32LE(offset + 22);
    const nameSize = zip.readUInt16LE(offset + 26), extraSize = zip.readUInt16LE(offset + 28);
    const name = zip.subarray(offset + 30, offset + 30 + nameSize).toString('utf8');
    const start = offset + 30 + nameSize + extraSize;
    const bytes = inflateRawSync(zip.subarray(start, start + compressedSize));
    assert.equal(bytes.length, size); assert.equal(crc32(bytes), crc);
    entries.set(name, bytes); offset = start + compressedSize;
  }
  assert.equal(zip.readUInt32LE(offset), 0x02014b50);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt16LE(end + 10), entries.size);
  assert.equal(zip.readUInt32LE(end + 16), offset);
  return entries;
}
test('ZIP CRC32 matches the standard known vector and binary entries round-trip reproducibly', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const input = [{ name: 'extension/demo.txt', bytes: Buffer.from('中文\n') }, { name: 'binary.png', bytes: Buffer.from([0, 1, 255, 0]) }];
  const zip = makeZip(input);
  assert.deepEqual(zip, makeZip(input));
  const entries = unpack(zip);
  for (const item of input) assert.deepEqual(entries.get(item.name), item.bytes);
});
test('ZIP rejects unsafe, duplicate and ambiguous archive paths', () => {
  for (const name of ['../secret', '/absolute', 'a/../b', 'a//b', 'a/./b', 'C:/secret', 'a\\b', '']) assert.throws(() => makeZip([{ name, bytes: Buffer.alloc(0) }]), /Unsafe/);
  assert.throws(() => makeZip([{ name: 'a', bytes: Buffer.alloc(0) }, { name: 'a', bytes: Buffer.alloc(0) }]), /duplicate/);
});
test('beta package takes only whitelisted files and verifies release and file checksums', async () => {
  // Kept in an OS temp directory; no repository output is overwritten by tests.
  const root = await mkdtemp(path.join(tmpdir(), 'assosar-beta-test-'));
  await mkdir(path.join(root, 'extension'));
  await mkdir(path.join(root, 'docs'));
  for (const name of EXTENSION_FILES) await writeFile(path.join(root, 'extension', name), name === 'manifest.json' ? JSON.stringify({ manifest_version: 3, name: 'Synthetic fixture', version: '0.6.0', version_name: '0.6.0-beta.1' }) : `synthetic ${name}`);
  await writeFile(path.join(root, 'LICENSE'), 'synthetic license');
  await writeFile(path.join(root, 'docs/INTERNAL_BETA.md'), 'synthetic beta instructions');
  await writeFile(path.join(root, 'extension/secret.har'), 'synthetic private exclusion canary');
  await writeFile(path.join(root, 'credentials.txt'), 'synthetic private exclusion canary');
  const result = await buildBeta(root), zip = await readFile(result.zip), entries = unpack(zip);
  assert.equal(result.files, EXTENSION_FILES.length + 5);
  assert.equal(entries.size, EXTENSION_FILES.length + 5);
  assert.deepEqual([...entries.keys()], [...EXTENSION_FILES.map(name => `extension/${name}`), 'LICENSE', 'docs/INTERNAL_BETA.md', 'START-HERE.md', 'RELEASE.json', 'SHA256SUMS.txt']);
  assert.ok(!zip.includes(Buffer.from('private exclusion canary')));
  const release = JSON.parse(entries.get('RELEASE.json'));
  assert.equal(release.version, '0.6.0-beta.1');
  for (const item of release.files) {
    const bytes = entries.get(item.path);
    assert.equal(bytes.length, item.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256);
  }
  for (const line of entries.get('SHA256SUMS.txt').toString('utf8').trim().split('\n')) {
    const [hash, name] = line.split('  ');
    assert.equal(createHash('sha256').update(entries.get(name)).digest('hex'), hash);
  }
  assert.equal(createHash('sha256').update(zip).digest('hex'), result.sha256);
  assert.match(await readFile(result.zip + '.sha256', 'utf8'), new RegExp(`^${result.sha256}  assosar-0\\.6\\.0-beta\\.1\\.zip\\n$`));
});
test('beta package accepts the b-series version label', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'assosar-beta-b-test-'));
  await mkdir(path.join(root, 'extension'));
  await mkdir(path.join(root, 'docs'));
  for (const name of EXTENSION_FILES) await writeFile(path.join(root, 'extension', name), name === 'manifest.json' ? JSON.stringify({ manifest_version: 3, name: 'Synthetic fixture', version: '0.8.3', version_name: '0.8.3-b1' }) : `synthetic ${name}`);
  await writeFile(path.join(root, 'LICENSE'), 'synthetic license');
  await writeFile(path.join(root, 'docs/INTERNAL_BETA.md'), 'synthetic beta instructions');
  const result = await buildBeta(root);
  assert.equal(result.version, '0.8.3-b1');
  assert.equal(path.basename(result.zip), 'assosar-0.8.3-b1.zip');
  const release = JSON.parse(await readFile(result.manifest, 'utf8'));
  assert.equal(release.version, '0.8.3-b1');
  assert.equal(release.manifestVersion, '0.8.3');
});
test('beta package accepts a plain release version label', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'assosar-release-test-'));
  await mkdir(path.join(root, 'extension'));
  await mkdir(path.join(root, 'docs'));
  for (const name of EXTENSION_FILES) await writeFile(path.join(root, 'extension', name), name === 'manifest.json' ? JSON.stringify({ manifest_version: 3, name: 'Synthetic fixture', version: '0.8.4', version_name: '0.8.4' }) : `synthetic ${name}`);
  await writeFile(path.join(root, 'LICENSE'), 'synthetic license');
  await writeFile(path.join(root, 'docs/INTERNAL_BETA.md'), 'synthetic beta instructions');
  const result = await buildBeta(root);
  assert.equal(result.version, '0.8.4');
  assert.equal(path.basename(result.zip), 'assosar-0.8.4.zip');
  const release = JSON.parse(await readFile(result.manifest, 'utf8'));
  assert.equal(release.version, '0.8.4');
  assert.equal(release.manifestVersion, '0.8.4');
});

test('beta package accepts a hyphenated beta version label', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'assosar-beta-hyphen-test-'));
  await mkdir(path.join(root, 'extension'));
  await mkdir(path.join(root, 'docs'));
  for (const name of EXTENSION_FILES) await writeFile(path.join(root, 'extension', name), name === 'manifest.json' ? JSON.stringify({ manifest_version: 3, name: 'Synthetic fixture', version: '0.8.4', version_name: '0.8.4-beta-2' }) : `synthetic ${name}`);
  await writeFile(path.join(root, 'LICENSE'), 'synthetic license');
  await writeFile(path.join(root, 'docs/INTERNAL_BETA.md'), 'synthetic beta instructions');
  const result = await buildBeta(root);
  assert.equal(result.version, '0.8.4-beta-2');
  assert.equal(path.basename(result.zip), 'assosar-0.8.4-beta-2.zip');
  const release = JSON.parse(await readFile(result.manifest, 'utf8'));
  assert.equal(release.version, '0.8.4-beta-2');
  assert.equal(release.manifestVersion, '0.8.4');
});
