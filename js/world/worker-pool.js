// A few module workers with a promise per job. A worker that fails to start (a network blip, an old browser)
// is replaced a few times; when none is left, onDead is called and every job is refused at once.
export class WorkerPool {
  constructor(url, size, { retries = 3, retryDelay = 2500, timeout = 45000, onDead = null } = {}) {
    Object.assign(this, { url, retries, retryDelay, timeout, onDead });
    this.jobs = new Map();
    this.next = 0;
    this.pending = 0;      // replacements on their way
    this.workers = [];
    for (let i = 0; i < size; i++) this._start(0);
  }

  get dead() { return this.workers.length === 0 && this.pending === 0; }

  _start(attempt) {
    const w = new Worker(this.url, { type: 'module' });
    let worked = false;
    w.onmessage = e => { worked = true; this._settle(e.data.id, e.data.error ? new Error(e.data.error) : null, e.data); };
    w.onerror = e => {
      if (!this.workers.includes(w)) return;
      this.workers = this.workers.filter(o => o !== w);
      w.terminate();
      for (const [id, job] of [...this.jobs]) if (job.worker === w) this._settle(id, new Error(e.message || 'worker failed'));
      const tries = worked ? 0 : attempt + 1;
      if (tries <= this.retries) { this.pending++; setTimeout(() => { this.pending--; this._start(tries); }, this.retryDelay); }
      else if (this.dead) this.onDead?.();
    };
    this.workers = [...this.workers, w];
  }

  _settle(id, error, data) {
    const job = this.jobs.get(id);
    if (!job) return;
    this.jobs.delete(id);
    clearTimeout(job.timer);
    if (error) job.reject(error); else job.resolve(data);
  }

  run(data, transfer = []) {
    const id = ++this.next, worker = this.workers[id % (this.workers.length || 1)];
    if (!worker) return Promise.reject(new Error('no worker available'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this._settle(id, new Error('worker timed out')), this.timeout);
      this.jobs.set(id, { resolve, reject, worker, timer });
      worker.postMessage({ ...data, id }, transfer);
    });
  }

  close() { for (const w of this.workers) w.terminate(); this.workers = []; }
}
