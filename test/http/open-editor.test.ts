import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ApplyError, UserError } from '../../src/domain/errors.ts';
import { ProjectService } from '../../src/services/project/project.service.ts';

test('editor targets stay inside a Wishbot app folder', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbot-editor-'));
  const projects = new ProjectService(path.join(root, 'wishbot'));
  const dir = await projects.create(root, 'Tracker');

  assert.equal(await projects.filePath(dir, 'index.html'), path.join(dir, 'index.html'));
  await assert.rejects(projects.filePath(dir, '../outside.txt'), ApplyError);
  await assert.rejects(projects.filePath(dir, '.wishbot/HEAD'), ApplyError);
  await assert.rejects(projects.filePath(root, 'index.html'), UserError);
});
