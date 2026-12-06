'use strict';

const { parentPort } = require('node:worker_threads');
const { createHeadlessEngine } = require('./eight_ball_env.cjs');

const engine = createHeadlessEngine();

parentPort.on('message', (msg) => {
    const { id, type, payload } = msg;
    try {
        let result;
        if (type === 'playGame') {
            result = engine.playGame(payload.player0Cfg, payload.player1Cfg, payload.opts);
        } else if (type === 'runSoloDrill') {
            result = engine.runSoloDrill(payload.drill, payload.cfg, payload.opts);
        } else if (type === 'generateDrill') {
            result = engine.generateMidgameDrill(payload.seed, payload.cfg, payload.opts);
        } else {
            throw new Error(`Unknown worker task type: ${type}`);
        }
        parentPort.postMessage({ id, ok: true, result });
    } catch (err) {
        parentPort.postMessage({ id, ok: false, error: err && err.stack ? err.stack : String(err) });
    }
});
