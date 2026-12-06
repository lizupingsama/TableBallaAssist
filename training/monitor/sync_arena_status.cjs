'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LOGS_DIR = path.resolve(__dirname, '..', 'logs');
const ARENA_LOG = path.join(LOGS_DIR, 'arena_games.jsonl');
const STATUS_PATH = path.join(LOGS_DIR, 'training_status.json');

const startedAt = Date.now();

function syncOnce() {
    if (!fs.existsSync(ARENA_LOG)) return false;
    const raw = fs.readFileSync(ARENA_LOG, 'utf8').trim();
    if (!raw) return false;
    const rows = raw.split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    if (!rows.length) return false;

    const last = rows[rows.length - 1];
    const done = last.done || rows.length;
    const total = last.total || 400;
    const pct = Math.round((done / total) * 1000) / 10;
    const elapsedSec = Math.max(1, (Date.now() - new Date(rows[0].ts).getTime()) / 1000);
    const etaSec = done < total ? Math.round((elapsedSec / done) * (total - done)) : 0;
    const finished = done >= total;

    const status = {
        schemaVersion: 1,
        runId: 'hard-break-arena',
        status: finished ? 'completed' : 'running',
        startedAt: rows[0].ts,
        updatedAt: new Date().toISOString(),
        finishedAt: finished ? last.ts : null,
        currentStage: finished ? 'complete' : 'phaseA-arena',
        currentStageLabel: finished ? '软冲球堆 400 局对抗完成' : `软冲球堆对抗 ${done}/${total}`,
        detail: `实时战绩 ${last.w}W - ${last.l}L - ${last.d}D (胜率 ${last.winRatePct.toFixed(1)}%) · 门槛 55.0%`,
        statusMessage: finished
            ? `最终胜率 ${last.winRatePct.toFixed(1)}% (${last.w}W-${last.l}L-${last.d}D)`
            : `进行中：${done}/${total} 局 · 实时胜率 ${last.winRatePct.toFixed(1)}%`,
        progress: {
            overall: pct,
            stage: pct,
            stageIndeterminate: false,
            completedUnits: done,
            totalUnits: total
        },
        etaSeconds: etaSec,
        config: {
            drillCount: 40,
            workers: 11,
            cmaGens: 12,
            cmaPop: 12,
            drillsPerGeneration: 32,
            phaseBIterations: 0,
            collectGames: 0,
            arenaGames: total,
            threshold: 0.55
        },
        workload: {
            drills: { status: 'completed', count: 40, generated: 40, elapsedSeconds: null, baselineCleared: 30 },
            phaseA: {
                status: finished ? 'completed' : 'running',
                currentGeneration: 12,
                completedGenerations: 12,
                totalGenerations: 12,
                baseline: { fitness: 10.214, clearRate: 71.9, avgPotted: 6.22, foulRate: 3.1 },
                history: [],
                arena: {
                    done,
                    total,
                    progress: done / total,
                    challengerWins: last.w,
                    championWins: last.l,
                    draws: last.d,
                    winRate: last.winRatePct,
                    promoted: finished ? (last.winRatePct >= 55) : null
                },
                promoted: finished ? (last.winRatePct >= 55) : null,
                arenaProgress: done / total
            },
            phaseB: {
                status: 'pending',
                currentIteration: 0,
                totalIterations: 0,
                iterations: []
            }
        },
        events: rows.slice(-12).map(r => ({
            ts: r.ts,
            level: r.outcome === 'W' ? 'success' : 'info',
            stage: 'phaseA-arena',
            message: `#${r.done}/${r.total} seed=${r.seed}(${r.seat}) -> ${r.outcome} (${r.shots}杆) | ${r.w}W-${r.l}L (${r.winRatePct.toFixed(1)}%)`
        })),
        logs: rows.slice(-60).map(r =>
            `[Arena] ${r.done}/${r.total} | seed=${r.seed}(${r.seat}) -> ${r.outcome} (${r.reason}, ${r.shots}杆) | 累计 ${r.w}W-${r.l}L-${r.d}D (${r.winRatePct.toFixed(1)}%)`
        )
    };

    try {
        fs.writeFileSync(STATUS_PATH, JSON.stringify(status, null, 2) + '\n', 'utf8');
    } catch (ignored) {}

    return finished;
}

if (syncOnce()) {
    process.exit(0);
}
const timer = setInterval(() => {
    if (syncOnce()) {
        clearInterval(timer);
        process.exit(0);
    }
}, 2000);
