import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { CorruptObjectError, encodeObject } from '../src/infra/store/object-store.ts';
import { Repository } from '../src/infra/store/repository.ts';

async function tmpRepo(): Promise<{ dir: string; repo: Repository }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-repo-'));
  return { dir, repo: await Repository.init(dir) };
}

async function objectCount(dir: string): Promise<number> {
  const root = path.join(dir, '.wishbot', 'objects');
  const fanout = await fs.readdir(root);
  const counts = await Promise.all(fanout.map(async (d) => (await fs.readdir(path.join(root, d))).length));
  return counts.reduce((a, b) => a + b, 0);
}

const meta = { kind: 'build' as const, summary: 's', prompt: 'p' };

test('object ids are SHA-256 of type + content, so same content = same id', () => {
  const a = encodeObject('blob', Buffer.from('hello'));
  assert.equal(a.id, encodeObject('blob', Buffer.from('hello')).id);
  assert.notEqual(a.id, encodeObject('tree', Buffer.from('hello')).id);
  assert.match(a.id, /^[0-9a-f]{64}$/);
});

test('commit is idempotent: unchanged files make no new version and no new objects', async () => {
  const { dir, repo } = await tmpRepo();
  await fs.writeFile(path.join(dir, 'index.html'), '<html>1</html>');
  const v1 = await repo.commit(meta);
  const objects = await objectCount(dir);
  assert.equal(await repo.commit(meta), null);
  assert.equal(await objectCount(dir), objects);
  assert.equal((await repo.head())?.id, v1?.id);
  assert.equal(await repo.isDirty(), false);
});

test('identical files are stored once', async () => {
  const { dir, repo } = await tmpRepo();
  await fs.writeFile(path.join(dir, 'a.txt'), 'same');
  await fs.writeFile(path.join(dir, 'b.txt'), 'same');
  await repo.commit(meta);
  assert.equal(await objectCount(dir), 3);
});

test('history, read old files, checkout removes files added later', async () => {
  const { dir, repo } = await tmpRepo();
  await fs.writeFile(path.join(dir, 'index.html'), 'one');
  const v1 = await repo.commit(meta);
  await fs.mkdir(path.join(dir, 'src'));
  await fs.writeFile(path.join(dir, 'src', 'extra.js'), 'x');
  await fs.writeFile(path.join(dir, 'index.html'), 'two');
  const v2 = await repo.commit(meta);

  assert.deepEqual((await repo.log()).map((v) => v.record.n), [2, 1]);
  assert.equal(v2?.record.parent, v1?.id);
  assert.equal((await repo.readFile(v1!.id, 'index.html'))?.toString(), 'one');

  await repo.checkout(v1!.id);
  assert.equal(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), 'one');
  await assert.rejects(fs.access(path.join(dir, 'src', 'extra.js')));
  assert.equal(await repo.isDirty(), true);
});

test('tampered objects are detected', async () => {
  const { dir, repo } = await tmpRepo();
  await fs.writeFile(path.join(dir, 'index.html'), 'original');
  const v1 = await repo.commit(meta);
  const tree = await repo.tree(v1!.record.tree);
  const blob = tree['index.html']!;
  await fs.writeFile(path.join(dir, '.wishbot', 'objects', blob.slice(0, 2), blob.slice(2)), 'blob\0evil');
  await assert.rejects(repo.readFile(v1!.id, 'index.html'), CorruptObjectError);
});

test('stat cache spots edits even with the same size', async () => {
  const { dir, repo } = await tmpRepo();
  const file = path.join(dir, 'index.html');
  await fs.writeFile(file, 'aaaa');
  await repo.commit(meta);
  await fs.writeFile(file, 'bbbb');
  await fs.utimes(file, new Date(), new Date(Date.now() + 5000));
  assert.equal(await repo.isDirty(), true);
});
