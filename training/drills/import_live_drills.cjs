'use strict';

/**
 * Import live failed-runout drills exported from the phone into PC training drill banks.
 * Preserves exact board layout and cue attributes (maxPower, maxSpin, accuracy) so CMA-ES
 * and Arena reproduce the exact phone cue and table setup.
 *
 * Usage:
 *   node training/drills/import_live_drills.cjs --in exported.json
 *   node training/drills/import_live_drills.cjs --in exported.json --merge-midgame
 */
const fs = require('node:fs');
const path = require('node:path');

const DRILLS_DIR = __dirname;
const LIVE_OUT = path.join(DRILLS_DIR, 'live_drills.json');
const MIDGAME_PATH = path.join(DRILLS_DIR, 'midgame_drills.json');

function boardSig(balls) {
    return balls
        .map(b => `${b.number}:${Math.round(b.x * 5)},${Math.round(b.y * 5)}`)
        .sort()
        .join('|');
}

function normalizeDrill(raw, fallbackIdx) {
    if (!raw || !Array.isArray(raw.balls) || raw.balls.length < 3) {
        return null;
    }
    const balls = [];
    let hasCue = false;
    for (const b of raw.balls) {
        const num = Number(b.number);
        const x = Number(b.x);
        const y = Number(b.y);
        if (!Number.isInteger(num) || num < 0 || num > 15 || !Number.isFinite(x) || !Number.isFinite(y)) {
            continue;
        }
        if (num === 0) hasCue = true;
        balls.push({ number: num, x, y });
    }
    if (!hasCue || balls.length < 3) return null;

    const myGroup = Number.isInteger(raw.myGroup) ? raw.myGroup
        : (Array.isArray(raw.playerGroups) ? raw.playerGroups[0] : -1);
    const oppGroup = Number.isInteger(raw.oppGroup) ? raw.oppGroup
        : (myGroup === 1 ? 2 : (myGroup === 2 ? 1 : -1));
    const ruleState = Number.isInteger(raw.ruleState) ? raw.ruleState : (myGroup > 0 ? 2 : 1);

    const cueProps = raw.cueProps && typeof raw.cueProps === 'object' ? {
        maxPower: Number.isFinite(Number(raw.cueProps.maxPower)) ? Number(raw.cueProps.maxPower) : 900,
        maxSpin: Number.isFinite(Number(raw.cueProps.maxSpin)) ? Math.min(1, Math.max(0.05, Number(raw.cueProps.maxSpin))) : 1,
        ...(Number.isFinite(Number(raw.cueProps.accuracy)) ? { accuracy: Number(raw.cueProps.accuracy) } : {})
    } : null;

    return {
        id: raw.id || `live_${Date.now()}_${fallbackIdx}`,
        source: raw.source || 'live-mobile',
        capturedAt: raw.capturedAt || new Date().toISOString(),
        failReason: raw.failReason || 'failed-runout',
        baselineCleared: false,
        ruleState,
        playerInTurn: 0,
        playerGroups: [myGroup, oppGroup],
        myGroup,
        oppGroup,
        cueMovable: !!raw.cueMovable,
        nominatePocket: !!raw.nominatePocket,
        table: raw.table || { length: 246, width: 123, pocketRadius: 8, ballRadius: 3.52758375 },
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
        // Put real phone failed-runout drills near the front so CMA-ES prioritizes them
        merged.unshift(item);
        added++;
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, JSON.stringify({
        version: 2,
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
        const item = normalizeDrill(list[i], i);
        if (item) normalized.push(item);
    }
    const liveRes = mergeDrillsIntoFile(path.resolve(options.outPath || LIVE_OUT), normalized);
    let midgameRes = null;
    if (options.mergeMidgame) {
        midgameRes = mergeDrillsIntoFile(path.resolve(options.midgamePath || MIDGAME_PATH), normalized);
    }
    return { parsedCount: normalized.length, live: liveRes, midgame: midgameRes };
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    const inPath = getArg('--in', null);
    if (!inPath) {
        console.error('Usage: node training/drills/import_live_drills.cjs --in <exported.json> [--out training/drills/live_drills.json] [--merge-midgame]');
        process.exit(1);
    }
    const res = importLiveDrills(inPath, {
        outPath: getArg('--out', LIVE_OUT),
        mergeMidgame: args.includes('--merge-midgame')
    });
    console.log(JSON.stringify(res, null, 2));
}

module.exports = { importLiveDrills, normalizeDrill, boardSig };
