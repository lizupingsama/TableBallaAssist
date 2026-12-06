'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { applyBest } = require('../apply_best.cjs');
const { evaluateArena } = require('../arena/evaluate_arena.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const TRAINING_DIR = path.join(ROOT, 'training');
const LOGS_DIR = path.join(TRAINING_DIR, 'logs');
const STATUS_PATH = path.join(LOGS_DIR, 'training_status.json');
const PIPELINE_PID_PATH = path.join(LOGS_DIR, 'training_pipeline.pid');
const PAUSE_FLAG_PATH = path.join(LOGS_DIR, 'PAUSE');
const CMAES_CKPT_PATH = path.join(LOGS_DIR, 'cmaes_checkpoint.json');
const LOOP_CKPT_PATH = path.join(LOGS_DIR, 'loop_checkpoint.json');

const cliArgs = process.argv.slice(2);
const getCliArg = (flag, fallback) => {
    const idx = cliArgs.indexOf(flag);
    return idx >= 0 && idx + 1 < cliArgs.length ? cliArgs[idx + 1] : fallback;
};

const CONFIG = {
    cycles: Math.max(1, parseInt(getCliArg('--cycles', '1'), 10)),
    maxHours: parseFloat(getCliArg('--max-hours', '0')),
    freshDataset: cliArgs.includes('--fresh-dataset'),
    drillCount: parseInt(getCliArg('--drill-count', '40'), 10),
    workers: parseInt(getCliArg('--workers', '11'), 10),
    cmaGens: parseInt(getCliArg('--cma-gens', '12'), 10),
    cmaPop: parseInt(getCliArg('--cma-pop', '12'), 10),
    drillsPerGeneration: parseInt(getCliArg('--drills', '32'), 10),
    phaseBIterations: parseInt(getCliArg('--iters', '3'), 10),
    collectGames: parseInt(getCliArg('--collect-games', '200'), 10),
    arenaGames: parseInt(getCliArg('--arena-games', '400'), 10),
    threshold: parseFloat(getCliArg('--threshold', '0.55')),
    humanNoise: cliArgs.includes('--human-noise'),
    skipPhaseA: cliArgs.includes('--skip-phase-a')
};

const MULTI_CYCLE = CONFIG.cycles > 1;
const UNITS_PER_CYCLE = Math.max(
    1,
    (CONFIG.skipPhaseA ? 0 : (1 + CONFIG.cmaGens + 1)) + CONFIG.phaseBIterations * 3 + (MULTI_CYCLE ? 1 : 0)
);
const TOTAL_UNITS = (MULTI_CYCLE ? 1 : 0) + CONFIG.cycles * UNITS_PER_CYCLE;

function createEmptyWorkload() {
    return {
        drills: {
            status: 'pending',
            count: CONFIG.drillCount,
            generated: 0,
            elapsedSeconds: null,
            baselineCleared: null
        },
        phaseA: {
            status: 'pending',
            currentGeneration: 0,
            completedGenerations: 0,
            totalGenerations: CONFIG.cmaGens,
            baseline: null,
            history: [],
            arena: null,
            promoted: null
        },
        phaseB: {
            status: 'pending',
            currentIteration: 0,
            totalIterations: CONFIG.phaseBIterations,
            iterations: Array.from({ length: CONFIG.phaseBIterations }, (_, index) => ({
                iteration: index + 1,
                status: 'pending',
                collect: { done: 0, total: CONFIG.collectGames, samples: null, progress: 0 },
                trainer: { status: 'pending', metrics: null },
                arena: {
                    done: 0,
                    total: CONFIG.arenaGames,
                    progress: 0,
                    challengerWins: null,
                    championWins: null,
                    draws: null,
                    winRate: null,
                    ci95: null,
                    promoted: null
                }
            }))
        }
    };
}

fs.mkdirSync(LOGS_DIR, { recursive: true });
fs.writeFileSync(PIPELINE_PID_PATH, `${process.pid}\n`, 'utf8');

const startedAt = new Date();
let completedPriorUnits = 0;
let softDeadlineTriggered = false;

const state = {
    schemaVersion: 1,
    runId: startedAt.toISOString().replace(/[-:.TZ]/g, ''),
    status: 'running',
    startedAt: startedAt.toISOString(),
    updatedAt: startedAt.toISOString(),
    finishedAt: null,
    currentStage: 'starting',
    currentStageLabel: '正在启动训练',
    detail: '准备启动自训练总控',
    statusMessage: '训练进程已启动',
    cycle: {
        current: 1,
        total: CONFIG.cycles,
        promotions: 0
    },
    initialAudit: null,
    latestAudit: null,
    cycleHistory: [],
    finalComparison: null,
    process: {
        wrapperPid: process.pid,
        childPid: null,
        childName: null,
        exitCode: null
    },
    progress: {
        overall: 0,
        stage: null,
        stageIndeterminate: true,
        completedUnits: 0,
        totalUnits: TOTAL_UNITS
    },
    etaSeconds: null,
    config: { ...CONFIG },
    workload: createEmptyWorkload(),
    events: [],
    logs: []
};

let writeTimer = null;
let activeChild = null;
let finishing = false;

function cleanLine(line) {
    return String(line || '')
        .replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')
        .replace(/\u0000/g, '')
        .trimEnd();
}

function addLog(line) {
    const text = cleanLine(line);
    if (!text) return;
    state.logs.push(text);
    if (state.logs.length > 800) {
        state.logs.splice(0, state.logs.length - 800);
    }
}

function addEvent(level, message, stage = state.currentStage) {
    state.events.push({
        ts: new Date().toISOString(),
        level,
        stage,
        message
    });
    if (state.events.length > 180) {
        state.events.splice(0, state.events.length - 180);
    }
}

function completedUnits() {
    let done = completedPriorUnits;
    if (!CONFIG.skipPhaseA) {
        if (state.workload.drills.status === 'completed') done += 1;
        const phaseA = state.workload.phaseA;
        done += phaseA.completedGenerations;
        if (phaseA.arena) {
            done += 1;
        } else if (phaseA.status === 'running' && state.currentStage === 'phaseA-arena') {
            done += phaseA.arenaProgress || 0;
        }
    }

    for (const item of state.workload.phaseB.iterations) {
        done += Math.max(0, Math.min(1, item.collect.progress || 0));
        if (item.trainer.status === 'completed') done += 1;
        if (item.arena.promoted !== null) {
            done += 1;
        } else {
            done += Math.max(0, Math.min(1, item.arena.progress || 0));
        }
    }
    return Math.min(TOTAL_UNITS, done);
}

function refreshProgress() {
    const done = completedUnits();
    state.progress.completedUnits = Math.round(done * 1000) / 1000;
    state.progress.overall = Math.round((done / TOTAL_UNITS) * 1000) / 10;

    const elapsedSeconds = (Date.now() - startedAt.getTime()) / 1000;
    if (done > 0 && done < TOTAL_UNITS && elapsedSeconds > 30) {
        const secondsPerUnit = elapsedSeconds / done;
        state.etaSeconds = Math.max(0, Math.round((TOTAL_UNITS - done) * secondsPerUnit));
    } else if (state.status === 'completed') {
        state.etaSeconds = 0;
    } else {
        state.etaSeconds = null;
    }
}

function writeStatus() {
    refreshProgress();
    state.updatedAt = new Date().toISOString();
    const content = `${JSON.stringify(state, null, 2)}\n`;
    const tempPath = `${STATUS_PATH}.tmp`;
    try {
        fs.writeFileSync(tempPath, content, 'utf8');
        fs.renameSync(tempPath, STATUS_PATH);
    } catch (err) {
        // On Windows, concurrent readers (e.g. dashboard server) can briefly cause EPERM/EBUSY on renameSync
        try {
            fs.writeFileSync(STATUS_PATH, content, 'utf8');
        } catch (ignored) {}
    }
}

function setStage(stage, label, detail, options = {}) {
    state.currentStage = stage;
    const prefix = MULTI_CYCLE && state.cycle && state.cycle.total > 1 && stage !== 'initial-audit' && stage !== 'complete' && stage !== 'final-audit'
        ? `[第 ${state.cycle.current}/${state.cycle.total} 轮] `
        : '';
    state.currentStageLabel = `${prefix}${label}`;
    state.detail = detail || '';
    state.progress.stage = options.stageProgress === undefined ? null : options.stageProgress;
    state.progress.stageIndeterminate = options.stageProgress === undefined || options.stageProgress === null;
    writeStatus();
}

function getPhaseBIteration(index) {
    return state.workload.phaseB.iterations[Math.max(0, Math.min(
        state.workload.phaseB.iterations.length - 1,
        index - 1
    ))];
}

function parseDrillLine(line) {
    const text = cleanLine(line);
    if (!text) return;

    let match = text.match(/\[Drills\] Generating (\d+) (?:HARD|MIXED|EASY|standard) drills with (\d+) workers/i);
    if (match) {
        state.workload.drills.status = 'running';
        state.workload.drills.count = Number(match[1]);
        addEvent('info', `开始生成 ${match[1]} 道高难度题，使用 ${match[2]} 个 worker`, 'drills');
        return;
    }

    match = text.match(/\[Drills\] Saved (\d+) drills \(baselineCleared=(\d+)\/\d+\) to .+ in ([\d.]+)s/i);
    if (match) {
        state.workload.drills.status = 'completed';
        state.workload.drills.generated = Number(match[1]);
        state.workload.drills.baselineCleared = Number(match[2]);
        state.workload.drills.elapsedSeconds = Number(match[3]);
        addEvent('success', `题库生成完成：${match[1]} 道，基线可直接清台 ${match[2]} 道`, 'drills');
    }
}

function parseTrainLine(line) {
    const text = cleanLine(line);
    if (!text) return;

    let match = text.match(/Phase A: CMA-ES Parameter Evolution/i);
    if (match) {
        state.workload.phaseA.status = 'running';
        addEvent('info', '进入阶段 A：CMA-ES 参数进化', 'phaseA-generation');
        return;
    }

    match = text.match(/\[CMA-ES\] Using (\d+) midgame drills, popSize=(\d+), gens=(\d+), workers=(\d+)/i);
    if (match) {
        state.workload.phaseA.totalGenerations = Number(match[3]);
        addEvent('info', `阶段 A 配置：${match[1]} 道题，种群 ${match[2]}，${match[3]} 代`, 'phaseA-generation');
        return;
    }

    match = text.match(/\[CMA-ES\] Baseline champion on drills: fitness=([\d.-]+), clearRate=([\d.]+)%, avgPotted=([\d.]+), foulRate=([\d.]+)%(?:, cleanDirect=([\d.]+)%, fluke=([\d.]+)%)?/i);
    if (match) {
        state.workload.phaseA.baseline = {
            fitness: Number(match[1]),
            clearRate: Number(match[2]),
            avgPotted: Number(match[3]),
            foulRate: Number(match[4]),
            cleanDirectRate: match[5] !== undefined ? Number(match[5]) : null,
            flukeRate: match[6] !== undefined ? Number(match[6]) : null
        };
        addEvent('info', `冠军基线：fitness ${match[1]}，清台率 ${match[2]}%，犯规率 ${match[4]}%${match[5] !== undefined ? `，干净直球 ${match[5]}%，蒙进 ${match[6]}%` : ''}`, 'phaseA-generation');
        return;
    }

    match = text.match(/\[CMA-ES\] Gen (\d+)\/(\d+) \(([\d.]+)s\) \| best=([\d.-]+) \(clear=([\d.]+)%, pot=([\d.]+)\) \| overall=([\d.-]+) \(g(\d+)\) \| sigma=([\d.]+)(?: \| clean=([\d.]+)% fluke=([\d.]+)%)?/i);
    if (match) {
        const gen = Number(match[1]);
        const total = Number(match[2]);
        const row = {
            gen,
            elapsedSeconds: Number(match[3]),
            genBestFitness: Number(match[4]),
            clearRate: Number(match[5]),
            avgPotted: Number(match[6]),
            overallBestFitness: Number(match[7]),
            overallBestGeneration: Number(match[8]),
            sigma: Number(match[9]),
            cleanDirectRate: match[10] !== undefined ? Number(match[10]) : null,
            flukeRate: match[11] !== undefined ? Number(match[11]) : null
        };
        const history = state.workload.phaseA.history;
        const existing = history.find(item => item.gen === gen);
        if (existing) Object.assign(existing, row);
        else history.push(row);
        history.sort((a, b) => a.gen - b.gen);
        state.workload.phaseA.currentGeneration = gen;
        state.workload.phaseA.completedGenerations = gen;
        state.workload.phaseA.totalGenerations = total;
        state.progress.stage = Math.round((gen / total) * 1000) / 10;
        state.progress.stageIndeterminate = false;
        addEvent('success', `CMA-ES 第 ${gen}/${total} 代完成：本代 fitness ${match[4]}，历史最佳 ${match[7]}（第 ${match[8]} 代）`, 'phaseA-generation');
        return;
    }

    match = text.match(/\[CMA-ES\] Running Arena Gate: (\d+) paired games vs current champion \(promote >= ([\d.]+)%/i);
    if (match) {
        state.workload.phaseA.arena = {
            total: Number(match[1]),
            progress: 0,
            winRate: null,
            promoted: null
        };
        state.workload.phaseA.arenaProgress = 0;
        setStage(
            'phaseA-arena',
            '阶段 A · 门禁评估',
            `评估 ${match[1]} 局镜像对局，晋级门槛 ${match[2]}%`,
            { stageProgress: 0 }
        );
        addEvent('info', `阶段 A 门禁开始：${match[1]} 局，门槛 ${match[2]}%`, 'phaseA-arena');
        return;
    }

    match = text.match(/^\[Arena\] (?:progress )?(\d+)\/(\d+)/i);
    if (match) {
        const done = Number(match[1]);
        const total = Number(match[2]);
        if (state.workload.phaseA.arena) {
            state.workload.phaseA.arena.progress = Math.min(1, done / total);
            state.workload.phaseA.arenaProgress = Math.min(1, done / total);
            state.progress.stage = Math.round((done / total) * 1000) / 10;
            state.progress.stageIndeterminate = false;
        }
        return;
    }

    match = text.match(/\[Arena\] Result: challenger (\d+)W - (?:champion )?(\d+)L - (\d+)D \(winRate=([\d.]+)% ± ([\d.]+)%\)/i);
    if (match) {
        const arena = state.workload.phaseA.arena || { total: CONFIG.arenaGames };
        arena.challengerWins = Number(match[1]);
        arena.championWins = Number(match[2]);
        arena.draws = Number(match[3]);
        arena.winRate = Number(match[4]);
        arena.ci95 = Number(match[5]);
        arena.progress = 1;
        state.workload.phaseA.arena = arena;
        state.workload.phaseA.arenaProgress = 1;
        addEvent('info', `阶段 A 门禁结果：${match[1]} 胜 ${match[2]} 负 ${match[3]} 平，胜率 ${match[4]}%`, 'phaseA-arena');
        return;
    }

    if (/\[Arena\] PROMOTED new champion/i.test(text)) {
        state.workload.phaseA.promoted = true;
        if (state.workload.phaseA.arena) state.workload.phaseA.arena.promoted = true;
        state.workload.phaseA.status = 'completed';
        state.cycle.promotions = (state.cycle.promotions || 0) + 1;
        addEvent('success', '阶段 A 新参数通过门禁，已晋级为冠军', 'phaseA-arena');
        return;
    }
    if (/\[Arena\] Kept existing champion/i.test(text)) {
        state.workload.phaseA.promoted = false;
        if (state.workload.phaseA.arena) state.workload.phaseA.arena.promoted = false;
        state.workload.phaseA.status = 'completed';
        addEvent('warning', '阶段 A 候选未通过门禁，保留原冠军', 'phaseA-arena');
        return;
    }
    if (/\[CMA-ES\] No candidate beat baseline on drills; skipping Arena/i.test(text)) {
        state.workload.phaseA.status = 'completed';
        state.workload.phaseA.promoted = false;
        state.workload.phaseA.arena = {
            total: 0,
            progress: 1,
            winRate: null,
            promoted: false,
            skipped: true
        };
        state.workload.phaseA.arenaProgress = 1;
        addEvent('warning', '没有候选超过基线，阶段 A 跳过竞技场门禁', 'phaseA');
        return;
    }

    match = text.match(/Phase B Iteration (\d+)\/(\d+): Self-Play -> Value Net -> Arena/i);
    if (match) {
        const iteration = Number(match[1]);
        const total = Number(match[2]);
        state.workload.phaseB.status = 'running';
        state.workload.phaseB.currentIteration = iteration;
        state.workload.phaseB.totalIterations = total;
        const item = getPhaseBIteration(iteration);
        item.status = 'running';
        setStage(
            `phaseB-${iteration}-collect`,
            `阶段 B${iteration} · 自对弈采样`,
            '正在生成价值网络训练数据',
            { stageProgress: 0 }
        );
        addEvent('info', `进入阶段 B 第 ${iteration}/${total} 轮：自对弈采样`, `phaseB-${iteration}-collect`);
        return;
    }

    match = text.match(/\[Phase B\.(\d+) Collect\] (\d+)\/(\d+)/i);
    if (match) {
        const iteration = Number(match[1]);
        const done = Number(match[2]);
        const total = Number(match[3]);
        const item = getPhaseBIteration(iteration);
        item.collect.done = done;
        item.collect.total = total;
        item.collect.progress = Math.min(1, done / total);
        state.progress.stage = Math.round((done / total) * 1000) / 10;
        state.progress.stageIndeterminate = false;
        return;
    }

    match = text.match(/Collected (\d+) samples from (\d+)\/(\d+) games/i);
    if (match) {
        const iteration = state.workload.phaseB.currentIteration;
        const item = getPhaseBIteration(iteration);
        item.collect.progress = 1;
        item.collect.samples = Number(match[1]);
        item.collect.decisiveGames = Number(match[2]);
        item.collect.total = Number(match[3]);
        addEvent('info', `阶段 B${iteration} 采样完成：${match[1]} 个样本，来自 ${match[2]}/${match[3]} 个有效对局`, `phaseB-${iteration}-collect`);
        return;
    }

    match = text.match(/\[Phase B\.(\d+)\] Trainer output:/i);
    if (match) {
        const iteration = Number(match[1]);
        const item = getPhaseBIteration(iteration);
        item.trainer.status = 'running';
        setStage(
            `phaseB-${iteration}-trainer`,
            `阶段 B${iteration} · 价值网络训练`,
            'NumPy MLP 正在训练并导出 JSON',
            { stageProgress: null }
        );
        addEvent('info', `阶段 B${iteration} 开始训练价值网络`, `phaseB-${iteration}-trainer`);
        return;
    }

    match = text.match(/"bestEpoch":\s*(\d+)/);
    if (match) {
        const iteration = state.workload.phaseB.currentIteration;
        const item = getPhaseBIteration(iteration);
        item.trainer.metrics = item.trainer.metrics || {};
        item.trainer.metrics.bestEpoch = Number(match[1]);
        return;
    }
    match = text.match(/"valAcc":\s*([\d.]+)/);
    if (match) {
        const iteration = state.workload.phaseB.currentIteration;
        const item = getPhaseBIteration(iteration);
        item.trainer.metrics = item.trainer.metrics || {};
        item.trainer.metrics.valAcc = Number(match[1]);
        return;
    }
    match = text.match(/"valAuc":\s*([\d.]+)/);
    if (match) {
        const iteration = state.workload.phaseB.currentIteration;
        const item = getPhaseBIteration(iteration);
        item.trainer.metrics = item.trainer.metrics || {};
        item.trainer.metrics.valAuc = Number(match[1]);
        item.trainer.status = 'completed';
        addEvent('success', `阶段 B${iteration} 价值网络训练完成：验证准确率 ${(item.trainer.metrics.valAcc * 100).toFixed(1)}%，AUC ${match[1]}`, `phaseB-${iteration}-trainer`);
        return;
    }

    match = text.match(/\[Phase B\.(\d+)\] Running Arena Gate \(([\d.]+) games, promote >= ([\d.]+)%/i);
    if (match) {
        const iteration = Number(match[1]);
        const total = Number(match[2]);
        const item = getPhaseBIteration(iteration);
        item.trainer.status = 'completed';
        item.arena.total = total;
        item.arena.progress = 0;
        setStage(
            `phaseB-${iteration}-arena`,
            `阶段 B${iteration} · 价值网络门禁`,
            `候选模型 vs 当前冠军，晋级门槛 ${match[3]}%`,
            { stageProgress: 0 }
        );
        addEvent('info', `阶段 B${iteration} 门禁开始：${total} 局，门槛 ${match[3]}%`, `phaseB-${iteration}-arena`);
        return;
    }

    match = text.match(/Phase B\.(\d+) Arena\] (\d+)\/(\d+)/i);
    if (match) {
        const iteration = Number(match[1]);
        const done = Number(match[2]);
        const total = Number(match[3]);
        const item = getPhaseBIteration(iteration);
        item.arena.done = done;
        item.arena.total = total;
        item.arena.progress = Math.min(1, done / total);
        state.progress.stage = Math.round((done / total) * 1000) / 10;
        state.progress.stageIndeterminate = false;
        return;
    }

    match = text.match(/\[Phase B\.(\d+) Arena\] (\d+)W - (\d+)L - (\d+)D \(winRate=([\d.]+)% ± ([\d.]+)%\)/i);
    if (match) {
        const iteration = Number(match[1]);
        const item = getPhaseBIteration(iteration);
        item.arena.challengerWins = Number(match[2]);
        item.arena.championWins = Number(match[3]);
        item.arena.draws = Number(match[4]);
        item.arena.winRate = Number(match[5]);
        item.arena.ci95 = Number(match[6]);
        item.arena.progress = 1;
        addEvent('info', `阶段 B${iteration} 门禁结果：${match[2]} 胜 ${match[3]} 负 ${match[4]} 平，胜率 ${match[5]}%`, `phaseB-${iteration}-arena`);
        return;
    }

    match = text.match(/\[Phase B\.(\d+)\] PROMOTED new value model/i);
    if (match) {
        const iteration = Number(match[1]);
        const item = getPhaseBIteration(iteration);
        item.arena.promoted = true;
        item.status = 'completed';
        state.cycle.promotions = (state.cycle.promotions || 0) + 1;
        addEvent('success', `阶段 B${iteration} 新价值网络通过门禁并晋级`, `phaseB-${iteration}-arena`);
        return;
    }
    match = text.match(/\[Phase B\.(\d+)\] Kept previous champion model/i);
    if (match) {
        const iteration = Number(match[1]);
        const item = getPhaseBIteration(iteration);
        item.arena.promoted = false;
        item.status = 'completed';
        addEvent('warning', `阶段 B${iteration} 候选模型未通过门禁，保留旧模型`, `phaseB-${iteration}-arena`);
    }
}

function attachOutputParser(stream, streamName, parser) {
    if (!stream) return;
    stream.setEncoding('utf8');
    let buffer = '';
    const processText = (chunk) => {
        buffer += chunk;
        const parts = buffer.split(/\r\n|\n|\r/);
        buffer = parts.pop();
        for (const part of parts) {
            const line = cleanLine(part);
            if (!line) continue;
            addLog(`[${streamName}] ${line}`);
            parser(line);
        }
    };
    stream.on('data', processText);
    stream.on('end', () => {
        const line = cleanLine(buffer);
        if (line) {
            addLog(`[${streamName}] ${line}`);
            parser(line);
        }
        buffer = '';
    });
}

function runNode(script, args, parser, childName) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [script, ...args], {
            cwd: ROOT,
            env: { ...process.env, FORCE_COLOR: '0' },
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });
        activeChild = child;
        state.process.childPid = child.pid || null;
        state.process.childName = childName;
        attachOutputParser(child.stdout, 'stdout', parser);
        attachOutputParser(child.stderr, 'stderr', parser);

        child.on('error', reject);
        child.on('close', (code, signal) => {
            activeChild = null;
            state.process.childPid = null;
            state.process.childName = null;
            state.process.exitCode = code;
            writeStatus();
            if (code === 0) resolve();
            else reject(new Error(`${childName} exited with code ${code}${signal ? ` (${signal})` : ''}`));
        });
    });
}

function removeIfExists(p) {
    try {
        if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (ignored) {}
}

async function runAuditJson(outFile, includeModel, label) {
    const modelBestPath = path.join(TRAINING_DIR, 'models', 'value_net.json');
    const auditArgs = [
        '--games', '60',
        '--seed', '10000',
        '--workers', String(CONFIG.workers),
        '--out', outFile
    ];
    if (includeModel && fs.existsSync(modelBestPath)) {
        auditArgs.push('--model', modelBestPath);
    }
    await runNode(
        path.join(TRAINING_DIR, 'audit_human_style.cjs'),
        auditArgs,
        () => {},
        label || '拟人风格审计'
    );
    return JSON.parse(fs.readFileSync(outFile, 'utf8'));
}

async function main() {
    addEvent('info', `训练总控启动（共 ${CONFIG.cycles} 轮${CONFIG.maxHours > 0 ? `，上限 ${CONFIG.maxHours}h` : ''}）`, 'starting');
    writeStatus();

    const bestParamsPath = path.join(TRAINING_DIR, 'params', 'best.json');
    const modelBestPath = path.join(TRAINING_DIR, 'models', 'value_net.json');
    const initialHumanBestPath = path.join(LOGS_DIR, 'initial_human_best.json');
    const verifiedSnapshotPath = path.join(LOGS_DIR, 'verified_champion_snapshot.json');
    const datasetPath = path.join(TRAINING_DIR, 'data', 'selfplay_dataset.jsonl');

    const initialHumanBestParams = JSON.parse(fs.readFileSync(bestParamsPath, 'utf8'));
    const initialHumanBestModel = fs.existsSync(modelBestPath)
        ? JSON.parse(fs.readFileSync(modelBestPath, 'utf8'))
        : null;
    let verifiedSnapshot = { params: initialHumanBestParams, model: initialHumanBestModel };
    try {
        fs.writeFileSync(initialHumanBestPath, JSON.stringify(initialHumanBestParams, null, 2) + '\n', 'utf8');
        fs.writeFileSync(verifiedSnapshotPath, JSON.stringify(verifiedSnapshot, null, 2) + '\n', 'utf8');
    } catch (ignored) {}

    if (CONFIG.freshDataset && fs.existsSync(datasetPath)) {
        const bakPath = path.join(TRAINING_DIR, 'data', 'selfplay_dataset.pre_human.bak');
        try {
            if (!fs.existsSync(bakPath)) fs.copyFileSync(datasetPath, bakPath);
            fs.unlinkSync(datasetPath);
            addEvent('info', '已归档旧版自对弈数据集，将基于新拟人策略从零采样价值网络数据', 'starting');
        } catch (ignored) {}
    }

    if (MULTI_CYCLE) {
        setStage('initial-audit', '初始拟人基线审计', '运行 60 局检验轨迹过滤初始干净度', { stageProgress: null });
        const initAuditPath = path.join(LOGS_DIR, 'style_audit_initial.json');
        state.initialAudit = await runAuditJson(initAuditPath, fs.existsSync(modelBestPath), '初始拟人审计');
        state.latestAudit = state.initialAudit;
        completedPriorUnits = 1;
        addEvent('success', `初始审计完成：干净直球 ${state.initialAudit.cleanDirectPct}% · 一库翻袋 ${state.initialAudit.cleanBankPct}% · 离谱蒙进 ${state.initialAudit.flukePct}%`, 'initial-audit');
        writeStatus();
    }

    const resumeMode = cliArgs.includes('--resume');
    const forceDrills = cliArgs.includes('--regen-drills');
    const drillsPath = path.join(TRAINING_DIR, 'drills', 'midgame_drills.json');
    let prevPromotions = state.cycle.promotions || 0;

    for (let cycle = 1; cycle <= CONFIG.cycles; cycle++) {
        if (softDeadlineTriggered) {
            addEvent('warning', `达到预设最长训练时间 (${CONFIG.maxHours}h)，提前安全结束后续轮次`, 'complete');
            break;
        }
        state.cycle.current = cycle;
        if (cycle > 1) {
            state.workload = createEmptyWorkload();
        }
        removeIfExists(PAUSE_FLAG_PATH);
        removeIfExists(CMAES_CKPT_PATH);
        removeIfExists(LOOP_CKPT_PATH);

        const cmaSigma = cycle === 1 ? '0.55' : '0.38';
        if (CONFIG.skipPhaseA) {
            state.workload.drills.status = 'skipped';
            state.workload.phaseA.status = 'skipped';
            setStage(
                'phaseB-1-collect',
                '准备启动快速阶段 B 价值网络训练',
                `跳过阶段 A，直接进行 ${CONFIG.phaseBIterations} 轮价值网络采样、训练与双门禁验收`,
                { stageProgress: 0 }
            );
            addEvent('info', `跳过题库与阶段 A，直接启动阶段 B（${CONFIG.phaseBIterations} 轮）`, 'phaseB-1-collect');
        } else {
            setStage(
                'drills',
                '高难度题库生成',
                `生成 ${CONFIG.drillCount} 道分层题库（种子 ${8000 + cycle * 1000}），使用 ${CONFIG.workers} 个 worker`,
                { stageProgress: null }
            );
            state.workload.drills.status = 'running';
            writeStatus();

            let existingDrills = null;
            if (cycle === 1 && !forceDrills && fs.existsSync(drillsPath)) {
                try {
                    const parsed = JSON.parse(fs.readFileSync(drillsPath, 'utf8'));
                    if (Array.isArray(parsed.drills) && parsed.drills.length >= CONFIG.drillCount) {
                        existingDrills = parsed.drills;
                    }
                } catch (ignored) {}
            }

            if (existingDrills) {
                state.workload.drills.status = 'completed';
                state.workload.drills.generated = existingDrills.length;
                state.workload.drills.baselineCleared = existingDrills.filter(d => d.baselineCleared).length;
                addEvent('info', `复用已有 ${existingDrills.length} 道高难度题库（跳过重生成）`, 'drills');
                writeStatus();
            } else {
                await runNode(
                    path.join(TRAINING_DIR, 'drills', 'generate_drills.cjs'),
                    ['--count', String(CONFIG.drillCount), '--seed', String(8000 + cycle * 1000), '--workers', String(CONFIG.workers)],
                    parseDrillLine,
                    `题库生成(轮${cycle})`
                );
                if (state.workload.drills.status !== 'completed') {
                    state.workload.drills.status = 'completed';
                    writeStatus();
                }
            }

            state.workload.phaseA.status = 'running';
            setStage(
                'phaseA-generation',
                '阶段 A · CMA-ES',
                (cycle === 1 && resumeMode) ? '从断点继续参数进化' : `准备进行 ${CONFIG.cmaGens} 代参数进化 (sigma=${cmaSigma})`,
                { stageProgress: 0 }
            );
        }

        const baseSeed = CONFIG.skipPhaseA ? 3026 : 2026;
        const loopArgs = [
            '--cma-gens', String(CONFIG.cmaGens),
            '--cma-pop', String(CONFIG.cmaPop),
            '--cma-sigma', cmaSigma,
            '--drills', String(CONFIG.drillsPerGeneration),
            '--iters', String(CONFIG.phaseBIterations),
            '--collect-games', String(CONFIG.collectGames),
            '--arena-games', String(CONFIG.arenaGames),
            '--threshold', String(CONFIG.threshold),
            '--seed', String(baseSeed + (cycle - 1) * 137),
            '--workers', String(CONFIG.workers)
        ];
        if (CONFIG.skipPhaseA) loopArgs.push('--skip-phase-a');
        if (CONFIG.humanNoise) loopArgs.push('--human-noise');
        if (cycle === 1 && resumeMode) loopArgs.push('--resume');

        await runNode(
            path.join(TRAINING_DIR, 'train_loop.cjs'),
            loopArgs,
            parseTrainLine,
            `自训练循环(轮${cycle})`
        );

        let anchorWinRatePct = null;
        let rolledBack = false;
        const cyclePromotions = (state.cycle.promotions || 0) - prevPromotions;
        if (cyclePromotions > 0) {
            setStage('final-audit', '胜率锚点回归校验', '运行 80 局精确物理对抗初始基线，确保胜率零退化', { stageProgress: null });
            const curBestParams = JSON.parse(fs.readFileSync(bestParamsPath, 'utf8'));
            const curBestModel = fs.existsSync(modelBestPath) ? JSON.parse(fs.readFileSync(modelBestPath, 'utf8')) : null;
            const anchorGuard = await evaluateArena(
                { params: curBestParams, valueModel: curBestModel },
                { params: initialHumanBestParams, valueModel: initialHumanBestModel },
                {
                    games: 80,
                    workers: CONFIG.workers,
                    humanNoise: false,
                    enforceStyleGate: true,
                    promoteMode: 'raw',
                    promoteThreshold: 0.50,
                    seedBase: 60000 + cycle * 1000,
                    logGames: false
                }
            );
            anchorWinRatePct = Math.round(anchorGuard.winRate * 1000) / 10;
            const flukeBad = anchorGuard.challengerStyle && anchorGuard.challengerStyle.potShots > 0 && anchorGuard.challengerStyle.flukeRate > 0.02;
            if (anchorGuard.winRate < 0.50 || flukeBad) {
                rolledBack = true;
                fs.writeFileSync(bestParamsPath, JSON.stringify(verifiedSnapshot.params, null, 2) + '\n', 'utf8');
                if (verifiedSnapshot.model) {
                    fs.writeFileSync(modelBestPath, JSON.stringify(verifiedSnapshot.model, null, 2) + '\n', 'utf8');
                } else {
                    removeIfExists(modelBestPath);
                }
                addEvent('warning', `第 ${cycle} 轮基线回归校验未达标 (${anchorWinRatePct}%)，已回滚至上一验证冠军，确保胜率不退化`, 'final-audit');
            } else {
                verifiedSnapshot = { params: curBestParams, model: curBestModel };
                try { fs.writeFileSync(verifiedSnapshotPath, JSON.stringify(verifiedSnapshot, null, 2) + '\n', 'utf8'); } catch (ignored) {}
                addEvent('success', `第 ${cycle} 轮胜率锚点校验通过：对初始基线精确胜率 ${anchorWinRatePct}%`, 'final-audit');
            }
        }
        prevPromotions = state.cycle.promotions || 0;

        const bakeRes = applyBest({ includeModel: fs.existsSync(modelBestPath) });
        addEvent('success', `第 ${cycle}/${CONFIG.cycles} 轮已回写 eight_ball_auto.js (params=${bakeRes.paramsCount}, withModel=${bakeRes.embeddedModel})`, 'complete');

        if (MULTI_CYCLE || state.cycle.promotions > 0) {
            setStage('final-audit', '轮次风格审计', '运行 60 局检验本轮进化后的路线干净度', { stageProgress: null });
            const cycleAudit = await runAuditJson(path.join(LOGS_DIR, 'style_audit_after.json'), fs.existsSync(modelBestPath), `风格审计(轮${cycle})`);
            state.latestAudit = cycleAudit;
            const cycleRecord = {
                cycle,
                finishedAt: new Date().toISOString(),
                phaseAPromoted: state.workload.phaseA.promoted,
                phaseAWinRate: state.workload.phaseA.arena ? state.workload.phaseA.arena.winRate : null,
                anchorWinRatePct,
                rolledBack,
                audit: cycleAudit
            };
            state.cycleHistory.push(cycleRecord);
            fs.appendFileSync(path.join(LOGS_DIR, 'overnight_cycles.jsonl'), JSON.stringify(cycleRecord) + '\n', 'utf8');
            addEvent('success', `第 ${cycle} 轮审计：干净直球 ${cycleAudit.cleanDirectPct}% · 一库翻袋 ${cycleAudit.cleanBankPct}% · 离谱蒙进 ${cycleAudit.flukePct}%`, 'final-audit');
            completedPriorUnits = (MULTI_CYCLE ? 1 : 0) + cycle * UNITS_PER_CYCLE;
            writeStatus();
        }
    }

    removeIfExists(PAUSE_FLAG_PATH);
    const finalBake = applyBest({ includeModel: fs.existsSync(modelBestPath) });
    addEvent('success', `最终已回写最优参数至 eight_ball_auto.js (params=${finalBake.paramsCount}, withModel=${finalBake.embeddedModel})`, 'complete');

    const preHumanBestPath = path.join(TRAINING_DIR, 'logs', 'pre_human_best.json');
    if (MULTI_CYCLE && fs.existsSync(preHumanBestPath)) {
        setStage('final-audit', '最终双模对抗验收', '运行 60 局精确物理 + 60 局拟人微误差对抗原版冠军', { stageProgress: null });
        const bestParams = JSON.parse(fs.readFileSync(bestParamsPath, 'utf8'));
        const preParams = JSON.parse(fs.readFileSync(preHumanBestPath, 'utf8'));
        const curModel = fs.existsSync(modelBestPath) ? JSON.parse(fs.readFileSync(modelBestPath, 'utf8')) : null;
        const h2hDet = await evaluateArena(
            { params: bestParams, valueModel: curModel },
            { params: preParams, valueModel: null },
            { games: 60, workers: CONFIG.workers, humanNoise: false, logGames: false, seedBase: 70000 }
        );
        const h2hNoisy = await evaluateArena(
            { params: bestParams, valueModel: curModel },
            { params: preParams, valueModel: null },
            { games: 60, workers: CONFIG.workers, humanNoise: true, logGames: false, seedBase: 75000 }
        );
        const beforeAuditPath = path.join(LOGS_DIR, 'style_audit_before.json');
        const beforeAudit = fs.existsSync(beforeAuditPath) ? JSON.parse(fs.readFileSync(beforeAuditPath, 'utf8')) : null;
        const summary = {
            finishedAt: new Date().toISOString(),
            cyclesCompleted: state.cycleHistory.length,
            promotions: state.cycle.promotions,
            beforeAudit,
            initialPostFilterAudit: state.initialAudit,
            finalAudit: state.latestAudit,
            cycleHistory: state.cycleHistory,
            headToHeadDeterministic: h2hDet,
            headToHeadVsPreHuman: h2hNoisy
        };
        fs.writeFileSync(path.join(LOGS_DIR, 'overnight_summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
        state.finalComparison = {
            detWinRatePct: Math.round(h2hDet.winRate * 1000) / 10,
            detWins: h2hDet.challengerWins,
            detLosses: h2hDet.championWins,
            detDraws: h2hDet.draws,
            winRatePct: Math.round(h2hNoisy.winRate * 1000) / 10,
            wins: h2hNoisy.challengerWins,
            losses: h2hNoisy.championWins,
            draws: h2hNoisy.draws,
            challengerStyle: h2hNoisy.challengerStyle,
            championStyle: h2hNoisy.championStyle
        };
        addEvent('success', `新版 vs 原版 60 局精确物理胜率：${h2hDet.challengerWins}W-${h2hDet.championWins}L-${h2hDet.draws}D (${state.finalComparison.detWinRatePct}%)`, 'complete');
        addEvent('success', `新版 vs 原版 60 局拟人微误差胜率：${h2hNoisy.challengerWins}W-${h2hNoisy.championWins}L-${h2hNoisy.draws}D (${state.finalComparison.winRatePct}%)`, 'complete');
    }

    finishing = true;
    state.status = 'completed';
    state.finishedAt = new Date().toISOString();
    state.currentStage = 'complete';
    state.currentStageLabel = '训练完成';
    state.detail = `${CONFIG.cycles} 轮长周期进化与最终验收全部完成`;
    state.statusMessage = '全部训练流程完成';
    state.progress.overall = 100;
    state.progress.completedUnits = TOTAL_UNITS;
    state.progress.stage = 100;
    state.progress.stageIndeterminate = false;
    state.etaSeconds = 0;
    if (state.workload.phaseA.status !== 'completed') state.workload.phaseA.status = 'completed';
    state.workload.phaseB.status = 'completed';
    for (const item of state.workload.phaseB.iterations) {
        item.collect.progress = 1;
        if (item.trainer.status !== 'completed') item.trainer.status = 'completed';
        if (item.arena.promoted === null) item.arena.promoted = false;
        item.arena.progress = 1;
        item.status = 'completed';
    }
    addEvent('success', '全部长周期自训练与回写流程完成', 'complete');
    writeStatus();
}

function shutdownFromSignal(signal) {
    if (finishing) return;
    finishing = true;
    state.status = 'stopped';
    state.finishedAt = new Date().toISOString();
    state.statusMessage = `训练被 ${signal} 停止`;
    state.currentStageLabel = '训练已停止';
    state.detail = `收到 ${signal}，正在结束子进程`;
    addEvent('error', `训练被 ${signal} 停止`, state.currentStage);
    writeStatus();
    if (activeChild && !activeChild.killed) activeChild.kill();
}

process.on('SIGINT', () => shutdownFromSignal('SIGINT'));
process.on('SIGTERM', () => shutdownFromSignal('SIGTERM'));

writeTimer = setInterval(() => {
    if (!softDeadlineTriggered && CONFIG.maxHours > 0) {
        const elapsedHrs = (Date.now() - startedAt.getTime()) / 3600000;
        if (elapsedHrs >= CONFIG.maxHours) {
            softDeadlineTriggered = true;
            try {
                fs.writeFileSync(PAUSE_FLAG_PATH, `soft-deadline reached at ${new Date().toISOString()}\n`, 'utf8');
            } catch (ignored) {}
            addEvent('warning', '已达到预设最大训练时长，当前小节完成后自动进入收尾验收与回写', state.currentStage);
        }
    }
    writeStatus();
}, 3000);

main()
    .catch((error) => {
        if (finishing && state.status === 'stopped') return;
        finishing = true;
        state.status = 'failed';
        state.finishedAt = new Date().toISOString();
        state.currentStageLabel = '训练失败';
        state.statusMessage = error && error.message ? error.message : String(error);
        state.detail = '查看下方最近日志定位失败原因';
        addEvent('error', state.statusMessage, state.currentStage);
        writeStatus();
        process.exitCode = 1;
    })
    .finally(() => {
        if (writeTimer) clearInterval(writeTimer);
        writeStatus();
        try {
            fs.unlinkSync(PIPELINE_PID_PATH);
        } catch {
            // PID file may already be gone.
        }
    });
