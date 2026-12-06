const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');

const { fixture: bankFixture } = require('./bank-fixture.cjs');

const breakSolverCode = fs.readFileSync(path.join(__dirname, '..', 'break_solver.js'), 'utf8');
const wujinAutoCode = fs.readFileSync(path.join(__dirname, '..', 'wujin_auto.js'), 'utf8');
const liveControlsCode = fs.readFileSync(path.join(__dirname, '..', 'live_controls.js'), 'utf8');

const WUJIN_RADIUS = 3.52758375 * 0.75; // 2.6456878125
const STANDARD_RADIUS = 3.52758375;

function buildTenByFiveGeometry() {
    const corner = [
        [0, 9.5], [-5.08, 4.967], [-10.42, 4.967 - 4.133], [-11.2, -5.7], [-9.7, -9.7],
        [-5.7, -11.2], [4.967 - 4.133, -10.42], [4.967, -5.08], [10, 0]
    ];
    const side = [
        [-7.8, 0], [-6.1, -5.1], [-5.7, -9.2], [-3.7, -11.9], [0, -13.2],
        [3.7, -11.9], [5.7, -9.2], [6.1, -5.1], [7.8, 0]
    ];
    const length = 254;
    const width = 127;
    const u = length / 2;
    const c = width / 2;
    const shape = [];
    for (let i = 0; i < corner.length; i++) shape.push({ x: corner[i][0] - u, y: corner[i][1] - c });
    for (let i = 0; i < side.length; i++) shape.push({ x: side[i][0], y: side[i][1] - c });
    for (let i = corner.length - 1; i >= 0; i--) shape.push({ x: -corner[i][0] + u, y: corner[i][1] - c });
    for (let i = 0; i < corner.length; i++) shape.push({ x: -corner[i][0] + u, y: -corner[i][1] + c });
    for (let i = side.length - 1; i >= 0; i--) shape.push({ x: side[i][0], y: -side[i][1] + c });
    for (let i = corner.length - 1; i >= 0; i--) shape.push({ x: corner[i][0] - u, y: -corner[i][1] + c });

    const pockets = [
        { x: -130.8, y: -67.3 },
        { x: 0, y: -72 },
        { x: 130.8, y: -67.3 },
        { x: 130.8, y: 67.3 },
        { x: 0, y: 72 },
        { x: -130.8, y: 67.3 }
    ];
    return {
        shape,
        pockets,
        pocketRadius: 8,
        length,
        width,
        bounds: { left: -u, right: u, top: -c, bottom: c, x: -u, y: -c, width, height: width }
    };
}

function makeBall(sandbox, number, classification, x, y, radius = WUJIN_RADIUS, mass = null) {
    const Ball = sandbox.LogicalBall;
    const b = new Ball(number, radius, classification);
    b.state = Ball.nSTATE_IN_PLAY;
    b.position.init(x, y);
    if (mass !== null) {
        b.mass = mass;
    } else {
        b.mass = (4 / 3) * Math.PI * Math.pow(radius, 3) * 1.667;
    }
    return b;
}

function runRealTableShot(sandbox, table, rec) {
    const cue = table.cueBall;
    if (rec.moveCue && cue.movable) {
        cue.position.init(rec.cueX, rec.cueY);
    }
    const sim = sandbox.__poolGuideBreakSolver.buildSimulator(table);
    sim.m_cShotResults.clear();
    sim.setTableData(table.m_cTableProperties.pocketRadius, table.m_cTableShape, table.m_cTableProperties.pockets);
    sim.setBalls(table.m_cBalls, null, 0, false);
    sandbox.__poolGuideBreakSolver.syncClonedBallMasses(sim, table.m_cBalls);
    sim.resetBalls();
    const cueClone = sim.m_cBalls[0];
    sandbox.Table.calculateShot(cueClone, rec.power, rec.angle, rec.englishX || 0, rec.englishY || 0);
    for (let step = 0; step < 2400; step++) {
        const active = sim.process(0.01);
        if (!active) break;
    }
    // Copy positions & states back to real table
    for (let i = 0; i < table.m_cBalls.length; i++) {
        table.m_cBalls[i].position.init(sim.m_cBalls[i].position.x, sim.m_cBalls[i].position.y);
        table.m_cBalls[i].state = sim.m_cBalls[i].state;
        table.m_cBalls[i].velocity.init(0, 0);
    }
    return sim.m_cShotResults;
}

function setupWuJinScene(ballConfigs, opts = {}) {
    const f = bankFixture([], [], { physics: true });
    const s = f.s;
    s.setTimeout = setTimeout;
    s.clearTimeout = clearTimeout;
    s.Table.nBALL_TOWARDS_POCKET_SPEED = 120;
    s.Table.nBALL_IN_POCKET_SPEED = 1.5;
    s.BallPropertiesCue = { BALL_CLASSIFICATION_CUE: 0 };
    s.LogicalBall.BALL_IRON_NUMBER = 25;
    s.LogicalBall.BALL_GLASS_NUMBER = 26;
    s.LogicalBall.BALL_IRON_BIG_NUMBER = 27;
    s.LogicalBall.BALL_BREAD_NUMBER = 28;
    s.BallPropertiesLevelGame = {
        BALL_CLASSIFICATION_REDBALL: 1,
        BALL_CLASSIFICATION_BLOCKBALL: 2,
        BALL_CLASSIFICATION_Glass: 11,
        BALL_CLASSIFICATION_Iron: 12
    };
    s.PoolMath.billiardPhysics = function (e, t) {
        const i = t.position.x - e.position.x;
        const n = t.position.y - e.position.y;
        const angle = Math.atan2(n, i);
        const o = Math.sin(angle);
        const a = Math.cos(angle);
        let r = e.velocity.x * a + e.velocity.y * o;
        const l = e.velocity.y * a - e.velocity.x * o;
        let h = t.velocity.x * a + t.velocity.y * o;
        const c = t.velocity.y * a - t.velocity.x * o;
        const u = r - h;
        r = ((e.mass - t.mass) * r + 2 * t.mass * h) / (e.mass + t.mass);
        h = u + r;
        e.velocity.x = r * a - l * o;
        e.velocity.y = l * a + r * o;
        t.velocity.x = h * a - c * o;
        t.velocity.y = c * a + h * o;
        if (e.number === 28 || t.number === 28) {
            if (e.number === 28) { e.velocity.x *= 0.22; e.velocity.y *= 0.22; }
            else { t.velocity.x *= 0.22; t.velocity.y *= 0.22; }
        }
    };
    s.PoolMath.ballIronBallCollision = function (e, t) { s.PoolMath.billiardPhysics(e, t); };
    s.PoolMath.ballGlassBallCollision = function (e, t) {
        s.PoolMath.billiardPhysics(e, t);
        if (e.classification === 11) { e.velocity.x = 0; e.velocity.y = 0; }
        if (t.classification === 11) { t.velocity.x = 0; t.velocity.y = 0; }
    };

    s.GameType = {
        BALL_8: '8ball1v1',
        BALL_8_WUJIN: 'ball8wujin',
        isWUJing: g => Boolean(g && g.indexOf('wujin') > -1),
        is8Ball: g => Boolean(g && g.indexOf('8ball') > -1),
        is9Ball: () => false,
        isTSBall: () => false
    };
    s.BaseDef.gameType = 'ball8wujin';
    s.PoolMath.CUE_PROPERTIES_MAX_POWER = opts.maxPower || 420;
    s.PoolMath.CUE_PROPERTIES_SPIN = 1;
    s.PoolCanvas = {
        truncateNumber(v) {
            const n = String(v);
            if (n.indexOf('.') > -1) {
                const p = n.split('.');
                return parseFloat(p[0] + '.' + p[1].substr(0, 8));
            }
            return v;
        }
    };

    const geom = buildTenByFiveGeometry();
    const cue = makeBall(s, 0, 0, opts.cueX ?? -63.5, opts.cueY ?? 0, WUJIN_RADIUS);
    cue.movable = Boolean(opts.cueMovable);
    cue.ballIndex = 0;
    const balls = [cue];
    for (let i = 0; i < ballConfigs.length; i++) {
        const cfg = ballConfigs[i];
        const b = makeBall(
            s,
            cfg.number,
            cfg.classification,
            cfg.x,
            cfg.y,
            cfg.radius ?? WUJIN_RADIUS,
            cfg.mass ?? null
        );
        b.ballIndex = i + 1;
        balls.push(b);
    }

    const nominatedCalls = [];
    const rules = {
        __gameClass: 'RulesWuJin',
        player: { __gameClass: 'LocalPoolPlayer' },
        m_nState: 1,
        m_nConsecutiveTurns: 0,
        cueShootGanCount: 0,
        totalGanCount: opts.totalGanCount ?? 8,
        lockPocketsArr: opts.lockPocketsArr || [0, 0, 0, 0, 0, 0],
        pocketsDataArr: opts.pocketsDataArr || [],
        pocketsScoreArr: opts.pocketsScoreArr || [],
        m_nominatePocket: Boolean(opts.m_nominatePocket),
        m_nominatePocketIndex: opts.m_nominatePocketIndex !== undefined ? opts.m_nominatePocketIndex : -1,
        isIngame: true,
        isTakeShot: false,
        getCurGanCount() { return this.totalGanCount; },
        getPocketIsLock(i) { return Boolean(this.lockPocketsArr && this.lockPocketsArr[i] > 0); },
        takeShotAllowed() { return !this.isTakeShot; },
        nominatePocket(idx) {
            this.m_nominatePocketIndex = idx;
            nominatedCalls.push(idx);
            if (view.poolCanvas) { view.poolCanvas.m_isCallingPockets = false; }
            if (guide.visualCue) { guide.visualCue.visible = true; }
            view._powerView.isEnabled = true;
        }
    };

    const table = f.table;
    Object.assign(table, {
        _isLevelGame: Boolean(opts.isLevelGame),
        cueBall: cue,
        m_cBalls: balls,
        m_cTableShape: geom.shape,
        m_cTableCollisionBounds: geom.bounds,
        m_cTableProperties: {
            length: geom.length,
            width: geom.width,
            pockets: geom.pockets,
            pocketRadius: geom.pocketRadius
        },
        animator: { animating: false },
        ballProperties: opts.ballProperties || {
            isDuoboGame: () => false
        }
    });

    const shotsFired = [];
    const view = {
        __gameClass: 'WuJinGameView',
        isStart: true,
        isDispose: false,
        _isHuiFuBalls: true,
        _targetPower: opts.staleTargetPower || 0,
        rule: rules,
        _powerView: { isEnabled: !opts.m_isCallingPockets },
        _crossView: { englishX: 0, englishY: 0 },
        poolCanvas: {
            englishControl: { englishX: 0, englishY: 0 },
            m_isCallingPockets: Boolean(opts.m_isCallingPockets)
        },
        isMainPlayerOperation: () => true
    };
    const visualCue = {
        logicalRotation: 0,
        power: 0,
        visible: !opts.m_isCallingPockets,
        _gameView: view,
        setPower(p) { this.power = p; },
        moveToCueBall() {},
        shootBall() {
            shotsFired.push({
                angle: this.logicalRotation,
                power: this.power,
                englishX: view.poolCanvas.englishControl.englishX,
                englishY: view.poolCanvas.englishControl.englishY,
                cueX: cue.position.x,
                cueY: cue.position.y,
                targetPowerAfter: view._targetPower
            });
        }
    };
    view.poolCanvas.visualCue = visualCue;

    const guide = f.guide;
    Object.assign(guide, {
        _gameView: view,
        visualCue,
        m_cTable: table,
        aimAngle: 0,
        stage: {},
        updateGuide() {}
    });

    vm.runInContext(breakSolverCode, s);
    vm.runInContext(wujinAutoCode, s);

    return {
        s,
        f,
        guide,
        table,
        cue,
        balls,
        rules,
        view,
        visualCue,
        shotsFired,
        nominatedCalls,
        solver: s.__poolGuideBreakSolver,
        wujin: s.__poolGuideWuJinAuto
    };
}

test('wujin_auto.js and modified runtime JS files parse strictly as ES5', () => {
    for (const file of ['wujin_auto.js', 'bank_physics.js', 'break_solver.js', 'guide.js', 'live_controls.js']) {
        const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
        acorn.parse(code, { ecmaVersion: 5 });
    }
});

test('multi-ball WuJin stage clears cleanly across consecutive shots on 254x127 0.75x table', () => {
    const env = setupWuJinScene([
        { number: 1, classification: 1, x: 40, y: -25 },
        { number: 2, classification: 1, x: -30, y: 20 },
        { number: 3, classification: 1, x: 85, y: 40 }
    ], { cueX: -60, cueY: 0 });

    let safety = 0;
    while (safety++ < 6) {
        const info = env.wujin.inspectTurn(env.guide);
        if (!info.ready) break;
        const res = env.wujin.solveTurnSync(env.guide);
        assert.equal(res.ok, true, res.error);
        assert.ok(res.potted.length >= 1, 'should pot at least one target ball');
        const sr = runRealTableShot(env.s, env.table, res);
        assert.ok(!sr.isBallPocketed(env.cue), 'cue ball must not scratch');
    }
    const remaining = env.balls.slice(1).filter(b => b.state === env.s.LogicalBall.nSTATE_IN_PLAY);
    assert.equal(remaining.length, 0, 'all target balls should be cleared');
});

test('avoids Glass ball (classification 11, number 26) completely', () => {
    // Glass ball directly blocks the natural easy pot into top-right pocket, while bottom-right pocket is clean
    const env = setupWuJinScene([
        { number: 1, classification: 1, x: 90, y: -42 },
        { number: 26, classification: 11, x: 108, y: -53, mass: 100 },
        { number: 2, classification: 1, x: 95, y: 45 }
    ], { cueX: -20, cueY: 0, isLevelGame: true });

    const res = env.wujin.solveTurnSync(env.guide);
    assert.equal(res.ok, true, res.error);
    assert.ok(res.potted.length >= 1);
    const sr = runRealTableShot(env.s, env.table, res);
    for (const c of sr.ballCollisions) {
        assert.notEqual(c.ballA.classification, 11);
        assert.notEqual(c.ballB.classification, 11);
    }
});

test('preserves custom mass on Bread/Iron balls in TableTest and never pockets Block ball', () => {
    const env = setupWuJinScene([
        { number: 1, classification: 1, x: 95, y: 45 },
        { number: 28, classification: 2, x: 40, y: 20, mass: 3500 },
        { number: 27, classification: 12, x: -20, y: -30, radius: STANDARD_RADIUS * 8, mass: 1e7 }
    ], { cueX: -80, cueY: 35, isLevelGame: true });

    const sim = env.solver.buildSimulator(env.table);
    sim.setBalls(env.table.m_cBalls, null, 0, false);
    // Verify TableTest.setBalls wiped mass, and syncClonedBallMasses restores it
    assert.notEqual(sim.m_cBalls[2].mass, 3500);
    env.solver.syncClonedBallMasses(sim, env.table.m_cBalls);
    assert.equal(sim.m_cBalls[2].mass, 3500);
    assert.equal(sim.m_cBalls[3].mass, 1e7);

    const res = env.wujin.solveTurnSync(env.guide);
    assert.equal(res.ok, true, res.error);
    const sr = runRealTableShot(env.s, env.table, res);
    for (const pc of sr.pocketCollisions) {
        assert.notEqual(pc.ball.classification, 2, 'must never pot Block/Bread ball');
    }
});

test('finds 1-cushion kick pot around Big Iron ball (number 27, mass 1e7) when direct path is blocked', () => {
    // Big Iron ball sits at (-20, 0) with radius ~28.2, blocking direct line from cue (-80, 0) to target (40, 0)
    // Top rail kick around (-20, -60) reaches target cleanly into right pocket
    const env = setupWuJinScene([
        { number: 27, classification: 12, x: -20, y: 4, radius: STANDARD_RADIUS * 8, mass: 1e7 },
        { number: 1, classification: 1, x: 75, y: -38 }
    ], { cueX: -85, cueY: -10, isLevelGame: true, maxPower: 520 });

    const res = env.wujin.solveTurnSync(env.guide);
    assert.equal(res.ok, true, res.error);
    assert.ok(res.potted.length >= 1, 'should find kick/bank pot around Big Iron ball');
    const sr = runRealTableShot(env.s, env.table, res);
    assert.ok(sr.isBallPocketedByNumber(1));
    assert.ok(!sr.isBallPocketed(env.cue));
});

test('never pots into locked pockets and prioritizes yzd bomb pocket', () => {
    // Target 1 near pocket 2 (top-right, locked!) and pocket 3 (bottom-right, yzd bomb!)
    // Target 2 near pocket 5 (bottom-left, normal)
    const env = setupWuJinScene([
        { number: 1, classification: 1, x: 106, y: 48 },
        { number: 2, classification: 1, x: -105, y: 48 }
    ], {
        cueX: 0,
        cueY: 0,
        lockPocketsArr: [0, 0, 1, 0, 0, 0],
        pocketsDataArr: [[], [], [], ['yzd'], [], []]
    });

    const res = env.wujin.solveTurnSync(env.guide);
    assert.equal(res.ok, true, res.error);
    assert.equal(res.potted[0].pocketIndex, 3, 'should select yzd bomb pocket 3');
    assert.equal(res.clearsByBomb, true);
    assert.equal(res.stageClear, true);

    // Now lock pocket 3 too, only pocket 5 is unlocked for target 2
    const env2 = setupWuJinScene([
        { number: 1, classification: 1, x: 108, y: 50 },
        { number: 2, classification: 1, x: -105, y: 48 }
    ], {
        cueX: 0,
        cueY: 0,
        lockPocketsArr: [0, 0, 0, 1, 0, 0]
    });
    const res2 = env2.wujin.solveTurnSync(env2.guide);
    assert.equal(res2.ok, true, res2.error);
    for (const p of res2.potted) {
        assert.notEqual(p.pocketIndex, 3, 'must never pot into locked pocket 3');
    }
});

test('calls rules.nominatePocket when DingDai is active and clears stale _targetPower on shoot', async () => {
    const env = setupWuJinScene([
        { number: 1, classification: 1, x: 96, y: -46 }
    ], {
        cueX: 20,
        cueY: -10,
        m_nominatePocket: true,
        m_isCallingPockets: true,
        staleTargetPower: 999
    });

    const res = await new Promise(resolve => {
        env.wujin.runTurnAsync(env.guide, { onDone: resolve });
    });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.fired, true);
    assert.equal(env.nominatedCalls.length, 1);
    assert.equal(env.nominatedCalls[0], 2);
    assert.equal(env.shotsFired.length, 1);
    assert.equal(env.view._targetPower, 0, 'stale _targetPower must be cleared');
});

test('chooseBestBuff prefers TYPE3 (+shots) and stepUiFlow handles modals and stamina guard', () => {
    const env = setupWuJinScene([{ number: 1, classification: 1, x: 80, y: 0 }]);
    const s = env.s;

    const picked = env.wujin.chooseBestBuff([
        { id: 101, type: 1, parameter: 20 },
        { id: 102, type: 6, parameter: 15 },
        { id: 103, type: 3, parameter: 2 }
    ], env.view);
    assert.equal(picked.id, 103);

    const calls = [];
    s.MessageHelper = {
        sendUserDaoJu(id) { calls.push(['sendUserDaoJu', id]); },
        sendWuJingEnter() { calls.push(['sendWuJingEnter']); }
    };
    s.MainUser = { instance: { power: 25 } };

    // 1. Buff select modal
    let openGetCalled = false;
    const wm = {
        _wuJinGameView: env.view,
        _daoJuSelect: { _daoJuArr: [{ id: 101, type: 1, parameter: 20 }, { id: 103, type: 3, parameter: 2 }] },
        updateActiveBuff(id) { calls.push(['updateActiveBuff', id]); },
        openDaoJuGet(arr) { openGetCalled = arr[0].id; wm._daoJuSelect = null; wm._daoJuGet = { sureBtn: {}, onBtnClick(btn) { wm._daoJuGet = null; calls.push(['confirmDaoJuGet']); } }; }
    };
    s.ModuleManager = { wuJinModule: wm };

    const realNow = Date.now;
    let fakeNow = 10000;
    s.Date.now = () => fakeNow;

    assert.equal(env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: false }), null); // initial see
    fakeNow += 700;
    const r1 = env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: false });
    assert.equal(r1.action, 'buff-picked');
    assert.equal(r1.buffId, 103);
    assert.equal(openGetCalled, 103);

    // 2. Buff get confirm modal
    fakeNow += 1000;
    assert.equal(env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: false }), null);
    fakeNow += 600;
    const r2 = env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: false });
    assert.equal(r2.action, 'buff-confirmed');
    assert.equal(wm._daoJuGet, null);

    // 3. Revive modal skipped when autoWuJinLoop is true
    wm._reviTimeView = { close() { wm._reviTimeView = null; wm._winView = { nextBtn: {}, onBtnClick() { calls.push(['winNext']); wm._winView = null; } }; } };
    fakeNow += 800;
    assert.equal(env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: true }), null);
    fakeNow += 800;
    const r3 = env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: true });
    assert.equal(r3.action, 'revive-skipped');

    // 4. Low power pauses winView auto-next
    s.MainUser.instance.power = 10;
    fakeNow += 2000;
    const r4 = env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: true });
    assert.equal(r4.action, 'paused-low-power');

    // 5. Sufficient power triggers nextBtn
    s.MainUser.instance.power = 20;
    fakeNow += 100;
    assert.equal(env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: true }), null);
    fakeNow += 1000;
    const r5 = env.wujin.stepUiFlow({ autoWuJin: true, autoWuJinLoop: true });
    assert.equal(r5.action, 'next-run');
    assert.ok(calls.some(c => c[0] === 'winNext'));

    s.Date.now = realNow;
});

test('live_controls integrates autoWuJin with 320ms settle debounce and clean toggle-off cancel', () => {
    const env = setupWuJinScene([
        { number: 1, classification: 1, x: 96, y: -46 }
    ], { cueX: 20, cueY: -10 });
    const s = env.s;

    class Element {
        constructor(tag) { this.tagName = tag; this.style = {}; this.children = []; this.events = {}; this.attributes = {}; }
        appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
        removeChild(child) { this.children = this.children.filter(item => item !== child); child.parentNode = null; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, cb) { this.events[name] = cb; }
        fire(name = 'click') { this.events[name]({ stopPropagation() {} }); }
    }
    const body = new Element('body');
    function find(node, id) { if (node.id === id) return node; for (const c of node.children) { const r = find(c, id); if (r) return r; } return null; }
    s.document = { body, hidden: false, createElement: tag => new Element(tag), getElementById: id => find(body, id) };
    const saved = new Map();
    s.localStorage = { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
    const intervals = new Map();
    let tid = 0;
    s.setInterval = cb => { intervals.set(++tid, cb); return tid; };
    s.clearInterval = id => intervals.delete(id);
    s.egret.MainContext.instance.stage.$children = [env.guide];

    let fakeNow = 50000;
    s.Date.now = () => fakeNow;

    vm.runInContext(liveControlsCode, s);
    s.__poolGuideControls.mount(s.__poolGuideExtender);

    const wujinBtn = s.document.getElementById('poolguide-toggle-autoWuJin');
    const loopBtn = s.document.getElementById('poolguide-toggle-autoWuJinLoop');
    assert.ok(wujinBtn && loopBtn);

    wujinBtn.fire('click');
    assert.equal(s.__poolGuideExtender.settings.autoWuJin, true);

    const tick = [...intervals.values()][0];
    // First tick records settle timestamp (0ms elapsed) -> does not start solver yet
    tick();
    assert.equal(env.shotsFired.length, 0);

    // Within 320ms -> still waiting
    fakeNow += 200;
    tick();
    assert.equal(env.shotsFired.length, 0);

    // After 320ms -> starts async solver
    fakeNow += 200;
    tick();

    return new Promise((resolve, reject) => {
        const deadline = Date.now() + 4000;
        function poll() {
            if (env.shotsFired.length >= 1) {
                assert.equal(env.shotsFired.length, 1);
                wujinBtn.fire('click');
                assert.equal(s.__poolGuideExtender.settings.autoWuJin, false);
                resolve();
                return;
            }
            if (Date.now() > deadline) {
                reject(new Error('Timed out waiting for live_controls autoWuJin shot'));
                return;
            }
            setTimeout(poll, 40);
        }
        setTimeout(poll, 40);
    });
});
