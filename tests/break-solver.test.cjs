const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { fixture: bankFixture } = require('./bank-fixture.cjs');
const { fixture: pocketFixture } = require('./pocket-fixture.cjs');

const breakSolverCode = fs.readFileSync(path.join(__dirname, '..', 'break_solver.js'), 'utf8');
const liveControlsCode = fs.readFileSync(path.join(__dirname, '..', 'live_controls.js'), 'utf8');
const guideExtenderPy = fs.readFileSync(path.join(__dirname, '..', 'guide_extender.py'), 'utf8');

function buildTableGeometry(sandbox, length, width) {
    const corner = [
        [0, 9.5], [-5.08, 4.46], [-10.42, 0.834], [-11.2, -5.7], [-9.7, -9.7],
        [-5.7, -11.2], [0.834, -10.42], [5.08, -4.46], [9.5, 0]
    ];
    const side = [
        [-7.9, 0], [-6.6, -5.1], [-6.4, -9.2], [-3.7, -11.9], [0, -13.2],
        [3.7, -11.9], [6.4, -9.2], [6.6, -5.1], [7.9, 0]
    ];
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
        { x: -(u + 3.5), y: -(c + 3.4) },
        { x: 0, y: -(c + 8.2) },
        { x: u + 3.5, y: -(c + 3.4) },
        { x: u + 3.5, y: c + 3.4 },
        { x: 0, y: c + 8.2 },
        { x: -(u + 3.5), y: c + 3.4 }
    ];
    return {
        shape,
        pockets,
        pocketRadius: 8,
        length,
        width,
        bounds: { left: -u, right: u, top: -c, bottom: c, x: -u, y: -c, width: length, height: width }
    };
}

function makeRack(sandbox, mode, radius = 3.52758375) {
    const Ball = sandbox.LogicalBall;
    const cue = new Ball(0, radius, 0);
    cue.ballIndex = 0;
    cue.movable = true;
    cue.state = Ball.nSTATE_IN_PLAY;
    cue.position.init(-63.5, 0);
    const balls = [cue];
    const s3 = Math.sqrt(3);
    const sp = 0.02;

    if (mode === 'lag') {
        cue.movable = false;
        cue.position.init(-63.5, 30);
        const opp = new Ball(1, radius, 1);
        opp.ballIndex = 1;
        opp.state = Ball.nSTATE_IN_PLAY;
        opp.position.init(-63.5, -30);
        balls.push(opp);
        return balls;
    }

    if (mode === 'nine') {
        const coords = [];
        let a = 63.5, row = 1, inc = true;
        for (let l = 1; l <= 5; l++) {
            let t = -(row - 1) * (radius + sp);
            for (let i = 0; i < row; i++) {
                coords.push([a, t]);
                t += 2 * (radius + sp);
            }
            a += s3 * radius + sp;
            if (inc) row++; else row--;
            if (row > 3) { row = 2; inc = false; }
        }
        const order = [1, 2, 3, 4, 9, 5, 6, 7, 8];
        for (let i = 0; i < 9; i++) {
            const b = new Ball(order[i], radius, order[i] === 9 ? 2 : 1);
            b.ballIndex = i + 1;
            b.state = Ball.nSTATE_IN_PLAY;
            b.position.init(coords[i][0], coords[i][1]);
            balls.push(b);
        }
        return balls;
    }

    if (mode === 'bounty') {
        const coords = [];
        let a = 63.5;
        for (let r = 1; r <= 4; r++) {
            let t = -(r - 1) * (radius + sp);
            for (let i = 0; i < r; i++) {
                if (r === 4 && (i === 0 || i === 3)) { t += 2 * (radius + sp); continue; }
                coords.push([a, t]);
                t += 2 * (radius + sp);
            }
            a += s3 * radius + sp;
        }
        const nums = [5, 6, 7, 9, 8, 10, 11, 12];
        for (let i = 0; i < 8; i++) {
            const b = new Ball(nums[i], radius, nums[i] === 8 ? 3 : 1);
            b.ballIndex = i + 1;
            b.state = Ball.nSTATE_IN_PLAY;
            b.position.init(coords[i][0], coords[i][1]);
            balls.push(b);
        }
        return balls;
    }

    const coords = [];
    let a = 63.5;
    for (let r = 1; r <= 5; r++) {
        let t = -(r - 1) * (radius + sp);
        for (let i = 0; i < r; i++) {
            coords.push([a, t]);
            t += 2 * (radius + sp);
        }
        a += s3 * radius + sp;
    }
    for (let i = 0; i < 15; i++) {
        const num = mode === 'lucky' ? (i === 4 ? 7 : 1) : (i === 4 ? 8 : (i < 4 ? i + 1 : i + 2));
        const b = new Ball(num, radius, i === 4 ? 3 : 1);
        b.ballIndex = i + 1;
        b.state = Ball.nSTATE_IN_PLAY;
        b.position.init(coords[i][0], coords[i][1]);
        balls.push(b);
    }
    return balls;
}

function setupSolverScene(mode, options = {}) {
    const f = bankFixture([], [], { physics: true });
    const s = f.s;
    s.GameType = {
        BALL_8: '8ball1v1',
        BALL_9: '9ball1v1',
        BALL_NEW: 'tsball1v1',
        BALL_8_QIANGFEN: '8ballqiangfen',
        is8Ball: g => g && g.includes('8ball'),
        is9Ball: g => g && g.includes('9ball'),
        isTSBall: g => g && g.includes('tsball')
    };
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
    const isLucky = mode === 'lucky';
    const length = options.length || (isLucky ? 254 : 246);
    const width = options.width || (isLucky ? 127 : 123);
    const radius = isLucky ? 3.8 : 3.52758375;
    const geom = buildTableGeometry(s, length, width);

    s.BaseDef.gameType = mode === 'eight' || mode === 'lag' ? s.GameType.BALL_8
        : mode === 'lucky' ? s.GameType.BALL_NEW
        : mode === 'nine' ? s.GameType.BALL_9
        : s.GameType.BALL_8_QIANGFEN;
    s.PoolMath.CUE_PROPERTIES_MAX_POWER = options.maxPower || 900;
    s.Table.nBALL_TOWARDS_POCKET_SPEED = 120;
    s.Table.nBALL_IN_POCKET_SPEED = 1.5;
    s.BallPropertiesCue = { BALL_CLASSIFICATION_CUE: 0 };

    const balls = options.balls || makeRack(s, mode, radius);
    const cue = balls[0];
    Object.assign(f.table, {
        cueBall: cue,
        m_cBalls: balls,
        _isTuiQiu: mode === 'lag',
        m_cTableShape: geom.shape,
        m_cTableCollisionBounds: geom.bounds,
        respotBounds: {
            x: -length / 2, y: -width / 2, width: -63.5 + length / 2 + radius, height: width,
            left: -length / 2, right: -63.5 + radius, top: -width / 2, bottom: width / 2
        },
        m_cTableProperties: {
            length, width, pockets: geom.pockets, pocketRadius: geom.pocketRadius,
            headSpot: { x: -63.5, y: 0 }, centerSpot: { x: 0, y: 0 }, footSpot: { x: 63.5, y: 0 }
        }
    });
    const isBreak = options.isBreak !== undefined ? options.isBreak : (mode !== 'lag');
    const shotsFired = [];
    f.guide._gameView = {
        isMainPlayerOperation: () => options.ownTurn !== false,
        _powerView: { isEnabled: options.powerEnabled !== false },
        _isHasShoot: !!options.hasShot,
        _tuiQiuStartTime: 1000,
        rule: {
            isInBreak: () => isBreak,
            isTuiQiu: mode === 'lag',
            STATE_BREAK: 0,
            m_nState: isBreak ? 0 : 1,
            takeShotAllowed: () => true
        },
        poolCanvas: { englishControl: { englishX: 0, englishY: 0 }, visualCue: f.guide.visualCue },
        mulView: options.pocketsMulArr ? { pocketsMulArr: options.pocketsMulArr } : undefined
    };
    f.guide.visualCue.logicalRotation = 0;
    f.guide.visualCue.power = 0;
    f.guide.visualCue.setPower = function (p) { this.power = p; };
    f.guide.visualCue.shootBall = function () {
        shotsFired.push({
            angle: this.logicalRotation,
            power: this.power,
            cueX: cue.position.x,
            cueY: cue.position.y,
            englishX: f.guide._gameView.poolCanvas.englishControl.englishX,
            englishY: f.guide._gameView.poolCanvas.englishControl.englishY
        });
        f.guide._gameView._powerView.isEnabled = false;
        f.guide._gameView._isHasShoot = true;
    };
    f.guide.updateGuide = function () { this.updated = true; };
    f.shotsFired = shotsFired;

    vm.runInContext(breakSolverCode, s);
    return f;
}

test('break_solver finds legal pure-physics break pots for eight, lucky, nine, and bounty without mutating real balls', () => {
    for (const [mode, extra] of [
        ['eight', {}],
        ['lucky', {}],
        ['nine', {}],
        ['bounty', { pocketsMulArr: [1, 1, 10, 1, 2, 1] }]
    ]) {
        const f = setupSolverScene(mode, extra);
        const before = f.table.m_cBalls.map(b => ({ x: b.position.x, y: b.position.y, state: b.state }));
        const rec = f.s.__poolGuideBreakSolver.solveSync(f.guide);
        assert.equal(rec.ok, true, `expected legal break pot for ${mode}, got: ${rec.error}`);
        assert.equal(rec.kind, 'break');
        assert.ok(rec.potted.length >= 1);
        assert.equal(rec.mode, mode);
        f.table.m_cBalls.forEach((b, idx) => {
            assert.equal(b.position.x, before[idx].x);
            assert.equal(b.position.y, before[idx].y);
            assert.equal(b.state, before[idx].state);
        });
    }
});

test('break_solver prioritizes Golden 9 on a 9-ball break when achievable', () => {
    const f = setupSolverScene('nine');
    const balls = f.table.m_cBalls;
    const p2 = f.table.m_cTableProperties.pockets[2];
    const b1 = balls[1];
    const b9 = balls[5];
    b1.position.init(63.5, -35);
    const dx = p2.x - b1.position.x;
    const dy = p2.y - b1.position.y;
    const len = Math.hypot(dx, dy);
    const sep = 2 * b1.radius + 0.05;
    for (let i = 1; i < balls.length; i++) {
        if (balls[i] !== b1 && balls[i] !== b9) {
            balls[i].position.init(100, 15 + i * 4.5);
        }
    }
    b9.position.init(b1.position.x + (dx / len) * sep, b1.position.y + (dy / len) * sep);
    balls[0].position.init(-63.5, b1.position.y - (dy / dx) * (b1.position.x + 63.5));
    balls[0].movable = false;

    const rec = f.s.__poolGuideBreakSolver.solveSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.goldenNine, true);
    assert.ok(rec.potted.some(p => p.number === 9));
});

test('break_solver finds pure-physics 10x pocket shots on bounty break and midgame', () => {
    for (const [pkIdx, muls] of [[2, [1, 1, 10, 1, 2, 1]], [3, [1, 2, 1, 10, 1, 1]]]) {
        const f = setupSolverScene('bounty', { isBreak: false, pocketsMulArr: muls });
        const Ball = f.s.LogicalBall;
        const pocket = f.table.m_cTableProperties.pockets[pkIdx];
        const b12 = f.table.m_cBalls.find(b => b.number === 12);
        for (const b of f.table.m_cBalls) {
            if (b !== f.table.cueBall && b !== b12) b.state = Ball.nSTATE_OFF_TABLE;
        }
        f.table.cueBall.movable = false;
        f.table.cueBall.position.init(-40, 0);
        b12.state = Ball.nSTATE_IN_PLAY;
        b12.position.init(pocket.x * 0.55, pocket.y * 0.55);

        const rec = f.s.__poolGuideBreakSolver.solveSync(f.guide);
        assert.equal(rec.ok, true, `expected 10x pocket shot for pocket ${pkIdx}, got ${rec.error}`);
        assert.equal(rec.hitTargetPocket, true);
        assert.equal(rec.targetPocket.index, pkIdx);
        assert.ok(rec.potted.some(p => p.pocketIndex === pkIdx && p.number === 12));
    }
});

test('solveTuiQiuLagSync computes 2-cushion left-rail power beating bot on both 246x123 and 254x127 tables', () => {
    for (const [length, width] of [[246, 123], [254, 127]]) {
        const f = setupSolverScene('lag', { length, width, maxPower: 700 });
        const rec = f.s.__poolGuideBreakSolver.solveTuiQiuLagSync(f.guide);
        assert.equal(rec.ok, true, rec.error);
        assert.equal(rec.kind, 'lag');
        assert.equal(rec.angle, 0);
        assert.equal(rec.cushions, 2);
        assert.ok(rec.distToLeftRail >= 0 && rec.distToLeftRail < 0.6, `distToLeftRail=${rec.distToLeftRail}`);
        assert.ok(rec.score > 24535, `expected score > 24535, got ${rec.score}`);
    }
});

test('live_controls places autoBreak and autoLagLeftRail inside dedicated 自动打球 menu and auto-fires once per turn', () => {
    function mountControls(f) {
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
        f.s.document = { body, createElement: tag => new Element(tag), getElementById: id => find(body, id) };
        f.s.localStorage = { getItem: () => null, setItem: () => {} };
        const timeouts = new Map();
        const intervals = new Map();
        let nextId = 0;
        f.s.setTimeout = (cb) => { const id = ++nextId; timeouts.set(id, () => cb()); return id; };
        f.s.clearTimeout = id => timeouts.delete(id);
        f.s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
        f.s.clearInterval = id => intervals.delete(id);
        f.s.egret.MainContext.instance.stage.$children = [f.guide];
        vm.runInContext(liveControlsCode, f.s);
        f.s.__poolGuideControls.mount(f.s.__poolGuideExtender);
        const drainTimeouts = () => {
            while (timeouts.size > 0) {
                for (const [id, fn] of [...timeouts.entries()]) {
                    timeouts.delete(id);
                    fn();
                }
            }
        };
        const tick = () => {
            for (const fn of intervals.values()) fn();
            drainTimeouts();
        };
        return { body, find, timeouts, intervals, tick };
    }

    // 1. Auto physical break inside 自动打球 (separated from 入袋开关)
    const fBreak = setupSolverScene('eight');
    const ui1 = mountControls(fBreak);
    assert.equal(ui1.body.children.length, 2);
    assert.equal(ui1.timeouts.size, 0);
    assert.equal(ui1.intervals.size, 1);
    assert.equal(ui1.find(ui1.body, 'poolguide-break-expand'), null);

    const pocketOpts = ui1.find(ui1.body, 'poolguide-pocket-options');
    const autoOpts = ui1.find(ui1.body, 'poolguide-auto-options');
    const autoBreakBtn = ui1.find(ui1.body, 'poolguide-toggle-autoBreak');
    const autoNineBreak9Btn = ui1.find(ui1.body, 'poolguide-toggle-autoNineBreak9');
    const autoLagBtn = ui1.find(ui1.body, 'poolguide-toggle-autoLagLeftRail');
    assert.ok(pocketOpts && autoOpts && autoBreakBtn && autoNineBreak9Btn && autoLagBtn);
    assert.equal(autoBreakBtn.parentNode, autoOpts);
    assert.equal(autoNineBreak9Btn.parentNode, autoOpts);
    assert.equal(autoLagBtn.parentNode, autoOpts);
    assert.notEqual(autoBreakBtn.parentNode, pocketOpts);
    assert.notEqual(autoNineBreak9Btn.parentNode, pocketOpts);

    autoBreakBtn.fire('click');
    assert.equal(fBreak.s.__poolGuideExtender.settings.autoBreak, true);
    assert.equal(fBreak.s.__poolGuideExtender.pocketHooks, false);

    ui1.tick();
    assert.equal(fBreak.shotsFired.length, 1);
    assert.ok(fBreak.shotsFired[0].power > 0);
    // Subsequent poll ticks must not double-fire
    ui1.tick();
    assert.equal(fBreak.shotsFired.length, 1);

    // 2. Auto ranked lag (TuiQiu) sticking to left cushion
    const fLag = setupSolverScene('lag', { length: 246, width: 123, maxPower: 700 });
    const ui2 = mountControls(fLag);
    ui2.find(ui2.body, 'poolguide-toggle-autoLagLeftRail').fire('click');
    assert.equal(fLag.s.__poolGuideExtender.settings.autoLagLeftRail, true);
    assert.equal(fLag.s.__poolGuideExtender.pocketHooks, false);

    ui2.tick();
    assert.equal(fLag.shotsFired.length, 1);
    assert.equal(fLag.shotsFired[0].angle, 0);
    assert.ok(fLag.shotsFired[0].power > 220 && fLag.shotsFired[0].power < 232);
    ui2.tick();
    assert.equal(fLag.shotsFired.length, 1);
});

test('non-physical bountyTenPocket is removed and guide_extender.py exposes autoBreak + autoLagLeftRail', () => {
    const f = pocketFixture();
    f.call('apply', {});
    assert.throws(() => f.s.__poolGuideExtender.configurePocket('bountyTenPocket', true), /Unknown pocket switch/);
    assert.match(guideExtenderPy, /"break_solver\.js"/);
    assert.match(guideExtenderPy, /"autoBreak"/);
    assert.match(guideExtenderPy, /"autoNineBreak9"/);
    assert.match(guideExtenderPy, /"autoLagLeftRail"/);
    assert.doesNotMatch(guideExtenderPy, /bountyTenPocket/);
});

test('break_solver clamps spin to PoolMath.CUE_PROPERTIES_SPIN, syncs getBallUpdates truncation, and scatters 8-ball rack', () => {
    const f = setupSolverScene('eight', { maxPower: 750 });
    f.s.PoolMath.CUE_PROPERTIES_SPIN = 0.38;
    // Simulate online getBallUpdates handler on _gameView and real un-truncated jitter on table balls
    f.guide._gameView.getBallUpdates = () => [];
    for (let i = 1; i < f.table.m_cBalls.length; i++) {
        const b = f.table.m_cBalls[i];
        b.position.init(b.position.x + 0.001234567891, b.position.y - 0.001234567891);
    }
    const before = f.table.m_cBalls.map(b => ({ x: b.position.x, y: b.position.y }));
    const rec = f.s.__poolGuideBreakSolver.solveSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.ok(Math.abs(rec.englishX) <= 0.38 + 1e-9, `englishX ${rec.englishX} exceeded CUE_PROPERTIES_SPIN`);
    assert.ok(Math.abs(rec.englishY) <= 0.38 + 1e-9, `englishY ${rec.englishY} exceeded CUE_PROPERTIES_SPIN`);
    assert.ok(rec.inRackBox <= 4, `expected well-scattered rack (inRackBox <= 4), got ${rec.inRackBox}`);
    assert.ok(rec.avgSpread >= 50, `expected high spread distance >= 50, got ${rec.avgSpread}`);
    f.table.m_cBalls.forEach((b, idx) => {
        assert.equal(b.position.x, before[idx].x, 'solveSync must not mutate real table balls');
        assert.equal(b.position.y, before[idx].y);
    });

    // Simulate real game cueShoot pipeline: truncate balls + clamp spin + execute
    const Ball = f.s.LogicalBall;
    const sim = f.s.__poolGuideBreakSolver.buildSimulator(f.table);
    sim.m_cShotResults.clear();
    sim.setTableData(8, f.table.m_cTableShape, f.table.m_cTableProperties.pockets);
    sim.setBalls(f.table.m_cBalls, null, 0, false);
    sim.resetBalls();
    for (const b of sim.m_cBalls) {
        if (b.state === Ball.nSTATE_IN_PLAY) {
            b.position.init(f.s.PoolCanvas.truncateNumber(b.position.x), f.s.PoolCanvas.truncateNumber(b.position.y));
        }
    }
    sim.m_cBalls[0].position.init(rec.cueX, rec.cueY);
    f.s.Table.calculateShot(sim.m_cBalls[0], rec.power, rec.angle, rec.englishX, rec.englishY);
    for (let step = 0; step < 2400; step++) {
        if (!sim.process(0.01)) break;
    }
    const pks = sim.m_cShotResults.pocketCollisions || [];
    assert.ok(!pks.some(p => p.ball.number === 0), 'real synced shot must not scratch');
    assert.ok(pks.some(p => p.ball.number > 0 && p.ball.number !== 8), 'real synced shot must pot predicted ball(s)');
});

test('solveNineGoldenBreakSync finds verified pure-physics Golden 9 on standard 9-ball rack and enforces turn guards', () => {
    const f = setupSolverScene('nine', { maxPower: 900 });
    f.s.PoolMath.CUE_PROPERTIES_SPIN = 0.8;
    const solver = f.s.__poolGuideBreakSolver;

    // Own 9-ball break is ready; opponent turn or 8-ball mode is rejected
    assert.equal(solver.isReadyForAutoNineBreak9(f.guide), true);
    f.guide._gameView._curChairId = 2;
    f.guide._gameView.myChairId = 1;
    assert.equal(solver.isReadyForAutoNineBreak9(f.guide), false);
    f.guide._gameView._curChairId = 1;
    assert.equal(solver.isReadyForAutoNineBreak9(f.guide), true);

    const fEight = setupSolverScene('eight', { maxPower: 900 });
    assert.equal(fEight.s.__poolGuideBreakSolver.isReadyForAutoNineBreak9(fEight.guide), false);

    // Solve Golden 9 without mutating real balls
    const before = f.table.m_cBalls.map(b => ({ x: b.position.x, y: b.position.y, state: b.state }));
    const rec = solver.solveNineGoldenBreakSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.mode, 'nine');
    assert.equal(rec.goldenNine, true, 'expected verified Golden 9 on standard 9-ball rack at 900 power');
    assert.ok(rec.potted.some(p => p.number === 9));
    f.table.m_cBalls.forEach((b, idx) => {
        assert.equal(b.position.x, before[idx].x);
        assert.equal(b.position.y, before[idx].y);
        assert.equal(b.state, before[idx].state);
    });

    // Independently replay full 1600-step physics to verify first hit = 1, 9-ball potted, zero scratch
    const sim = solver.buildSimulator(f.table);
    sim.m_cShotResults.clear();
    sim.setTableData(8, f.table.m_cTableShape, f.table.m_cTableProperties.pockets);
    sim.setBalls(f.table.m_cBalls, null, 0, false);
    sim.resetBalls();
    sim.m_cBalls[0].position.init(rec.cueX, rec.cueY);
    f.s.Table.calculateShot(sim.m_cBalls[0], rec.power, rec.angle, rec.englishX, rec.englishY);
    for (let step = 0; step < 1600; step++) {
        if (!sim.process(0.01)) break;
    }
    const sr = sim.m_cShotResults;
    const fc = sr.ballCollisions && sr.ballCollisions[0];
    assert.ok(fc, 'expected ball collision');
    const first = fc.ballA.number === 0 ? fc.ballB : fc.ballA;
    assert.equal(first.number, 1, 'must legally hit 1-ball first');
    const pks = sr.pocketCollisions || [];
    assert.ok(!pks.some(p => p.ball.number === 0), 'must not scratch cue ball');
    assert.ok(pks.some(p => p.ball.number === 9), 'must legally pot 9-ball on break');
});

test('live_controls autoNineBreak9 fires Golden 9 once on 9-ball break independently of autoBreak and ignores 8-ball', () => {
    function mountControls(f) {
        class Element {
            constructor(tag) { this.tagName = tag; this.style = {}; this.children = []; this.events = {}; this.attributes = {}; }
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
        const find = (node, id) => node.id === id ? node : node.children.map(c => find(c, id)).find(Boolean) || null;
        f.s.document = { body, createElement: tag => new Element(tag), getElementById: id => find(body, id) };
        f.s.localStorage = { getItem: () => null, setItem: () => {} };
        const timeouts = new Map();
        const intervals = new Map();
        let nextId = 0;
        f.s.setTimeout = (cb) => { const id = ++nextId; timeouts.set(id, () => cb()); return id; };
        f.s.clearTimeout = id => timeouts.delete(id);
        f.s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
        f.s.clearInterval = id => intervals.delete(id);
        f.s.egret.MainContext.instance.stage.$children = [f.guide];
        vm.runInContext(liveControlsCode, f.s);
        f.s.__poolGuideControls.mount(f.s.__poolGuideExtender);
        const drainTimeouts = () => {
            let guard = 0;
            while (timeouts.size > 0 && guard++ < 1000) {
                for (const [id, fn] of [...timeouts.entries()]) {
                    timeouts.delete(id);
                    fn();
                }
            }
        };
        const tick = () => {
            for (const fn of intervals.values()) fn();
            drainTimeouts();
        };
        return { body, badge, find, tick };
    }

    // 1. 9-ball break with ONLY autoNineBreak9 enabled -> fires Golden 9 once
    const fNine = setupSolverScene('nine', { maxPower: 900 });
    fNine.s.PoolMath.CUE_PROPERTIES_SPIN = 0.8;
    const uiNine = mountControls(fNine);
    const btnNine = uiNine.find(uiNine.body, 'poolguide-toggle-autoNineBreak9');
    assert.ok(btnNine);
    btnNine.fire('click');
    assert.equal(fNine.s.__poolGuideExtender.settings.autoNineBreak9, true);
    assert.equal(fNine.s.__poolGuideExtender.settings.autoBreak, false);
    assert.match(uiNine.badge.textContent, /9球黄金9/);

    uiNine.tick();
    assert.equal(fNine.shotsFired.length, 1);
    assert.match(uiNine.find(uiNine.body, 'poolguide-auto-hint').textContent, /黄金9直胜/);
    // Must not double-fire on subsequent ticks
    uiNine.tick();
    assert.equal(fNine.shotsFired.length, 1);

    // 2. 8-ball break with ONLY autoNineBreak9 enabled -> does NOT fire
    const fEight = setupSolverScene('eight', { maxPower: 900 });
    const uiEight = mountControls(fEight);
    uiEight.find(uiEight.body, 'poolguide-toggle-autoNineBreak9').fire('click');
    uiEight.tick();
    assert.equal(fEight.shotsFired.length, 0);
});
