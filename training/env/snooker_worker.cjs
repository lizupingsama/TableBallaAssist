'use strict';

const { parentPort } = require('node:worker_threads');
const { createSnookerHeadlessEngine } = require('./snooker_env.cjs');

const engine = createSnookerHeadlessEngine();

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
        } else if (type === 'generateArenaBoard') {
            result = engine.generateArenaBoard(payload.seed, payload.opts);
        } else if (type === 'runArenaVisit') {
            result = engine.runArenaVisit(payload.boardOrSeed, payload.cfg, payload.opts);
        } else {
            throw new Error(`Unknown snooker worker task type: ${type}`);
        }
        parentPort.postMessage({ id, ok: true, result });
    } catch (err) {
        parentPort.postMessage({ id, ok: false, error: err && err.stack ? err.stack : String(err) });
    }
});
