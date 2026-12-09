import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('download inventory detects gaps, duplicate downloads and missing tail', async t => {
  const f = await setup(t);
  const base = 'takeout-20261201T120000Z-';
  for (const suffix of ['001.zip','003.zip','003 (1).zip','004.zip.crdownload']) await f.put(base + suffix, '');
  const run = f.run('takeout-parts', '.', '4');
  assert.equal(run.status, 0);
  const [report] = JSON.parse(run.stdout);
  assert.deepEqual(report.missing, [2,4]);
  assert.deepEqual(report.duplicateNames, [[base+'003 (1).zip',base+'003.zip']]);
  assert.equal(f.run('takeout-parts', '.', '2').status, 1);
});

async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'media-workbench-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return {
    put: (name, value) => writeFile(path.join(dir, name), value),
    get: name => readFile(path.join(dir, name), 'utf8'),
    run: (script, ...args) => spawnSync(process.execPath, [
      fileURLToPath(new URL(script + '.mjs', import.meta.url)), ...args
    ], { cwd: dir, encoding: 'utf8' })
  };
}
test('two anchors preserve BOM, CRLF, cue settings, and dialogue', async t => {
  const f = await setup(t);
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,000 X1:10\r\nПривет!\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nBye\r\n';
  await f.put('in', srt);
  const args = ['in', 'out', '00:00:01,000', '00:00:02,000', '00:00:04,000', '00:00:08,000'];
  assert.equal(f.run('subtitle-sync', ...args).status, 0);
  const expected = srt.replace('01,000 --> 00:00:02', '02,000 --> 00:00:04').replace('04,000 --> 00:00:05', '08,000 --> 00:00:10');
  assert.equal(await f.get('out'), expected);
  assert.equal(f.run('subtitle-sync', ...args).status, 1);
  assert.equal(await f.get('out'), expected);
});
test('invalid cue prevents partial output', async t => {
  const f = await setup(t);
  await f.put('in', '1\n00:00:00,000 --> 00:00:01,000\nHello\n\n2\nbroken');
  assert.equal(f.run('subtitle-sync', 'in', 'out', '00:00:00,000', '00:00:01,000').status, 1);
  await assert.rejects(f.get('out'), { code: 'ENOENT' });
});
test('audit separates conflicts, unmatched files, invalid JSON and album metadata', async t => {
  const f = await setup(t);
  for (const file of ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']) await f.put(file, '');
  await f.put('a.jpg.json', '{"title":"b.jpg"}');
  await f.put('c.jpg.supplemental-metadata.json', '{"title":"c.jpg"}');
  await f.put('gone.jpg.json', '{"title":"gone.jpg"}');
  await f.put('broken.json', '!');
  await f.put('bad-title.json', '{"title":{"toString":42}}');
  await f.put('album.json', '{"title":"Vacation"}');
  const run = f.run('takeout-audit', '.');
  assert.equal(run.status, 0);
  assert.deepEqual(JSON.parse(run.stdout), { matched: 1, missing: ['d.jpg'], ambiguous: [
    { file: 'a.jpg', sidecars: ['a.jpg.json'] }, { file: 'b.jpg', sidecars: ['a.jpg.json'] }
  ], orphan: ['gone.jpg.json'], invalid: ['bad-title.json', 'broken.json'] });
});
