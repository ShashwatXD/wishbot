import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../../domain/errors.ts';
import { exists, writeAtomic } from './atomic.ts';

export type ObjectType = 'blob' | 'tree' | 'version';

const HASH = 'sha256';
const HEADER_END = 0;
const FANOUT_CHARS = 2;
export const OBJECT_ID_RE = /^[0-9a-f]{64}$/;

export class CorruptObjectError extends AppError {}

export function encodeObject(type: ObjectType, body: Buffer): { id: string; data: Buffer } {
  const data = Buffer.concat([Buffer.from(type), Buffer.from([HEADER_END]), body]);
  return { id: createHash(HASH).update(data).digest('hex'), data };
}

export class ObjectStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  async put(type: ObjectType, body: Buffer): Promise<string> {
    const { id, data } = encodeObject(type, body);
    const file = this.file(id);
    if (!(await exists(file))) await writeAtomic(file, data);
    return id;
  }

  async get(id: string, expected: ObjectType): Promise<Buffer> {
    if (!OBJECT_ID_RE.test(id)) throw new CorruptObjectError(`Bad object id: ${id}`);
    const data = await fs.readFile(this.file(id)).catch(() => {
      throw new CorruptObjectError(`Missing object ${id}`);
    });
    if (createHash(HASH).update(data).digest('hex') !== id) throw new CorruptObjectError(`Object ${id} is corrupted`);
    const end = data.indexOf(HEADER_END);
    const type = data.subarray(0, end).toString();
    if (type !== expected) throw new CorruptObjectError(`Object ${id} is a ${type}, expected ${expected}`);
    return data.subarray(end + 1);
  }

  private file(id: string): string {
    return path.join(this.root, id.slice(0, FANOUT_CHARS), id.slice(FANOUT_CHARS));
  }
}
