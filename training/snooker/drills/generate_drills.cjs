'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createSnookerWorkerPool, defaultWorkerCount } = require('../../env/parallel_runner.cjs');

const DEFAULT_OUT = path.join(__dirname, 'snooker_drills.json');
const LIVE_DRILLS_PATH = path.join(__dirname, 'live_drills.json');

function tierForSlot(slot, mode) {
    if (mode === 'hard') {
        const m = slot % 10;
        if (m < 5) return 'cluster';
        if (m < 8) return 'tightPack';
        return 'safety';
    }
    if (mode === 'easy') return (slot % 3 === 2) ? 'endgame' : 'redBlack';
    const mod = slot % 20;
    if (mod < 7) return 'redBlack';
    if (mod < 13) return 'cluster';
    if (mod < 17) return 'endgame';
    return 'safety';
}

async function generateDrills(options = {}) {
    const count = options.count || 40;
    const seedBase = options.seedBase !== undefined ? options.seedBase : 9000;
    const workers = options.workers || defaultWorkerCount();
    const mode = options.mode || (options.hardOnly ? 'hard' : (options.easy ? 'easy' : 'mixed'));
    const pool = options.pool || createSnookerWorkerPool(workers);
    const ownPool = !options.pool;
    const cfg = options.cfg || {};

    const drills = [];
    const seenIds = new Set();
    if (fs.existsSync(LIVE_DRILLS_PATH)) {
        try {
            const parsedLive = JSON.parse(fs.readFileSync(LIVE_DRILLS_PATH, 'utf8'));
            const liveList = Array.isArray(parsedLive.drills) ? parsedLive.drills : (Array.isArray(parsedLive) ? parsedLive : []);
            for (const ld of liveList) {
                if (ld && ld.balls && drills.length < Math.min(8, count)) {
                    drills.push({ ...ld, tier: ld.tier || 'cluster' });
                    if (ld.id) seenIds.add(ld.id);
                }
            }
        } catch (ignored) {}
    }

    let cursor = seedBase;

    try {
        let rounds = 0;
        while (drills.length < count && rounds < 20) {
            rounds++;
            const needed = count - drills.length;
            const batchSize = Math.max(workers, Math.ceil(needed * 2.2));
            const tasks = [];
            for (let i = 0; i < batchSize; i++) {
                const tier = tierForSlot(drills.length + i, mode);
                const allowBaselineCleared = mode === 'hard'
                    ? false
                    : (tier === 'cluster' ? ((cursor % 5) === 0) : true);
                tasks.push({
                    type: 'generateDrill',
                    payload: {
                        seed: cursor++,
                        cfg,
                        opts: {
                            tier,
                            allowBaselineCleared
                        }
                    }
                });
            }
            const results = await pool.runTasks(tasks, options.onProgress);
            for (const d of results) {
                if (d && !seenIds.has(d.id) && drills.length < count) {
                    seenIds.add(d.id);
                    drills.push(d);
                }
            }
        }
        return drills;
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
    const count = parseInt(getArg('--count', '40'), 10);
    const seedBase = parseInt(getArg('--seed', '9000'), 10);
    const workers = parseInt(getArg('--workers', String(defaultWorkerCount())), 10);
    const mode = args.includes('--hard-only') ? 'hard' : (args.includes('--easy') ? 'easy' : 'mixed');
    const outPath = path.resolve(getArg('--out', DEFAULT_OUT));

    console.log(`[Drills] Generating ${count} ${mode.toUpperCase()} Snooker drills with ${workers} workers...`);
    const t0 = Date.now();
    generateDrills({ count, seedBase, workers, mode }).then((drills) => {
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify({
            version: 1,
            gameMode: 'snooker',
            mode,
            createdAt: new Date().toISOString(),
            seedBase,
            count: drills.length,
            drills
        }, null, 2) + '\n', 'utf8');
        const cleared = drills.filter(d => d.baselineCleared).length;
        console.log(`[Drills] Saved ${drills.length} drills (baselineCleared=${cleared}/${drills.length}) to ${outPath} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { generateDrills, DEFAULT_OUT };
