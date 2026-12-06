'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { CMAES } = require('./cmaes.cjs');
const { createWorkerPool, defaultWorkerCount } = require('../env/parallel_runner.cjs');
const { generateDrills, DEFAULT_OUT: DEFAULT_DRILLS_PATH } = require('../drills/generate_drills.cjs');
const { evaluateArena } = require('../arena/evaluate_arena.cjs');

const TRAINING_DIR = path.resolve(__dirname, '..');
const PARAMS_DIR = path.join(TRAINING_DIR, 'params');
const LOGS_DIR = path.join(TRAINING_DIR, 'logs');
const DEFAULT_CHECKPOINT_PATH = path.join(LOGS_DIR, 'cmaes_checkpoint.json');
const PAUSE_FLAG_PATH = path.join(LOGS_DIR, 'PAUSE');

function writeJsonSafe(filePath, data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const content = JSON.stringify(data, null, 2) + '\n';
    const tmp = `${filePath}.tmp`;
    try {
        fs.writeFileSync(tmp, content, 'utf8');
        fs.renameSync(tmp, filePath);
    } catch (err) {
        fs.writeFileSync(filePath, content, 'utf8');
    }
}

function isPauseRequested() {
    return fs.existsSync(PAUSE_FLAG_PATH);
}

async function evaluateOnDrills(params, drills, pool, opts = {}) {
    const cfg = { params, valueModel: opts.valueModel || null };
    const humanNoise = !!opts.humanNoise;
    const repeats = humanNoise ? (opts.noiseRepeats || 1) : 1;
    const tasks = [];
    for (let r = 0; r < repeats; r++) {
        for (const drill of drills) {
            tasks.push({
                type: 'runSoloDrill',
                payload: {
                    drill,
                    cfg,
                    opts: {
                        maxVisitShots: opts.maxVisitShots || 12,
                        humanNoise,
                        noiseSeed: 0x5A5AA5A5 + r * 7919
                    }
                }
            });
        }
    }
    const results = await pool.runTasks(tasks);
    let totalFitness = 0;
    let totalPotted = 0;
    let clearedCount = 0;
    let foulCount = 0;
    let totalCleanDirect = 0;
    let totalFlukes = 0;
    let totalPotEvents = 0;
    for (const r of results) {
        totalFitness += r.fitness;
        totalPotted += r.ballsPotted;
        if (r.cleared) clearedCount++;
        if (r.fouled) foulCount++;
        totalCleanDirect += r.cleanDirectPots || 0;
        totalFlukes += r.flukePots || 0;
        totalPotEvents += (r.cleanDirectPots || 0) + (r.plannedTrickPots || 0) + (r.flukePots || 0);
    }
    const n = Math.max(1, results.length);
    const potDenom = Math.max(1, totalPotEvents);
    return {
        fitness: totalFitness / n,
        avgPotted: totalPotted / n,
        clearRate: clearedCount / n,
        foulRate: foulCount / n,
        cleanDirectRate: totalCleanDirect / potDenom,
        flukeRate: totalFlukes / potDenom
    };
}

async function runCmaesEvolution(options = {}) {
    const bestPath = path.resolve(options.bestPath || path.join(PARAMS_DIR, 'best.json'));
    const schemaPath = path.resolve(options.schemaPath || path.join(PARAMS_DIR, 'schema.json'));
    const drillsPath = path.resolve(options.drillsPath || DEFAULT_DRILLS_PATH);
    const candidatePath = path.resolve(options.candidatePath || path.join(PARAMS_DIR, 'candidate.json'));
    const checkpointPath = path.resolve(options.checkpointPath || DEFAULT_CHECKPOINT_PATH);
    const resume = !!options.resume;
    const valueModel = options.valueModel || null;

    const generations = options.generations || 12;
    const popSize = options.popSize || 12;
    const sigma = options.sigma !== undefined ? options.sigma : 0.6;
    const drillCount = options.drillCount || 32;
    const arenaGames = options.arenaGames !== undefined ? options.arenaGames : 400;
    const promoteThreshold = options.promoteThreshold !== undefined ? options.promoteThreshold : 0.55;
    const workers = options.workers || defaultWorkerCount();
    const seed = options.seed || 2026;
    const humanNoise = !!options.humanNoise;
    const noiseRepeats = humanNoise ? (options.noiseRepeats || 1) : 1;

    const championParams = JSON.parse(fs.readFileSync(bestPath, 'utf8'));
    const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
    const pool = options.pool || createWorkerPool(workers);
    const ownPool = !options.pool;

    fs.mkdirSync(LOGS_DIR, { recursive: true });
    const logPath = path.join(LOGS_DIR, 'cmaes_history.jsonl');

    try {
        // Load or generate drills
        let drills;
        if (fs.existsSync(drillsPath)) {
            const loaded = JSON.parse(fs.readFileSync(drillsPath, 'utf8'));
            drills = loaded.drills || loaded;
        } else {
            console.log(`[CMA-ES] No drill bank at ${drillsPath}; generating ${Math.max(drillCount, 40)} drills...`);
            drills = await generateDrills({ count: Math.max(drillCount, 40), pool });
            fs.mkdirSync(path.dirname(drillsPath), { recursive: true });
            fs.writeFileSync(drillsPath, JSON.stringify({
                version: 1,
                createdAt: new Date().toISOString(),
                count: drills.length,
                drills
            }, null, 2) + '\n', 'utf8');
        }
        const activeDrills = drills.slice(0, Math.min(drillCount, drills.length));
        console.log(`[CMA-ES] Using ${activeDrills.length} midgame drills, popSize=${popSize}, gens=${generations}, workers=${pool.size}`);

        let baselineEval;
        let cma;
        let overallBest;
        let startGen = 1;

        if (resume && fs.existsSync(checkpointPath)) {
            const ckpt = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
            baselineEval = ckpt.baselineEval;
            cma = CMAES.deserialize(ckpt.cmaState, championParams, schema);
            overallBest = ckpt.overallBest;
            startGen = (ckpt.gen || 0) + 1;
            console.log(`[CMA-ES] RESUMED from checkpoint at gen ${ckpt.gen}/${generations} | overallBest=${overallBest.fitness.toFixed(3)} (g${overallBest.gen}) | sigma=${cma.sigma.toFixed(3)}`);
        } else {
            baselineEval = await evaluateOnDrills(championParams, activeDrills, pool, { valueModel, humanNoise, noiseRepeats });
            console.log(`[CMA-ES] Baseline champion on drills: fitness=${baselineEval.fitness.toFixed(3)}, clearRate=${(baselineEval.clearRate * 100).toFixed(1)}%, avgPotted=${baselineEval.avgPotted.toFixed(2)}, foulRate=${(baselineEval.foulRate * 100).toFixed(1)}%, cleanDirect=${(baselineEval.cleanDirectRate * 100).toFixed(1)}%, fluke=${(baselineEval.flukeRate * 100).toFixed(1)}%`);
            cma = new CMAES(championParams, schema, { popSize, sigma, seed });
            overallBest = {
                fitness: baselineEval.fitness,
                metrics: baselineEval,
                params: championParams,
                gen: 0
            };
        }

        for (let gen = startGen; gen <= generations; gen++) {
            if (isPauseRequested()) {
                console.log(`[CMA-ES] PAUSE requested before gen ${gen}. Checkpoint saved at ${checkpointPath}. Resume with --resume.`);
                return { paused: true, pausedAtGen: gen - 1, baselineEval, overallBest, arenaSummary: null };
            }
            const t0 = Date.now();
            const population = cma.ask();
            const fitnesses = new Array(population.length);
            const metricsList = new Array(population.length);

            // Evaluate all candidates (parallelized across all drills * repeats * candidates!)
            const flatTasks = [];
            const tasksPerCand = activeDrills.length * noiseRepeats;
            for (let ci = 0; ci < population.length; ci++) {
                const cfg = { params: population[ci].params, valueModel };
                for (let rep = 0; rep < noiseRepeats; rep++) {
                    for (let di = 0; di < activeDrills.length; di++) {
                        flatTasks.push({
                            type: 'runSoloDrill',
                            payload: {
                                drill: activeDrills[di],
                                cfg,
                                opts: {
                                    maxVisitShots: 12,
                                    humanNoise,
                                    noiseSeed: 0x5A5AA5A5 + rep * 7919 + gen * 131
                                }
                            },
                            ci
                        });
                    }
                }
            }
            const flatResults = await pool.runTasks(flatTasks);
            for (let ci = 0; ci < population.length; ci++) {
                let sumFit = 0;
                let sumPot = 0;
                let clears = 0;
                let fouls = 0;
                let sumClean = 0;
                let sumFluke = 0;
                let sumPotEv = 0;
                const offset = ci * tasksPerCand;
                for (let ti = 0; ti < tasksPerCand; ti++) {
                    const r = flatResults[offset + ti];
                    sumFit += r.fitness;
                    sumPot += r.ballsPotted;
                    if (r.cleared) clears++;
                    if (r.fouled) fouls++;
                    sumClean += r.cleanDirectPots || 0;
                    sumFluke += r.flukePots || 0;
                    sumPotEv += (r.cleanDirectPots || 0) + (r.plannedTrickPots || 0) + (r.flukePots || 0);
                }
                const m = {
                    fitness: sumFit / tasksPerCand,
                    avgPotted: sumPot / tasksPerCand,
                    clearRate: clears / tasksPerCand,
                    foulRate: fouls / tasksPerCand,
                    cleanDirectRate: sumClean / Math.max(1, sumPotEv),
                    flukeRate: sumFluke / Math.max(1, sumPotEv)
                };
                fitnesses[ci] = m.fitness;
                metricsList[ci] = m;
                if (m.fitness > overallBest.fitness) {
                    overallBest = { fitness: m.fitness, metrics: m, params: population[ci].params, gen };
                    writeJsonSafe(candidatePath, overallBest.params);
                }
            }

            const stepInfo = cma.tell(population, fitnesses);
            const genBestIdx = fitnesses.indexOf(Math.max(...fitnesses));
            const genBestMetrics = metricsList[genBestIdx];
            const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);

            writeJsonSafe(checkpointPath, {
                version: 1,
                savedAt: new Date().toISOString(),
                gen,
                generations,
                popSize,
                drillCount: activeDrills.length,
                seed,
                baselineEval,
                overallBest,
                cmaState: cma.serialize()
            });

            const logRow = {
                ts: new Date().toISOString(),
                gen,
                sigma: stepInfo.sigma,
                genBestFitness: genBestMetrics.fitness,
                genBestClearRate: genBestMetrics.clearRate,
                genBestAvgPotted: genBestMetrics.avgPotted,
                genBestCleanDirectRate: genBestMetrics.cleanDirectRate,
                genBestFlukeRate: genBestMetrics.flukeRate,
                overallBestFitness: overallBest.fitness,
                overallBestGen: overallBest.gen,
                elapsedSec: Number(elapsedSec)
            };
            fs.appendFileSync(logPath, JSON.stringify(logRow) + '\n', 'utf8');
            console.log(`[CMA-ES] Gen ${gen}/${generations} (${elapsedSec}s) | best=${genBestMetrics.fitness.toFixed(3)} (clear=${(genBestMetrics.clearRate * 100).toFixed(1)}%, pot=${genBestMetrics.avgPotted.toFixed(2)}) | overall=${overallBest.fitness.toFixed(3)} (g${overallBest.gen}) | sigma=${stepInfo.sigma.toFixed(3)} | clean=${(genBestMetrics.cleanDirectRate * 100).toFixed(1)}% fluke=${(genBestMetrics.flukeRate * 100).toFixed(1)}%`);

            if (isPauseRequested()) {
                console.log(`[CMA-ES] PAUSED cleanly after gen ${gen}/${generations}. Checkpoint saved at ${checkpointPath}. Resume with --resume.`);
                return { paused: true, pausedAtGen: gen, baselineEval, overallBest, arenaSummary: null };
            }
        }

        // Evaluate final CMA-ES distribution mean (lower variance than single noisy sample)
        const meanParams = cma.vecToParams(cma.mean);
        const meanEval = await evaluateOnDrills(meanParams, activeDrills, pool, { valueModel, humanNoise, noiseRepeats });
        console.log(`[CMA-ES] Final distribution mean on drills: fitness=${meanEval.fitness.toFixed(3)}, clearRate=${(meanEval.clearRate * 100).toFixed(1)}%, cleanDirect=${(meanEval.cleanDirectRate * 100).toFixed(1)}%, fluke=${(meanEval.flukeRate * 100).toFixed(1)}%`);
        if (meanEval.fitness > overallBest.fitness) {
            overallBest = { fitness: meanEval.fitness, metrics: meanEval, params: meanParams, gen: generations };
        }

        // Save best screened candidate
        writeJsonSafe(candidatePath, overallBest.params);
        console.log(`[CMA-ES] Saved top screened candidate (gen ${overallBest.gen}, fitness ${overallBest.fitness.toFixed(3)}) -> ${candidatePath}`);

        let arenaSummary = null;
        if (arenaGames > 0 && overallBest.gen > 0) {
            console.log(`[CMA-ES] Running Arena Gate: ${arenaGames} paired games vs current champion (promote >= ${(promoteThreshold * 100).toFixed(1)}%)...`);
            // Stage 1: Exact deterministic phone physics win-rate + style + foul gate
            arenaSummary = await evaluateArena(
                { params: overallBest.params, valueModel },
                { params: championParams, valueModel },
                {
                    games: arenaGames,
                    pool,
                    seedBase: seed * 100,
                    humanNoise: false,
                    enforceStyleGate: true,
                    enforceFoulGate: true,
                    promoteThreshold,
                    onProgress(done, total, _idx, _res, d) {
                        if (d) {
                            console.log(`[Arena] ${done}/${total} | seed=${d.seed}(${d.seat}) -> ${d.outcome} (${d.reason}, ${d.shots}杆) | 累计 ${d.w}W-${d.l}L-${d.d}D (${d.winRatePct.toFixed(1)}%)`);
                        } else if (done % Math.max(1, Math.floor(total / 10)) === 0 || done === total) {
                            process.stdout.write(`\r[Arena] ${done}/${total}`);
                        }
                    }
                }
            );
            process.stdout.write('\n');
            console.log(`[Arena] Result: challenger ${arenaSummary.challengerWins}W - champion ${arenaSummary.championWins}L - ${arenaSummary.draws}D (winRate=${(arenaSummary.winRate * 100).toFixed(2)}% ± ${(arenaSummary.ci95 * 100).toFixed(2)}%)`);

            // Stage 2: Human-noise robustness verification if deterministic physics passed
            if (humanNoise && arenaSummary.promoted) {
                const noisyGames = Math.min(80, arenaGames);
                const noisyCheck = await evaluateArena(
                    { params: overallBest.params, valueModel },
                    { params: championParams, valueModel },
                    {
                        games: noisyGames,
                        pool,
                        seedBase: seed * 100 + 50000,
                        humanNoise: true,
                        enforceStyleGate: true,
                        styleGateMode: 'relative',
                        maxFlukeDelta: 0.025,
                        maxCleanDrop: 0.04,
                        enforceFoulGate: true,
                        promoteMode: 'raw',
                        promoteThreshold: 0.51
                    }
                );
                console.log(`[Arena Robustness] Noisy ${noisyCheck.totalGames}g check: ${noisyCheck.challengerWins}W-${noisyCheck.championWins}L-${noisyCheck.draws}D (winRate=${(noisyCheck.winRate * 100).toFixed(2)}%, fluke=${(noisyCheck.challengerStyle.flukeRate * 100).toFixed(1)}% vs ${(noisyCheck.championStyle.flukeRate * 100).toFixed(1)}%)`);
                arenaSummary.noisyCheck = noisyCheck;
                if (!noisyCheck.promoted) {
                    arenaSummary.promoted = false;
                    arenaSummary.promoteReason = noisyCheck.promoteReason === 'style-gate-rejected'
                        ? 'noisy-style-rejected'
                        : 'noisy-robustness-rejected';
                }
            }

            if (arenaSummary.promoted) {
                fs.writeFileSync(bestPath, JSON.stringify(overallBest.params, null, 2) + '\n', 'utf8');
                console.log(`[Arena] PROMOTED new champion -> ${bestPath}`);
            } else {
                console.log(`[Arena] Kept existing champion (${bestPath}) [reason=${arenaSummary.promoteReason}]`);
            }
            fs.appendFileSync(logPath, JSON.stringify({ ts: new Date().toISOString(), type: 'arena', ...arenaSummary }) + '\n', 'utf8');
        } else if (overallBest.gen === 0) {
            console.log('[CMA-ES] No candidate beat baseline on drills; skipping Arena.');
        }

        // Phase A completed cleanly; remove checkpoint so next fresh run starts clean
        if (fs.existsSync(checkpointPath)) {
            try { fs.unlinkSync(checkpointPath); } catch (ignored) {}
        }

        return { paused: false, baselineEval, overallBest, arenaSummary };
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
    runCmaesEvolution({
        generations: parseInt(getArg('--gens', '12'), 10),
        popSize: parseInt(getArg('--pop', '12'), 10),
        sigma: parseFloat(getArg('--sigma', '0.6')),
        drillCount: parseInt(getArg('--drills', '32'), 10),
        arenaGames: parseInt(getArg('--arena-games', '400'), 10),
        promoteThreshold: parseFloat(getArg('--threshold', '0.55')),
        workers: parseInt(getArg('--workers', String(defaultWorkerCount())), 10),
        seed: parseInt(getArg('--seed', '2026'), 10),
        humanNoise: args.includes('--human-noise'),
        resume: args.includes('--resume')
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}

module.exports = { runCmaesEvolution, evaluateOnDrills, DEFAULT_CHECKPOINT_PATH, PAUSE_FLAG_PATH };
