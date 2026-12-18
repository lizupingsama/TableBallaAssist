'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createSnookerWorkerPool, defaultWorkerCount } = require('../../env/parallel_runner.cjs');

/**
 * Evaluate challengerCfg vs championCfg over `boardCount` same-board single-visit ("上手") comparisons.
 * Both players play independently from the exact same board layout (with matched CRN noiseSeed when humanNoise=true).
 * Winner on each board is whoever scores higher `netScore = breakPoints - foulPenalty` (tie-broken by `breakPoints`).
 */
async function evaluateArena(challengerCfg, championCfg, options = {}) {
    const snapshots = Array.isArray(options.snapshots) && options.snapshots.length ? options.snapshots : null;
    const boardCount = snapshots ? snapshots.length : Math.max(1, options.boards || options.games || 60);
    const seedBase = options.seedBase !== undefined ? options.seedBase : 10000;
    const promoteThreshold = options.promoteThreshold !== undefined ? options.promoteThreshold : 0.55;
    const pool = options.pool || createSnookerWorkerPool(options.workers || defaultWorkerCount());
    const ownPool = !options.pool;
    const maxVisitShots = options.maxVisitShots || options.maxShots || 38;
    const humanNoise = !!options.humanNoise;
    const enforceStyleGate = !!options.enforceStyleGate;
    const styleGateMode = options.styleGateMode || 'absolute';
    const maxFlukeDelta = options.maxFlukeDelta !== undefined ? options.maxFlukeDelta : 0.025;
    const maxCleanDrop = options.maxCleanDrop !== undefined ? options.maxCleanDrop : 0.04;
    const enforceFoulGate = !!options.enforceFoulGate;

    try {
        const t0 = Date.now();

        let boards;
        if (snapshots) {
            boards = snapshots.map((snap, idx) => ({
                ...snap,
                seed: snap.seed !== undefined ? snap.seed : (seedBase + idx)
            }));
        } else {
            const genTasks = [];
            for (let i = 0; i < boardCount; i++) {
                const seed = seedBase + i;
                const tier = options.tier || (i % 3 === 0 ? 'cluster15' : i % 3 === 1 ? 'tightPack' : 'railCluster');
                genTasks.push({
                    type: 'generateArenaBoard',
                    payload: { seed, opts: { tier } }
                });
            }
            boards = await pool.runTasks(genTasks);
        }

        const visitTasks = [];
        for (let i = 0; i < boards.length; i++) {
            const board = boards[i];
            const seed = board.seed !== undefined ? board.seed : (seedBase + i);
            const noiseSeed = ((seed * 7919) ^ 0x5A5AA5A5) >>> 0;
            visitTasks.push({
                type: 'runArenaVisit',
                payload: {
                    boardOrSeed: board,
                    cfg: challengerCfg,
                    opts: { seed, tier: board.tier, humanNoise, noiseSeed, maxVisitShots, recordStates: false }
                },
                boardIdx: i,
                role: 'challenger'
            });
            visitTasks.push({
                type: 'runArenaVisit',
                payload: {
                    boardOrSeed: board,
                    cfg: championCfg,
                    opts: { seed, tier: board.tier, humanNoise, noiseSeed, maxVisitShots, recordStates: false }
                },
                boardIdx: i,
                role: 'champion'
            });
        }

        const logGames = options.logGames !== false;
        const gameLogPath = options.gameLogPath || path.join(__dirname, '..', 'logs', 'arena_games.jsonl');
        if (logGames) {
            fs.mkdirSync(path.dirname(gameLogPath), { recursive: true });
        }

        const boardPairs = boards.map(() => ({ chall: null, champ: null }));
        let liveW = 0;
        let liveL = 0;
        let liveD = 0;
        let completedBoards = 0;

        const compareVisits = (chall, champ) => {
            if (chall.netScore > champ.netScore) return 'W';
            if (chall.netScore < champ.netScore) return 'L';
            if (chall.breakPoints > champ.breakPoints) return 'W';
            if (chall.breakPoints < champ.breakPoints) return 'L';
            return 'D';
        };

        const results = await pool.runTasks(visitTasks, (_done, _total, index, res) => {
            const task = visitTasks[index];
            const pair = boardPairs[task.boardIdx];
            if (task.role === 'challenger') pair.chall = res;
            else pair.champ = res;

            if (!pair.chall || !pair.champ) return;

            completedBoards++;
            const chall = pair.chall;
            const champ = pair.champ;
            const outcome = compareVisits(chall, champ);
            if (outcome === 'W') liveW++;
            else if (outcome === 'L') liveL++;
            else liveD++;

            const winRatePct = Number(((liveW + 0.5 * liveD) / completedBoards * 100).toFixed(1));
            const reason = chall.cleared && champ.cleared ? 'both-cleared'
                : chall.cleared ? 'chall-cleared'
                : champ.cleared ? 'champ-cleared'
                : chall.fouled || champ.fouled ? 'foul-stop'
                : 'safety-stop';
            const board = boards[task.boardIdx];
            const detail = {
                done: completedBoards,
                total: boards.length,
                board: task.boardIdx + 1,
                seed: board.seed,
                tier: board.tier || 'mixed',
                outcome,
                reason,
                score: `${chall.netScore}分 vs ${champ.netScore}分`,
                challBreak: chall.breakPoints,
                champBreak: champ.breakPoints,
                challNet: chall.netScore,
                champNet: champ.netScore,
                shots: `${chall.shots}/${champ.shots}杆`,
                w: liveW,
                l: liveL,
                d: liveD,
                winRatePct
            };

            if (logGames) {
                try {
                    fs.appendFileSync(gameLogPath, JSON.stringify({ ts: new Date().toISOString(), ...detail }) + '\n', 'utf8');
                } catch (ignored) {}
            }
            if (typeof options.onProgress === 'function') {
                options.onProgress(completedBoards, boards.length, task.boardIdx, { chall, champ }, detail);
            }
        });

        let challengerWins = 0;
        let championWins = 0;
        let draws = 0;
        let totalShots = 0;
        let challengerFouls = 0;
        let championFouls = 0;
        let challengerBreakSum = 0;
        let championBreakSum = 0;
        let challengerNetSum = 0;
        let championNetSum = 0;
        let challengerMaxBreak = 0;
        let championMaxBreak = 0;
        let challengerClears = 0;
        let championClears = 0;
        let challengerFiftyPlus = 0;
        let challengerCenturies = 0;
        const reasons = {};

        const initStyleAgg = () => ({
            potShots: 0,
            cleanDirect: 0,
            cleanPlant: 0,
            cleanBank: 0,
            fluke: 0,
            safetyShots: 0,
            cleanSafety: 0,
            safetySmash: 0,
            snookersLaid: 0
        });
        const challengerStyleRaw = initStyleAgg();
        const championStyleRaw = initStyleAgg();
        const addVisitStyle = (dst, visit) => {
            if (!visit) return;
            const ps = visit.potStyles || {};
            dst.potShots += visit.ballsPotted || 0;
            dst.cleanDirect += ps.cleanDirect || 0;
            dst.cleanPlant += ps.cleanPlant || 0;
            dst.cleanBank += ps.cleanBank || 0;
            dst.fluke += ps.fluke || 0;
            if (visit.endedWithSafety) dst.safetyShots += 1;
            dst.cleanSafety += ps.cleanSafety || 0;
            dst.safetySmash += ps.safetySmash || 0;
            if (visit.snookeredOpp) dst.snookersLaid += 1;
        };

        for (let i = 0; i < boards.length; i++) {
            const chall = results[2 * i];
            const champ = results[2 * i + 1];
            const outcome = compareVisits(chall, champ);
            if (outcome === 'W') challengerWins++;
            else if (outcome === 'L') championWins++;
            else draws++;

            totalShots += (chall.shots || 0) + (champ.shots || 0);
            if (chall.fouled) challengerFouls++;
            if (champ.fouled) championFouls++;
            challengerBreakSum += chall.breakPoints || 0;
            championBreakSum += champ.breakPoints || 0;
            challengerNetSum += chall.netScore || 0;
            championNetSum += champ.netScore || 0;
            if ((chall.breakPoints || 0) > challengerMaxBreak) challengerMaxBreak = chall.breakPoints;
            if ((champ.breakPoints || 0) > championMaxBreak) championMaxBreak = champ.breakPoints;
            if (chall.cleared) challengerClears++;
            if (champ.cleared) championClears++;
            if ((chall.breakPoints || 0) >= 50) challengerFiftyPlus++;
            if ((chall.breakPoints || 0) >= 100) challengerCenturies++;

            const r = chall.cleared && champ.cleared ? 'both-cleared'
                : chall.cleared ? 'chall-cleared'
                : champ.cleared ? 'champ-cleared'
                : chall.fouled || champ.fouled ? 'foul-stop'
                : 'safety-stop';
            reasons[r] = (reasons[r] || 0) + 1;

            addVisitStyle(challengerStyleRaw, chall);
            addVisitStyle(championStyleRaw, champ);
        }

        const summarizeStyle = (raw) => {
            const potDenom = Math.max(1, raw.potShots);
            const safeDenom = Math.max(1, raw.safetyShots);
            return {
                potShots: raw.potShots,
                cleanDirectRate: raw.cleanDirect / potDenom,
                cleanTrickRate: (raw.cleanPlant + raw.cleanBank) / potDenom,
                flukeRate: raw.fluke / potDenom,
                safetyShots: raw.safetyShots,
                cleanSafetyRate: raw.cleanSafety / safeDenom,
                safetySmashRate: raw.safetySmash / safeDenom,
                snookerRate: raw.snookersLaid / safeDenom
            };
        };
        const challengerStyle = summarizeStyle(challengerStyleRaw);
        const championStyle = summarizeStyle(championStyleRaw);

        const totalGames = boards.length;
        const effectiveScore = challengerWins + 0.5 * draws;
        const winRate = totalGames > 0 ? effectiveScore / totalGames : 0;
        const se = totalGames > 0 ? Math.sqrt((winRate * (1 - winRate)) / totalGames) : 0;

        const decisiveBoards = challengerWins + championWins;
        const decisiveWinRate = decisiveBoards > 0 ? challengerWins / decisiveBoards : 0.5;
        const minDecisiveBoards = options.minDecisiveBoards !== undefined
            ? options.minDecisiveBoards
            : (options.minDecisivePairs !== undefined ? options.minDecisivePairs : 10);
        const decisiveThreshold = Math.max(promoteThreshold, 0.55);

        const promoteMode = options.promoteMode || 'auto';
        let promoted = false;
        let promoteReason = 'below-threshold';
        if (promoteMode === 'raw') {
            promoted = winRate >= promoteThreshold;
            if (promoted) promoteReason = 'raw-winrate';
        } else if (promoteMode === 'decisive') {
            promoted = decisiveBoards >= minDecisiveBoards && decisiveWinRate >= decisiveThreshold;
            if (promoted) promoteReason = 'decisive-boards';
        } else {
            if (winRate >= promoteThreshold) {
                promoted = true;
                promoteReason = 'raw-winrate';
            } else if (decisiveBoards >= minDecisiveBoards && decisiveWinRate >= decisiveThreshold) {
                promoted = true;
                promoteReason = 'decisive-boards';
            }
        }

        if (promoted && championNetSum > 0 && challengerNetSum < championNetSum * 0.985) {
            promoted = false;
            promoteReason = 'avg-break-regression';
        }

        const challengerAvgFouls = totalGames > 0 ? challengerFouls / totalGames : 0;
        const championAvgFouls = totalGames > 0 ? championFouls / totalGames : 0;

        if (promoted && enforceStyleGate && challengerStyle.potShots > 0) {
            if (styleGateMode === 'relative' && championStyle.potShots > 0) {
                if (challengerStyle.flukeRate > championStyle.flukeRate + maxFlukeDelta ||
                    challengerStyle.cleanDirectRate < championStyle.cleanDirectRate - maxCleanDrop ||
                    challengerStyle.safetySmashRate > championStyle.safetySmashRate + 0.03) {
                    promoted = false;
                    promoteReason = 'style-gate-rejected';
                }
            } else if (challengerStyle.flukeRate > 0.03 || challengerStyle.safetySmashRate > 0.06) {
                promoted = false;
                promoteReason = 'style-gate-rejected';
            }
        }
        if (promoted && enforceFoulGate && challengerAvgFouls > championAvgFouls + 0.08) {
            promoted = false;
            promoteReason = 'foul-regression-rejected';
        }

        return {
            gameMode: 'snooker',
            arenaFormat: 'same-board-visit',
            totalGames,
            boardCount: totalGames,
            totalVisits: results.length,
            challengerWins,
            championWins,
            draws,
            winRate,
            ci95: 1.96 * se,
            humanNoise,
            styleGateMode,
            challengerStyle,
            championStyle,
            challengerAvgBreak: totalGames > 0 ? challengerBreakSum / totalGames : 0,
            championAvgBreak: totalGames > 0 ? championBreakSum / totalGames : 0,
            challengerAvgScore: totalGames > 0 ? challengerNetSum / totalGames : 0,
            championAvgScore: totalGames > 0 ? championNetSum / totalGames : 0,
            challengerMaxBreak,
            championMaxBreak,
            challengerClears,
            championClears,
            challengerFiftyPlus,
            challengerCenturies,
            decisiveStats: {
                decisiveBoards,
                decisiveWinRate,
                minDecisiveBoards
            },
            promoteMode,
            promoteThreshold,
            promoted,
            promoteReason,
            avgShots: results.length > 0 ? totalShots / results.length : 0,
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
    const games = parseInt(getArg('--games', '60'), 10);
    const workers = parseInt(getArg('--workers', String(defaultWorkerCount())), 10);
    const seedBase = parseInt(getArg('--seed', '10000'), 10);
    const threshold = parseFloat(getArg('--threshold', '0.55'));
    const promoteMode = getArg('--promote-mode', 'auto');
    const minDecisiveBoards = parseInt(getArg('--min-decisive', '6'), 10);
    const tier = getArg('--tier', null);
    const promote = args.includes('--promote');
    const humanNoise = args.includes('--human-noise');
    const styleGateRelative = args.includes('--style-gate-relative');
    const enforceStyleGate = args.includes('--style-gate') || styleGateRelative;
    const snapshotsPath = getArg('--snapshots', null);

    let snapshots = null;
    if (snapshotsPath) {
        const raw = loadJsonIfExists(snapshotsPath);
        snapshots = raw.drills || raw;
    }

    const challengerCfg = {
        params: loadJsonIfExists(challengerPath),
        valueModel: loadJsonIfExists(challengerModelPath)
    };
    const championCfg = {
        params: loadJsonIfExists(championPath),
        valueModel: loadJsonIfExists(championModelPath)
    };

    const boardLabel = snapshots ? `snapshots(${snapshots.length})` : `${games} boards`;
    console.log(`[Arena] Snooker Same-Board Visit [${boardLabel}] (${workers} workers) | challenger=${challengerPath} vs champion=${championPath}`);
    evaluateArena(challengerCfg, championCfg, {
        games,
        workers,
        seedBase,
        tier: tier || undefined,
        humanNoise,
        enforceStyleGate,
        styleGateMode: styleGateRelative ? 'relative' : 'absolute',
        snapshots,
        promoteMode,
        minDecisiveBoards,
        promoteThreshold: threshold,
        onProgress(done, total, _idx, _res, d) {
            console.log(`[Arena] ${done}/${total} | 台面=${d.seed}(${d.tier}) -> ${d.outcome} (${d.reason}, ${d.score}, ${d.shots}) | 累计 ${d.w}W-${d.l}L-${d.d}D (${d.winRatePct.toFixed(1)}%)`);
        }
    }).then((summary) => {
        process.stdout.write('\n');
        console.log(JSON.stringify(summary, null, 2));
        if (promote && summary.promoted) {
            fs.writeFileSync(path.resolve(championPath), JSON.stringify(challengerCfg.params, null, 2) + '\n', 'utf8');
            console.log(`[Arena] PROMOTED new champion -> ${championPath} (winRate=${(summary.winRate * 100).toFixed(2)}%)`);
        } else if (promote) {
            console.log(`[Arena] Rejected (winRate=${(summary.winRate * 100).toFixed(2)}% < ${(threshold * 100).toFixed(1)}%)`);
        }
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { evaluateArena };
