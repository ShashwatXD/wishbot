import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { ApplyError } from '../src/domain/errors.ts';
import { safeRelPath } from '../src/infra/workspace.ts';
import { slugify } from '../src/domain/naming.ts';
import { ProjectService } from '../src/services/project/project.service.ts';

const { rootDir } = loadConfig({});
const projects = new ProjectService(rootDir);
const page = (body: string) => `<!DOCTYPE html><html><body>${body}</body></html>`;

const tmpWorkspace = () => fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-test-'));
const tmpProject = async () => projects.create(await tmpWorkspace(), 'test app');

test('slugify makes folder names', () => {
  assert.equal(slugify('Pricing Calculator (v2)!'), 'pricing-calculator-v2');
  assert.equal(slugify('???'), 'app');
});

test('create names folders uniquely and the workspace lists them', async () => {
  const parent = await tmpWorkspace();
  const a = await projects.create(parent, 'Go-live Tracker');
  const b = await projects.create(parent, 'Go-live Tracker');
  assert.equal(path.basename(a), 'go-live-tracker');
  assert.equal(path.basename(b), 'go-live-tracker-2');
  await fs.mkdir(path.join(parent, 'not-an-app'));
  const ws = await projects.workspace(parent);
  assert.equal(ws.isProject, false);
  assert.deepEqual(ws.apps.map((x) => x.name).sort(), ['go-live-tracker', 'go-live-tracker-2']);
  assert.equal((await projects.workspace(a)).isProject, true);
  await assert.rejects(projects.open(path.join(parent, 'not-an-app')), /not a Wishbot app/);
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

test('create, edit, list versions, restore (append-only)', async () => {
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

  const v3 = await projects.restore(dir, v1!.id);
  assert.equal(v3?.n, 3);
  assert.equal(v3?.summary, 'restore v1');
  assert.match(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), /One/);
  assert.equal(await fs.readFile(path.join(dir, 'app.py'), 'utf8'), 'print(1)\n');

  const versions = await projects.versions(dir);
  assert.deepEqual(versions.map((v) => v.n), [3, 2, 1]);
  assert.equal(versions[1]!.prompt, 'call it two');
  assert.match((await projects.readFile(dir, v2!.id, 'index.html'))!.toString(), /Two/);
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
