'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { createSnookerHeadlessEngine } = require('../env/snooker_env.cjs');
const { defaultWorkerCount } = require('../env/parallel_runner.cjs');

function runAuditedGame(eng, cfg, seed, breaker, humanNoise) {
    const res = eng.playGame(cfg, cfg, {
        seed,
        breaker,
        fastBreak: true,
        humanNoise: !!humanNoise,
        maxShots: 95,
        recordStates: false
    });
    const st0 = res.stats.potStyles[0];
    const st1 = res.stats.potStyles[1];
    return {
        potShots: (st0.potShots || 0) + (st1.potShots || 0),
        cleanDirect: (st0.cleanDirect || 0) + (st1.cleanDirect || 0),
        cleanPlant: (st0.cleanPlant || 0) + (st1.cleanPlant || 0),
        cleanBank: (st0.cleanBank || 0) + (st1.cleanBank || 0),
        fluke: (st0.fluke || 0) + (st1.fluke || 0),
        sumPotPowerPct: (st0.sumPotPowerPct || 0) + (st1.sumPotPowerPct || 0),
        safetyShots: (st0.safetyShots || 0) + (st1.safetyShots || 0),
        cleanSafety: (st0.cleanSafety || 0) + (st1.cleanSafety || 0),
        safetySmash: (st0.safetySmash || 0) + (st1.safetySmash || 0),
        snookersLaid: (st0.snookersLaid || 0) + (st1.snookersLaid || 0),
        maxBreak: Math.max(res.stats.maxBreaks[0] || 0, res.stats.maxBreaks[1] || 0),
        fiftyPlusBreaks: (res.stats.fiftyBreaks[0] || 0) + (res.stats.fiftyBreaks[1] || 0),
        centuryBreaks: (res.stats.centuryBreaks[0] || 0) + (res.stats.centuryBreaks[1] || 0),
        fouls: (res.stats.fouls[0] || 0) + (res.stats.fouls[1] || 0),
        shots: res.totalShots || 0
    };
}

if (!isMainThread) {
    const eng = createSnookerHeadlessEngine();
    const { cfg, humanNoise } = workerData;
    parentPort.on('message', (task) => {
        if (task.type === 'quit') {
            process.exit(0);
        }
        const m = runAuditedGame(eng, cfg, task.seed, task.breaker, humanNoise);
        parentPort.postMessage({ id: task.id, metrics: m });
    });
} else {
    async function runAudit(options) {
        const games = Math.max(2, options.games || 30);
        const workers = Math.max(1, Math.min(options.workers || defaultWorkerCount(), games));
        const seedBase = options.seedBase !== undefined ? options.seedBase : 10000;
        const params = options.paramsPath ? JSON.parse(fs.readFileSync(path.resolve(options.paramsPath), 'utf8')) : null;
        const valueModel = options.modelPath && fs.existsSync(path.resolve(options.modelPath))
            ? JSON.parse(fs.readFileSync(path.resolve(options.modelPath), 'utf8'))
            : null;
        const cfg = { params, valueModel };

        const tasks = [];
        const pairs = Math.floor(games / 2);
        for (let i = 0; i < pairs; i++) {
            tasks.push({ id: i * 2, seed: seedBase + i, breaker: 0 });
            tasks.push({ id: i * 2 + 1, seed: seedBase + i, breaker: 1 });
        }

        const t0 = Date.now();
        const agg = {
            games: tasks.length,
            humanNoise: !!options.humanNoise,
            totalPots: 0,
            cleanDirect: 0,
            cleanPlant: 0,
            cleanBank: 0,
            fluke: 0,
            sumPotPowerPct: 0,
            safetyShots: 0,
            cleanSafety: 0,
            safetySmash: 0,
            snookersLaid: 0,
            sumMaxBreak: 0,
            fiftyPlusBreaks: 0,
            centuryBreaks: 0,
            fouls: 0,
            shots: 0
        };

        await new Promise((resolve, reject) => {
            let nextIdx = 0;
            let doneCount = 0;
            const pool = [];
            const dispatch = (w) => {
                if (nextIdx < tasks.length) {
                    w.postMessage(tasks[nextIdx++]);
                } else {
                    w.postMessage({ type: 'quit' });
                }
            };
            for (let wi = 0; wi < workers; wi++) {
                const w = new Worker(__filename, { workerData: { cfg, humanNoise: !!options.humanNoise } });
                w.on('message', (msg) => {
                    const m = msg.metrics;
                    agg.totalPots += m.potShots;
                    agg.cleanDirect += m.cleanDirect;
                    agg.cleanPlant += m.cleanPlant;
                    agg.cleanBank += m.cleanBank;
                    agg.fluke += m.fluke;
                    agg.sumPotPowerPct += m.sumPotPowerPct;
                    agg.safetyShots += m.safetyShots;
                    agg.cleanSafety += m.cleanSafety;
                    agg.safetySmash += m.safetySmash;
                    agg.snookersLaid += m.snookersLaid;
                    agg.sumMaxBreak += m.maxBreak;
                    agg.fiftyPlusBreaks += m.fiftyPlusBreaks;
                    agg.centuryBreaks += m.centuryBreaks;
                    agg.fouls += m.fouls;
                    agg.shots += m.shots;
                    doneCount++;
                    if (doneCount % Math.max(1, Math.floor(tasks.length / 6)) === 0 || doneCount === tasks.length) {
                        console.log(`[Snooker Audit] ${doneCount}/${tasks.length} frames...`);
                    }
                    if (doneCount === tasks.length) {
                        for (const pw of pool) pw.postMessage({ type: 'quit' });
                        resolve();
                    } else {
                        dispatch(w);
                    }
                });
                w.on('error', reject);
                pool.push(w);
                dispatch(w);
            }
        });

        const potDenom = Math.max(1, agg.totalPots);
        const safeDenom = Math.max(1, agg.safetyShots);
        const pct = (v, d) => Math.round((v / d) * 10000) / 100;
        const summary = {
            ts: new Date().toISOString(),
            gameMode: 'snooker',
            games: agg.games,
            humanNoise: agg.humanNoise,
            totalPots: agg.totalPots,
            cleanDirect: agg.cleanDirect,
            cleanPlant: agg.cleanPlant,
            cleanBank: agg.cleanBank,
            fluke: agg.fluke,
            cleanDirectPct: pct(agg.cleanDirect, potDenom),
            cleanPlantPct: pct(agg.cleanPlant, potDenom),
            cleanBankPct: pct(agg.cleanBank, potDenom),
            flukePct: pct(agg.fluke, potDenom),
            safetyShots: agg.safetyShots,
            cleanSafetyPct: pct(agg.cleanSafety, safeDenom),
            safetySmashPct: pct(agg.safetySmash, safeDenom),
            snookerRatePct: pct(agg.snookersLaid, safeDenom),
            avgMaxBreak: Math.round((agg.sumMaxBreak / Math.max(1, agg.games)) * 100) / 100,
            fiftyPlusBreaks: agg.fiftyPlusBreaks,
            centuryBreaks: agg.centuryBreaks,
            avgPotPowerPct: Math.round((agg.sumPotPowerPct / potDenom) * 100) / 100,
            avgFoulsPerGame: Math.round((agg.fouls / Math.max(1, agg.games)) * 1000) / 1000,
            elapsedMs: Date.now() - t0
        };

        if (options.outPath) {
            const absOut = path.resolve(options.outPath);
            fs.mkdirSync(path.dirname(absOut), { recursive: true });
            fs.writeFileSync(absOut, JSON.stringify(summary, null, 2) + '\n', 'utf8');
        }
        console.log(JSON.stringify(summary, null, 2));
        return summary;
    }

    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    runAudit({
        games: parseInt(getArg('--games', '30'), 10),
        workers: parseInt(getArg('--workers', String(defaultWorkerCount())), 10),
        seedBase: parseInt(getArg('--seed', '10000'), 10),
        paramsPath: getArg('--params', path.join(__dirname, 'params', 'best.json')),
        modelPath: getArg('--model', null),
        outPath: getArg('--out', null),
        humanNoise: args.includes('--human-noise')
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
