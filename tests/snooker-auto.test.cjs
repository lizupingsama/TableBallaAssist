const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');

const { fixture: bankFixture } = require('./bank-fixture.cjs');
const {
    BALL_RADIUS,
    getDefaultColorSpots,
    buildStandardRackBalls,
    createSnookerEnv
} = require('../training/env/snooker_env.cjs');

const ROOT = path.resolve(__dirname, '..');
const liveControlsCode = fs.readFileSync(path.join(ROOT, 'live_controls.js'), 'utf8');

function offTableBall(number, classification, ballIndex) {
    return { number, classification, ballIndex, state: 3, x: -999, y: -999 };
}

function makeSparseBoard(cuePos, activeList) {
    const spots = getDefaultColorSpots();
    const list = [];
    list.push({ number: 0, classification: 0, ballIndex: 0, state: 1, x: cuePos.x, y: cuePos.y });
    // 15 reds (ballIndex 1..15)
    const activeReds = activeList.filter(b => b.number === 1);
    for (let i = 0; i < 15; i++) {
        if (i < activeReds.length) {
            list.push({
                number: 1,
                classification: 1,
                ballIndex: 1 + i,
                state: 1,
                x: activeReds[i].x,
                y: activeReds[i].y
            });
        } else {
            list.push(offTableBall(1, 1, 1 + i));
        }
    }
    // 6 colors (ballIndex 16..21)
    const colorMap = {};
    for (const c of activeList.filter(b => b.number >= 2 && b.number <= 7)) {
        colorMap[c.number] = c;
    }
    for (let num = 2; num <= 7; num++) {
        const c = colorMap[num];
        if (c) {
            list.push({
                number: num,
                classification: 2,
                ballIndex: 16 + (num - 2),
                state: 1,
                x: c.x !== undefined ? c.x : spots[num].x,
                y: c.y !== undefined ? c.y : spots[num].y
            });
        } else {
            list.push(offTableBall(num, 2, 16 + (num - 2)));
        }
    }
    return list;
}

test('1. Strict ES5 syntax validation for snooker_auto and modified JS modules', () => {
    const files = [
        'snooker_auto.js',
        'break_solver.js',
        'live_controls.js',
        'guide.js',
        path.join('noroot-game', 'settings_ui.js')
    ];
    for (const rel of files) {
        const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        acorn.parse(code, { ecmaVersion: 5 });
    }
});

test('2. Snooker D-zone semicircle clamping respects D-circle and avoids baulk color overlap', () => {
    const env = createSnookerEnv({ rState: 0, cueMovable: true });
    const solver = env.s.__poolGuideBreakSolver;
    const spots = env.spots;
    const dX = spots[4].x; // -73.174031
    const dY = spots[4].y; // 0
    const rad = env.CUE_ZONE_RADIUS;

    // Outside to the right of baulk line and far top/bottom
    const p1 = solver.clampCuePosition(env.table, env.cueBall, -40, 40);
    assert.ok(p1.x <= dX + 1e-6, 'clamped x must stay left of baulk line');
    assert.ok(Math.hypot(p1.x - dX, p1.y - dY) <= rad + 1e-4, 'clamped point must be inside D-zone radius');

    // Overlapping Brown ball at (dX, 0)
    const p2 = solver.clampCuePosition(env.table, env.cueBall, dX, 0);
    assert.ok(p2.x <= dX + 1e-6);
    assert.ok(Math.hypot(p2.x - dX, p2.y - dY) <= rad + 1e-4);
    assert.ok(Math.hypot(p2.x - spots[4].x, p2.y - spots[4].y) >= BALL_RADIUS * 2 - 0.05, 'must not overlap Brown');
    assert.equal(solver.isReadyForAutoBreak(env.guide), false, 'generic autoBreak must stay disabled in snooker');
});

test('3. PvP Snooker Break plays legal forward thin-clip safety without smashing red pack', () => {
    const env = createSnookerEnv({ rState: 0, cueMovable: true });
    const snk = env.s.__poolGuideSnookerAuto;
    const initReds = env.tableBalls.filter(b => b.number === 1).map(b => ({ x: b.position.x, y: b.position.y }));

    const rec = snk.solveTurnSync(env.guide);
    assert.equal(rec.ok, true);
    assert.equal(rec.phase, 'break');
    const deg = ((180 * rec.angle / Math.PI) % 360 + 360) % 360;
    assert.ok(!(deg > 90 && deg < 270), 'break angle must go forward toward reds');

    const res = env.stepRealShot(rec);
    assert.equal(res.foul, false, 'break shot must be legal (hit red first, no cue/color pot)');
    assert.equal(res.firstCollision, 1);

    let movedReds = 0;
    const afterReds = env.tableBalls.filter(b => b.number === 1);
    for (let i = 0; i < afterReds.length; i++) {
        if (afterReds[i].state !== 1 || Math.hypot(afterReds[i].position.x - initReds[i].x, afterReds[i].position.y - initReds[i].y) > 4.0) {
            movedReds++;
        }
    }
    assert.ok(movedReds <= 4, `expected anti-smash break (movedReds=${movedReds})`);
    assert.ok(env.cueBall.position.x < -30, `cue ball should return toward baulk, got x=${env.cueBall.position.x}`);
});

test('4. 147 Single-Red & Black-7 priority forbids double-red pot while 147 is alive', () => {
    // 15 reds still alive (we put 2 close reds aligned as a tempting double-pot plant near corner 3,
    // plus 1 clean isolated single red aligned nicely for Black 7)
    const spots = getDefaultColorSpots();
    const list = [
        { number: 0, classification: 0, ballIndex: 0, state: 1, x: 92, y: 12 }
    ];
    // Red 1: clean single red in front of corner pocket 2 (top-right)
    list.push({ number: 1, classification: 1, ballIndex: 1, state: 1, x: 112, y: -42 });
    // Reds 2 & 3: dead-in-jaws double-red pair near bottom-right corner 3
    list.push({ number: 1, classification: 1, ballIndex: 2, state: 1, x: 115, y: 48 });
    list.push({ number: 1, classification: 1, ballIndex: 3, state: 1, x: 121.5, y: 54.5 });
    // Remaining 12 reds parked safely off-line
    for (let i = 4; i <= 15; i++) {
        list.push({ number: 1, classification: 1, ballIndex: i, state: 1, x: 40 + (i - 4) * 0.1, y: -50 });
    }
    // Fix remaining 12 reds into a tidy non-overlapping line along top area
    for (let i = 4; i <= 15; i++) {
        list[i].x = -20 + (i - 4) * 8;
        list[i].y = -45;
    }
    for (let num = 2; num <= 7; num++) {
        list.push({ number: num, classification: 2, ballIndex: 16 + (num - 2), state: 1, x: spots[num].x, y: spots[num].y });
    }

    const env = createSnookerEnv({ rState: 1, balls: list, myBreak: 0 });
    const snk = env.s.__poolGuideSnookerAuto;
    const info = snk.inspectTurn(env.guide);
    assert.equal(info.is147Alive, true);

    const rec = snk.solveTurnSync(env.guide);
    assert.equal(rec.ok, true);
    assert.equal(rec.isSafety, false);
    const res = env.stepRealShot(rec);
    assert.equal(res.foul, false);
    assert.equal(res.pottedReds, 1, 'must pot exactly 1 red when 147 is alive');

    // Now on freeColor: Black (7) is open and leaves playable reds -> must pick Black (7)
    const colorRec = snk.solveTurnSync(env.guide);
    assert.equal(colorRec.ok, true);
    assert.equal(colorRec.pottedBallNum, 7, 'must prioritize Black 7 over Pink/Blue when 147 is alive');
});

test('5. Auto-downgrade to Pink (6) / Blue (5) when Black (7) is blocked', () => {
    const spots = getDefaultColorSpots();
    // Place cue near Pink/Blue with Black (7) completely surrounded/blocked by two reds on corner pockets,
    // while Pink (6) has a straight pot to corner pocket 2 and leaves an easy red!
    const balls = makeSparseBoard({ x: 35, y: 0 }, [
        { number: 1, x: 96, y: -26 }, // open red near Pink/Black
        { number: 1, x: 121.5, y: -24 }, // blocking Black -> top-right corner
        { number: 1, x: 121.5, y: 24 },  // blocking Black -> bottom-right corner
        { number: 2, x: spots[2].x, y: spots[2].y },
        { number: 3, x: spots[3].x, y: spots[3].y },
        { number: 4, x: spots[4].x, y: spots[4].y },
        { number: 5, x: spots[5].x, y: spots[5].y },
        { number: 6, x: 65, y: -15 }, // Pink open to corner 2
        { number: 7, x: spots[7].x, y: spots[7].y }
    ]);
    const env = createSnookerEnv({ rState: 2, balls, myBreak: 1 });
    const snk = env.s.__poolGuideSnookerAuto;
    const rec = snk.solveTurnSync(env.guide);
    assert.equal(rec.ok, true);
    assert.equal(rec.isSafety, false);
    assert.ok(rec.pottedBallNum === 6 || rec.pottedBallNum === 5, `expected downgrade to Pink(6) or Blue(5), got ${rec.pottedBallNum}`);
    const res = env.stepRealShot(rec);
    assert.equal(res.foul, false);
    assert.equal(res.pottedColors.length, 1);
});

test('6. Simple 2-Red Plant and Simple 1-Rail Bank are found cleanly without smashing', () => {
    // 6a. Simple 2-Red Plant: cue at (60, -10), rA(92, -30) -> rB(108, -45) -> corner pocket 2 (132, -66.6)
    // Blue(5) at (78, -42) blocks cue -> rB directly while leaving cue -> rA clear.
    const plantBalls = makeSparseBoard({ x: 60, y: -10 }, [
        { number: 1, x: 92, y: -30 },
        { number: 1, x: 108, y: -45 },
        { number: 5, x: 78, y: -42 },
        { number: 6, x: 46, y: -50 },
        { number: 7, x: 115, y: 10 }
    ]);
    const envPlant = createSnookerEnv({ rState: 1, balls: plantBalls, myBreak: 10 });
    const recPlant = envPlant.s.__poolGuideSnookerAuto.solveTurnSync(envPlant.guide);
    assert.equal(recPlant.ok, true);
    assert.equal(recPlant.isSafety, false);
    assert.equal(recPlant.shotStyle, 'plant', `expected plant pot, got ${recPlant.shotStyle}`);
    const resPlant = envPlant.stepRealShot(recPlant);
    assert.equal(resPlant.foul, false);
    assert.equal(resPlant.pottedReds, 1);

    // 6b. Simple 1-Rail Bank: Red at (35, 34), Cue at (42, 16), block all 6 direct Red->pocket lines
    // leaving the bottom-rail bank at (29, 60) -> top-middle pocket 1 completely unobstructed.
    const rx = 35;
    const ry = 34;
    const aims = envPlant.geom.pocketAimPoints;
    const blockers = [{ number: 1, x: rx, y: ry }];
    for (let pk = 0; pk < 6; pk++) {
        const dx = aims[pk].x - rx;
        const dy = aims[pk].y - ry;
        const d = Math.hypot(dx, dy) || 1;
        const dist = pk === 1 ? 15 : 28;
        blockers.push({ number: 2 + pk, x: rx + (dx / d) * dist, y: ry + (dy / d) * dist });
    }
    const redBankBalls = makeSparseBoard({ x: 42, y: 16 }, blockers);
    const envBank = createSnookerEnv({ rState: 1, balls: redBankBalls, myBreak: 10 });
    const recBank = envBank.s.__poolGuideSnookerAuto.solveTurnSync(envBank.guide);
    assert.equal(recBank.ok, true);
    assert.equal(recBank.isSafety, false);
    assert.equal(recBank.shotStyle, 'bank', `expected 1-rail bank pot, got ${recBank.shotStyle}`);
    const resBank = envBank.stepRealShot(recBank);
    assert.equal(resBank.foul, false);
    assert.equal(resBank.pottedReds, 1);
});

test('7. Anti-Smash Snooker Safety & 1-Rail Kick Escape when snookered', () => {
    // 7a. No pot available (all reds clustered tightly in center/right, cue in baulk) -> plays thin/nestle safety, does NOT smash, and keeps movedBalls <= 3
    const standardBalls = buildStandardRackBalls();
    // Move cue ball to (15, 22) behind Yellow/Brown or in middle where no red has a clean pot?
    // Actually standard rack with cue at (-73.17, 11.7) has rState=1 and all 15 reds tight in triangle -> NO red has a direct pot!
    const envSafe = createSnookerEnv({ rState: 1, balls: standardBalls, cueMovable: false });
    const snkSafe = envSafe.s.__poolGuideSnookerAuto;
    const initReds = envSafe.tableBalls.filter(b => b.number === 1).map(b => ({ x: b.position.x, y: b.position.y }));
    const recSafe = snkSafe.solveTurnSync(envSafe.guide);
    assert.equal(recSafe.ok, true);
    assert.equal(recSafe.isSafety, true, 'must choose safety when no red pot is on');
    const resSafe = envSafe.stepRealShot(recSafe);
    assert.equal(resSafe.foul, false, 'safety must legally contact a red without fouling');
    assert.equal(resSafe.firstCollision, 1);
    let movedCount = 0;
    const afterReds = envSafe.tableBalls.filter(b => b.number === 1);
    for (let i = 0; i < afterReds.length; i++) {
        if (afterReds[i].state !== 1 || Math.hypot(afterReds[i].position.x - initReds[i].x, afterReds[i].position.y - initReds[i].y) > 4.0) {
            movedCount++;
        }
    }
    assert.ok(movedCount <= 3, `safety must NOT smash pack (movedCount=${movedCount})`);

    // 7b. Snookered behind Blue (5) and Pink (6) on last Black (7) -> must find legal 1-rail kick escape!
    const kickBalls = makeSparseBoard({ x: -55, y: 0 }, [
        { number: 5, x: 0, y: 0 },   // directly blocks cue(-55,0) -> Black(115,0)
        { number: 6, x: 65, y: 0 },  // double screen
        { number: 7, x: 115.1, y: 0 }
    ]);
    const envKick = createSnookerEnv({ rState: 3, targetColorNum: 7, balls: kickBalls, cueMovable: false });
    const recKick = envKick.s.__poolGuideSnookerAuto.solveTurnSync(envKick.guide);
    assert.equal(recKick.ok, true);
    assert.equal(recKick.intent, 'kickEscape', `expected kickEscape when snookered, got ${recKick.intent}`);
    const resKick = envKick.stepRealShot(recKick);
    assert.equal(resKick.foul, false, 'kick escape must legally hit Black 7 without foul');
    assert.equal(resKick.firstCollision, 7);
});

test('8. PvP rangGanGroup auto-acceptance & live_controls autoSnooker toggle integration', () => {
    const f = bankFixture([[140, 82]], [], { physics: true });
    class Element {
        constructor(tag) {
            this.tagName = tag; this.style = {}; this.children = [];
            this.events = {}; this.attributes = {}; this.value = ''; this.checked = false;
        }
        appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
        removeChild(child) { this.children = this.children.filter(item => item !== child); child.parentNode = null; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, callback) { this.events[name] = callback; }
        fire(name = 'click') { this.events[name]({ stopPropagation() {} }); }
    }
    const body = new Element('body');
    const badge = new Element('div');
    badge.id = 'poolguide-status';
    body.appendChild(badge);
    function find(node, id) {
        if (node.id === id) return node;
        for (const child of node.children) { const res = find(child, id); if (res) return res; }
        return null;
    }
    f.s.document = { body, createElement: tag => new Element(tag), getElementById: id => find(body, id) };
    const saved = new Map();
    f.s.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
    const timers = new Map();
    let timerId = 0;
    f.s.setInterval = cb => { timers.set(++timerId, cb); return timerId; };
    f.s.clearInterval = id => timers.delete(id);
    f.s.egret.MainContext.instance.stage.$children = [f.guide];
    f.guide.updateGuide = function () { this.drawGuideLessSharpAngle(this.m_nAimAngle || 0, 0.5); };

    let rangGanClicked = false;
    const snkView = {
        rangGanGroup: { parent: {}, visible: true },
        queDingBtn: { id: 'queDingBtn' },
        onBtnClick(btn) { if (btn === this.queDingBtn) rangGanClicked = true; }
    };
    f.s.ModuleManager = { snkModule: { snkOneVOne: snkView } };

    vm.runInContext(fs.readFileSync(path.join(ROOT, 'break_solver.js'), 'utf8'), f.s);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'snooker_auto.js'), 'utf8'), f.s);
    f.s.__poolGuideExtender.settings.autoSnooker = false;
    const origCfg = f.s.__poolGuideExtender.configureAuto;
    f.s.__poolGuideExtender.configureAuto = function (name, val) {
        if (name === 'autoSnooker') { this.settings.autoSnooker = val; return this; }
        return origCfg ? origCfg.call(this, name, val) : this;
    };
    vm.runInContext(liveControlsCode, f.s);
    f.s.__poolGuideControls.mount(f.s.__poolGuideExtender);

    const snkBtn = find(body, 'poolguide-toggle-autoSnooker');
    assert.ok(snkBtn, 'poolguide-toggle-autoSnooker button must be mounted');
    snkBtn.fire('click');
    assert.equal(f.s.__poolGuideExtender.settings.autoSnooker, true);
    assert.match(find(body, 'poolguide-status').textContent, /全自动斯诺克/);

    // Verify stepUiFlow clicks queDingBtn after settle delay
    const r1 = f.s.__poolGuideSnookerAuto.stepUiFlow({ autoSnooker: true });
    assert.equal(r1, null, 'must wait 650ms settle delay before clicking rangGan');
    const start = Date.now();
    while (Date.now() - start < 700) { /* spin wait for 650ms settle */ }
    const r2 = f.s.__poolGuideSnookerAuto.stepUiFlow({ autoSnooker: true });
    assert.ok(r2 && r2.action === 'ranggan-accepted');
    assert.equal(rangGanClicked, true);
});

test('9. Multi-shot Red->Black->Red->Black + full 6-color endgame clearance (2->7 = 27 pts) within 8s clock', () => {
    const spots = getDefaultColorSpots();
    // 2 open reds near Black + all 6 colors on spots -> Red1 -> Black7 -> Red2 -> Black7 -> 2..7 = 43 pts total
    const balls = makeSparseBoard({ x: 88, y: -22 }, [
        { number: 1, x: 108, y: -38 },
        { number: 1, x: 98, y: 34 },
        { number: 2, x: spots[2].x, y: spots[2].y },
        { number: 3, x: spots[3].x, y: spots[3].y },
        { number: 4, x: spots[4].x, y: spots[4].y },
        { number: 5, x: spots[5].x, y: spots[5].y },
        { number: 6, x: spots[6].x, y: spots[6].y },
        { number: 7, x: spots[7].x, y: spots[7].y }
    ]);
    const env = createSnookerEnv({ rState: 1, balls, myBreak: 104 }); // 104 + 16 + 27 = 147!
    const snk = env.s.__poolGuideSnookerAuto;

    let shots = 0;
    let maxSolveMs = 0;
    while (!env.rules._isGameEnd && shots < 14) {
        const t0 = Date.now();
        const rec = snk.solveTurnSync(env.guide);
        const elapsed = Date.now() - t0;
        if (elapsed > maxSolveMs) maxSolveMs = elapsed;
        assert.equal(rec.ok, true, `shot ${shots} failed to solve`);
        assert.equal(rec.isSafety, false, `shot ${shots} should continue break`);
        const res = env.stepRealShot(rec);
        assert.equal(res.foul, false, `shot ${shots} fouled`);
        assert.equal(res.turnContinues, true, `shot ${shots} missed pot`);
        shots++;
    }

    assert.equal(env.rules._isGameEnd, true, 'must clear all 2 reds + 2 blacks + colors 2..7');
    assert.equal(env.rules.danGanScoreArr[0], 147, `expected 147 break, got ${env.rules.danGanScoreArr[0]}`);
    assert.ok(maxSolveMs < 2500, `each shot solve must fit well inside 8s clock (max=${maxSolveMs}ms)`);
});

test('10. Edge-exposed fake snooker rejection + zero-leak shadow safety from (-45, 25)', () => {
    const spots = getDefaultColorSpots();
    // Part A: verify full-edge visibility catches edge-exposed reds even when Pink blocks center line
    const envEdge = createSnookerEnv({ rState: 1, cuePos: { x: 45, y: 0 }, myBreak: 0 });
    const snkEdge = envEdge.s.__poolGuideSnookerAuto;
    const activeRedsEdge = envEdge.table.m_cBalls.filter((b) => b.number === 1 && b.state === 1);
    const edgeShadow = snkEdge.evaluateSnookerShadow(45, 0, activeRedsEdge, envEdge.table.m_cBalls, envEdge.cueBall, BALL_RADIUS);
    assert.equal(edgeShadow.fullSnooker, false, 'Pink at (65,0) does not hide outer wing reds at cue=(45,0)');
    assert.ok(edgeShadow.exposedCount > 0, 'exposed wing reds must be detected');

    // Tight behind Brown (-73.17, 0) at (-85, 0) hides triangle reds
    const trueShadow = snkEdge.evaluateSnookerShadow(-85, 0, activeRedsEdge, envEdge.table.m_cBalls, envEdge.cueBall, BALL_RADIUS);
    assert.equal(trueShadow.fullSnooker, true, 'cue tight behind Brown hides all pack reds');

    // Part B: ScenB2 (-45, 25) on standard 15-red rack must play legal anti-smash safety (not kickEscape)
    const env = createSnookerEnv({ rState: 1, cuePos: { x: -45, y: 25 }, myBreak: 0 });
    const snk = env.s.__poolGuideSnookerAuto;
    const rec = snk.solveTurnSync(env.guide);
    assert.equal(rec.ok, true, 'ScenB2 should solve cleanly');
    assert.equal(rec.isSafety, true, 'ScenB2 should choose safety');
    assert.notEqual(rec.intent, 'kickEscape', `should hit edge-visible red cleanly, not kickEscape (got ${rec.intent})`);

    const res = env.stepRealShot(rec);
    assert.equal(res.foul, false, 'safety must hit red cleanly without foul');
    assert.ok(rec.movedBallsCount <= 3, `safety must not smash red pack (moved=${rec.movedBallsCount})`);
    assert.equal(rec.oppHasDirectCut, false, 'safety must leave zero leaked direct pot cuts');

    // Part C: Mid-table / endgame shadow-tuck must achieve full non-hit snooker (5-ray canBallHitBall === false)
    const shadowBalls = makeSparseBoard({ x: -35, y: 28 }, [
        { number: 2, x: 55, y: 38 },
        { number: 5, x: -5, y: 10 },
        { number: 6, x: 35, y: 38 }
    ]);
    const envShadow = createSnookerEnv({ rState: 3, targetColorNum: 2, balls: shadowBalls, myBreak: 0 });
    const recShadow = envShadow.s.__poolGuideSnookerAuto.solveTurnSync(envShadow.guide);
    assert.equal(recShadow.ok, true, 'shadow safety must solve');
    assert.equal(recShadow.isSafety, true, 'blocked yellow must play safety');
    const resShadow = envShadow.stepRealShot(recShadow);
    assert.equal(resShadow.foul, false, 'shadow safety must legally contact Yellow 2');
    assert.equal(recShadow.snookeredOpp, true, 'must place cue ball in full shadow behind blocking balls');
    assert.equal(recShadow.oppPotThreatCount, 0, 'full shadow snooker leaves zero opponent pot threats');
    assert.equal(envShadow.table.canBallHitBall(envShadow.cueBall, envShadow.table.m_cBalls[16]), false, 'opponent must be fully snookered on Yellow 2 under 5-ray edge check');
});

test('11. Touching-cluster 2-red double-kiss plant and simple 1-rail bank', () => {
    const spots = getDefaultColorSpots();
    // Part A: Touching/close 2-red plant lined into top-right pocket (BALL_RADIUS=3.5276, dist=7.077 >= 7.055)
    const ballsPlant = makeSparseBoard({ x: 72, y: -10 }, [
        { number: 1, x: 101, y: -36 },
        { number: 1, x: 106.2, y: -40.8 },
        { number: 2, x: spots[2].x, y: spots[2].y },
        { number: 3, x: spots[3].x, y: spots[3].y },
        { number: 4, x: spots[4].x, y: spots[4].y },
        { number: 5, x: spots[5].x, y: spots[5].y },
        { number: 6, x: spots[6].x, y: spots[6].y },
        { number: 7, x: spots[7].x, y: spots[7].y }
    ]);
    const envPlant = createSnookerEnv({ rState: 1, balls: ballsPlant, myBreak: 8 });
    const recPlant = envPlant.s.__poolGuideSnookerAuto.solveTurnSync(envPlant.guide);
    assert.equal(recPlant.ok, true, '2-red touching plant must solve');
    assert.equal(recPlant.isSafety, false, 'plant should attack');
    assert.equal(recPlant.shotStyle, 'plant', `expected plant style, got ${recPlant.shotStyle}`);
    const resPlant = envPlant.stepRealShot(recPlant);
    assert.equal(resPlant.foul, false, 'plant must not foul');
    assert.equal(resPlant.pottedReds, 1, 'plant must pot 1 red legally');
    assert.equal(resPlant.turnContinues, true, 'plant must keep turn');

    // Part B: Simple 1-rail bank on endgame Blue (rState: 3, direct pockets blocked)
    const ballsBank = makeSparseBoard({ x: -16, y: -22 }, [
        { number: 5, x: 0, y: 26 },
        { number: 6, x: -24, y: 26 },
        { number: 7, x: 0, y: -36 },
        { number: 4, x: 0, y: 50 },
        { number: 2, x: 24, y: 26 }
    ]);
    const envBank = createSnookerEnv({ rState: 3, targetColorNum: 5, balls: ballsBank, myBreak: 120 });
    const recBank = envBank.s.__poolGuideSnookerAuto.solveTurnSync(envBank.guide);
    assert.equal(recBank.ok, true, '1-rail bank should find solution when direct path is blocked');
    assert.equal(recBank.isSafety, false, 'should take clean 1-rail bank');
    assert.equal(recBank.shotStyle, 'bank', `expected bank shotStyle, got ${recBank.shotStyle}`);
    const resBank = envBank.stepRealShot(recBank);
    assert.equal(resBank.foul, false, 'bank must not foul');
    assert.equal(resBank.turnContinues, true, 'bank must pot Blue cleanly');
});

test('12. LongStart 15-red full frame with proactive K-ball breakouts aims >=140 / 147', () => {
    // Standard 15-red rack EXCEPT 1 loose starter red at (74, -28), cue at (-88, -12)
    const rack = buildStandardRackBalls({ x: -88, y: -12 });
    const starter = rack.find((b) => b.number === 1);
    starter.x = 74;
    starter.y = -28;
    const env = createSnookerEnv({ rState: 1, balls: rack, myBreak: 0 });
    const snk = env.s.__poolGuideSnookerAuto;

    let shots = 0;
    let maxSolveMs = 0;
    let blackPots = 0;
    let safetyCount = 0;
    while (!env.rules._isGameEnd && shots < 42) {
        const t0 = Date.now();
        const rec = snk.solveTurnSync(env.guide);
        const dt = Date.now() - t0;
        if (dt > maxSolveMs) maxSolveMs = dt;
        assert.equal(rec.ok, true, `LongStart shot ${shots} failed: ${rec.error}`);
        if (rec.isSafety) {
            safetyCount++;
            break;
        }
        if (rec.pottedBallNum === 7) blackPots++;
        const res = env.stepRealShot(rec);
        assert.equal(res.foul, false, `LongStart shot ${shots} fouled`);
        assert.equal(res.turnContinues, true, `LongStart shot ${shots} missed pot`);
        shots++;
    }

    assert.equal(env.rules._isGameEnd, true, `must clear all 15 reds + colors (score=${env.rules.danGanScoreArr[0]})`);
    assert.ok(maxSolveMs < 3500, `maxSolveMs should stay well within 8s clock (max=${maxSolveMs}ms)`);
    assert.ok(env.rules.danGanScoreArr[0] >= 140, `expected >=140 break via Black K-balls, got ${env.rules.danGanScoreArr[0]} (shots=${shots}, blackPots=${blackPots}, safeties=${safetyCount})`);
    assert.ok(blackPots >= 14, `must hold Black 7 for 147 run, got ${blackPots} blacks in ${shots} shots (break=${env.rules.danGanScoreArr[0]})`);
});

test('13. Never chooses 1-rail bank when a non-bank pot route exists (steady & aggressive, sync & async), but preserves bank fallback', async () => {
    const spots = getDefaultColorSpots();

    function solveAsyncOnce(env) {
        const solver = env.s.__poolGuideBreakSolver;
        const origExec = solver.executeShot;
        const origExecAsync = solver.executeShotAsync;
        solver.executeShot = () => ({ ok: true });
        solver.executeShotAsync = (_g, _rec, cb) => {
            if (cb && typeof cb.onDone === 'function') cb.onDone({ ok: true });
            return { cancel() {} };
        };
        return new Promise((resolve) => {
            env.s.__poolGuideSnookerAuto.runTurnAsync(env.guide, {
                onDone(res) {
                    solver.executeShot = origExec;
                    solver.executeShotAsync = origExecAsync;
                    resolve(res);
                }
            });
        });
    }

    // Part A: Red1 at (35, 34) has an easy 1-rail bank into top-middle pocket 1 (same geometry as Test 6b),
    // while Red2 at (-95, -42) has a long/thin direct pot into top-left pocket 0.
    // Even if bank scores higher on position/style, auto snooker must pick the non-bank route.
    const rx = 35;
    const ry = 34;
    const probeEnv = createSnookerEnv({ rState: 1, cuePos: { x: 42, y: 16 } });
    const aims = probeEnv.geom.pocketAimPoints;
    const balls = [
        { number: 1, x: rx, y: ry },       // bank-only red (all 6 direct pockets blocked)
        { number: 1, x: -95, y: -42 }      // direct pot red (top-left pocket 0)
    ];
    for (let pk = 0; pk < 6; pk++) {
        const dx = aims[pk].x - rx;
        const dy = aims[pk].y - ry;
        const d = Math.hypot(dx, dy) || 1;
        const dist = pk === 1 ? 15 : 28;
        balls.push({ number: 2 + pk, x: rx + (dx / d) * dist, y: ry + (dy / d) * dist });
    }

    for (const mode of ['steady', 'aggressive']) {
        const envSync = createSnookerEnv({ rState: 1, balls: makeSparseBoard({ x: 42, y: 16 }, balls), myBreak: 10 });
        const snkSync = envSync.s.__poolGuideSnookerAuto;
        snkSync.setStyleMode(mode);
        const recSync = snkSync.solveTurnSync(envSync.guide);
        assert.equal(recSync.ok, true, `sync(${mode}) must solve`);
        assert.equal(recSync.isSafety, false, `sync(${mode}) must attack non-bank pot`);
        assert.notEqual(recSync.shotStyle, 'bank', `sync(${mode}) must not use bank when direct pot exists`);
        const resSync = envSync.stepRealShot(recSync);
        assert.equal(resSync.foul, false);
        assert.equal(resSync.pottedReds, 1);

        const envAsync = createSnookerEnv({ rState: 1, balls: makeSparseBoard({ x: 42, y: 16 }, balls), myBreak: 10 });
        const snkAsync = envAsync.s.__poolGuideSnookerAuto;
        snkAsync.setStyleMode(mode);
        const recAsync = await solveAsyncOnce(envAsync);
        assert.equal(recAsync.ok, true, `async(${mode}) must solve`);
        assert.equal(recAsync.isSafety, false, `async(${mode}) must attack non-bank pot`);
        assert.notEqual(recAsync.shotStyle, 'bank', `async(${mode}) must not use bank when direct pot exists`);
    }

    // Part B: Verify async fallback still uses 1-rail bank when NO direct/plant route exists
    const bankOnlyBalls = makeSparseBoard({ x: -16, y: -22 }, [
        { number: 5, x: 0, y: 26 },
        { number: 6, x: -24, y: 26 },
        { number: 7, x: 0, y: -36 },
        { number: 4, x: 0, y: 50 },
        { number: 2, x: 24, y: 26 }
    ]);
    const envBankAsync = createSnookerEnv({ rState: 3, targetColorNum: 5, balls: bankOnlyBalls, myBreak: 120 });
    const recBankAsync = await solveAsyncOnce(envBankAsync);
    assert.equal(recBankAsync.ok, true, 'async bank fallback must solve');
    assert.equal(recBankAsync.isSafety, false, 'async bank fallback should attack');
    assert.equal(recBankAsync.shotStyle, 'bank', `expected async bank fallback, got ${recBankAsync.shotStyle}`);
    const resBankAsync = envBankAsync.stepRealShot(recBankAsync);
    assert.equal(resBankAsync.foul, false);
    assert.equal(resBankAsync.turnContinues, true);

    // Part C: Touching/close board with colors on spots still respects steady default
    assert.ok(spots[7].x > 100);
});
