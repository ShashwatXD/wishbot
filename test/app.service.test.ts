import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { ApplyError } from '../src/domain/errors.ts';
import { safeRelPath } from '../src/infra/workspace.ts';
import { slugify } from '../src/domain/naming.ts';
import { AppService } from '../src/services/app/app.service.ts';

const { rootDir } = loadConfig({});
const projects = new AppService(rootDir);
const page = (body: string) => `<!DOCTYPE html><html><body>${body}</body></html>`;

const tmpWorkspace = () => fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-test-'));
const tmpProject = async () => projects.createAt(path.join(await tmpWorkspace(), 'app'));

test('slugify makes folder names', () => {
  assert.equal(slugify('Pricing Calculator (v2)!'), 'pricing-calculator-v2');
  assert.equal(slugify('???'), 'app');
});

test('createAt makes an app at a fixed path, once', async () => {
  const parent = await tmpWorkspace();
  const dir = await projects.createAt(path.join(parent, 'app'));
  assert.equal(await projects.isApp(dir), true);
  await assert.rejects(projects.createAt(dir), /already exists/);
  await fs.mkdir(path.join(parent, 'not-an-app'));
  assert.equal(await projects.isApp(path.join(parent, 'not-an-app')), false);
  await assert.rejects(projects.open(path.join(parent, 'not-an-app')), /not a Wishbot app/);
  await fs.writeFile(path.join(parent, 'chat.jsonl'), 'private');
  await assert.rejects(projects.readFile(parent, 'work', 'chat.jsonl'), /Not a Wishbot app/);
});

test('safeRelPath rejects escapes and .git', () => {
  for (const bad of ['../x', '/etc/passwd', 'a/../../x', '.git/config', '.wishbot/HEAD', 'a\\b', '']) {
    assert.throws(() => safeRelPath(bad), ApplyError, bad);
  }
  assert.equal(safeRelPath('src/./app.py'), 'src/app.py');
});

test('resolveDir rejects relative, home and the wishbot folder', () => {
  assert.throws(() => projects.resolveDir('apps/x'));
  assert.throws(() => projects.resolveDir('~'));
  assert.throws(() => projects.resolveDir(rootDir));
  assert.throws(() => projects.resolveDir(path.join(rootDir, 'sub')));
  assert.equal(projects.resolveDir('~/apps/x'), path.join(os.homedir(), 'apps/x'));
});

test('revert moves back without a new version and keeps later versions', async () => {
  const dir = await tmpProject();
  await projects.apply(dir, {
    files: [
      { path: 'index.html', content: page('<h1>One</h1>') },
      { path: 'app.py', content: 'print(1)\n' },
    ],
  });
  const v1 = await projects.commit(dir, 'create', 'make a page');
  assert.equal(v1?.n, 1);

  await projects.apply(dir, { edits: [{ path: 'index.html', find: '<h1>One</h1>', replace: '<h1>Two</h1>' }] });
  await fs.rm(path.join(dir, 'app.py'));
  const v2 = await projects.commit(dir, 'rename', 'call it two');
  assert.equal(v2?.n, 2);

  const versions = await projects.versions(dir);
  assert.deepEqual(versions.map((v) => v.n), [2, 1]);
  assert.equal(versions[0]!.prompt, 'call it two');
  assert.match((await projects.readFile(dir, v2!.id, 'index.html'))!.toString(), /Two/);

  const reverted = await projects.revert(dir, v1!.id);
  assert.equal(reverted.n, 1);
  assert.match(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), /One/);
  assert.equal(await fs.readFile(path.join(dir, 'app.py'), 'utf8'), 'print(1)\n');
  assert.deepEqual((await projects.versions(dir)).map((v) => v.n), [1]);
  assert.deepEqual((await projects.state(dir)).history.map((v) => v.n), [2, 1]);
  assert.equal(await projects.commitManualEdits(dir), null);

  await projects.revert(dir, v2!.id);
  assert.match(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), /Two/);
  await projects.revert(dir, v1!.id);
  await projects.apply(dir, { edits: [{ path: 'index.html', find: '<h1>One</h1>', replace: '<h1>Three</h1>' }] });
  assert.equal((await projects.commit(dir, 'again', 'call it three'))?.n, 3);
  assert.deepEqual((await projects.state(dir)).history.map((v) => v.n), [3, 2, 1]);
});

test('revert keeps later versions in apps made before the version index', async () => {
  const dir = await tmpProject();
  await projects.apply(dir, { files: [{ path: 'index.html', content: page('<h1>A</h1>') }] });
  const v1 = await projects.commit(dir, 'a', 'a');
  await projects.apply(dir, { files: [{ path: 'index.html', content: page('<h1>B</h1>') }] });
  await projects.commit(dir, 'b', 'b');
  await fs.rm(path.join(dir, '.wishbot', 'versions'));
  await projects.revert(dir, v1!.id);
  assert.deepEqual((await projects.state(dir)).history.map((v) => v.n), [2, 1]);
});

test('invalid changes write nothing', async () => {
  const dir = await tmpProject();
  await projects.apply(dir, { files: [{ path: 'index.html', content: page('<p>a</p><p>a</p>') }] });
  await projects.commit(dir, 'create');

  await assert.rejects(
    projects.apply(dir, {
      files: [{ path: 'new.txt', content: 'x' }],
      edits: [{ path: 'index.html', find: '<p>a</p>', replace: 'b' }],
    }),
    /more than once/,
  );
  await assert.rejects(fs.access(path.join(dir, 'new.txt')));
  await assert.rejects(projects.apply(dir, { files: [{ path: '../escape.txt', content: 'x' }] }), /escapes/);
  await assert.rejects(projects.apply(dir, { files: [{ path: 'index.html', content: 'not html' }] }), /not a complete HTML/);
});

test('refuses to write through a symlink out of the project', async () => {
  const dir = await tmpProject();
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-outside-'));
  await fs.symlink(outside, path.join(dir, 'link'));
  await assert.rejects(projects.apply(dir, { files: [{ path: 'link/x.txt', content: 'x' }] }), /outside/);
  await assert.rejects(fs.access(path.join(outside, 'x.txt')));
});

test('manual edits become their own version', async () => {
  const dir = await tmpProject();
  await projects.apply(dir, { files: [{ path: 'index.html', content: page('price: 10') }] });
  await projects.commit(dir, 'create');
  await fs.writeFile(path.join(dir, 'index.html'), page('price: 12'));
  assert.equal((await projects.commitManualEdits(dir))?.summary, 'manual edit');
  assert.equal(await projects.commitManualEdits(dir), null);
});
