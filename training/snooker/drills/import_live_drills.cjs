'use strict';

/**
 * Import live failed-runout Snooker drills exported from the phone into PC training drill banks.
 * Preserves exact 22-ball board layout, ruleState, targetColorNum, scores, breaks, and cueProps.
 *
 * Usage:
 *   node training/snooker/drills/import_live_drills.cjs --in exported.json
 *   node training/snooker/drills/import_live_drills.cjs --in exported.json --merge-drills
 */
const fs = require('node:fs');
const path = require('node:path');

const DRILLS_DIR = __dirname;
const LIVE_OUT = path.join(DRILLS_DIR, 'live_drills.json');
const SNOOKER_DRILLS_PATH = path.join(DRILLS_DIR, 'snooker_drills.json');

function boardSig(balls) {
    return balls
        .map(b => `${b.number}:${Math.round(b.x * 5)},${Math.round(b.y * 5)}`)
        .sort()
        .join('|');
}

function normalizeSnookerDrill(raw, fallbackIdx) {
    if (!raw || !Array.isArray(raw.balls) || raw.balls.length < 3) {
        return null;
    }
    if (raw.gameMode && raw.gameMode !== 'snooker') {
        return null;
    }
    const balls = [];
    let hasCue = false;
    let redIdx = 1;
    for (const b of raw.balls) {
        const num = Number(b.number);
        const x = Number(b.x);
        const y = Number(b.y);
        if (!Number.isInteger(num) || num < 0 || num > 7 || !Number.isFinite(x) || !Number.isFinite(y)) {
            continue;
        }
        if (num === 0) hasCue = true;
        const cls = b.classification !== undefined
            ? Number(b.classification)
            : (num === 0 ? 0 : (num === 1 ? 1 : 2));
        let ballIndex = Number.isInteger(b.ballIndex) ? b.ballIndex : -1;
        if (ballIndex < 0) {
            if (num === 0) ballIndex = 0;
            else if (num === 1) ballIndex = Math.min(15, redIdx++);
            else ballIndex = 16 + (num - 2);
        }
        balls.push({ ballIndex, number: num, classification: cls, x, y });
    }
    if (!hasCue || balls.length < 3) return null;

    const redsLeft = balls.filter(b => b.number === 1).length;
    const ruleState = Number.isInteger(raw.ruleState) ? raw.ruleState : (redsLeft > 0 ? 1 : 3);
    const targetColorNum = Number.isInteger(raw.targetColorNum) ? raw.targetColorNum : (ruleState === 3 ? 2 : 0);

    const cueProps = raw.cueProps && typeof raw.cueProps === 'object' ? {
        maxPower: Number.isFinite(Number(raw.cueProps.maxPower)) ? Number(raw.cueProps.maxPower) : 350,
        maxSpin: Number.isFinite(Number(raw.cueProps.maxSpin)) ? Math.min(1, Math.max(0.05, Number(raw.cueProps.maxSpin))) : 1,
        ...(Number.isFinite(Number(raw.cueProps.accuracy)) ? { accuracy: Number(raw.cueProps.accuracy) } : {})
    } : null;

    const scores = Array.isArray(raw.scores) && raw.scores.length >= 2
        ? [Number(raw.scores[0]) || 0, Number(raw.scores[1]) || 0]
        : [0, 0];
    const myBreak = Number(raw.myBreak) || 0;

    return {
        id: raw.id || `live_snk_${Date.now()}_${fallbackIdx}`,
        gameMode: 'snooker',
        source: raw.source || 'live-mobile',
        capturedAt: raw.capturedAt || new Date().toISOString(),
        failReason: raw.failReason || 'failed-runout',
        tier: raw.tier || (redsLeft > 0 ? 'cluster' : 'endgame'),
        baselineCleared: false,
        ruleState,
        targetColorNum,
        playerInTurn: 0,
        scores,
        breaks: [myBreak, 0],
        myBreak,
        cueMovable: !!raw.cueMovable,
        table: raw.table || { length: 257, width: 127, pocketRadius: 8, ballRadius: 3.52758375 },
        cueProps,
        balls,
        sig: raw.sig || boardSig(balls)
    };
}

function mergeDrillsIntoFile(targetPath, incoming) {
    let existing = [];
    if (fs.existsSync(targetPath)) {
        const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
        existing = Array.isArray(parsed.drills) ? parsed.drills : (Array.isArray(parsed) ? parsed : []);
    }
    const seen = new Set(existing.map(d => d.sig || (Array.isArray(d.balls) ? boardSig(d.balls) : '')));
    let added = 0;
    const merged = existing.slice();
    for (const item of incoming) {
        if (seen.has(item.sig)) continue;
        seen.add(item.sig);
        merged.unshift(item);
        added++;
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, JSON.stringify({
        version: 1,
        gameMode: 'snooker',
        updatedAt: new Date().toISOString(),
        count: merged.length,
        drills: merged
    }, null, 2) + '\n', 'utf8');
    return { targetPath, total: merged.length, added };
}

function importLiveDrills(inputPath, options = {}) {
    const rawText = fs.readFileSync(path.resolve(inputPath), 'utf8').trim();
    const parsed = JSON.parse(rawText);
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.drills) ? parsed.drills : [parsed]);
    const normalized = [];
    for (let i = 0; i < list.length; i++) {
        const item = normalizeSnookerDrill(list[i], i);
        if (item) normalized.push(item);
    }
    const liveRes = mergeDrillsIntoFile(path.resolve(options.outPath || LIVE_OUT), normalized);
    let drillsRes = null;
    if (options.mergeDrills) {
        drillsRes = mergeDrillsIntoFile(path.resolve(options.drillsPath || SNOOKER_DRILLS_PATH), normalized);
    }
    return { parsedCount: normalized.length, live: liveRes, drills: drillsRes };
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    const inPath = getArg('--in', null);
    if (!inPath) {
        console.error('Usage: node training/snooker/drills/import_live_drills.cjs --in <exported.json> [--out training/snooker/drills/live_drills.json] [--merge-drills]');
        process.exit(1);
    }
    const res = importLiveDrills(inPath, {
        outPath: getArg('--out', LIVE_OUT),
        mergeDrills: args.includes('--merge-drills')
    });
    console.log(JSON.stringify(res, null, 2));
}

module.exports = { importLiveDrills, normalizeSnookerDrill, boardSig };
