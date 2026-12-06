'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createWorkerPool, defaultWorkerCount } = require('../env/parallel_runner.cjs');

/**
 * Evaluate challengerCfg vs championCfg over `games` paired (mirrored-break) racks.
 * Every seed is played twice: once with challenger breaking, once with champion breaking,
 * removing first-mover bias.
 */
async function evaluateArena(challengerCfg, championCfg, options = {}) {
    const games = Math.max(2, options.games || 400);
    const pairs = Math.floor(games / 2);
    const seedBase = options.seedBase !== undefined ? options.seedBase : 10000;
    const promoteThreshold = options.promoteThreshold !== undefined ? options.promoteThreshold : 0.55;
    const pool = options.pool || createWorkerPool(options.workers || defaultWorkerCount());
    const ownPool = !options.pool;
    const maxShots = options.maxShots || 80;
    const fastBreak = options.fastBreak !== undefined ? options.fastBreak : true;
    const hardBreak = !!options.hardBreak;
    const humanNoise = !!options.humanNoise;
    const enforceStyleGate = !!options.enforceStyleGate;
    const styleGateMode = options.styleGateMode || 'absolute';
    const maxFlukeDelta = options.maxFlukeDelta !== undefined ? options.maxFlukeDelta : 0.025;
    const maxCleanDrop = options.maxCleanDrop !== undefined ? options.maxCleanDrop : 0.04;
    const enforceFoulGate = !!options.enforceFoulGate;
    const snapshots = Array.isArray(options.snapshots) && options.snapshots.length ? options.snapshots : null;
    const pairCount = snapshots ? snapshots.length : pairs;

    const tasks = [];
    for (let i = 0; i < pairCount; i++) {
        const snap = snapshots ? snapshots[i] : null;
        const seed = snap ? (snap.seed || (seedBase + i)) : (seedBase + i);
        // Game A: challenger = player 0 (shoots first), champion = player 1
        tasks.push({
            type: 'playGame',
            payload: {
                player0Cfg: challengerCfg,
                player1Cfg: championCfg,
                opts: { seed, breaker: 0, fastBreak, hardBreak, humanNoise, startSnapshot: snap, maxShots, recordStates: false }
            },
            challengerSlot: 0
        });
        // Game B: champion = player 0 (shoots first), challenger = player 1 (same rack/snapshot!)
        tasks.push({
            type: 'playGame',
            payload: {
                player0Cfg: championCfg,
                player1Cfg: challengerCfg,
                opts: { seed, breaker: 0, fastBreak, hardBreak, humanNoise, startSnapshot: snap, maxShots, recordStates: false }
            },
            challengerSlot: 1
        });
    }

    try {
        const t0 = Date.now();
        let liveW = 0;
        let liveL = 0;
        let liveD = 0;
        const logGames = options.logGames !== false;
        const gameLogPath = options.gameLogPath || path.join(__dirname, '..', 'logs', 'arena_games.jsonl');
        if (logGames) {
            fs.mkdirSync(path.dirname(gameLogPath), { recursive: true });
        }

        const results = await pool.runTasks(tasks, (done, total, index, res) => {
            const slot = tasks[index].challengerSlot;
            let outcome = 'D';
            if (res.winner === slot) { liveW++; outcome = 'W'; }
            else if (res.winner === 1 - slot) { liveL++; outcome = 'L'; }
            else { liveD++; }
            const liveWr = ((liveW + 0.5 * liveD) / done * 100).toFixed(1);
            const seed = tasks[index].payload.opts.seed;
            const seat = slot === 0 ? '先手' : '后手';
            const detail = {
                done, total, seed, seat, outcome,
                reason: res.reason, shots: res.totalShots,
                w: liveW, l: liveL, d: liveD, winRatePct: Number(liveWr)
            };
            if (logGames) {
                try {
                    fs.appendFileSync(gameLogPath, JSON.stringify({ ts: new Date().toISOString(), ...detail }) + '\n', 'utf8');
                } catch (ignored) {}
            }
            if (typeof options.onProgress === 'function') {
                options.onProgress(done, total, index, res, detail);
            }
        });
        let challengerWins = 0;
        let championWins = 0;
        let draws = 0;
        let totalShots = 0;
        let challengerFouls = 0;
        let championFouls = 0;
        const reasons = {};

        // Track mirrored pair outcomes (2-0 vs 0-2 vs 1-1) & non-one-visit games
        const pairScores = new Map();
        let nonRunoutWins = 0;
        let nonRunoutLosses = 0;
        let nonRunoutDraws = 0;

        const initStyleAgg = () => ({
            potShots: 0,
            cleanDirect: 0,
            cleanBank: 0,
            cleanCombo: 0,
            cleanKick: 0,
            fluke: 0,
            secondaryBonus: 0,
            sumPotPowerPct: 0
        });
        const challengerStyleRaw = initStyleAgg();
        const championStyleRaw = initStyleAgg();
        const addStyle = (dst, src) => {
            if (!src) return;
            dst.potShots += src.potShots || 0;
            dst.cleanDirect += src.cleanDirect || 0;
            dst.cleanBank += src.cleanBank || 0;
            dst.cleanCombo += src.cleanCombo || 0;
            dst.cleanKick += src.cleanKick || 0;
            dst.fluke += src.fluke || 0;
            dst.secondaryBonus += src.secondaryBonus || 0;
            dst.sumPotPowerPct += src.sumPotPowerPct || 0;
        };

        for (let i = 0; i < results.length; i++) {
            const res = results[i];
            const slot = tasks[i].challengerSlot;
            const pairKey = Math.floor(i / 2);
            if (!pairScores.has(pairKey)) pairScores.set(pairKey, { w: 0, l: 0, d: 0 });
            const ps = pairScores.get(pairKey);

            totalShots += res.totalShots;
            reasons[res.reason] = (reasons[res.reason] || 0) + 1;
            challengerFouls += res.stats.fouls[slot];
            championFouls += res.stats.fouls[1 - slot];
            if (res.stats.potStyles) {
                addStyle(challengerStyleRaw, res.stats.potStyles[slot]);
                addStyle(championStyleRaw, res.stats.potStyles[1 - slot]);
            }

            const isNonRunout = res.totalShots >= 10 ||
                (res.stats && res.stats.shots[0] >= 2 && res.stats.shots[1] >= 2);

            if (res.winner === slot) {
                challengerWins++;
                ps.w++;
                if (isNonRunout) nonRunoutWins++;
            } else if (res.winner === 1 - slot) {
                championWins++;
                ps.l++;
                if (isNonRunout) nonRunoutLosses++;
            } else {
                draws++;
                ps.d++;
                if (isNonRunout) nonRunoutDraws++;
            }
        }

        const summarizeStyle = (raw) => {
            const denom = Math.max(1, raw.potShots);
            return {
                potShots: raw.potShots,
                cleanDirectRate: raw.cleanDirect / denom,
                cleanTrickRate: (raw.cleanBank + raw.cleanCombo + raw.cleanKick) / denom,
                flukeRate: raw.fluke / denom,
                avgPotPowerPct: raw.sumPotPowerPct / denom
            };
        };
        const challengerStyle = summarizeStyle(challengerStyleRaw);
        const championStyle = summarizeStyle(championStyleRaw);

        let pair20 = 0;
        let pair02 = 0;
        let pair11 = 0;
        for (const ps of pairScores.values()) {
            if (ps.w === 2) pair20++;
            else if (ps.l === 2) pair02++;
            else pair11++;
        }
        const decisivePairs = pair20 + pair02;
        const decisivePairWinRate = decisivePairs > 0 ? pair20 / decisivePairs : 0.5;
        const nonRunoutTotal = nonRunoutWins + nonRunoutLosses + nonRunoutDraws;
        const nonRunoutWinRate = nonRunoutTotal > 0
            ? (nonRunoutWins + 0.5 * nonRunoutDraws) / nonRunoutTotal
            : 0.5;

        const totalGames = results.length;
        const effectiveScore = challengerWins + 0.5 * draws;
        const winRate = totalGames > 0 ? effectiveScore / totalGames : 0;
        const se = totalGames > 0 ? Math.sqrt((winRate * (1 - winRate)) / totalGames) : 0;

        const promoteMode = options.promoteMode || 'auto';
        const minDecisivePairs = options.minDecisivePairs !== undefined ? options.minDecisivePairs : 12;
        const decisiveThreshold = Math.max(promoteThreshold, 0.58);
        let promoted = false;
        let promoteReason = 'below-threshold';
        if (promoteMode === 'raw') {
            promoted = winRate >= promoteThreshold;
            if (promoted) promoteReason = 'raw-winrate';
        } else if (promoteMode === 'decisive') {
            promoted = decisivePairs >= minDecisivePairs && decisivePairWinRate >= decisiveThreshold;
            if (promoted) promoteReason = 'decisive-pairs';
        } else {
            if (winRate >= promoteThreshold) {
                promoted = true;
                promoteReason = 'raw-winrate';
            } else if (decisivePairs >= minDecisivePairs && decisivePairWinRate >= decisiveThreshold) {
                promoted = true;
                promoteReason = 'decisive-pairs';
            }
        }
        const challengerAvgFouls = totalGames > 0 ? challengerFouls / totalGames : 0;
        const championAvgFouls = totalGames > 0 ? championFouls / totalGames : 0;

        if (promoted && enforceStyleGate && challengerStyle.potShots > 0) {
            if (styleGateMode === 'relative' && championStyle.potShots > 0) {
                if (challengerStyle.flukeRate > championStyle.flukeRate + maxFlukeDelta ||
                    challengerStyle.cleanDirectRate < championStyle.cleanDirectRate - maxCleanDrop) {
                    promoted = false;
                    promoteReason = 'style-gate-rejected';
                }
            } else if (challengerStyle.flukeRate > 0.02 || challengerStyle.cleanDirectRate < 0.80) {
                promoted = false;
                promoteReason = 'style-gate-rejected';
            }
        }
        if (promoted && enforceFoulGate && challengerAvgFouls > championAvgFouls + 0.05) {
            promoted = false;
            promoteReason = 'foul-regression-rejected';
        }

        return {
            totalGames,
            challengerWins,
            championWins,
            draws,
            winRate,
            ci95: 1.96 * se,
            humanNoise,
            styleGateMode,
            challengerStyle,
            championStyle,
            pairStats: {
                pair20,
                pair02,
                pair11,
                decisivePairs,
                decisivePairWinRate
            },
            nonRunoutStats: {
                total: nonRunoutTotal,
                wins: nonRunoutWins,
                losses: nonRunoutLosses,
                draws: nonRunoutDraws,
                winRate: nonRunoutWinRate
            },
            promoteMode,
            promoteThreshold,
            minDecisivePairs,
            promoted,
            promoteReason,
            avgShots: totalGames > 0 ? totalShots / totalGames : 0,
            challengerAvgFouls,
            championAvgFouls,
            reasons,
            elapsedMs: Date.now() - t0
        };
    } finally {
        if (ownPool) {
            await pool.close();
        }
    }
}

function loadJsonIfExists(filePath) {
    if (!filePath) return null;
    const abs = path.resolve(filePath);
    if (!fs.existsSync(abs)) {
        throw new Error(`File not found: ${abs}`);
    }
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    const challengerPath = getArg('--challenger', path.join(__dirname, '..', 'params', 'candidate.json'));
    const championPath = getArg('--champion', path.join(__dirname, '..', 'params', 'best.json'));
    const challengerModelPath = getArg('--challenger-model', null);
    const championModelPath = getArg('--champion-model', null);
    const games = parseInt(getArg('--games', '400'), 10);
    const workers = parseInt(getArg('--workers', String(defaultWorkerCount())), 10);
    const seedBase = parseInt(getArg('--seed', '10000'), 10);
    const threshold = parseFloat(getArg('--threshold', '0.55'));
    const promoteMode = getArg('--promote-mode', 'auto');
    const minDecisivePairs = parseInt(getArg('--min-decisive', '12'), 10);
    const promote = args.includes('--promote');
    const hardBreak = args.includes('--hard-break');
    const humanNoise = args.includes('--human-noise');
    const styleGateRelative = args.includes('--style-gate-relative');
    const enforceStyleGate = args.includes('--style-gate') || styleGateRelative;
    const snapshotsPath = getArg('--snapshots', null);
    const hardOnly = args.includes('--hard-only');

    let snapshots = null;
    if (snapshotsPath) {
        const raw = loadJsonIfExists(snapshotsPath);
        let list = raw.drills || raw;
        if (hardOnly) list = list.filter(d => !d.baselineCleared);
        snapshots = list;
    }

    const challengerCfg = {
        params: loadJsonIfExists(challengerPath),
        valueModel: loadJsonIfExists(challengerModelPath)
    };
    const championCfg = {
        params: loadJsonIfExists(championPath),
        valueModel: loadJsonIfExists(championModelPath)
    };

    const modeLabel = snapshots ? `snapshots(${snapshots.length}x2)` : (hardBreak ? 'hard-break' : 'standard');
    console.log(`[Arena] ${snapshots ? snapshots.length * 2 : games} games [${modeLabel}] (${workers} workers) | challenger=${challengerPath} vs champion=${championPath}`);
    evaluateArena(challengerCfg, championCfg, {
        games,
        workers,
        seedBase,
        hardBreak,
        humanNoise,
        enforceStyleGate,
        styleGateMode: styleGateRelative ? 'relative' : 'absolute',
        snapshots,
        promoteMode,
        minDecisivePairs,
        promoteThreshold: threshold,
        onProgress(done, total, _idx, _res, d) {
            console.log(`[Arena] ${done}/${total} | seed=${d.seed}(${d.seat}) -> ${d.outcome} (${d.reason}, ${d.shots}杆) | 累计 ${d.w}W-${d.l}L-${d.d}D (${d.winRatePct.toFixed(1)}%)`);
        }
    }).then((summary) => {
        process.stdout.write('\n');
        console.log(JSON.stringify(summary, null, 2));
        if (promote && summary.promoted) {
            fs.writeFileSync(path.resolve(championPath), JSON.stringify(challengerCfg.params, null, 2) + '\n', 'utf8');
            console.log(`[Arena] PROMOTED challenger -> ${championPath} (winRate=${(summary.winRate * 100).toFixed(2)}%)`);
        } else if (promote) {
            console.log(`[Arena] Rejected (winRate=${(summary.winRate * 100).toFixed(2)}% < ${(threshold * 100).toFixed(1)}%)`);
        }
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { evaluateArena };
