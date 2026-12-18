'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createSnookerWorkerPool, defaultWorkerCount } = require('../../env/parallel_runner.cjs');

const SNOOKER_DIR = path.resolve(__dirname, '..');
const DEFAULT_DATA_PATH = path.join(SNOOKER_DIR, 'data', 'selfplay_dataset.jsonl');
const DEFAULT_PARAMS_PATH = path.join(SNOOKER_DIR, 'params', 'best.json');

function scoreVisitTarget(visit) {
    const net = Math.max(0, visit.netScore || 0);
    if (visit.cleared) return 0.92;
    if (visit.fouled) {
        return Math.max(0.05, Math.min(0.45, 0.10 + 0.35 * Math.min(1, net / 50)));
    }
    if (net >= 24) {
        return Math.min(0.90, 0.55 + 0.35 * Math.min(1, (net - 24) / 50));
    }
    return Math.max(0.12, 0.15 + 0.28 * (net / 24));
}

async function collectSelfPlayData(options = {}) {
    const games = options.games || 200;
    const seedBase = options.seedBase !== undefined ? options.seedBase : 30000;
    const workers = options.workers || defaultWorkerCount();
    const outPath = path.resolve(options.outPath || DEFAULT_DATA_PATH);
    const append = options.append !== undefined ? options.append : true;
    const playerCfg = options.playerCfg || {
        params: JSON.parse(fs.readFileSync(DEFAULT_PARAMS_PATH, 'utf8')),
        valueModel: null
    };
    const pool = options.pool || createSnookerWorkerPool(workers);
    const ownPool = !options.pool;

    const tasks = [];
    for (let i = 0; i < games; i++) {
        const seed = seedBase + i;
        const tier = options.tier || (i % 3 === 0 ? 'cluster15' : i % 3 === 1 ? 'tightPack' : 'railCluster');
        tasks.push({
            type: 'runArenaVisit',
            payload: {
                boardOrSeed: seed,
                cfg: playerCfg,
                opts: {
                    seed,
                    tier,
                    humanNoise: !!options.humanNoise,
                    maxVisitShots: options.maxShots || 38,
                    recordStates: true
                }
            }
        });
    }

    try {
        const t0 = Date.now();
        const results = await pool.runTasks(tasks, options.onProgress);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        const lines = [];
        let scoredVisits = 0;
        for (const r of results) {
            if (!r || !r.recorded || r.recorded.length === 0) continue;
            scoredVisits++;
            const y = Math.round(scoreVisitTarget(r) * 10000) / 10000;
            for (const rec of r.recorded) {
                lines.push(JSON.stringify({ f: rec.features, y }));
            }
        }
        const payload = lines.length ? lines.join('\n') + '\n' : '';
        if (append && fs.existsSync(outPath)) {
            fs.appendFileSync(outPath, payload, 'utf8');
        } else {
            fs.writeFileSync(outPath, payload, 'utf8');
        }
        return {
            games,
            decisiveGames: scoredVisits,
            samplesAdded: lines.length,
            outPath,
            elapsedMs: Date.now() - t0
        };
    } finally {
        if (ownPool) {
            await pool.close();
        }
    }
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    const games = parseInt(getArg('--games', '200'), 10);
    const seedBase = parseInt(getArg('--seed', String(30000 + (Date.now() % 100000))), 10);
    const workers = parseInt(getArg('--workers', String(defaultWorkerCount())), 10);
    const paramsPath = path.resolve(getArg('--params', DEFAULT_PARAMS_PATH));
    const modelPath = getArg('--model', null);
    const outPath = path.resolve(getArg('--out', DEFAULT_DATA_PATH));
    const append = !args.includes('--overwrite');
    const humanNoise = args.includes('--human-noise');

    const playerCfg = {
        params: JSON.parse(fs.readFileSync(paramsPath, 'utf8')),
        valueModel: modelPath && fs.existsSync(path.resolve(modelPath))
            ? JSON.parse(fs.readFileSync(path.resolve(modelPath), 'utf8'))
            : null
    };

    console.log(`[Snooker SelfPlay] Collecting ${games} break-off visits (${workers} workers) -> ${outPath}`);
    collectSelfPlayData({
        games,
        seedBase,
        workers,
        playerCfg,
        outPath,
        append,
        humanNoise,
        onProgress(done, total) {
            process.stdout.write(`\r[Snooker SelfPlay] ${done}/${total}`);
        }
    }).then((summary) => {
        process.stdout.write('\n');
        console.log(JSON.stringify(summary, null, 2));
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { collectSelfPlayData, scoreVisitTarget, DEFAULT_DATA_PATH };
