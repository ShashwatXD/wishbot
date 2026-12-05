import { BusyError } from '../../domain/errors.ts';

export class JobLock {
  private busy = false;

  get isBusy(): boolean {
    return this.busy;
  }

  assertFree(): void {
    if (this.busy) throw new BusyError();
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    this.assertFree();
    this.busy = true;
    try {
      return await fn();
    } finally {
      this.busy = false;
    }
  }
}
