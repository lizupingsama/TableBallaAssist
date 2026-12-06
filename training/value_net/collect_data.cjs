'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createWorkerPool, defaultWorkerCount } = require('../env/parallel_runner.cjs');

const TRAINING_DIR = path.resolve(__dirname, '..');
const DEFAULT_DATA_PATH = path.join(TRAINING_DIR, 'data', 'selfplay_dataset.jsonl');
const DEFAULT_PARAMS_PATH = path.join(TRAINING_DIR, 'params', 'best.json');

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
    const pool = options.pool || createWorkerPool(workers);
    const ownPool = !options.pool;

    const tasks = [];
    for (let i = 0; i < games; i++) {
        tasks.push({
            type: 'playGame',
            payload: {
                player0Cfg: playerCfg,
                player1Cfg: playerCfg,
                opts: {
                    seed: seedBase + i,
                    breaker: i % 2,
                    fastBreak: true,
                    hardBreak: !!options.hardBreak,
                    humanNoise: !!options.humanNoise,
                    maxShots: options.maxShots || 80,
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
        let decisiveGames = 0;
        for (const r of results) {
            if (r.winner >= 0 && r.recorded && r.recorded.length > 0) {
                decisiveGames++;
                for (const rec of r.recorded) {
                    lines.push(JSON.stringify({ f: rec.features, y: rec.label }));
                }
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
            decisiveGames,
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
    const hardBreak = args.includes('--hard-break');
    const humanNoise = args.includes('--human-noise');

    const playerCfg = {
        params: JSON.parse(fs.readFileSync(paramsPath, 'utf8')),
        valueModel: modelPath && fs.existsSync(path.resolve(modelPath))
            ? JSON.parse(fs.readFileSync(path.resolve(modelPath), 'utf8'))
            : null
    };

    console.log(`[Collect] Playing ${games} ${hardBreak ? 'HARD-BREAK ' : ''}self-play games (${workers} workers) -> ${outPath}`);
    collectSelfPlayData({
        games,
        seedBase,
        workers,
        outPath,
        append,
        hardBreak,
        humanNoise,
        playerCfg,
        onProgress(done, total) {
            if (done % Math.max(1, Math.floor(total / 10)) === 0 || done === total) {
                process.stdout.write(`\r[Collect] ${done}/${total}`);
            }
        }
    }).then((info) => {
        process.stdout.write('\n');
        console.log(JSON.stringify(info, null, 2));
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { collectSelfPlayData, DEFAULT_DATA_PATH };
