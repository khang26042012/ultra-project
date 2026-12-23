type Release = () => void;
type Waiter = { grant: () => void };

/** Process-local FIFO. The caller bounds admitted requests; this gates a processing stage. */
export class VisionFifo {
  private active = 0;
  private readonly pending: Waiter[] = [];
  constructor(private readonly capacity: number) {}

  acquire(signal: AbortSignal): Promise<Release | undefined> {
    if (signal.aborted) return Promise.resolve(undefined);
    return new Promise(resolve => {
      const abort = () => {
        const i = this.pending.indexOf(waiter);
        if (i !== -1) this.pending.splice(i, 1);
        signal.removeEventListener('abort', abort);
        resolve(undefined);
      };
      const waiter: Waiter = {
        grant: () => {
          signal.removeEventListener('abort', abort);
          if (signal.aborted) { resolve(undefined); return; }
          this.active++;
          let held = true;
          resolve(() => {
            if (!held) return;
            held = false;
            this.active--;
            this.drain();
          });
        },
      };
      this.pending.push(waiter);
      signal.addEventListener('abort', abort, { once: true });
      this.drain();
    });
  }

  private drain() {
    while (this.active < this.capacity && this.pending.length) this.pending.shift()!.grant();
  }
}
