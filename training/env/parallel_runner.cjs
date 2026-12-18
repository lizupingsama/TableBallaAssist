'use strict';

const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');

const WORKER_SCRIPT = path.join(__dirname, 'worker.cjs');
const SNOOKER_WORKER_SCRIPT = path.join(__dirname, 'snooker_worker.cjs');

function defaultWorkerCount() {
    const cpus = os.cpus().length || 4;
    return Math.max(1, cpus - 1);
}

function createWorkerPool(size = defaultWorkerCount(), options = {}) {
    const count = Math.max(1, Math.min(size, os.cpus().length || 4));
    const workerScript = options.workerScript ||
        (options.mode === 'snooker' ? SNOOKER_WORKER_SCRIPT : WORKER_SCRIPT);
    const workers = [];
    const idle = [];
    const queue = [];
    const pending = new Map();
    let nextId = 1;
    let closed = false;

    function dispatch() {
        while (!closed && idle.length > 0 && queue.length > 0) {
            const worker = idle.pop();
            const job = queue.shift();
            pending.set(job.id, { worker, job });
            worker.postMessage({ id: job.id, type: job.type, payload: job.payload });
        }
    }

    for (let i = 0; i < count; i++) {
        const w = new Worker(workerScript);
        w.on('message', (msg) => {
            const entry = pending.get(msg.id);
            if (!entry) return;
            pending.delete(msg.id);
            if (!closed) {
                idle.push(entry.worker);
                dispatch();
            }
            if (msg.ok) {
                entry.job.resolve(msg.result);
            } else {
                entry.job.reject(new Error(msg.error || 'Worker task failed'));
            }
        });
        w.on('error', (err) => {
            for (const [id, entry] of pending.entries()) {
                if (entry.worker === w) {
                    pending.delete(id);
                    entry.job.reject(err);
                }
            }
        });
        workers.push(w);
        idle.push(w);
    }

    function submit(type, payload) {
        if (closed) {
            return Promise.reject(new Error('WorkerPool is closed'));
        }
        return new Promise((resolve, reject) => {
            const id = nextId++;
            queue.push({ id, type, payload, resolve, reject });
            dispatch();
        });
    }

    async function runTasks(tasks, onProgress) {
        let done = 0;
        const total = tasks.length;
        return Promise.all(tasks.map((t, index) =>
            submit(t.type, t.payload).then((res) => {
                done++;
                if (typeof onProgress === 'function') {
                    onProgress(done, total, index, res);
                }
                return res;
            })
        ));
    }

    async function close() {
        closed = true;
        await Promise.all(workers.map(w => w.terminate()));
    }

    return {
        size: count,
        submit,
        runTasks,
        close
    };
}

function createSnookerWorkerPool(size = defaultWorkerCount()) {
    return createWorkerPool(size, { workerScript: SNOOKER_WORKER_SCRIPT });
}

module.exports = {
    createWorkerPool,
    createSnookerWorkerPool,
    defaultWorkerCount
};
