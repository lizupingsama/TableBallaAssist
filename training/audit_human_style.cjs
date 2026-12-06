'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { createHeadlessEngine, createRng } = require('./env/eight_ball_env.cjs');
const { defaultWorkerCount } = require('./env/parallel_runner.cjs');

const WALL_SIDE_MAP = [0, 0, 3, 1, 1, 2];

function getBoundsRect(bounds) {
    const left = bounds.left !== undefined ? bounds.left : bounds.x;
    const top = bounds.top !== undefined ? bounds.top : bounds.y;
    const right = bounds.right !== undefined ? bounds.right : (left + bounds.width);
    const bottom = bounds.bottom !== undefined ? bounds.bottom : (top + bounds.height);
    return { left, right, top, bottom };
}

function cushionIndexForStraightRail(col, table) {
    if (!col || !col.point1 || !col.point2 || !table || !table.m_cTableCollisionBounds) return -1;
    const dx = col.point2.x - col.point1.x;
    const dy = col.point2.y - col.point1.y;
    if (dx * dx + dy * dy < 625) return -1; // skip pocket-jaw bevels
    const bounds = getBoundsRect(table.m_cTableCollisionBounds);
    const tol = 2.0;
    if (Math.abs(col.point1.y - bounds.top) < tol && Math.abs(col.point2.y - bounds.top) < tol) {
        return (col.point1.x + col.point2.x) * 0.5 < (bounds.left + bounds.right) * 0.5 ? 0 : 1;
    }
    if (Math.abs(col.point1.x - bounds.right) < tol && Math.abs(col.point2.x - bounds.right) < tol) {
        return 2;
    }
    if (Math.abs(col.point1.y - bounds.bottom) < tol && Math.abs(col.point2.y - bounds.bottom) < tol) {
        return (col.point1.x + col.point2.x) * 0.5 >= (bounds.left + bounds.right) * 0.5 ? 3 : 4;
    }
    if (Math.abs(col.point1.x - bounds.left) < tol && Math.abs(col.point2.x - bounds.left) < tol) {
        return 5;
    }
    return -1;
}

function analyzeTrajectory(sr, table) {
    if (table && table.__auto && typeof table.__auto.analyzeShotTrajectory === 'function') {
        return table.__auto.analyzeShotTrajectory(sr, table);
    }
    const cols = (sr && sr.collisions) || [];
    const ballRails = {};
    const chainState = {};
    const potDetails = {};
    let firstBallNum = -1;
    let cuePreHitRails = 0;

    for (let k = 0; k < cols.length; k++) {
        const ev = cols[k];
        const cur = ev && (ev.curCollision || ev);
        if (!cur) continue;

        if (ev.type === 4 || (cur.pocketIndex !== undefined && cur.ball)) {
            const pBall = cur.ball;
            const pNum = pBall ? pBall.number : -1;
            if (pNum > 0 && !potDetails[pNum]) {
                const rails = ballRails[pNum] || [];
                const st = chainState[pNum] || { kisses: 0, inheritedRails: 0, viaCueCarom: false, comboFrom: -1 };
                const lastRailIdx = rails.length ? rails[rails.length - 1] : -1;
                potDetails[pNum] = {
                    ownRails: rails.length,
                    totalRails: rails.length + st.inheritedRails,
                    lastWallSide: lastRailIdx >= 0 ? WALL_SIDE_MAP[lastRailIdx] : -1,
                    kisses: st.kisses,
                    viaCueCarom: st.viaCueCarom,
                    comboFrom: st.comboFrom,
                    cuePreHitRails
                };
            }
            continue;
        }

        if (ev.type === 2 || (cur.ballA && cur.ballB)) {
            const bA = cur.ballA;
            const bB = cur.ballB;
            if (!bA || !bB) continue;
            const nA = bA.number;
            const nB = bB.number;
            if (nA === 0 || nB === 0) {
                const objNum = nA === 0 ? nB : nA;
                if (objNum <= 0) continue;
                if (firstBallNum < 0) {
                    firstBallNum = objNum;
                    cuePreHitRails = ballRails[0] ? ballRails[0].length : 0;
                    chainState[objNum] = { kisses: 0, inheritedRails: 0, viaCueCarom: false, comboFrom: -1 };
                } else if (objNum === firstBallNum) {
                    if (chainState[objNum]) chainState[objNum].kisses += 1;
                } else {
                    if (!chainState[objNum]) {
                        chainState[objNum] = { kisses: 0, inheritedRails: 0, viaCueCarom: true, comboFrom: -1 };
                    } else {
                        chainState[objNum].kisses += 1;
                        chainState[objNum].viaCueCarom = true;
                    }
                }
            } else if (nA > 0 && nB > 0) {
                const stA = chainState[nA];
                const stB = chainState[nB];
                if (stA && !stB) {
                    chainState[nB] = {
                        kisses: stA.kisses + 1,
                        inheritedRails: (ballRails[nA] ? ballRails[nA].length : 0) + stA.inheritedRails,
                        viaCueCarom: stA.viaCueCarom,
                        comboFrom: nA
                    };
                    stA.kisses += 1;
                } else if (stB && !stA) {
                    chainState[nA] = {
                        kisses: stB.kisses + 1,
                        inheritedRails: (ballRails[nB] ? ballRails[nB].length : 0) + stB.inheritedRails,
                        viaCueCarom: stB.viaCueCarom,
                        comboFrom: nB
                    };
                    stB.kisses += 1;
                } else if (stA && stB) {
                    stA.kisses += 1;
                    stB.kisses += 1;
                }
            }
            continue;
        }

        if (cur.ball) {
            const rIdx = cushionIndexForStraightRail(cur, table);
            if (rIdx >= 0) {
                const bNum = cur.ball.number;
                if (!ballRails[bNum]) ballRails[bNum] = [];
                const arr = ballRails[bNum];
                if (arr.length === 0 || arr[arr.length - 1] !== rIdx) {
                    arr.push(rIdx);
                }
            }
        }
    }

    return { firstBallNum, cuePreHitRails, potDetails };
}

function classifyPotShot(rec, pottedOwnOrEight, traj) {
    if (!pottedOwnOrEight || pottedOwnOrEight.length === 0) return 'none';
    const targetBall = rec.primaryTargetBall !== undefined && rec.primaryTargetBall > 0
        ? rec.primaryTargetBall
        : (rec.targetBall !== undefined && rec.targetBall > 0 ? rec.targetBall : -1);
    const targetPocket = rec.primaryPocketIndex !== undefined && rec.primaryPocketIndex >= 0
        ? rec.primaryPocketIndex
        : (rec.nominatePocketIndex !== undefined && rec.nominatePocketIndex >= 0 ? rec.nominatePocketIndex : -1);

    let primary = null;
    if (targetBall > 0) {
        primary = pottedOwnOrEight.find(p => p.number === targetBall && (targetPocket < 0 || p.pocketIndex === targetPocket));
        if (!primary) return 'fluke';
    } else {
        primary = pottedOwnOrEight[0];
    }

    const pd = (traj && traj.potDetails && traj.potDetails[primary.number]) || {
        ownRails: 0, totalRails: 0, kisses: 0, viaCueCarom: false, cuePreHitRails: 0
    };
    if (pd.viaCueCarom || pd.kisses >= 2 || pd.totalRails >= 2 || pd.cuePreHitRails >= 2 || (pd.cuePreHitRails > 0 && pd.totalRails > 0)) {
        return 'fluke';
    }
    if (pd.cuePreHitRails === 0 && pd.totalRails === 0 && pd.kisses === 0) return 'cleanDirect';
    if (pd.cuePreHitRails === 0 && pd.ownRails === 1 && pd.totalRails === 1 && pd.kisses === 0) return 'cleanBank';
    if (pd.cuePreHitRails === 0 && pd.totalRails === 0 && pd.kisses === 1) return 'cleanCombo';
    if (pd.cuePreHitRails === 1 && pd.totalRails === 0 && pd.kisses === 0) return 'cleanKick';
    return 'fluke';
}

function gaussianNoise(rng) {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function runAuditedGame(eng, cfg, seed, breaker, humanNoise) {
    const s = eng.sandbox;
    const f = { table: eng.table, guide: eng.guide, rules: eng.rules, balls: eng.balls, cue: eng.cue, auto: eng.auto };
    const Ball = s.LogicalBall;
    const props = f.table.m_cTableProperties;
    const sim = new s.TableTest();
    sim.init(props.pocketRadius, f.table.m_cTableShape, props.pockets, props.length, props.width, false);
    sim.m_cTableCollisionBounds = f.table.m_cTableCollisionBounds;
    sim.rotateBalls = function (dt) {
        let spinning = false;
        for (let i = 0; i < this.m_cBalls.length; i++) {
            const b = this.m_cBalls[i];
            if (b.onTable) {
                spinning = spinning || b.spin.x !== 0 || b.spin.y !== 0 || b.spin.z !== 0;
                s.PoolMath.tableBallFriction(b, dt);
            }
        }
        return spinning;
    };

    function findSafeSpot(preferX, preferY, skipBall) {
        const radius = 3.52758375;
        const margin = radius + 1.0;
        const b = f.table.m_cTableCollisionBounds;
        const candidates = [[preferX, preferY]];
        for (let r = 8; r <= 90; r += 8) {
            for (let a = 0; a < 12; a++) {
                const ang = (a * Math.PI * 2) / 12;
                candidates.push([preferX + Math.cos(ang) * r, preferY + Math.sin(ang) * r]);
            }
        }
        for (const [cx, cy] of candidates) {
            if (cx < b.left + margin || cx > b.right - margin || cy < b.top + margin || cy > b.bottom - margin) continue;
            let ok = true;
            for (let i = 0; i < f.balls.length; i++) {
                const other = f.balls[i];
                if (!other || other === skipBall || other.state !== Ball.nSTATE_IN_PLAY) continue;
                const dx = cx - other.position.x;
                const dy = cy - other.position.y;
                if (dx * dx + dy * dy < (radius * 2 + 0.5) * (radius * 2 + 0.5)) {
                    ok = false;
                    break;
                }
            }
            if (ok) return { x: cx, y: cy };
        }
        return { x: preferX, y: preferY };
    }

    function placeRackAndBreak() {
        const rng = createRng(seed);
        const radius = 3.52758375;
        const s3 = Math.sqrt(3);
        const sp = 0.025;
        const coords = [];
        let a = 63.5;
        for (let r = 1; r <= 5; r++) {
            let t = -(r - 1) * (radius + sp);
            for (let i = 0; i < r; i++) {
                coords.push([a + (rng() - 0.5) * 0.08, t + (rng() - 0.5) * 0.08]);
                t += 2 * (radius + sp);
            }
            a += s3 * radius + sp;
        }
        const solids = [1, 2, 3, 4, 5, 6, 7];
        const stripes = [9, 10, 11, 12, 13, 14, 15];
        for (let i = solids.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [solids[i], solids[j]] = [solids[j], solids[i]];
        }
        for (let i = stripes.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [stripes[i], stripes[j]] = [stripes[j], stripes[i]];
        }
        const cornerSolid = solids.pop();
        const cornerStripe = stripes.pop();
        const pool = solids.concat(stripes);
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const order = new Array(15);
        order[4] = 8;
        order[10] = cornerSolid;
        order[14] = cornerStripe;
        let pIdx = 0;
        for (let slot = 0; slot < 15; slot++) {
            if (order[slot] === undefined) order[slot] = pool[pIdx++];
        }
        f.cue.state = Ball.nSTATE_IN_PLAY;
        f.cue.movable = false;
        f.cue.velocity.init(0, 0);
        f.cue.spin.init(0, 0, 0);
        f.cue.position.init(-63.5, (rng() - 0.5) * 26);
        for (let idx = 0; idx < 15; idx++) {
            const b = f.balls[order[idx]];
            b.state = Ball.nSTATE_IN_PLAY;
            b.velocity.init(0, 0);
            b.spin.init(0, 0, 0);
            b.position.init(coords[idx][0], coords[idx][1]);
        }

        const brng = createRng(seed ^ 0x9E3779B9);
        const dx = 63.5 - f.cue.position.x;
        const dy = ((brng() - 0.5) * 2.2) - f.cue.position.y;
        const bAngle = Math.atan2(dy, dx);
        const bPower = (0.90 + brng() * 0.10) * s.PoolMath.CUE_PROPERTIES_MAX_POWER;
        const bEy = (brng() - 0.5) * 0.4;
        return runShot({ angle: bAngle, power: bPower, englishX: 0, englishY: bEy, isBreak: true }, null);
    }

    function runShot(shot, noiseRng) {
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, f.table.m_cTableShape, props.pockets);
        sim.setBalls(f.balls, null, 0, false);
        sim.resetBalls();
        const simCue = sim.m_cBalls[0];
        const trunc = s.__poolGuideBreakSolver.truncate;
        simCue.position.init(trunc(f.cue.position.x), trunc(f.cue.position.y));
        const maxP = s.PoolMath.CUE_PROPERTIES_MAX_POWER || 900;
        const maxSpin = s.PoolMath.CUE_PROPERTIES_SPIN || 1;
        let ang = trunc(shot.angle);
        let pow = trunc(shot.power);
        let ex = trunc(shot.englishX || 0);
        let ey = trunc(shot.englishY || 0);
        if (noiseRng && !shot.isBreak) {
            const pRatio = Math.min(1, Math.max(0, pow / maxP));
            ang = trunc(ang + gaussianNoise(noiseRng) * (0.0018 * (0.75 + 0.65 * pRatio)));
            pow = trunc(Math.min(maxP, Math.max(18, pow * (1 + gaussianNoise(noiseRng) * 0.012))));
            ex = trunc(Math.min(maxSpin, Math.max(-maxSpin, ex + gaussianNoise(noiseRng) * 0.025)));
            ey = trunc(Math.min(maxSpin, Math.max(-maxSpin, ey + gaussianNoise(noiseRng) * 0.025)));
        }
        s.Table.calculateShot(simCue, pow, ang, ex, ey);
        for (let step = 0; step < 3600; step++) {
            if (!sim.process(0.01)) break;
        }
        for (let i = 0; i < f.balls.length; i++) {
            f.balls[i].position.init(sim.m_cBalls[i].position.x, sim.m_cBalls[i].position.y);
            f.balls[i].state = sim.m_cBalls[i].state;
            f.balls[i].velocity.init(0, 0);
            f.balls[i].spin.init(0, 0, 0);
        }
        const sr = sim.m_cShotResults;
        const firstBall = sr.ballCollisions.length
            ? (sr.ballCollisions[0].ballA.number === 0 ? sr.ballCollisions[0].ballB : sr.ballCollisions[0].ballA)
            : null;
        const potted = (sr.pocketCollisions || []).map(c => ({
            number: c.ball.number,
            group: c.ball.number === 8 ? 3 : (c.ball.number >= 9 ? 2 : (c.ball.number >= 1 ? 1 : 0)),
            pocketIndex: s.__poolGuideBreakSolver.resolvePocketIndex(f.table, c, c.ball)
        }));
        const cols = sr.collisions || [];
        const ballsCol = sr.ballCollisions || [];
        const cushCol = sr.cushionCollisions || [];
        let firstBallSeq = -1;
        let lastCushSeq = -1;
        for (let k = 0; k < cols.length; k++) {
            const item = cols[k];
            const cur = item && (item.curCollision || item);
            if (!cur) continue;
            if ((ballsCol.indexOf(cur) >= 0 || item.type === 2) && firstBallSeq < 0) firstBallSeq = k;
            if (cushCol.indexOf(cur) >= 0) lastCushSeq = k;
        }
        const railAfterHit = cushCol.length > 0 && ballsCol.length > 0 && (
            firstBallSeq >= 0 ? (lastCushSeq > firstBallSeq) : (cushCol[cushCol.length - 1].time >= ballsCol[0].time)
        );
        const traj = analyzeTrajectory(sr, f.table);
        return {
            scratch: !f.cue.onTable || potted.some(p => p.number === 0),
            firstBall: firstBall ? { number: firstBall.number, group: firstBall.number === 8 ? 3 : (firstBall.number >= 9 ? 2 : 1) } : null,
            potted,
            railAfterHit,
            traj,
            powerPct: Math.max(1, Math.min(100, Math.round(pow / maxP * 100)))
        };
    }

    function syncEndgame() {
        let sol = 0;
        let str = 0;
        for (let n = 1; n <= 15; n++) {
            if (f.balls[n].state !== Ball.nSTATE_IN_PLAY) continue;
            if (n <= 7) sol++;
            else if (n >= 9) str++;
        }
        for (let p = 0; p < 2; p++) {
            if (f.rules.m_cPlayerBallGroup[p] === 1 && sol === 0) f.rules.m_cPlayerBallGroup[p] = 3;
            if (f.rules.m_cPlayerBallGroup[p] === 2 && str === 0) f.rules.m_cPlayerBallGroup[p] = 3;
        }
    }

    f.auto.resetParams();
    if (cfg.params) f.auto.setParams(cfg.params);
    f.auto.setValueModel(cfg.valueModel || null);

    f.rules.m_nState = 0;
    f.rules.m_nPlayerInTurn = breaker;
    f.rules.m_cPlayerBallGroup = [-1, -1];
    f.rules.m_nConsecutiveTurns = 0;
    f.rules._isGameEnd = false;
    f.rules.m_nominatePocket = false;
    const breakRes = placeRackAndBreak();
    f.rules.m_nState = 1;
    if (breakRes.potted.some(p => p.number === 8) && breakRes.scratch) {
        return { potShots: 0, cleanDirect: 0, cleanBank: 0, cleanCombo: 0, cleanKick: 0, fluke: 0, sumPotPowerPct: 0, fouls: 0, shots: 1 };
    }
    if (breakRes.potted.some(p => p.number === 8)) {
        const sp = findSafeSpot(63.5, 0, f.balls[8]);
        f.balls[8].state = Ball.nSTATE_IN_PLAY;
        f.balls[8].position.init(sp.x, sp.y);
    }
    if (breakRes.scratch) {
        const sp = findSafeSpot(-63.5, 0, f.cue);
        f.cue.state = Ball.nSTATE_IN_PLAY;
        f.cue.position.init(sp.x, sp.y);
        f.cue.movable = true;
        f.rules.m_nPlayerInTurn = 1 - breaker;
    } else if (breakRes.potted.some(p => p.number > 0 && p.number !== 8)) {
        f.cue.movable = false;
        f.rules.m_nPlayerInTurn = breaker;
    } else {
        f.cue.movable = false;
        f.rules.m_nPlayerInTurn = 1 - breaker;
    }

    const metrics = {
        potShots: 0,
        cleanDirect: 0,
        cleanBank: 0,
        cleanCombo: 0,
        cleanKick: 0,
        fluke: 0,
        sumPotPowerPct: 0,
        fouls: 0,
        shots: 0
    };

    let totalShots = 1;
    while (totalShots < 80) {
        syncEndgame();
        const cur = f.rules.m_nPlayerInTurn;
        const opp = 1 - cur;
        const myGroup = f.rules.m_cPlayerBallGroup[cur];
        const rec = f.auto.solveTurnSync(f.guide);
        if (!rec || !rec.ok) {
            metrics.fouls++;
            f.cue.movable = true;
            f.rules.m_nPlayerInTurn = opp;
            totalShots++;
            continue;
        }
        if (f.cue.movable && rec.moveCue && Number.isFinite(rec.cueX) && Number.isFinite(rec.cueY)) {
            f.cue.position.init(rec.cueX, rec.cueY);
        }
        const noiseRng = humanNoise ? createRng((seed * 2654435761 + totalShots * 40503) >>> 0) : null;
        const res = runShot(rec, noiseRng);
        totalShots++;
        metrics.shots++;

        const eightPot = res.potted.find(p => p.number === 8);
        const firstGrp = res.firstBall ? res.firstBall.group : 0;
        const legalFirst = f.rules.m_nState === 1
            ? (firstGrp === 1 || firstGrp === 2)
            : (myGroup === 3 ? firstGrp === 3 : firstGrp === myGroup);

        if (eightPot) {
            if (myGroup === 3 && !res.scratch && legalFirst) {
                const style = classifyPotShot(rec, [eightPot], res.traj);
                metrics.potShots++;
                metrics.sumPotPowerPct += res.powerPct;
                if (metrics[style] !== undefined) metrics[style]++;
            } else {
                metrics.fouls++;
            }
            break;
        }

        const nonCue = res.potted.filter(p => p.number > 0 && p.number !== 8);
        const isFoul = res.scratch || !res.firstBall || !legalFirst || (nonCue.length === 0 && !res.railAfterHit);
        if (isFoul) {
            metrics.fouls++;
            if (res.scratch || f.cue.state !== Ball.nSTATE_IN_PLAY) {
                const sp = findSafeSpot(-63.5, 0, f.cue);
                f.cue.state = Ball.nSTATE_IN_PLAY;
                f.cue.position.init(sp.x, sp.y);
            }
            f.cue.movable = true;
            f.rules.m_nPlayerInTurn = opp;
            f.rules.m_nConsecutiveTurns = 0;
            continue;
        }

        f.cue.movable = false;
        if (f.rules.m_nState === 1) {
            if (nonCue.length > 0) {
                const claimed = nonCue[0].group;
                f.rules.m_cPlayerBallGroup[cur] = claimed;
                f.rules.m_cPlayerBallGroup[opp] = claimed === 1 ? 2 : 1;
                f.rules.m_nState = 2;
                const ownP = nonCue.filter(p => p.group === claimed);
                const style = classifyPotShot(rec, ownP, res.traj);
                metrics.potShots++;
                metrics.sumPotPowerPct += res.powerPct;
                if (metrics[style] !== undefined) metrics[style]++;
                f.rules.m_nConsecutiveTurns++;
            } else {
                f.rules.m_nPlayerInTurn = opp;
                f.rules.m_nConsecutiveTurns = 0;
            }
        } else {
            const ownP = nonCue.filter(p => p.group === myGroup);
            if (ownP.length > 0) {
                const style = classifyPotShot(rec, ownP, res.traj);
                metrics.potShots++;
                metrics.sumPotPowerPct += res.powerPct;
                if (metrics[style] !== undefined) metrics[style]++;
                f.rules.m_nConsecutiveTurns++;
            } else {
                f.rules.m_nPlayerInTurn = opp;
                f.rules.m_nConsecutiveTurns = 0;
            }
        }
    }
    return metrics;
}

if (!isMainThread) {
    const eng = createHeadlessEngine();
    const { cfg, humanNoise } = workerData;
    parentPort.on('message', (task) => {
        if (task.type === 'quit') {
            process.exit(0);
        }
        const m = runAuditedGame(eng, cfg, task.seed, task.breaker, humanNoise);
        parentPort.postMessage({ id: task.id, metrics: m });
    });
} else {
    async function runAudit(options) {
        const games = Math.max(2, options.games || 60);
        const workers = Math.max(1, Math.min(options.workers || defaultWorkerCount(), games));
        const seedBase = options.seedBase !== undefined ? options.seedBase : 10000;
        const params = options.paramsPath ? JSON.parse(fs.readFileSync(path.resolve(options.paramsPath), 'utf8')) : null;
        const valueModel = options.modelPath && fs.existsSync(path.resolve(options.modelPath))
            ? JSON.parse(fs.readFileSync(path.resolve(options.modelPath), 'utf8'))
            : null;
        const cfg = { params, valueModel };

        const tasks = [];
        const pairs = Math.floor(games / 2);
        for (let i = 0; i < pairs; i++) {
            tasks.push({ id: i * 2, seed: seedBase + i, breaker: 0 });
            tasks.push({ id: i * 2 + 1, seed: seedBase + i, breaker: 1 });
        }

        const t0 = Date.now();
        const agg = {
            games: tasks.length,
            humanNoise: !!options.humanNoise,
            totalPots: 0,
            cleanDirect: 0,
            cleanBank: 0,
            cleanCombo: 0,
            cleanKick: 0,
            fluke: 0,
            sumPotPowerPct: 0,
            fouls: 0,
            shots: 0
        };

        await new Promise((resolve, reject) => {
            let nextIdx = 0;
            let doneCount = 0;
            const pool = [];
            const dispatch = (w) => {
                if (nextIdx < tasks.length) {
                    w.postMessage(tasks[nextIdx++]);
                } else {
                    w.postMessage({ type: 'quit' });
                }
            };
            for (let wi = 0; wi < workers; wi++) {
                const w = new Worker(__filename, { workerData: { cfg, humanNoise: !!options.humanNoise } });
                w.on('message', (msg) => {
                    const m = msg.metrics;
                    agg.totalPots += m.potShots;
                    agg.cleanDirect += m.cleanDirect;
                    agg.cleanBank += m.cleanBank;
                    agg.cleanCombo += m.cleanCombo;
                    agg.cleanKick += m.cleanKick;
                    agg.fluke += m.fluke;
                    agg.sumPotPowerPct += m.sumPotPowerPct;
                    agg.fouls += m.fouls;
                    agg.shots += m.shots;
                    doneCount++;
                    if (doneCount % Math.max(1, Math.floor(tasks.length / 6)) === 0 || doneCount === tasks.length) {
                        console.log(`[Audit] ${doneCount}/${tasks.length} games...`);
                    }
                    if (doneCount === tasks.length) {
                        for (const pw of pool) pw.postMessage({ type: 'quit' });
                        resolve();
                    } else {
                        dispatch(w);
                    }
                });
                w.on('error', reject);
                pool.push(w);
                dispatch(w);
            }
        });

        const denom = Math.max(1, agg.totalPots);
        const pct = (v) => Math.round((v / denom) * 10000) / 100;
        const summary = {
            ts: new Date().toISOString(),
            games: agg.games,
            humanNoise: agg.humanNoise,
            totalPots: agg.totalPots,
            cleanDirect: agg.cleanDirect,
            cleanBank: agg.cleanBank,
            cleanCombo: agg.cleanCombo,
            cleanKick: agg.cleanKick,
            fluke: agg.fluke,
            cleanDirectPct: pct(agg.cleanDirect),
            cleanBankPct: pct(agg.cleanBank),
            cleanComboPct: pct(agg.cleanCombo),
            cleanKickPct: pct(agg.cleanKick),
            flukePct: pct(agg.fluke),
            avgPotPowerPct: Math.round((agg.sumPotPowerPct / denom) * 100) / 100,
            avgFoulsPerGame: Math.round((agg.fouls / Math.max(1, agg.games)) * 1000) / 1000,
            elapsedMs: Date.now() - t0
        };

        if (options.outPath) {
            const absOut = path.resolve(options.outPath);
            fs.mkdirSync(path.dirname(absOut), { recursive: true });
            fs.writeFileSync(absOut, JSON.stringify(summary, null, 2) + '\n', 'utf8');
        }
        console.log(JSON.stringify(summary, null, 2));
        return summary;
    }

    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    runAudit({
        games: parseInt(getArg('--games', '60'), 10),
        workers: parseInt(getArg('--workers', String(defaultWorkerCount())), 10),
        seedBase: parseInt(getArg('--seed', '10000'), 10),
        paramsPath: getArg('--params', path.join(__dirname, 'params', 'best.json')),
        modelPath: getArg('--model', null),
        outPath: getArg('--out', null),
        humanNoise: args.includes('--human-noise')
    }).catch((err) => {
        console.error(err);
        process.exit(1);
    });
}
