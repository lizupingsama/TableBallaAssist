const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');

const { fixture: bankFixture } = require('./bank-fixture.cjs');

const breakSolverCode = fs.readFileSync(path.join(__dirname, '..', 'break_solver.js'), 'utf8');
const luckBallAutoCode = fs.readFileSync(path.join(__dirname, '..', 'luck_ball_auto.js'), 'utf8');
const liveControlsCode = fs.readFileSync(path.join(__dirname, '..', 'live_controls.js'), 'utf8');

const BALL_RADIUS = 3.52758375;
const RING_RADII = [0, 161.5, 119.5, 78, 36];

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

function makeBall(sandbox, number, classification, x, y, inPlay = true) {
    const Ball = sandbox.LogicalBall;
    const b = new Ball(number, BALL_RADIUS, classification);
    b.state = inPlay ? Ball.nSTATE_IN_PLAY : Ball.nSTATE_OFF_TABLE;
    b.position.init(x, y);
    b.mass = (4 / 3) * Math.PI * Math.pow(BALL_RADIUS, 3) * 1.667;
    return b;
}

function createUnitConverter(scale = 4.0, originX = 560, originY = 290) {
    return {
        getVisualXPosition: lx => originX + lx * scale,
        getVisualYPosition: ly => originY + ly * scale,
        getLogicalXPosition: vx => (vx - originX) / scale,
        getLogicalYPosition: vy => (vy - originY) / scale,
        getVisualSize: sz => sz * scale
    };
}

function setupLuckBallScene(cfg = {}) {
    const f = bankFixture([], [], { physics: true });
    const s = f.s;
    s.setTimeout = setTimeout;
    s.clearTimeout = clearTimeout;
    s.Table.nBALL_TOWARDS_POCKET_SPEED = 120;
    s.Table.nBALL_IN_POCKET_SPEED = 1.5;

    const geom = buildTenByFiveGeometry();
    const scale = cfg.scale || 4.0;
    const uc = createUnitConverter(scale);
    const maxPower = cfg.maxPower || 420;
    const maxSpin = cfg.maxSpin !== undefined ? cfg.maxSpin : 0.85;
    s.PoolMath.CUE_PROPERTIES_MAX_POWER = maxPower;
    s.PoolMath.CUE_PROPERTIES_SPIN = maxSpin;
    s.GameType = {
        LUCK_SHOOT: 'luckshoot',
        LUCK_isInfinite: 'Infinite',
        BALL_8: '8ball1v1'
    };
    const isInfinite = !!cfg.infinite;
    s.BaseDef = { gameType: isInfinite ? s.GameType.LUCK_isInfinite : s.GameType.LUCK_SHOOT };
    s.GameModel = { instance: { tableState: cfg.tableState !== undefined ? cfg.tableState : 0 } };

    const cuePos = cfg.cue || { x: 80, y: 0 };
    const eightPos = cfg.eight || { x: 20, y: 0 };
    const obsPos = cfg.obstacle || null;

    const balls = [
        makeBall(s, 0, 0, cuePos.x, cuePos.y, true),
        makeBall(s, 8, 3, eightPos.x, eightPos.y, true),
        makeBall(s, 1, 2, obsPos ? obsPos.x : 0, obsPos ? obsPos.y : 0, !!obsPos)
    ];
    balls.forEach((b, idx) => { b.ballIndex = idx; });

    const table = f.table;
    table.m_cBalls = balls;
    table.balls = balls;
    table.cueBall = balls[0];
    table.m_cTableShape = geom.shape;
    table.m_cTableCollisionBounds = geom.bounds;
    table.m_cTableProperties = {
        length: geom.length,
        width: geom.width,
        pocketRadius: geom.pocketRadius,
        pockets: geom.pockets,
        headSpot: { x: -63.5, y: 0 },
        footSpot: { x: 63.5, y: 0 },
        centerSpot: { x: 0, y: 0 }
    };
    table.animator = { animating: !!cfg.animating };

    const hzLogical = cfg.hitZone || { x: -75, y: 0 };
    const hitZone = {
        x: uc.getVisualXPosition(hzLogical.x),
        y: uc.getVisualYPosition(hzLogical.y),
        rArr: RING_RADII.slice(),
        checkHit(vx, vy) {
            const d = Math.hypot(vx - this.x, vy - this.y);
            for (let i = this.rArr.length - 1; i >= 1; i--) {
                if (this.rArr[i] >= d) return i;
            }
            return -1;
        }
    };

    function LuckBallRules() {}
    const rules = new LuckBallRules();
    rules.isIngame = cfg.isIngame !== false;
    rules.isTakeShot = !!cfg.isTakeShot;
    rules.takeShotAllowed = () => !table.animator.animating;
    rules.table = table;

    const shotsFired = [];
    const englishControl = { englishX: 0, englishY: 0 };
    const visualCue = f.guide.visualCue;
    visualCue.logicalRotation = 0;
    visualCue.power = 0;
    visualCue.visible = cfg.cueVisible !== false;
    visualCue.setPower = p => { visualCue.power = p; };
    visualCue.shootBall = () => {
        if (visualCue.power <= 15) return;
        shotsFired.push({
            angle: visualCue.logicalRotation,
            power: visualCue.power,
            englishX: englishControl.englishX,
            englishY: englishControl.englishY
        });
        view._powerView._powerShowView._isEnabled = false;
        visualCue.visible = false;
        table.animator.animating = true;
    };

    function LuckBallGameView() {}
    const view = new LuckBallGameView();
    view.isDispose = false;
    view.isStart = cfg.isStart !== false;
    view.isLoadTable = !!cfg.isLoadTable;
    view._curGameType = isInfinite ? 3 : 0;
    view._luckBallHitZone = hitZone;
    view._radius = uc.getVisualSize(BALL_RADIUS);
    view.rule = rules;
    view.playGroup = { visible: !!cfg.playGroupVisible };
    view.missGroup = { visible: !!cfg.missGroupVisible };
    view._awardPanel = cfg.awardPanelOpen ? {} : null;
    view._getAwardView = cfg.getAwardOpen ? {} : null;
    view._powerView = { _powerShowView: { _isEnabled: cfg.powerEnabled !== false } };
    view.poolCanvas = {
        visualCue,
        rules,
        englishControl,
        unitConverter: uc
    };

    f.guide._gameView = view;
    f.guide.visualCue = visualCue;
    f.guide.m_cTable = table;
    f.guide.m_cUnitConverter = uc;
    f.guide.stage = {};
    f.guide.updateGuide = () => {};

    const origIs = s.egret.is;
    s.egret.is = function (obj, name) {
        if (name === 'LuckBallRules') return obj === rules;
        if (name === 'LuckBallGameView') return obj === view;
        return origIs.call(this, obj, name);
    };

    vm.runInContext(breakSolverCode, s);
    vm.runInContext(luckBallAutoCode, s);

    function verifyRealShot(rec) {
        const sim = s.__poolGuideBreakSolver.buildSimulator(table);
        sim.m_cShotResults.clear();
        sim.setTableData(table.m_cTableProperties.pocketRadius, table.m_cTableShape, table.m_cTableProperties.pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        s.__poolGuideBreakSolver.syncClonedBallMasses(sim, table.m_cBalls);
        sim.resetBalls();
        const cueClone = sim.m_cBalls[0];
        if (!isInfinite) {
            s.Table.calculateBotShot(cueClone, rec.power, rec.angle, rec.englishX || 0, rec.englishY || 0);
        } else {
            s.Table.calculateShot(cueClone, rec.power, rec.angle, rec.englishX || 0, rec.englishY || 0);
        }
        for (let step = 0; step < 2400; step++) {
            if (!sim.process(0.01)) break;
        }
        const b8 = sim.m_cBalls[1];
        assert.equal(b8.state, s.LogicalBall.nSTATE_IN_PLAY, '8-ball must remain on table');
        const vx = uc.getVisualXPosition(b8.position.x);
        const vy = uc.getVisualYPosition(b8.position.y);
        const ring = hitZone.checkHit(vx, vy);
        const distVisual = Math.hypot(vx - hitZone.x, vy - hitZone.y);
        return { ring, distVisual, x: b8.position.x, y: b8.position.y };
    }

    return { s, f, guide: f.guide, view, rules, table, hitZone, shotsFired, verifyRealShot };
}

test('luck_ball_auto.js and modified runtime files parse strictly as ES5', () => {
    const files = [
        path.join(__dirname, '..', 'luck_ball_auto.js'),
        path.join(__dirname, '..', 'live_controls.js'),
        path.join(__dirname, '..', 'break_solver.js'),
        path.join(__dirname, '..', 'guide.js'),
        path.join(__dirname, '..', 'noroot-game', 'settings_ui.js')
    ];
    for (const file of files) {
        const src = fs.readFileSync(file, 'utf8');
        assert.doesNotThrow(() => {
            acorn.parse(src, { ecmaVersion: 5, sourceType: 'script' });
        }, `${path.basename(file)} failed strict ES5 parse`);
    }
});

test('Lucky Ball (LUCK_SHOOT calculateBotShot) hits Ring 4 dead-center across straight and angled 2-ball layouts', () => {
    const cases = [
        { name: 'right-to-left straight', cue: { x: 90, y: 0 }, eight: { x: 25, y: 0 }, hitZone: { x: -72, y: 0 } },
        { name: 'left-to-right straight', cue: { x: -95, y: 12 }, eight: { x: -20, y: 8 }, hitZone: { x: 75, y: 4 } },
        { name: '10-deg cut right-to-left', cue: { x: 92, y: 24 }, eight: { x: 35, y: 5 }, hitZone: { x: -65, y: -12 } },
        { name: '22-deg cut left-to-right', cue: { x: -88, y: -32 }, eight: { x: -28, y: 2 }, hitZone: { x: 68, y: 18 } },
        { name: 'short gentle shot', cue: { x: 55, y: -10 }, eight: { x: 18, y: -6 }, hitZone: { x: -25, y: -2 } },
        { name: 'long strong shot', cue: { x: 112, y: 38 }, eight: { x: 42, y: 15 }, hitZone: { x: -84, y: -22 }, maxPower: 650 }
    ];

    for (const c of cases) {
        const sc = setupLuckBallScene(c);
        const rec = sc.s.__poolGuideLuckBallAuto.solveTurnSync(sc.guide);
        assert.equal(rec.ok, true, `${c.name}: solve failed (${rec.error})`);
        assert.equal(rec.hitRing, 4, `${c.name}: expected Ring 4, got ${rec.hitRing} (dist=${rec.distVisual})`);
        assert.ok(rec.distVisual < 6, `${c.name}: expected dead-center (<6px), got ${rec.distVisual.toFixed(2)}px`);
        const real = sc.verifyRealShot(rec);
        assert.equal(real.ring, 4, `${c.name}: real shot missed Ring 4 (got ${real.ring})`);
        assert.ok(real.distVisual < 6, `${c.name}: real shot distVisual=${real.distVisual.toFixed(2)}px`);
    }
});

test('Lucky Ball with obstacle ball (paid mode isAddBall=true) solves around or through obstacle into Ring 4', () => {
    const cases = [
        {
            name: 'center obstacle directly on cue->8 line',
            cue: { x: 92, y: 0 },
            eight: { x: 10, y: 0 },
            obstacle: { x: 52, y: 0.5 },
            hitZone: { x: -72, y: 0 },
            maxPower: 520
        },
        {
            name: 'offset obstacle blocking direct ghost ball',
            cue: { x: -90, y: 20 },
            eight: { x: -10, y: 8 },
            obstacle: { x: -50, y: 12 },
            hitZone: { x: 70, y: -6 },
            maxPower: 560
        }
    ];

    for (const c of cases) {
        const sc = setupLuckBallScene(c);
        const rec = sc.s.__poolGuideLuckBallAuto.solveTurnSync(sc.guide);
        assert.equal(rec.ok, true, `${c.name}: solve failed (${rec.error})`);
        assert.equal(rec.hitRing, 4, `${c.name}: expected Ring 4, got ${rec.hitRing} (${rec.shotType}, dist=${rec.distVisual})`);
        const real = sc.verifyRealShot(rec);
        assert.equal(real.ring, 4, `${c.name}: real shot missed Ring 4 (got ${real.ring}, dist=${real.distVisual.toFixed(1)})`);
    }
});

test('Infinite Lucky Ball (LUCK_isInfinite using linear calculateShot) hits Ring 4 dead-center', () => {
    const sc = setupLuckBallScene({
        infinite: true,
        cue: { x: 85, y: -15 },
        eight: { x: 18, y: -4 },
        hitZone: { x: -74, y: 10 },
        maxPower: 480
    });
    const info = sc.s.__poolGuideLuckBallAuto.inspectTurn(sc.guide);
    assert.equal(info.ready, true);
    assert.equal(info.useBotShot, false);

    const rec = sc.s.__poolGuideLuckBallAuto.solveTurnSync(sc.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.hitRing, 4);
    assert.ok(rec.distVisual < 6, `distVisual=${rec.distVisual}`);
    const real = sc.verifyRealShot(rec);
    assert.equal(real.ring, 4);
});

test('inspectTurn gates modals/disabled power and still allows Round 2 when rules.isTakeShot=true or stale tableState=10', () => {
    assert.equal(setupLuckBallScene({ awardPanelOpen: true }).s.__poolGuideLuckBallAuto.inspectTurn(setupLuckBallScene({ awardPanelOpen: true }).guide).ready, false);

    const sPlay = setupLuckBallScene({ playGroupVisible: true });
    assert.equal(sPlay.s.__poolGuideLuckBallAuto.inspectTurn(sPlay.guide).reason, 'play-group-open');

    const sMiss = setupLuckBallScene({ missGroupVisible: true });
    assert.equal(sMiss.s.__poolGuideLuckBallAuto.inspectTurn(sMiss.guide).reason, 'miss-group-open');

    const sDisabled = setupLuckBallScene({ powerEnabled: false });
    assert.equal(sDisabled.s.__poolGuideLuckBallAuto.inspectTurn(sDisabled.guide).reason, 'power-disabled');

    // Round 2: LuckBallRules never resets OnePlayerRules.isTakeShot, and previous online match may leave tableState=10
    const sRound2 = setupLuckBallScene({ isTakeShot: true, tableState: 10 });
    const info = sRound2.s.__poolGuideLuckBallAuto.inspectTurn(sRound2.guide);
    assert.equal(info.ready, true);
    const rec = sRound2.s.__poolGuideLuckBallAuto.solveTurnSync(sRound2.guide);
    assert.equal(rec.ok, true);
    const fired = sRound2.s.__poolGuideBreakSolver.executeShot(sRound2.guide, rec);
    assert.equal(fired.ok, true, fired.reason);
    assert.equal(sRound2.shotsFired.length, 1);
});

test('live_controls separates auto-play toggles into dedicated 自动打球 menu and runs autoLuckBall once per turn', () => {
    const sc = setupLuckBallScene({
        cue: { x: 88, y: 5 },
        eight: { x: 20, y: 2 },
        hitZone: { x: -72, y: -2 },
        maxPower: 460
    });
    const s = sc.s;
    // Stub optional auto modules so all buttons mount
    s.__poolGuideEightBallAuto = { setStyleMode() {}, inspectTurn() { return { ready: false }; } };
    s.__poolGuideWuJinAuto = { inspectTurn() { return { ready: false }; }, clear() {} };
    s.__poolGuideSnookerAuto = { setStyleMode() {}, inspectTurn() { return { ready: false }; }, clear() {} };

    class Element {
        constructor(tag) { this.tagName = tag; this.style = {}; this.children = []; this.events = {}; this.attributes = {}; }
        appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
        removeChild(child) { this.children = this.children.filter(item => item !== child); child.parentNode = null; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, callback) { this.events[name] = callback; }
        fire(name = 'click') { this.events[name]({ stopPropagation() {} }); }
    }
    const body = new Element('body');
    const find = (node, id) => node.id === id ? node : node.children.map(c => find(c, id)).find(Boolean) || null;
    s.document = { body, createElement: tag => new Element(tag), getElementById: id => find(body, id) };
    s.localStorage = { getItem: () => null, setItem: () => {} };

    let fakeNow = 1000;
    s.Date = { now: () => fakeNow };
    const timeouts = new Map();
    const intervals = new Map();
    let nextId = 0;
    s.setTimeout = (cb, ms) => { const id = ++nextId; timeouts.set(id, { cb, ms: ms || 0 }); return id; };
    s.clearTimeout = id => timeouts.delete(id);
    s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
    s.clearInterval = id => intervals.delete(id);
    s.egret.MainContext.instance.stage.$children = [sc.guide];

    vm.runInContext(liveControlsCode, s);
    s.__poolGuideControls.mount(s.__poolGuideExtender);

    const pocketExpand = find(body, 'poolguide-pocket-expand');
    const pocketOpts = find(body, 'poolguide-pocket-options');
    const autoExpand = find(body, 'poolguide-auto-expand');
    const autoOpts = find(body, 'poolguide-auto-options');

    assert.ok(pocketExpand && pocketOpts && autoExpand && autoOpts);
    assert.equal(pocketExpand.textContent, '入袋开关 ▸');
    assert.equal(autoExpand.textContent, '自动打球 ▸');
    assert.equal(autoOpts.style.display, 'none');

    // Toggle 自动打球 open/close
    autoExpand.fire('click');
    assert.equal(autoOpts.style.display, 'block');
    assert.equal(autoExpand.textContent, '自动打球 ▾');
    autoExpand.fire('click');
    assert.equal(autoOpts.style.display, 'none');

    // Verify ONLY pocket toggles are inside 入袋开关
    const pocketChildIds = pocketOpts.children.map(c => c.id).filter(Boolean);
    assert.deepEqual(pocketChildIds, [
        'poolguide-toggle-firstHitPocket',
        'poolguide-toggle-snookerAllReds',
        'poolguide-toggle-eightBallAllButBlack'
    ]);

    // Verify ALL auto-play controls (speed row + toggles + style row) live inside 自动打球
    const expectedAutoIds = [
        'poolguide-shot-speed-row',
        'poolguide-toggle-autoBreak',
        'poolguide-toggle-autoNineBreak9',
        'poolguide-toggle-autoLagLeftRail',
        'poolguide-toggle-autoEightBall',
        'poolguide-eight-style-row',
        'poolguide-toggle-autoWuJin',
        'poolguide-toggle-autoWuJinLoop',
        'poolguide-toggle-autoSnooker',
        'poolguide-toggle-autoLuckBall',
        'poolguide-toggle-autoRankMatch',
        'poolguide-auto-hint'
    ];
    assert.deepEqual(autoOpts.children.map(c => c.id), expectedAutoIds);

    // Verify 3-tier shot speed buttons default to slow and switch live
    const slowBtn = find(body, 'poolguide-speed-slow');
    const medBtn = find(body, 'poolguide-speed-medium');
    const fastBtn = find(body, 'poolguide-speed-fast');
    assert.ok(slowBtn && medBtn && fastBtn);
    assert.equal(s.__poolGuideExtender.settings.autoShotSpeed, 'slow');
    assert.equal(s.__poolGuideBreakSolver.getShotSpeedMode(), 'slow');
    assert.equal(s.__poolGuideBreakSolver.getShotSpeedFactor(), 1.0);
    assert.equal(slowBtn.attributes['aria-pressed'], 'true');
    medBtn.fire('click');
    assert.equal(s.__poolGuideExtender.settings.autoShotSpeed, 'medium');
    assert.equal(s.__poolGuideBreakSolver.getShotSpeedMode(), 'medium');
    assert.equal(s.__poolGuideBreakSolver.getShotSpeedFactor(), 1.2);
    assert.equal(medBtn.attributes['aria-pressed'], 'true');
    fastBtn.fire('click');
    assert.equal(s.__poolGuideExtender.settings.autoShotSpeed, 'fast');
    assert.equal(s.__poolGuideBreakSolver.getShotSpeedMode(), 'fast');
    assert.equal(s.__poolGuideBreakSolver.getShotSpeedFactor(), 1.4);
    assert.equal(fastBtn.attributes['aria-pressed'], 'true');
    slowBtn.fire('click');
    assert.equal(s.__poolGuideBreakSolver.getShotSpeedMode(), 'slow');

    // Enable autoLuckBall and verify 220ms settle debounce + single shot execution
    const luckBtn = find(body, 'poolguide-toggle-autoLuckBall');
    luckBtn.fire('click');
    assert.equal(s.__poolGuideExtender.settings.autoLuckBall, true);

    const drain = () => {
        let guard = 0;
        while (timeouts.size > 0 && guard++ < 500) {
            for (const [id, item] of [...timeouts.entries()]) {
                timeouts.delete(id);
                fakeNow += item.ms;
                item.cb();
            }
        }
    };
    const tick = () => {
        for (const fn of intervals.values()) fn();
        drain();
    };

    // First tick records settle timestamp -> does not fire yet
    tick();
    assert.equal(sc.shotsFired.length, 0);

    // Advance past 220ms settle window -> solves and fires!
    fakeNow += 250;
    tick();
    assert.equal(sc.shotsFired.length, 1);
    const real = sc.verifyRealShot(sc.shotsFired[0]);
    assert.equal(real.ring, 4, `auto-fired shot missed Ring 4 (got ${real.ring}, dist=${real.distVisual})`);

    // Subsequent tick must not double-fire
    fakeNow += 500;
    tick();
    assert.equal(sc.shotsFired.length, 1);
});

test('3-tier shot speed scales executeShotAsync delays: slow=1.0x, medium=+20% (1.2x), fast=+40% (1.4x)', () => {
    function measureTotalMs(speedMode, fastClock) {
        const sc = setupLuckBallScene({
            cue: { x: 88, y: 5 },
            eight: { x: 20, y: 2 },
            hitZone: { x: -72, y: -2 },
            maxPower: 460
        });
        const s = sc.s;
        const solver = s.__poolGuideBreakSolver;
        solver.setShotSpeedMode(speedMode);

        // Deterministic RNG so slow/medium/fast take the exact same execution branch
        const origRandom = s.Math.random;
        s.Math.random = () => 0.5;
        let totalMs = 0;
        const timeouts = new Map();
        let nextId = 0;
        s.setTimeout = (cb, ms) => { const id = ++nextId; timeouts.set(id, { cb, ms: ms || 0 }); return id; };
        s.clearTimeout = id => timeouts.delete(id);

        const rec = {
            ok: true,
            kind: 'luckshoot',
            cueX: 88,
            cueY: 5,
            moveCue: false,
            angle: -Math.PI,
            power: 240,
            englishX: 0.2,
            englishY: -0.1,
            solveMs: 300,
            fastClock: !!fastClock
        };
        sc.guide.visualCue.logicalRotation = -Math.PI + 0.8;

        let doneRes = null;
        solver.executeShotAsync(sc.guide, rec, { onDone: r => { doneRes = r; } });
        while (timeouts.size > 0) {
            for (const [id, item] of [...timeouts.entries()]) {
                timeouts.delete(id);
                totalMs += item.ms;
                item.cb();
            }
        }
        s.Math.random = origRandom;
        assert.ok(doneRes && doneRes.ok);
        assert.equal(sc.shotsFired.length, 1);
        return totalMs;
    }

    // Normal human-paced clock (e.g. 8-ball / Snooker / Break)
    const slowNormal = measureTotalMs('slow', false);
    const medNormal = measureTotalMs('medium', false);
    const fastNormal = measureTotalMs('fast', false);
    assert.ok(slowNormal > medNormal && medNormal > fastNormal,
        `expected slow(${slowNormal}) > medium(${medNormal}) > fast(${fastNormal})`);
    const ratioMedNormal = slowNormal / medNormal;
    const ratioFastNormal = slowNormal / fastNormal;
    assert.ok(ratioMedNormal >= 1.15 && ratioMedNormal <= 1.28,
        `expected medium ~1.2x faster than slow, got ${ratioMedNormal.toFixed(3)}x (${slowNormal} vs ${medNormal})`);
    assert.ok(ratioFastNormal >= 1.33 && ratioFastNormal <= 1.50,
        `expected fast ~1.4x faster than slow, got ${ratioFastNormal.toFixed(3)}x (${slowNormal} vs ${fastNormal})`);

    // Fast clock (e.g. Lucky Ball / fast Snooker)
    const slowFast = measureTotalMs('slow', true);
    const medFast = measureTotalMs('medium', true);
    const fastFast = measureTotalMs('fast', true);
    assert.ok(slowFast > medFast && medFast > fastFast,
        `expected fastClock slow(${slowFast}) > medium(${medFast}) > fast(${fastFast})`);
    const ratioMedFast = slowFast / medFast;
    const ratioFastFast = slowFast / fastFast;
    assert.ok(ratioMedFast >= 1.14 && ratioMedFast <= 1.26,
        `expected fastClock medium ~1.2x faster, got ${ratioMedFast.toFixed(3)}x (${slowFast} vs ${medFast})`);
    assert.ok(ratioFastFast >= 1.32 && ratioFastFast <= 1.48,
        `expected fastClock fast ~1.4x faster, got ${ratioFastFast.toFixed(3)}x (${slowFast} vs ${fastFast})`);

    // Direct delay helper check
    const scHelper = setupLuckBallScene();
    const helper = scHelper.s.__poolGuideBreakSolver;
    helper.setShotSpeedMode('slow');
    assert.equal(helper.scaleDelayByShotSpeed(450, 180), 450);
    helper.setShotSpeedMode('medium');
    assert.equal(helper.scaleDelayByShotSpeed(450, 180), 375);
    helper.setShotSpeedMode('fast');
    assert.equal(helper.scaleDelayByShotSpeed(450, 180), 321);
});

test('Lucky Ball stepUiFlow confirms awards, auto-starts next round when items/counts suffice, and pauses when depleted', () => {
    const sc = setupLuckBallScene({
        cue: { x: 88, y: 5 },
        eight: { x: 20, y: 2 },
        hitZone: { x: -72, y: -2 },
        maxPower: 460
    });
    const s = sc.s;
    let fakeNow = 2000;
    s.Date = { now: () => fakeNow };

    const bagCounts = { 30001: 1, 30002: 1 };
    s.IndexModel = {
        instance: {
            freeLuck: 0,
            luck: 0,
            luckFreeID: 30001,
            luckFuFeiID: 30002
        }
    };
    s.BagModel = {
        instance: {
            getGoodsNum: id => bagCounts[id] || 0
        }
    };

    const clickedButtons = [];
    const view = sc.view;
    let turnStartedCount = 0;
    view.changeTurn = () => {
        turnStartedCount++;
        view._powerView._powerShowView._isEnabled = true;
        sc.guide.visualCue.visible = true;
        sc.table.animator.animating = false;
    };
    view.hidePlayGroup = () => { view.playGroup.visible = false; };
    view.hideMissGroup = () => { view.missGroup.visible = false; };
    let newGameCount = 0;
    view.newGame = () => { newGameCount++; };

    const globalAwardPanel = {
        closebtn: { id: 'closebtn', visible: true },
        usebtn: { id: 'usebtn', visible: true },
        onBtnClick(btn) {
            clickedButtons.push('global:' + btn.id);
            s.ModuleManager.indexModule._getAwardPanel = null;
        }
    };
    s.ModuleManager = {
        luckBallModule: { _luckBallGameView: view },
        indexModule: { _getAwardPanel: globalAwardPanel }
    };

    const luckAuto = s.__poolGuideLuckBallAuto;

    // 1. inspectTurn must block while global award modal is open
    assert.equal(luckAuto.inspectTurn(sc.guide).reason, 'award-modal-open');

    // 2. stepUiFlow closes global GetAwardPanelView via closebtn (NEVER usebtn) after 650ms
    assert.equal(luckAuto.stepUiFlow({ autoLuckBall: true }), null);
    fakeNow += 700;
    const rAward = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rAward.action, 'award-confirmed');
    assert.deepEqual(clickedButtons, ['global:closebtn']);
    assert.equal(s.ModuleManager.indexModule._getAwardPanel, null);

    // 3. LuckBallAwardPanel opens with 1 free item + 1 paid item -> clicks useDaoJuBtn and starts turn
    const awardPanel = {
        playBtn: { id: 'playBtn', visible: false },
        useDaoJuGroup: { visible: true },
        useDaoJuBtn: { id: 'useDaoJuBtn', visible: true },
        buyCountGroup: { visible: false },
        buyCountBtn1: { id: 'buy1' },
        onBtnClick(btn) {
            clickedButtons.push('panel:' + btn.id);
            bagCounts[30001] = Math.max(0, bagCounts[30001] - 1);
            view.changeTurn();
            view._awardPanel = null;
        }
    };
    view._awardPanel = awardPanel;
    fakeNow += 800; // past cooldown
    assert.equal(luckAuto.stepUiFlow({ autoLuckBall: true }), null); // starts dwell timer
    fakeNow += 700;
    const rStart1 = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rStart1.action, 'next-round');
    assert.equal(rStart1.source, 'freeItem');
    assert.equal(rStart1.remaining, 2);
    assert.equal(turnStartedCount, 1);
    assert.equal(view._awardPanel, null);
    assert.equal(clickedButtons[clickedButtons.length - 1], 'panel:useDaoJuBtn');

    // 4. Next round via playGroup with remaining paid item (30002: 1) -> uses useDaoJuBtn
    view.playGroup.visible = true;
    view.useDaoJuGroup = { visible: true };
    view.useDaoJuBtn = { id: 'viewUseDaoJu', visible: true };
    view.playBtn = { id: 'viewPlayBtn', visible: false };
    view.buyCountGroup = { visible: false };
    view.missBtn = { id: 'missBtn', visible: true };
    view.onBtnClick = btn => {
        clickedButtons.push('view:' + btn.id);
        if (btn === view.useDaoJuBtn) {
            bagCounts[30002] = 0;
            view.hidePlayGroup();
            view.changeTurn();
        } else if (btn === view.missBtn) {
            view.hideMissGroup();
            view.newGame();
        }
    };
    fakeNow += 1600; // past cooldown
    assert.equal(luckAuto.stepUiFlow({ autoLuckBall: true }), null);
    fakeNow += 700;
    const rStart2 = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rStart2.action, 'next-round');
    assert.equal(rStart2.source, 'paidItem');
    assert.equal(turnStartedCount, 2);
    assert.equal(clickedButtons[clickedButtons.length - 1], 'view:viewUseDaoJu');

    // 5. All items and counts are now 0 -> LuckBallAwardPanel shows buyCountGroup -> MUST PAUSE and never buy!
    view._awardPanel = {
        playBtn: { id: 'playBtn', visible: false },
        useDaoJuGroup: { visible: false },
        useDaoJuBtn: { id: 'useDaoJuBtn', visible: false },
        buyCountGroup: { visible: true },
        buyCountBtn1: { id: 'buy1' },
        onBtnClick(btn) {
            clickedButtons.push('UNEXPECTED_BUY:' + btn.id);
        }
    };
    fakeNow += 1600;
    const rPaused = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rPaused.action, 'paused-no-item');
    fakeNow += 2000;
    const rPaused2 = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rPaused2.action, 'paused-no-item');
    assert.equal(turnStartedCount, 2);
    assert.ok(!clickedButtons.some(x => x.startsWith('UNEXPECTED_BUY')), 'must never click buy button');

    // 6. Miss screen with freeLuck > 0 triggers missBtn -> newGame()
    view._awardPanel = null;
    s.IndexModel.instance.freeLuck = 1;
    view.missGroup.visible = true;
    fakeNow += 1600;
    assert.equal(luckAuto.stepUiFlow({ autoLuckBall: true }), null);
    fakeNow += 700;
    const rMiss = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rMiss.action, 'miss-new-game');
    assert.equal(newGameCount, 1);
    assert.equal(view.missGroup.visible, false);

    // 7. Activity mode (_curGameType === 3): auto-starts only while ActiveLuackBallNum > 0, never drains stamina
    view._curGameType = 3;
    view.playGroup.visible = true;
    view.useDaoJuGroup.visible = false;
    view.playBtn.visible = true;
    s.MainUser = { instance: { ActiveLuackBallNum: 0, power: 500 } };
    fakeNow += 1600;
    const rActPaused = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rActPaused.action, 'paused-no-item');
    assert.equal(turnStartedCount, 2);

    s.MainUser.instance.ActiveLuackBallNum = 2;
    view.onBtnClick = btn => {
        clickedButtons.push('act:' + btn.id);
        s.MainUser.instance.ActiveLuackBallNum--;
        view.hidePlayGroup();
        view.changeTurn();
    };
    fakeNow += 100;
    assert.equal(luckAuto.stepUiFlow({ autoLuckBall: true }), null);
    fakeNow += 700;
    const rActGo = luckAuto.stepUiFlow({ autoLuckBall: true });
    assert.equal(rActGo.action, 'next-round');
    assert.equal(rActGo.source, 'active');
    assert.equal(turnStartedCount, 3);
});

test('live_controls autoLuckBall loops into Round 2 via LuckBallAwardPanel when items suffice and stops at 0', () => {
    const sc = setupLuckBallScene({
        cue: { x: 88, y: 5 },
        eight: { x: 20, y: 2 },
        hitZone: { x: -72, y: -2 },
        maxPower: 460
    });
    const s = sc.s;
    const view = sc.view;

    class Element {
        constructor(tag) { this.tagName = tag; this.style = {}; this.children = []; this.events = {}; this.attributes = {}; }
        appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
        removeChild(child) { this.children = this.children.filter(item => item !== child); child.parentNode = null; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener(name, callback) { this.events[name] = callback; }
        fire(name = 'click') { this.events[name]({ stopPropagation() {} }); }
    }
    const body = new Element('body');
    const find = (node, id) => node.id === id ? node : node.children.map(c => find(c, id)).find(Boolean) || null;
    s.document = { body, createElement: tag => new Element(tag), getElementById: id => find(body, id) };
    s.localStorage = { getItem: () => null, setItem: () => {} };

    let fakeNow = 5000;
    s.Date = { now: () => fakeNow };
    const timeouts = new Map();
    const intervals = new Map();
    let nextId = 0;
    s.setTimeout = (cb, ms) => { const id = ++nextId; timeouts.set(id, { cb, ms: ms || 0 }); return id; };
    s.clearTimeout = id => timeouts.delete(id);
    s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
    s.clearInterval = id => intervals.delete(id);
    s.egret.MainContext.instance.stage.$children = [sc.guide];

    let itemCount = 1;
    s.IndexModel = { instance: { freeLuck: 0, luck: 0, luckFreeID: 30001, luckFuFeiID: 30002 } };
    s.BagModel = { instance: { getGoodsNum: id => (id === 30001 ? itemCount : 0) } };
    s.ModuleManager = {
        luckBallModule: { _luckBallGameView: view },
        indexModule: { _getAwardPanel: null }
    };

    view.changeTurn = () => {
        view._powerView._powerShowView._isEnabled = true;
        sc.guide.visualCue.visible = true;
        sc.table.animator.animating = false;
    };

    vm.runInContext(liveControlsCode, s);
    s.__poolGuideControls.mount(s.__poolGuideExtender);

    find(body, 'poolguide-toggle-autoLuckBall').fire('click');

    const drain = () => {
        let guard = 0;
        while (timeouts.size > 0 && guard++ < 500) {
            for (const [id, item] of [...timeouts.entries()]) {
                timeouts.delete(id);
                fakeNow += item.ms;
                item.cb();
            }
        }
    };
    const tick = () => {
        for (const fn of intervals.values()) fn();
        drain();
    };

    // Round 1 settles and fires
    tick();
    fakeNow += 250;
    tick();
    assert.equal(sc.shotsFired.length, 1);

    // Server sends reward modal + newGame opens LuckBallAwardPanel with 1 item remaining
    s.ModuleManager.indexModule._getAwardPanel = {
        closebtn: { visible: true },
        onBtnClick() { s.ModuleManager.indexModule._getAwardPanel = null; }
    };
    view._awardPanel = {
        playBtn: { visible: false },
        useDaoJuGroup: { visible: true },
        useDaoJuBtn: { visible: true },
        buyCountGroup: { visible: false },
        onBtnClick(btn) {
            assert.equal(btn, this.useDaoJuBtn);
            itemCount--;
            view._awardPanel = null;
            view.changeTurn();
        }
    };

    // Confirm global reward modal first
    tick();
    fakeNow += 700;
    tick();
    assert.equal(s.ModuleManager.indexModule._getAwardPanel, null);
    assert.ok(view._awardPanel, 'awardPanel waits for cooldown after global reward closes');

    // Start Round 2 via LuckBallAwardPanel useDaoJuBtn
    fakeNow += 800;
    tick();
    fakeNow += 700;
    tick();
    assert.equal(view._awardPanel, null);
    assert.equal(itemCount, 0);

    // Round 2 settles (first tick records 220ms settle window, second tick fires automatically!)
    fakeNow += 250;
    tick();
    assert.equal(sc.shotsFired.length, 1, 'Round 2 waits for 220ms settle debounce');
    fakeNow += 250;
    tick();
    assert.equal(sc.shotsFired.length, 2, 'Round 2 must auto-fire after stepUiFlow starts next round');

    // After Round 2, items are 0 -> buyCountGroup visible -> must pause without firing Round 3
    let buyClicked = false;
    view._awardPanel = {
        playBtn: { visible: false },
        useDaoJuGroup: { visible: false },
        useDaoJuBtn: { visible: false },
        buyCountGroup: { visible: true },
        onBtnClick() { buyClicked = true; }
    };
    fakeNow += 2000;
    tick();
    fakeNow += 2000;
    tick();
    assert.equal(buyClicked, false);
    assert.equal(sc.shotsFired.length, 2);
});
