const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { fixture: bankFixture } = require('./bank-fixture.cjs');

const breakSolverCode = fs.readFileSync(path.join(__dirname, '..', 'break_solver.js'), 'utf8');
const eightBallAutoCode = fs.readFileSync(path.join(__dirname, '..', 'eight_ball_auto.js'), 'utf8');
const liveControlsCode = fs.readFileSync(path.join(__dirname, '..', 'live_controls.js'), 'utf8');

function buildTableGeometry(length, width) {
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

function ballClassForNum(n) {
    if (n === 0) return 0;
    if (n === 8) return 3;
    if (n >= 9 && n <= 15) return 2;
    return 1;
}

function makeStandardBalls(sandbox, radius = 3.52758375) {
    const Ball = sandbox.LogicalBall;
    const balls = [];
    const cue = new Ball(0, radius, 0);
    cue.ballIndex = 0;
    cue.state = Ball.nSTATE_IN_PLAY;
    cue.movable = false;
    cue.position.init(-63.5, 0);
    balls.push(cue);
    for (let n = 1; n <= 15; n++) {
        const b = new Ball(n, radius, ballClassForNum(n));
        b.ballIndex = n;
        b.state = Ball.nSTATE_OFF_TABLE;
        b.position.init(0, 0);
        balls.push(b);
    }
    return balls;
}

function placeRack(balls, radius = 3.52758375) {
    const Ball = balls[0].constructor;
    const s3 = Math.sqrt(3);
    const sp = 0.02;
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
    const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
    for (let idx = 0; idx < 15; idx++) {
        const b = balls[order[idx]];
        b.state = Ball.nSTATE_IN_PLAY;
        b.position.init(coords[idx][0], coords[idx][1]);
    }
}

function cushionIndexFromCollision(col, bounds) {
    const tol = 2.0;
    if (col.point1 && col.point2) {
        if (Math.abs(col.point1.y - bounds.top) < tol && Math.abs(col.point2.y - bounds.top) < tol) {
            return (col.point1.x + col.point2.x) * 0.5 < (bounds.left + bounds.right) * 0.5 ? 0 : 1;
        }
        if (Math.abs(col.point1.x - bounds.right) < tol && Math.abs(col.point2.x - bounds.right) < tol) return 2;
        if (Math.abs(col.point1.y - bounds.bottom) < tol && Math.abs(col.point2.y - bounds.bottom) < tol) {
            return (col.point1.x + col.point2.x) * 0.5 >= (bounds.left + bounds.right) * 0.5 ? 3 : 4;
        }
        if (Math.abs(col.point1.x - bounds.left) < tol && Math.abs(col.point2.x - bounds.left) < tol) return 5;
    }
    return -1;
}

function simulateRealShotOnTable(f, shot) {
    const s = f.s;
    const table = f.table;
    const cue = table.cueBall;
    const sim = new s.TableTest();
    const props = table.m_cTableProperties;
    const bounds = table.m_cTableCollisionBounds;
    sim.init(props.pocketRadius, table.m_cTableShape, props.pockets, props.length, props.width, false);
    sim.m_cTableCollisionBounds = bounds;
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
    sim.m_cShotResults.clear();
    sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
    sim.setBalls(table.m_cBalls, null, 0, false);
    sim.resetBalls();
    const simCue = sim.m_cBalls[0];
    s.Table.calculateShot(simCue, shot.power, shot.angle, shot.englishX || 0, shot.englishY || 0);
    for (let step = 0; step < 3600; step++) {
        if (!sim.process(0.01)) break;
    }
    // Sync ball states/positions back to real table
    for (let i = 0; i < table.m_cBalls.length; i++) {
        table.m_cBalls[i].position.init(sim.m_cBalls[i].position.x, sim.m_cBalls[i].position.y);
        table.m_cBalls[i].state = sim.m_cBalls[i].state;
        table.m_cBalls[i].velocity.init(0, 0);
        table.m_cBalls[i].spin.init(0, 0, 0);
    }
    const sr = sim.m_cShotResults;
    const firstBall = sr.ballCollisions.length
        ? (sr.ballCollisions[0].ballA.number === 0 ? sr.ballCollisions[0].ballB : sr.ballCollisions[0].ballA)
        : null;
    const potted = sr.pocketCollisions.map(c => ({
        number: c.ball.number,
        ballIndex: c.ball.ballIndex,
        pocketIndex: s.__poolGuideBreakSolver.resolvePocketIndex(table, c, c.ball)
    }));
    const cushions = (sr.cushionCollisions || []).map(c => ({
        number: c.ball ? c.ball.number : -1,
        time: c.time,
        cushionIndex: cushionIndexFromCollision(c, bounds)
    }));
    const cols = sr.collisions || [];
    const ballCols = sr.ballCollisions || [];
    const cushCols = sr.cushionCollisions || [];
    let firstBallSeq = -1;
    let lastCushSeq = -1;
    for (let k = 0; k < cols.length; k++) {
        const item = cols[k];
        const cur = item && (item.curCollision || item);
        if (!cur) continue;
        if ((ballCols.indexOf(cur) >= 0 || item.type === 2) && firstBallSeq < 0) firstBallSeq = k;
        if (cushCols.indexOf(cur) >= 0) lastCushSeq = k;
    }
    const railAfterHit = cushCols.length > 0 && ballCols.length > 0 && (
        firstBallSeq >= 0 ? (lastCushSeq > firstBallSeq) : (cushCols[cushCols.length - 1].time >= ballCols[0].time)
    );
    return {
        firstBall,
        potted,
        cushions,
        railAfterHit,
        firstBallTime: sr.ballCollisions.length ? sr.ballCollisions[0].time : Infinity
    };
}

function setupEightScene(options = {}) {
    const f = bankFixture([], [], { physics: true });
    const s = f.s;
    const length = options.length || 246;
    const width = options.width || 123;
    const radius = 3.52758375;
    const geom = buildTableGeometry(length, width);

    s.GameType = {
        BALL_8: '8ball1v1',
        is8Ball: g => g && g.includes('8ball')
    };
    s.BaseDef.gameType = s.GameType.BALL_8;
    s.MainUser = { instance: { id: 1001 } };
    s.GameModel = { instance: { tableState: 1 } };
    s.BallPropertiesCue = { BALL_CLASSIFICATION_CUE: 0 };
    s.BallProperties8Ball = {
        BALL_CLASSIFICATION_SOLID: 1,
        BALL_CLASSIFICATION_STRIPED: 2,
        BALL_CLASSIFICATION_EIGHT: 3
    };
    s.BallDraggedAimEvent = function (num, x, y, t, idx) {
        this.num = num; this.x = x; this.y = y; this.t = t; this.idx = idx;
    };
    s.EnglishChangedAimEvent = function (ex, ey, t) {
        this.englishX = ex; this.englishY = ey; this.t = t;
    };
    s.egret.getTimer = () => 12345;
    s.PoolMath.CUE_PROPERTIES_MAX_POWER = options.maxPower || 900;
    s.Table.nBALL_TOWARDS_POCKET_SPEED = 120;
    s.Table.nBALL_IN_POCKET_SPEED = 1.5;
    s.Table.nRESPOT_RULE_FIND_BEST_FIT = 0;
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

    const balls = makeStandardBalls(s, radius);
    const cue = balls[0];
    Object.assign(f.table, {
        cueBall: cue,
        m_cBalls: balls,
        _isTuiQiu: !!options.isTuiQiu,
        m_cTableShape: geom.shape,
        m_cTableCollisionBounds: geom.bounds,
        respotBounds: options.respotBounds || geom.bounds,
        m_cTableProperties: {
            length, width, pockets: geom.pockets, pocketRadius: geom.pocketRadius,
            headSpot: { x: -63.5, y: 0 }, centerSpot: { x: 0, y: 0 }, footSpot: { x: 63.5, y: 0 }
        },
        respotBall(ball, x, y) {
            ball.position.init(x, y);
        }
    });

    const aimEvents = [];
    const nominations = [];
    const shotsFired = [];
    const rules = {
        STATE_BREAK: 0,
        STATE_TABLE_OPEN: 1,
        STATE_TABLE_CLOSED: 2,
        BALLS_NONE: -1,
        BALLS_SOLIDS: 1,
        BALLS_STRIPED: 2,
        BALLS_EIGHT: 3,
        m_nState: options.ruleState !== undefined ? options.ruleState : 1,
        m_nPlayerInTurn: 0,
        m_cPlayerBallGroup: [options.myGroup !== undefined ? options.myGroup : -1, -1],
        m_nominatePocket: !!options.nominatePocket,
        m_nominatePocketOnlyBlack: !!options.nominatePocketOnlyBlack,
        m_nominatePocketIndex: options.nominatePocketIndex !== undefined ? options.nominatePocketIndex : -1,
        isNeedNominate: !!options.isNeedNominate,
        _isTargetBallContactCushion: !!options.needEightCushion,
        _isDingBall: !!options.isDingBall,
        _dingBallIndex: options.dingBallIndex !== undefined ? options.dingBallIndex : -1,
        isTuiQiu: !!options.isTuiQiu,
        isInBreak() { return this.m_nState === 0; },
        takeShotAllowed() { return !this.isNeedNominate; },
        getPlayerBallGroup() { return this.m_cPlayerBallGroup[this.m_nPlayerInTurn]; },
        getLockPocketsArr() { return options.lockedPockets || null; },
        nominatePocket(pk) {
            nominations.push(pk);
            this.m_nominatePocketIndex = pk;
            this.isNeedNominate = false;
            if (f.guide._gameView) {
                f.guide._gameView._powerView.isEnabled = true;
                f.guide._gameView.poolCanvas.m_isCallingPockets = false;
            }
            f.guide.visualCue.visible = true;
        },
        dingBall(idx) {
            this._dingBallIndex = idx;
        }
    };

    f.guide._gameView = {
        _curChairId: 1,
        myChairId: 1,
        _chairUsers: [null, { id: 1001 }, { id: 2002 }],
        _isAddGame: true,
        _isHasShoot: false,
        _tuiQiuStartTime: 1000,
        isMainPlayerOperation: () => true,
        _powerView: { isEnabled: options.powerEnabled !== undefined ? options.powerEnabled : !options.isNeedNominate },
        m_cAimEventQueue: { lock: false, push(ev) { aimEvents.push(ev); } },
        rule: rules,
        poolCanvas: {
            rules,
            m_isCallingPockets: !!options.isNeedNominate,
            englishControl: { englishX: 0, englishY: 0 },
            visualCue: f.guide.visualCue
        }
    };
    f.guide.visualCue._gameView = f.guide._gameView;
    f.guide.visualCue.visible = options.cueVisible !== undefined ? options.cueVisible : !options.isNeedNominate;
    f.guide.visualCue.logicalRotation = 0;
    f.guide.visualCue.power = 0;
    f.guide.visualCue.setPower = function (p) { this.power = p; };
    f.guide.visualCue.shootBall = function () {
        assert.ok(this.power > 15, `shootBall requires power > 15, got ${this.power}`);
        shotsFired.push({
            angle: this.logicalRotation,
            power: this.power,
            cueX: cue.position.x,
            cueY: cue.position.y,
            englishX: f.guide._gameView.poolCanvas.englishControl.englishX,
            englishY: f.guide._gameView.poolCanvas.englishControl.englishY,
            nominatedPocket: rules.m_nominatePocketIndex
        });
        f.guide._gameView._powerView.isEnabled = false;
        f.guide._gameView._isHasShoot = true;
    };
    f.guide.updateGuide = function () {};

    vm.runInContext(breakSolverCode, s);
    vm.runInContext(eightBallAutoCode, s);

    return {
        ...f,
        balls,
        cue,
        rules,
        aimEvents,
        nominations,
        shotsFired,
        Ball: s.LogicalBall,
        auto: s.__poolGuideEightBallAuto
    };
}

test('1. Open table (STATE_TABLE_OPEN): never hits/pots Ball #8 first and legally pots a group ball', () => {
    const f = setupEightScene({ ruleState: 1, myGroup: -1 });
    f.cue.position.init(-50, 0);
    // Ball 8 is straight ahead (closer), Ball 2 and Ball 10 are open off-angle shots
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[8].position.init(-10, 0);
    f.balls[2].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[2].position.init(80, -40);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[10].position.init(-80, 42);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.isSafety, false);
    assert.notEqual(rec.firstTargetNumber, 8);

    const simRes = simulateRealShotOnTable(f, rec);
    assert.ok(simRes.firstBall && simRes.firstBall.number !== 8, 'must not hit 8-ball first on open table');
    assert.ok(simRes.potted.length >= 1);
    assert.ok(!simRes.potted.some(p => p.number === 0 || p.number === 8));
});

test('2. Closed table group discipline & position play onto Black 8', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 2 }); // Striped (9..15)
    f.cue.position.init(-45, 5);
    // Solid ball 1 is right in front of cue toward pocket 2, Stripe 9 is open toward pocket 3, Ball 8 is near center
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[1].position.init(60, -30);
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[9].position.init(65, 35);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[8].position.init(20, 0);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.isSafety, false);
    assert.equal(rec.firstTargetNumber, 9);

    const simRes = simulateRealShotOnTable(f, rec);
    assert.equal(simRes.firstBall.number, 9);
    assert.ok(simRes.potted.some(p => p.number === 9));
    assert.ok(!simRes.potted.some(p => p.number === 0 || p.number === 8));
    assert.equal(f.cue.state, f.Ball.nSTATE_IN_PLAY);
});

test('3. Black-8 pocket calling (报袋): handles hidden cue / disabled power, nominates pocket, unlocks and pots 8 into called pocket', () => {
    const f = setupEightScene({
        ruleState: 2,
        myGroup: 3,
        nominatePocket: true,
        nominatePocketOnlyBlack: true,
        isNeedNominate: true,
        nominatePocketIndex: -1
    });
    assert.equal(f.guide.visualCue.visible, false);
    assert.equal(f.guide._gameView._powerView.isEnabled, false);

    f.cue.position.init(20, 0);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[8].position.init(85, -35);

    const timeouts = new Map();
    let nextId = 0;
    f.s.setTimeout = cb => { const id = ++nextId; timeouts.set(id, cb); return id; };
    f.s.clearTimeout = id => timeouts.delete(id);

    let doneRes = null;
    f.auto.runTurnAsync(f.guide, { onDone: res => { doneRes = res; } });
    while (timeouts.size > 0) {
        for (const [id, fn] of [...timeouts.entries()]) {
            timeouts.delete(id);
            fn();
        }
    }

    assert.ok(doneRes && doneRes.ok, doneRes && doneRes.error);
    assert.equal(f.nominations.length, 1);
    assert.ok(f.nominations[0] >= 0 && f.nominations[0] <= 5);
    assert.equal(f.shotsFired.length, 1);
    assert.equal(f.shotsFired[0].nominatedPocket, f.nominations[0]);

    const simRes = simulateRealShotOnTable(f, f.shotsFired[0]);
    assert.equal(simRes.firstBall.number, 8);
    assert.ok(simRes.potted.some(p => p.number === 8 && p.pocketIndex === f.nominations[0]));
    assert.ok(!simRes.potted.some(p => p.number === 0));
});

test('4. Black-8 opposite-cushion pocket calling (isNeedContactCushion): banks/kicks off required opposite cushion and pots 8', () => {
    const f = setupEightScene({
        ruleState: 2,
        myGroup: 3,
        nominatePocket: true,
        nominatePocketOnlyBlack: true,
        isNeedNominate: true,
        needEightCushion: true
    });
    // Cue at (-20, 15), 8-ball at (35, 32): straight pot into bottom-right pocket 3 wouldn't hit [0,1,5],
    // whereas banking 8-ball off top cushion (index 1) into bottom-right pocket 3 hits required cushion 1!
    f.cue.position.init(-20, 15);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[8].position.init(35, -32);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.ok(rec.nominatePocketIndex >= 0);

    const simRes = simulateRealShotOnTable(f, rec);
    assert.equal(simRes.firstBall.number, 8);
    const eightPot = simRes.potted.find(p => p.number === 8);
    assert.ok(eightPot && eightPot.pocketIndex === rec.nominatePocketIndex);
    const reqMap = [[2, 3, 4], [2, 3, 4, 5], [3, 4, 5], [0, 1, 5], [0, 1, 2, 5], [0, 1, 2]];
    const req = reqMap[rec.nominatePocketIndex];
    const hitRequired = simRes.cushions.some(c =>
        ((c.number === 8) || (c.number === 0 && c.time <= simRes.firstBallTime)) &&
        req.includes(c.cushionIndex)
    );
    assert.equal(hitRequired, true, 'must hit required opposite cushion before potting 8-ball');
});

test('5. Ball-in-hand (cue.movable = true): avoids obstacle balls, emits BallDraggedAimEvent, and pots target', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 });
    f.cue.movable = true;
    f.cue.position.init(-63.5, 0);
    // Surround (-63.5, 0) with opponent balls (Stripes 9, 10, 11) and place Solid 1 near pocket 2
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(-53, 0);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(-63.5, -10.5);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(-63.5, 10.5);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(80, -35);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.moveCue, true);
    for (const b of f.balls) {
        if (b !== f.cue && b.state === f.Ball.nSTATE_IN_PLAY) {
            const dist = Math.hypot(rec.cueX - b.position.x, rec.cueY - b.position.y);
            assert.ok(dist > f.cue.radius + b.radius, `cue placement overlapped ball ${b.number}`);
        }
    }
    const exec = f.s.__poolGuideBreakSolver.executeShot(f.guide, rec);
    assert.equal(exec.ok, true);
    assert.equal(f.aimEvents.length >= 1, true);
    const simRes = simulateRealShotOnTable(f, f.shotsFired[0]);
    assert.equal(simRes.firstBall.number, 1);
    assert.ok(simRes.potted.some(p => p.number === 1));
});

test('6. Snookered 1-cushion kick / legal safety: avoids illegal first contact, hits target first and reaches cushion', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 }); // Solids
    f.cue.position.init(-90, 20);
    // Place opponent balls 9, 10, 11 forming a solid wall blocking direct line from (-90,20) to Solid 1 at (-90,-35)
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(-90, -5);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(-82, -5);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(-98, -5);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(100, 0);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(-90, -35);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    const simRes = simulateRealShotOnTable(f, rec);
    assert.ok(simRes.firstBall && simRes.firstBall.number === 1, 'kick must contact our Solid 1 first');
    assert.ok(!simRes.potted.some(p => p.number === 0 || p.number === 8));
    if (simRes.potted.length === 0) {
        assert.ok(simRes.railAfterHit, 'must drive a ball to cushion after contact');
    }
});

test('7. Multi-turn live_controls loop (lag -> break -> open -> group -> Black-8 pocket call) & cancellation', () => {
    const f = setupEightScene({
        ruleState: 3, // start in lag (TuiQiu)
        isTuiQiu: true,
        nominatePocket: true,
        nominatePocketOnlyBlack: true
    });
    // Set lag balls
    f.cue.position.init(-63.5, 30);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[1].position.init(-63.5, -30);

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
    f.s.setTimeout = cb => { const id = ++nextId; timeouts.set(id, cb); return id; };
    f.s.clearTimeout = id => timeouts.delete(id);
    f.s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
    f.s.clearInterval = id => intervals.delete(id);
    f.s.egret.MainContext.instance.stage.$children = [f.guide];

    vm.runInContext(liveControlsCode, f.s);
    f.s.__poolGuideControls.mount(f.s.__poolGuideExtender);

    const tick = () => {
        for (const fn of intervals.values()) fn();
        while (timeouts.size > 0) {
            for (const [id, fn] of [...timeouts.entries()]) {
                timeouts.delete(id);
                fn();
            }
        }
    };

    const toggleBtn = find(body, 'poolguide-toggle-autoEightBall');
    assert.ok(toggleBtn);
    toggleBtn.fire('click');
    assert.equal(f.s.__poolGuideExtender.settings.autoEightBall, true);
    assert.equal(f.s.__poolGuideExtender.pocketHooks, false);

    // Turn A: Lag shot
    tick();
    assert.equal(f.shotsFired.length, 1);
    assert.equal(f.shotsFired[0].angle, 0);

    // Turn B: Break shot
    f.table._isTuiQiu = false;
    f.rules.isTuiQiu = false;
    f.rules.m_nState = 0; // STATE_BREAK
    f.cue.movable = true;
    f.cue.position.init(-63.5, 0);
    placeRack(f.balls);
    f.guide._gameView._powerView.isEnabled = true;
    f.guide._gameView._isHasShoot = false;
    f.guide.visualCue.visible = true;
    tick();
    assert.equal(f.shotsFired.length, 2);

    // Turn C: Open table -> pot ball (keep _isHasShoot === true like real game post-break, and test _powerShowView mode!)
    f.rules.m_nState = 1; // STATE_TABLE_OPEN
    f.cue.movable = false;
    for (const b of f.balls) {
        if (b !== f.cue) b.state = f.Ball.nSTATE_OFF_TABLE;
    }
    f.cue.position.init(-40, 0);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(70, -35);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(0, 30);
    f.guide._gameView._powerView = { isEnabled: false, _powerShowView: { _isEnabled: true }, changePower() {} };
    // _isHasShoot deliberately remains true from Turn B!
    assert.equal(f.guide._gameView._isHasShoot, true);
    f.guide.visualCue.visible = true;
    tick();
    assert.equal(f.shotsFired.length, 3);
    const openRes = simulateRealShotOnTable(f, f.shotsFired[2]);
    assert.ok(openRes.potted.some(p => p.number === 1));

    // Turn D: Black-8 pocket call -> win
    f.rules.m_nState = 2; // STATE_TABLE_CLOSED
    f.rules.m_cPlayerBallGroup[0] = 3; // BALLS_EIGHT
    f.rules.isNeedNominate = true;
    f.rules.m_nominatePocketIndex = -1;
    f.guide._gameView.poolCanvas.m_isCallingPockets = true;
    f.guide._gameView._powerView = { isEnabled: false };
    f.guide.visualCue.visible = false;
    f.balls[8].position.init(80, 32);
    tick();
    assert.equal(f.shotsFired.length, 4);
    assert.ok(f.nominations.length === 1);
    const eightRes = simulateRealShotOnTable(f, f.shotsFired[3]);
    assert.ok(eightRes.potted.some(p => p.number === 8 && p.pocketIndex === f.nominations[0]));

    // Verify cancellation when toggled off mid-job
    f.cue.position.init(-30, 0);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(60, 0);
    f.rules.isNeedNominate = true;
    f.rules.m_nominatePocketIndex = -1;
    f.guide._gameView._powerView.isEnabled = false;
    for (const fn of intervals.values()) fn(); // starts async job without draining timeouts
    assert.ok(timeouts.size > 0);
    toggleBtn.fire('click'); // turns autoEightBall OFF -> cancels job
    for (const [id, fn] of [...timeouts.entries()]) { timeouts.delete(id); fn(); }
    assert.equal(f.shotsFired.length, 4, 'cancelled job must not fire after toggle off');
    assert.equal(f.s.__poolGuideExtender.pocketHooks, false);
});

test('8. Self-snooker avoidance: avoids follow into opponent cluster when soft/backspin leaves unobstructed next shot', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 }); // Solids
    // Cue at (30, -35), Solid 1 straight into top-right pocket 2 from (70, -35).
    // Opponent stripes cluster at (90, -10..15) behind Ball 1's path or cue follow path,
    // while Solid 2 sits open at (-40, 20) toward bottom-left pocket 5.
    f.cue.position.init(20, -35);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(75, -35);
    f.balls[2].state = f.Ball.nSTATE_IN_PLAY; f.balls[2].position.init(-50, 25);
    // Wall of opponent balls blocking cue-ball-at-top-right from seeing Solid 2 at (-50, 25) if cue runs forward near pocket 2
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(55, -2);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(48, -10);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(62, 6);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(-90, -40);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.isSafety, false);

    const simRes = simulateRealShotOnTable(f, rec);
    assert.ok(simRes.potted.some(p => p.number === 1 || p.number === 2));
    assert.equal(f.cue.state, f.Ball.nSTATE_IN_PLAY);
    // Next turn on remaining Solid must NOT be snookered — direct line or pot remains available
    const nextRec = f.auto.solveTurnSync(f.guide);
    assert.equal(nextRec.ok, true, nextRec.error);
    assert.equal(nextRec.isSafety, false, 'chosen position play must leave an open pot on next Solid');
});

test('9. Constant-ms getTimer kick order & 100% walled-in tactical breakout fallback', () => {
    // Part A: constant egret.getTimer() inside a single sync solve still accepts post-contact cushion hit
    const f1 = setupEightScene({ ruleState: 2, myGroup: 1 });
    f1.s.egret.getTimer = () => 5000;
    f1.cue.position.init(-80, 0);
    // Block pocket lanes for Solid 1 at (60, 0) while keeping a direct hit + cushion rebound open
    f1.balls[1].state = f1.Ball.nSTATE_IN_PLAY; f1.balls[1].position.init(40, 0);
    f1.balls[9].state = f1.Ball.nSTATE_IN_PLAY; f1.balls[9].position.init(80, -35);
    f1.balls[10].state = f1.Ball.nSTATE_IN_PLAY; f1.balls[10].position.init(80, 35);
    f1.balls[11].state = f1.Ball.nSTATE_IN_PLAY; f1.balls[11].position.init(95, 0);
    f1.balls[8].state = f1.Ball.nSTATE_IN_PLAY; f1.balls[8].position.init(-100, -40);

    const r1 = f1.auto.solveTurnSync(f1.guide);
    assert.equal(r1.ok, true, r1.error);
    const sim1 = simulateRealShotOnTable(f1, r1);
    assert.equal(sim1.firstBall.number, 1);
    assert.ok(sim1.cushions.length > 0);

    // Part B: Solid 1 completely walled in by 6 touching opponent balls -> tactical breakout avoids scratch & 8-ball loss
    const f2 = setupEightScene({ ruleState: 2, myGroup: 1 });
    f2.cue.position.init(-80, 0);
    const cx = 40, cy = 0, ring = 2 * f2.cue.radius + 0.15;
    f2.balls[1].state = f2.Ball.nSTATE_IN_PLAY; f2.balls[1].position.init(cx, cy);
    const ringNums = [9, 10, 11, 12, 13, 14];
    for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const b = f2.balls[ringNums[k]];
        b.state = f2.Ball.nSTATE_IN_PLAY;
        b.position.init(cx + Math.cos(a) * ring, cy + Math.sin(a) * ring);
    }
    f2.balls[8].state = f2.Ball.nSTATE_IN_PLAY; f2.balls[8].position.init(100, -40);

    const r2 = f2.auto.solveTurnSync(f2.guide);
    assert.equal(r2.ok, true, r2.error);
    assert.equal(r2.isBreakout, true);
    const sim2 = simulateRealShotOnTable(f2, r2);
    assert.ok(!sim2.potted.some(p => p.number === 0 || p.number === 8));
});

test('10. Human-like executeShotAsync sweeps cue angle, ramps power bar smoothly, and supports cancel', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 });
    f.cue.position.init(-40, 0);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(60, -20);

    const powerHistory = [];
    const angleHistory = [];
    const barHistory = [];
    const delays = [];
    f.guide._gameView._powerView.changePower = p => { barHistory.push(p); };
    f.guide.visualCue.setPower = function (p) { this.power = p; powerHistory.push(p); };
    const origUpdate = f.guide.updateGuide;
    f.guide.updateGuide = function () { angleHistory.push(f.guide.visualCue.logicalRotation); origUpdate.call(this); };

    const timeouts = new Map();
    let nextId = 0;
    f.s.setTimeout = (cb, ms) => { const id = ++nextId; delays.push(ms); timeouts.set(id, cb); return id; };
    f.s.clearTimeout = id => timeouts.delete(id);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true);
    f.guide.visualCue.logicalRotation = rec.angle + 0.9;

    let doneRes = null;
    f.s.__poolGuideBreakSolver.executeShotAsync(f.guide, rec, { onDone: r => { doneRes = r; } });
    while (timeouts.size > 0) {
        for (const [id, fn] of [...timeouts.entries()]) {
            timeouts.delete(id);
            fn();
        }
    }

    assert.ok(doneRes && doneRes.ok);
    assert.equal(f.shotsFired.length, 1);
    assert.ok(angleHistory.length >= 6, `expected smooth angle sweep, got ${angleHistory.length} steps`);
    assert.ok(powerHistory.length >= 6, `expected progressive power pull, got ${powerHistory.length} steps`);
    assert.ok(barHistory.length >= 6);
    assert.ok(powerHistory[0] < powerHistory[powerHistory.length - 1], 'power must ramp upward');
    assert.ok(delays.some(d => d >= 200), 'must include human pauses');

    // Cancellation mid-pull must prevent shootBall
    f.guide._gameView._powerView.isEnabled = true;
    f.guide._gameView._isHasShoot = false;
    const job = f.s.__poolGuideBreakSolver.executeShotAsync(f.guide, rec, { onDone: () => {} });
    let steps = 0;
    while (timeouts.size > 0 && steps < 5) {
        steps++;
        const first = timeouts.entries().next().value;
        timeouts.delete(first[0]);
        first[1]();
    }
    job.cancel();
    for (const [id, fn] of [...timeouts.entries()]) { timeouts.delete(id); fn(); }
    assert.equal(f.shotsFired.length, 1, 'cancelled executeShotAsync must not shoot');
});

test('10b. Two-phase aiming clicks toward target ball roughly, pauses, then fine-tunes to exact targetAngle', () => {
    function shortestDelta(a, b) {
        let d = b - a;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d <= -Math.PI) d += 2 * Math.PI;
        return d;
    }
    function runAimTrial(opts = {}) {
        const f = setupEightScene({ ruleState: 2, myGroup: 1 });
        f.cue.position.init(-40, 0);
        if (opts.noTargetBallOnRay) {
            f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(-110, 45);
        } else {
            f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(60, -20);
        }

        let simNow = 1000;
        const aimEvents = [];
        f.guide._gameView.m_cAimEventQueue = {
            lock: false,
            push(ev) { aimEvents.push(ev); }
        };
        f.s.CueRotatedAimEvent = function (angle, time) {
            this.type = 'cueRotated';
            this.angle = angle;
            this.time = time;
        };
        f.s.egret.getTimer = () => simNow;

        const angleHistory = [];
        const delays = [];
        const origUpdate = f.guide.updateGuide;
        f.guide.updateGuide = function () {
            angleHistory.push({ angle: f.guide.visualCue.logicalRotation, time: simNow });
            origUpdate.call(this);
        };

        const timeouts = new Map();
        let nextId = 0;
        f.s.setTimeout = (cb, ms) => {
            const id = ++nextId;
            delays.push(ms);
            timeouts.set(id, { cb, ms });
            return id;
        };
        f.s.clearTimeout = id => timeouts.delete(id);

        const rec = opts.rec || f.auto.solveTurnSync(f.guide);
        assert.equal(rec.ok, true);
        if (opts.fastClock) { rec.fastClock = true; }
        const targetAngle = f.s.PoolCanvas ? f.s.PoolCanvas.truncateNumber(rec.angle) : rec.angle;
        f.guide.visualCue.logicalRotation = targetAngle + (opts.startOffset !== undefined ? opts.startOffset : 1.2);

        let doneRes = null;
        f.s.__poolGuideBreakSolver.executeShotAsync(f.guide, rec, { onDone: r => { doneRes = r; } });
        while (timeouts.size > 0) {
            for (const [id, item] of [...timeouts.entries()]) {
                timeouts.delete(id);
                simNow += item.ms;
                item.cb();
            }
        }
        assert.ok(doneRes && doneRes.ok);
        assert.equal(f.shotsFired.length, 1);
        return { f, rec, targetAngle, angleHistory, delays, aimEvents, totalMs: simNow - 1000 };
    }

    // 1. Large initial offset with direct target ball across 5 runs (covers overshoot + direct branches)
    for (let run = 0; run < 5; run++) {
        const res = runAimTrial({ startOffset: 1.2 });
        const startAngle = res.targetAngle + 1.2;
        const roughAngle = res.angleHistory[0].angle;
        const roughJump = Math.abs(shortestDelta(startAngle, roughAngle));
        const remAfterRough = Math.abs(shortestDelta(roughAngle, res.targetAngle));
        assert.ok(roughJump > 0.6, `expected initial rough tap to cover >50% of 1.2 rad gap, got ${roughJump}`);
        assert.ok(remAfterRough >= 0.02 && remAfterRough < 0.45,
            `expected rough tap near target ball without snapping straight to final angle, rem=${remAfterRough}`);
        // Post-tap pause before first fine-tune step
        const pauseAfterTap = res.angleHistory[1].time - res.angleHistory[0].time;
        assert.ok(pauseAfterTap >= 200, `expected >=200ms human pause after rough tap, got ${pauseAfterTap}ms`);
        // Fine-tune increments must be much smaller than initial rough jump
        for (let i = 1; i < res.angleHistory.length - 1; i++) {
            const stepDelta = Math.abs(shortestDelta(res.angleHistory[i].angle, res.angleHistory[i + 1].angle));
            assert.ok(stepDelta < roughJump * 0.4, `fine-tune step ${stepDelta} should be smaller than rough jump ${roughJump}`);
        }
        assert.equal(res.f.shotsFired[0].angle, res.targetAngle, 'final shot must land on exact targetAngle');
        assert.ok(res.aimEvents.length >= 3, 'must emit rough tap, pause hold, and fine-tune aim events');
        assert.equal(res.aimEvents[0].angle, roughAngle);
        assert.equal(res.aimEvents[res.aimEvents.length - 1].angle, res.targetAngle);
    }

    // 2. Small initial offset (< 0.14 rad) fine-tunes smoothly without rough jump
    const smallRes = runAimTrial({ startOffset: 0.06 });
    const smallFirstStep = Math.abs(shortestDelta(smallRes.targetAngle + 0.06, smallRes.angleHistory[0].angle));
    assert.ok(smallFirstStep < 0.04, `small initial delta should smooth-step directly, got first step ${smallFirstStep}`);
    assert.equal(smallRes.f.shotsFired[0].angle, smallRes.targetAngle);

    // 3. Kick-like shot with no target ball along target ray, plus fastClock timing comparison
    const kickRec = {
        ok: true,
        kind: 'eight',
        cueX: -40,
        cueY: 0,
        moveCue: false,
        angle: -0.35,
        power: 180,
        englishX: 0,
        englishY: 0
    };
    const kickRes = runAimTrial({ noTargetBallOnRay: true, startOffset: 1.0, rec: kickRec });
    const kickRoughJump = Math.abs(shortestDelta(kickRes.targetAngle + 1.0, kickRes.angleHistory[0].angle));
    assert.ok(kickRoughJump > 0.5, `kick rough tap should still jump close to target ray, got ${kickRoughJump}`);
    assert.equal(kickRes.f.shotsFired[0].angle, kickRes.targetAngle);

    const fastRes = runAimTrial({ noTargetBallOnRay: true, startOffset: 1.0, rec: Object.assign({}, kickRec), fastClock: true });
    assert.equal(fastRes.f.shotsFired[0].angle, fastRes.targetAngle);
    assert.ok(fastRes.totalMs < kickRes.totalMs, `fastClock (${fastRes.totalMs}ms) must be faster than normal (${kickRes.totalMs}ms)`);
});

test('10c. Human-like pacing adds post-aim pause, spin pause, deliberate pullback, and hold before shooting', () => {
    function runTimingTrial(opts = {}) {
        const f = setupEightScene({ ruleState: 2, myGroup: 1 });
        f.cue.position.init(-40, 0);
        f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(60, -20);

        let simNow = 1000;
        const angleHistory = [];
        const powerHistory = [];
        const englishChanges = [];
        let shotFiredAt = null;

        let exVal = 0;
        let eyVal = 0;
        f.guide._gameView.poolCanvas.englishControl = {
            get englishX() { return exVal; },
            set englishX(v) { exVal = v; },
            get englishY() { return eyVal; },
            set englishY(v) {
                eyVal = v;
                englishChanges.push({ englishX: exVal, englishY: eyVal, time: simNow });
            }
        };
        f.guide._gameView.m_cAimEventQueue = { lock: false, push() {} };
        f.s.EnglishChangedAimEvent = function (x, y, t) { this.x = x; this.y = y; this.time = t; };
        f.s.CueRotatedAimEvent = function (a, t) { this.angle = a; this.time = t; };
        f.s.egret.getTimer = () => simNow;

        const origUpdate = f.guide.updateGuide;
        f.guide.updateGuide = function () {
            angleHistory.push({ angle: f.guide.visualCue.logicalRotation, time: simNow });
            origUpdate.call(this);
        };
        f.guide.visualCue.setPower = function (p) {
            this.power = p;
            powerHistory.push({ power: p, time: simNow });
        };
        const origShoot = f.guide.visualCue.shootBall;
        f.guide.visualCue.shootBall = function () {
            shotFiredAt = simNow;
            origShoot.call(this);
        };

        const timeouts = new Map();
        let nextId = 0;
        f.s.setTimeout = (cb, ms) => {
            const id = ++nextId;
            timeouts.set(id, { cb, ms });
            return id;
        };
        f.s.clearTimeout = id => timeouts.delete(id);

        const baseRec = f.auto.solveTurnSync(f.guide);
        assert.equal(baseRec.ok, true);
        const rec = Object.assign({}, baseRec, {
            power: 220,
            englishX: 0,
            englishY: opts.englishY !== undefined ? opts.englishY : 0,
            fastClock: !!opts.fastClock
        });
        const targetAngle = f.s.PoolCanvas ? f.s.PoolCanvas.truncateNumber(rec.angle) : rec.angle;
        const targetPower = f.s.PoolCanvas ? f.s.PoolCanvas.truncateNumber(rec.power) : rec.power;
        f.guide.visualCue.logicalRotation = targetAngle + 0.9;

        let doneRes = null;
        f.s.__poolGuideBreakSolver.executeShotAsync(f.guide, rec, { onDone: r => { doneRes = r; } });
        while (timeouts.size > 0) {
            for (const [id, item] of [...timeouts.entries()]) {
                timeouts.delete(id);
                simNow += item.ms;
                item.cb();
            }
        }
        assert.ok(doneRes && doneRes.ok);
        assert.equal(f.shotsFired.length, 1);
        return {
            f,
            targetAngle,
            targetPower,
            angleHistory,
            powerHistory,
            englishChanges,
            shotFiredAt,
            totalMs: simNow - 1000
        };
    }

    // 1. Normal shot without spin across 5 runs (covers overshoot + hesitation + decelerating pull branches)
    for (let run = 0; run < 5; run++) {
        const res = runTimingTrial({ englishY: 0 });
        const lastAimTime = res.angleHistory[res.angleHistory.length - 1].time;
        const firstPullTime = res.powerHistory[0].time;
        const lastPullTime = res.powerHistory[res.powerHistory.length - 2].time;

        assert.ok(firstPullTime - lastAimTime >= 500,
            `expected >=500ms post-aim pause before pullback, got ${firstPullTime - lastAimTime}ms`);
        assert.ok(res.powerHistory.length >= 12,
            `expected >=11 deliberate pullback steps + final executeShot, got ${res.powerHistory.length}`);
        assert.ok(lastPullTime - firstPullTime >= 800,
            `expected >=800ms pullback duration, got ${lastPullTime - firstPullTime}ms`);
        assert.ok(res.shotFiredAt - lastPullTime >= 250,
            `expected >=250ms hold before releasing shot, got ${res.shotFiredAt - lastPullTime}ms`);
        assert.ok(res.totalMs >= 2500 && res.totalMs <= 8500,
            `expected total execution in [2500, 8500]ms, got ${res.totalMs}ms`);
        assert.equal(res.f.shotsFired[0].angle, res.targetAngle);
        assert.equal(res.f.shotsFired[0].power, res.targetPower);
    }

    // 2. Normal shot with non-zero spin pauses before setting spin and again before pullback
    const spinRes = runTimingTrial({ englishY: 0.4 });
    const preSpinAimTime = spinRes.angleHistory[spinRes.angleHistory.length - 2].time;
    const spinTime = spinRes.englishChanges[0].time;
    const spinPullTime = spinRes.powerHistory[0].time;
    assert.ok(spinTime - preSpinAimTime >= 280,
        `expected >=280ms pause before setting spin, got ${spinTime - preSpinAimTime}ms`);
    assert.ok(spinPullTime - spinTime >= 400,
        `expected >=400ms pause between setting spin and pullback, got ${spinPullTime - spinTime}ms`);
    assert.equal(spinRes.f.shotsFired[0].englishY, spinRes.f.s.PoolCanvas.truncateNumber(0.4));
    assert.equal(spinRes.f.shotsFired[0].angle, spinRes.targetAngle);
    assert.equal(spinRes.f.shotsFired[0].power, spinRes.targetPower);

    // 3. fastClock keeps total execution snappy for tight shot clocks
    const fastRes = runTimingTrial({ englishY: 0.3, fastClock: true });
    assert.ok(fastRes.totalMs < 2200, `expected fastClock total <2200ms, got ${fastRes.totalMs}ms`);
    assert.equal(fastRes.f.shotsFired[0].angle, fastRes.targetAngle);
    assert.equal(fastRes.f.shotsFired[0].power, fastRes.targetPower);
});

test('10d. Endgame pacing stays consistent via solveMs compensation, soft-power steps, and live GameTimer awareness', () => {
    function runClockTrial(opts = {}) {
        const f = setupEightScene({ ruleState: 2, myGroup: 1 });
        f.cue.position.init(-40, 0);
        f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(60, -20);

        let simNow = 1000;
        const angleHistory = [];
        const powerHistory = [];
        let shotFiredAt = null;

        if (opts.timer) {
            f.guide._gameView.getTimer = id => (id === 1 ? opts.timer : null);
        }
        f.guide._gameView.m_cAimEventQueue = { lock: false, push() {} };
        f.s.CueRotatedAimEvent = function (a, t) { this.angle = a; this.time = t; };
        f.s.egret.getTimer = () => simNow;

        const origUpdate = f.guide.updateGuide;
        f.guide.updateGuide = function () {
            angleHistory.push({ angle: f.guide.visualCue.logicalRotation, time: simNow });
            origUpdate.call(this);
        };
        f.guide.visualCue.setPower = function (p) {
            this.power = p;
            powerHistory.push({ power: p, time: simNow });
        };
        const origShoot = f.guide.visualCue.shootBall;
        f.guide.visualCue.shootBall = function () {
            shotFiredAt = simNow;
            origShoot.call(this);
        };

        const timeouts = new Map();
        let nextId = 0;
        f.s.setTimeout = (cb, ms) => {
            const id = ++nextId;
            timeouts.set(id, { cb, ms });
            return id;
        };
        f.s.clearTimeout = id => timeouts.delete(id);

        const baseRec = f.auto.solveTurnSync(f.guide);
        assert.equal(baseRec.ok, true);
        const rec = Object.assign({}, baseRec, {
            power: opts.power !== undefined ? opts.power : 200,
            englishX: 0,
            englishY: 0,
            fastClock: !!opts.fastClock,
            solveMs: opts.solveMs
        });
        const targetAngle = f.s.PoolCanvas ? f.s.PoolCanvas.truncateNumber(rec.angle) : rec.angle;
        const targetPower = f.s.PoolCanvas ? f.s.PoolCanvas.truncateNumber(rec.power) : rec.power;
        f.guide.visualCue.logicalRotation = targetAngle + (opts.startOffset !== undefined ? opts.startOffset : 0.9);

        let doneRes = null;
        f.s.__poolGuideBreakSolver.executeShotAsync(f.guide, rec, { onDone: r => { doneRes = r; } });
        while (timeouts.size > 0) {
            for (const [id, item] of [...timeouts.entries()]) {
                timeouts.delete(id);
                simNow += item.ms;
                item.cb();
            }
        }
        assert.ok(doneRes && doneRes.ok);
        assert.equal(f.shotsFired.length, 1);
        return {
            f,
            targetAngle,
            targetPower,
            angleHistory,
            powerHistory,
            shotFiredAt,
            totalMs: simNow - 1000
        };
    }

    // 1. Fast endgame solveMs (80ms) compensates thinking delay vs slow early-game solveMs (2200ms)
    const slowSolveRes = runClockTrial({ solveMs: 2200 });
    const fastSolveRes = runClockTrial({ solveMs: 80 });
    const slowFirstAngleMs = slowSolveRes.angleHistory[0].time - 1000;
    const fastFirstAngleMs = fastSolveRes.angleHistory[0].time - 1000;
    assert.ok(fastFirstAngleMs - slowFirstAngleMs >= 800,
        `expected fast endgame solveMs to add >=800ms observation pause (fast=${fastFirstAngleMs}ms, slow=${slowFirstAngleMs}ms)`);
    assert.equal(fastSolveRes.f.shotsFired[0].angle, fastSolveRes.targetAngle);
    assert.equal(fastSolveRes.f.shotsFired[0].power, fastSolveRes.targetPower);

    // 2. Endgame small angle delta (<0.14 rad) + soft power (70) still pauses before fine-tuning and pulls deliberately
    const endgameRes = runClockTrial({ startOffset: 0.06, power: 70, solveMs: 90 });
    const endgameFineCount = endgameRes.angleHistory.length - 1; // exclude trailing finishAimAndPullBack update
    const firstPullMs = endgameRes.powerHistory[0].time;
    const lastPullMs = endgameRes.powerHistory[endgameRes.powerHistory.length - 2].time;
    assert.ok(endgameRes.angleHistory[0].time - 1000 >= 1500,
        `expected solve-compensated wait + pre-fine inspection pause before first angle tweak, got ${endgameRes.angleHistory[0].time - 1000}ms`);
    assert.ok(endgameFineCount >= 7, `expected >=7 fine-tune steps in endgame, got ${endgameFineCount}`);
    assert.ok(endgameRes.powerHistory.length >= 13,
        `expected >=12 soft-power pullback steps + executeShot, got ${endgameRes.powerHistory.length}`);
    assert.ok(lastPullMs - firstPullMs >= 900,
        `expected soft endgame pullback >=900ms, got ${lastPullMs - firstPullMs}ms`);
    assert.equal(endgameRes.f.shotsFired[0].angle, endgameRes.targetAngle);
    assert.equal(endgameRes.f.shotsFired[0].power, endgameRes.targetPower);

    // 3. Live GameTimer awareness: generous clock overrides rec.fastClock rush; tight clock compresses smoothly
    const generousClockRes = runClockTrial({
        fastClock: true,
        timer: { totalTime: 15000, remainTime: 14000, runTime: 1000 }
    });
    assert.ok(generousClockRes.totalMs >= 3000,
        `expected generous live clock (14s left) to stay calm even with fastClock=true, got ${generousClockRes.totalMs}ms`);
    assert.equal(generousClockRes.f.shotsFired[0].angle, generousClockRes.targetAngle);

    const tightClockRes = runClockTrial({
        fastClock: true,
        timer: { totalTime: 8000, remainTime: 4200, runTime: 3800 }
    });
    assert.ok(tightClockRes.totalMs < 2400,
        `expected tight live clock (4.2s left) to compress execution <2400ms, got ${tightClockRes.totalMs}ms`);
    assert.equal(tightClockRes.f.shotsFired[0].angle, tightClockRes.targetAngle);
    assert.equal(tightClockRes.f.shotsFired[0].power, tightClockRes.targetPower);
});

test('11. Intentional K-ball breakout while potting open ball frees clustered target for next shot', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 });
    f.cue.position.init(-30, -22);
    // Open ball #1 cleanly aligned for top-right pocket (119.5, -58)
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(35, -35);
    // Clustered #2 surrounded by opponent #9, #10, #11 along K-ball follow/tangent lane
    f.balls[2].state = f.Ball.nSTATE_IN_PLAY; f.balls[2].position.init(62, -10);
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(54.4, -12.5);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(69.6, -12.5);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(62, -2.5);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(-95, 42);

    const rec1 = f.auto.solveTurnSync(f.guide);
    assert.equal(rec1.ok, true, rec1.error);
    assert.equal(rec1.isSafety, false, 'should take open pot with K-ball breakout');
    const sim1 = simulateRealShotOnTable(f, rec1);
    assert.ok(sim1.potted.some(p => p.number === 1), 'should pot open ball #1');
    assert.ok(!sim1.potted.some(p => p.number === 0 || p.number === 8), 'must not scratch or pot 8');

    const stillInPlay2 = f.balls[2].state === f.Ball.nSTATE_IN_PLAY;
    if (stillInPlay2) {
        const rec2 = f.auto.solveTurnSync(f.guide);
        assert.equal(rec2.ok, true, rec2.error);
        assert.equal(rec2.isSafety, false, 'after K-ball breakout, #2 must now have a non-safety pot');
    }
});

test('12. Surgical tactical safety controls speed and leaves safe legal defense when no pot exists', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 });
    f.cue.position.init(-40, 20);
    // Own ball #1 is legally reachable from (-40, 20) along (-40,20)->(45,-45), but all pocket lanes are blocked
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(45, -45);
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(60, -49);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(25, -52);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(55, -32);
    f.balls[12].state = f.Ball.nSTATE_IN_PLAY; f.balls[12].position.init(40, -32);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(-95, 42);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.isSafety, true, 'must choose legal tactical safety when no pot exists');
    assert.ok(rec.powerPct <= 65, `expected controlled safety powerPct <= 65, got ${rec.powerPct}`);

    const sim = simulateRealShotOnTable(f, rec);
    assert.ok(sim.firstBall && sim.firstBall.number === 1, 'must legally contact #1 first');
    assert.ok(sim.cushions.length > 0, 'must hit cushion legally after contact');
    assert.ok(!sim.potted.some(p => p.number === 0 || p.number === 8 || p.number >= 9),
        'tactical safety must not scratch, pot 8, or pot opponent balls');
});

test('13. No-solution fallback, transient shot failure retry, and multi-game break reset', () => {
    // Part A: Even with _isDingBall + isNeedNominate + zero open pots/kicks (truly snookered),
    // autoEightBall must find a safe fallback and shoot instead of getting stuck.
    const f = setupEightScene({
        ruleState: 2,
        myGroup: 1,
        isDingBall: true,
        dingBallIndex: -1,
        nominatePocket: true,
        isNeedNominate: true
    });
    f.cue.position.init(-50, 0);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(110, 50);
    // Surround cue ball completely with opponent balls so every angle hits an opponent ball first
    const r = f.cue.radius;
    const dist = 2 * r + 0.5;
    [9, 10, 11, 12, 13, 14].forEach((num, idx) => {
        const a = (idx * Math.PI) / 3;
        f.balls[num].state = f.Ball.nSTATE_IN_PLAY;
        f.balls[num].position.init(-50 + Math.cos(a) * dist, Math.sin(a) * dist);
    });
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(80, 0);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, 'must always produce a fallback shot on snookered board');

    // Part B: Transient failure during executeShot must retry after cooldown instead of freezing forever
    const f2 = setupEightScene({
        ruleState: 2,
        myGroup: 1,
        isDingBall: true,
        dingBallIndex: -1,
        nominatePocket: true,
        isNeedNominate: true
    });
    f2.cue.position.init(-40, 0);
    f2.balls[1].state = f2.Ball.nSTATE_IN_PLAY; f2.balls[1].position.init(75, -35);
    f2.balls[8].state = f2.Ball.nSTATE_IN_PLAY; f2.balls[8].position.init(0, 30);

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
    f2.s.document = { body, createElement: tag => new Element(tag), getElementById: id => find(body, id) };
    f2.s.localStorage = { getItem: () => null, setItem: () => {} };
    const timeouts = new Map();
    const intervals = new Map();
    let nextId = 0;
    let fakeNow = 10000;
    f2.s.Date = { now: () => fakeNow };
    f2.s.setTimeout = cb => { const id = ++nextId; timeouts.set(id, cb); return id; };
    f2.s.clearTimeout = id => timeouts.delete(id);
    f2.s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
    f2.s.clearInterval = id => intervals.delete(id);
    f2.s.egret.MainContext.instance.stage.$children = [f2.guide];

    // Block first shot attempt via transient error during executeShot
    let allowShoot = false;
    const origShoot = f2.guide.visualCue.shootBall;
    f2.guide.visualCue.shootBall = function () {
        if (!allowShoot) { throw new Error('transient shoot error'); }
        return origShoot.call(this);
    };

    vm.runInContext(liveControlsCode, f2.s);
    f2.s.__poolGuideControls.mount(f2.s.__poolGuideExtender);
    find(body, 'poolguide-toggle-autoEightBall').fire('click');

    const tick = () => {
        for (const fn of intervals.values()) fn();
        while (timeouts.size > 0) {
            for (const [id, fn] of [...timeouts.entries()]) {
                timeouts.delete(id);
                fn();
            }
        }
    };

    tick();
    assert.equal(f2.shotsFired.length, 0);
    // Advance past failure cooldown and unblock shooting -> must retry and fire!
    allowShoot = true;
    f2.rules.isNeedNominate = true;
    f2.rules.m_nominatePocketIndex = -1;
    f2.rules._dingBallIndex = -1;
    fakeNow += 1200;
    tick();
    assert.equal(f2.shotsFired.length, 1, 'must recover and shoot after transient failure');

    // Part C: Leaving table (no guides) and entering Game 2 with identical break rack must reset break signature
    f2.s.egret.MainContext.instance.stage.$children = [];
    tick();
    f2.s.egret.MainContext.instance.stage.$children = [f2.guide];
    f2.rules.m_nState = 0; // STATE_BREAK
    f2.rules.isNeedNominate = false;
    f2.cue.movable = true;
    f2.cue.position.init(-63.5, 0);
    placeRack(f2.balls);
    f2.guide._gameView._powerView.isEnabled = true;
    f2.guide.visualCue.visible = true;
    tick();
    assert.equal(f2.shotsFired.length, 2, 'must break in new game after leaving previous table');
});

test('14. Auto lag (TuiQiu) does not freeze when opponent ball animates during compute/pull', () => {
    const f = setupEightScene({ ruleState: 3, isTuiQiu: true });
    f.cue.position.init(-63.5, 30);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY;
    f.balls[1].position.init(-63.5, -30);
    // Simulate opponent shooting immediately so table.animator.animating === true!
    f.table.animator = { animating: true };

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
    f.s.setTimeout = cb => { const id = ++nextId; timeouts.set(id, cb); return id; };
    f.s.clearTimeout = id => timeouts.delete(id);
    f.s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
    f.s.clearInterval = id => intervals.delete(id);
    f.s.egret.MainContext.instance.stage.$children = [f.guide];

    vm.runInContext(liveControlsCode, f.s);
    f.s.__poolGuideControls.mount(f.s.__poolGuideExtender);
    find(body, 'poolguide-toggle-autoLagLeftRail').fire('click');

    for (const fn of intervals.values()) fn();
    while (timeouts.size > 0) {
        for (const [id, fn] of [...timeouts.entries()]) {
            timeouts.delete(id);
            fn();
        }
    }
    assert.equal(f.shotsFired.length, 1, 'autoLagLeftRail must fire even while opponent ball animates');
    assert.equal(f.shotsFired[0].angle, 0);
});

test('15. autoRankMatch advances ranked settlement screens and starts next ranked match', () => {
    const f = setupEightScene({ ruleState: 1, myGroup: -1 });
    f.s.GameType.RANK_BALL_8 = 'rank8ball';
    f.s.BaseDef.gameType = f.s.GameType.RANK_BALL_8;
    f.s.ResultTipsModule = { RankResult: 'RankResult' };
    f.s.PaiWeiSaiModule = { PWSView: 'paiweisaiview' };
    f.s.MessageHelper = { sendTouchBtn() {} };

    let startedCount = 0;
    let goldOk = true;
    const pwsai = {
        dsPiPeiBtn: { enabled: true },
        checkGoldIsEnough: () => goldOk,
        tryStartRank: () => { startedCount++; }
    };
    const onevone = {
        resultTipsView: null,
        quitGame() { this.quitCalled = true; },
        close() {
            this.closed = true;
            f.s.ModuleManager.ball8OneVOne.onevoneView = null;
        }
    };
    const rtm = {
        PoolRankResultWinView: null,
        closeWindow(winName) {
            if (winName === 'RankResult') { this.PoolRankResultWinView = null; }
        }
    };
    f.s.MainUser.instance.isGame = true;
    f.s.ModuleManager = {
        ball8OneVOne: { onevoneView: onevone },
        resultTipsModule: rtm,
        paiwei: { pwsai, _PaiWeiSaiMatchingView: null, _pwsPromotion: null }
    };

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
    const intervals = new Map();
    let nextId = 0;
    let fakeNow = 1000;
    f.s.Date = { now: () => fakeNow };
    f.s.setTimeout = () => ++nextId;
    f.s.clearTimeout = () => {};
    f.s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
    f.s.clearInterval = id => intervals.delete(id);

    vm.runInContext(liveControlsCode, f.s);
    f.s.__poolGuideControls.mount(f.s.__poolGuideExtender);
    const rankBtn = find(body, 'poolguide-toggle-autoRankMatch');
    assert.ok(rankBtn);
    rankBtn.fire('click');
    assert.equal(f.s.__poolGuideExtender.settings.autoRankMatch, true);

    const poll = () => { for (const fn of intervals.values()) fn(); };

    // 1. Live match: must NOT interrupt
    poll();
    assert.equal(startedCount, 0);

    // 2. Match ends -> resultTipsView appears -> closes after delay -> PoolRankResultWinView opens WHILE onevoneView is still alive underneath!
    onevone.resultTipsView = {
        close() {
            onevone.resultTipsView = null;
            f.s.MainUser.instance.isGame = false;
            // Notice: just like real PoolOneVOneMain.showGameOver, onevoneView stays non-null until coninueBtn closes it!
            rtm.PoolRankResultWinView = { _gameView: onevone, coninueBtn: { touchEnabled: false } };
        }
    };
    poll();
    assert.equal(startedCount, 0);
    fakeNow += 1500;
    poll();
    assert.equal(onevone.resultTipsView, null);
    assert.ok(rtm.PoolRankResultWinView);

    // 3. PoolRankResultWinView waits for coninueBtn.touchEnabled, then closes onevone & starts next ranked match
    fakeNow += 1500;
    poll();
    assert.ok(rtm.PoolRankResultWinView, 'should wait while coninueBtn animation is still disabled');
    rtm.PoolRankResultWinView.coninueBtn.touchEnabled = true;
    fakeNow += 700;
    poll();
    assert.equal(rtm.PoolRankResultWinView, null);
    assert.equal(onevone.quitCalled, true);
    assert.equal(f.s.ModuleManager.ball8OneVOne.onevoneView, null);
    fakeNow += 1500;
    poll();
    fakeNow += 1000;
    poll();
    assert.equal(startedCount, 1, 'must auto-start next ranked match after settlement');

    // 4. Insufficient gold stops gracefully without starting another match
    f.s.MainUser.instance.isGame = true;
    f.s.ModuleManager.ball8OneVOne.onevoneView = onevone;
    goldOk = false;
    rtm.PoolRankResultWinView = { _gameView: onevone, coninueBtn: { touchEnabled: true } };
    fakeNow += 5000;
    poll();
    fakeNow += 800;
    poll();
    fakeNow += 1500;
    poll();
    fakeNow += 1000;
    poll();
    assert.equal(startedCount, 1, 'must pause instead of queuing when gold is insufficient');
});

test('16. Constrained-cue 8-ball break respects spin caps, maximizes spread, and falls back to bestSpread when dry', () => {
    // Part A: Mid-power constrained spin break on standard rack hits legal high-spread break
    const f = setupEightScene({ ruleState: 0, maxPower: 520 });
    f.s.PoolMath.CUE_PROPERTIES_SPIN = 0.40;
    f.cue.movable = true;
    f.cue.position.init(-63.5, 0);
    placeRack(f.table.m_cBalls);
    f.guide._gameView.getBallUpdates = () => [];

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.kind, 'break');
    assert.ok(Math.abs(rec.englishX) <= 0.40 + 1e-9);
    assert.ok(Math.abs(rec.englishY) <= 0.40 + 1e-9);
    const sim = simulateRealShotOnTable(f, rec);
    assert.ok(!sim.potted.some(p => p.number === 0 || p.number === 8), 'break must not scratch or pot 8');
    assert.ok(sim.cushions.filter(c => c.number > 0).length >= 4 || sim.potted.length > 0,
        'break must satisfy legal rail-contact or pot requirement');

    // Part B: Ultra-low power where no break pots a ball still produces legal bestSpread break (not a scratch)
    const fLow = setupEightScene({ ruleState: 0, maxPower: 260 });
    fLow.s.PoolMath.CUE_PROPERTIES_SPIN = 0.30;
    fLow.cue.movable = true;
    fLow.cue.position.init(-63.5, 0);
    placeRack(fLow.table.m_cBalls);

    const lowRec = fLow.auto.solveTurnSync(fLow.guide);
    assert.equal(lowRec.ok, true, lowRec.error);
    assert.equal(lowRec.kind, 'break');
    assert.ok(Math.abs(lowRec.englishY) <= 0.30 + 1e-9);
    const simLow = simulateRealShotOnTable(fLow, lowRec);
    assert.ok(!simLow.potted.some(p => p.number === 0 || p.number === 8), 'dry break fallback must not scratch or pot 8');
    assert.ok(simLow.firstBall && simLow.cushions.some(c => c.number > 0), 'dry break fallback must scatter balls to rails');
});

test('17. Auto mode checks cue durability after match end and repairs before next match when < 20%', () => {
    const f = setupEightScene({ ruleState: 1, myGroup: -1 });
    f.s.GameType.RANK_BALL_8 = 'rank8ball';
    f.s.BaseDef.gameType = f.s.GameType.RANK_BALL_8;
    f.s.ResultTipsModule = { RankResult: 'RankResult' };
    f.s.PaiWeiSaiModule = { PWSView: 'paiweisaiview' };

    const events = [];
    let curDurable = 19; // 19% (< 20%)
    const maxDurable = 100;
    let userCoins = 10000;
    f.s.MainUser.instance.usingCubeId = 90010;
    Object.defineProperty(f.s.MainUser.instance, 'coins', { get: () => userCoins, configurable: true });
    f.s.MainUser.instance.isGame = true;
    f.s.CueConfigModel = {
        instance: {
            getCueConfigData: id => id === 90010 ? { durable: maxDurable, fix_cost: [[10001, 10]], buff: [] } : null
        }
    };
    f.s.BagModel = {
        instance: {
            getBagCue: id => id === 90010 ? { id: 90010, durable: curDurable, color: 1 } : null
        }
    };
    f.s.MessageHelper = {
        sendTouchBtn() {},
        xiubu(id) {
            events.push({ type: 'xiubu', id });
            curDurable = maxDurable;
        }
    };

    const pwsai = {
        dsPiPeiBtn: { enabled: true },
        checkGoldIsEnough: () => true,
        tryStartRank: () => { events.push({ type: 'startRank', durableAtStart: curDurable }); }
    };
    const onevone = {
        resultTipsView: null,
        quitGame() {},
        close() { f.s.ModuleManager.ball8OneVOne.onevoneView = null; }
    };
    const rtm = {
        PoolRankResultWinView: null,
        closeWindow(name) { if (name === 'RankResult') this.PoolRankResultWinView = null; }
    };
    f.s.ModuleManager = {
        ball8OneVOne: { onevoneView: onevone },
        resultTipsModule: rtm,
        paiwei: { pwsai, _PaiWeiSaiMatchingView: null, _pwsPromotion: null }
    };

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
    const intervals = new Map();
    let nextId = 0;
    let fakeNow = 1000;
    f.s.Date = { now: () => fakeNow };
    f.s.setTimeout = () => ++nextId;
    f.s.clearTimeout = () => {};
    f.s.setInterval = cb => { const id = ++nextId; intervals.set(id, cb); return id; };
    f.s.clearInterval = id => intervals.delete(id);

    vm.runInContext(liveControlsCode, f.s);
    f.s.__poolGuideControls.mount(f.s.__poolGuideExtender);
    find(body, 'poolguide-toggle-autoRankMatch').fire('click');

    const poll = () => { for (const fn of intervals.values()) fn(); };

    // 1. Live match: must NOT repair yet
    poll();
    assert.equal(events.length, 0);

    // 2. Match ends -> repairs immediately (<20%), then closes settlement and starts next match
    onevone.resultTipsView = {
        close() {
            onevone.resultTipsView = null;
            f.s.MainUser.instance.isGame = false;
            rtm.PoolRankResultWinView = { _gameView: onevone, coninueBtn: { touchEnabled: true } };
        }
    };
    poll();
    assert.deepEqual(events, [{ type: 'xiubu', id: 90010 }]);
    fakeNow += 1500; poll();
    fakeNow += 1000; poll();
    fakeNow += 1500; poll();
    fakeNow += 1000; poll();
    fakeNow += 1000; poll();
    assert.deepEqual(events, [
        { type: 'xiubu', id: 90010 },
        { type: 'startRank', durableAtStart: 100 }
    ]);

    // 3. Match 2 ends at exactly 20% durability -> must NOT repair
    f.s.MainUser.instance.isGame = true;
    f.s.ModuleManager.ball8OneVOne.onevoneView = onevone;
    curDurable = 20;
    fakeNow += 5000;
    poll();
    onevone.resultTipsView = {
        close() {
            onevone.resultTipsView = null;
            f.s.MainUser.instance.isGame = false;
            rtm.PoolRankResultWinView = { _gameView: onevone, coninueBtn: { touchEnabled: true } };
        }
    };
    poll();
    fakeNow += 1500; poll();
    fakeNow += 1000; poll();
    fakeNow += 1500; poll();
    fakeNow += 1000; poll();
    fakeNow += 1000; poll();
    assert.equal(events.filter(e => e.type === 'xiubu').length, 1);
    assert.equal(events[events.length - 1].durableAtStart, 20);

    // 4. Non-ranked autoEightBall match ends with < 20% durability -> still repairs automatically
    find(body, 'poolguide-toggle-autoRankMatch').fire('click');
    find(body, 'poolguide-toggle-autoEightBall').fire('click');
    f.s.BaseDef.gameType = f.s.GameType.BALL_8;
    f.s.MainUser.instance.isGame = true;
    curDurable = 10;
    fakeNow += 5000;
    poll();
    f.s.MainUser.instance.isGame = false;
    poll();
    assert.equal(events.filter(e => e.type === 'xiubu').length, 2);
});

test('18. Unified EV: prefers clean legal safety over potting into unavoidable self-snooker', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 }); // Solids
    // Cue at (70, -45), Solid #1 hanging right at top-right pocket jaw (110, -51) — potting it leaves cue in top-right corner.
    // Solid #2 is at (-95, 40) behind a tight wall of opponent balls (9,10,11,12) shielding the top-right corner,
    // while playing a soft safety / thin-cut on #1 avoids trapping ourselves with no legal next shot.
    f.cue.position.init(78, -42);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(108, -50);
    f.balls[2].state = f.Ball.nSTATE_IN_PLAY; f.balls[2].position.init(-95, 42);
    // Dense opponent wall across the diagonal from top-right corner toward (-95, 42)
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(40, -18);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(33, -12);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(47, -24);
    f.balls[12].state = f.Ball.nSTATE_IN_PLAY; f.balls[12].position.init(26, -6);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(-40, -40);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    const sim = simulateRealShotOnTable(f, rec);
    assert.ok(sim.firstBall && sim.firstBall.number === 1, 'must legally contact own Solid #1 first');
    assert.ok(!sim.potted.some(p => p.number === 0 || p.number === 8), 'must not scratch or pot 8');
    // Either it played a legal safety OR if it potted #1, the cue escaped self-snooker and has a legal follow-up
    if (!rec.isSafety) {
        const nextRec = f.auto.solveTurnSync(f.guide);
        assert.equal(nextRec.ok, true, nextRec.error);
        const nextSim = simulateRealShotOnTable(f, nextRec);
        assert.ok(nextSim.firstBall && nextSim.firstBall.number === 2,
            'if choosing to pot #1, cue must not be self-snookered on #2');
    } else {
        assert.ok(sim.railAfterHit, 'safety must reach cushion after contact');
    }
});

test('19. Opponent dead cluster preservation: avoids liberating opponent dead cluster when clean pot exists', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 }); // Solids
    f.cue.position.init(-30, 0);
    // Solid #1 has a clean pot into top-right pocket (follow would crash into opponent dead cluster #9/#10/#11 at (65, -20))
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(25, -20);
    f.balls[2].state = f.Ball.nSTATE_IN_PLAY; f.balls[2].position.init(-70, -35);
    // Opponent dead cluster: #9 boxed in by #10 and #11 near (65, -20)
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(65, -20);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(72.5, -20);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(65, -12.5);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(-95, 42);

    const before9 = { x: f.balls[9].position.x, y: f.balls[9].position.y };
    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    assert.equal(rec.isSafety, false, 'should pot own open ball');
    const sim = simulateRealShotOnTable(f, rec);
    assert.ok(sim.potted.some(p => p.number === 1 || p.number === 2), 'must pot own solid');
    assert.ok(!sim.potted.some(p => p.number === 0 || p.number === 8));
    // Verify opponent dead ball #9 was not blasted wide open
    const moved9 = Math.hypot(f.balls[9].position.x - before9.x, f.balls[9].position.y - before9.y);
    assert.ok(moved9 < 5, `expected opponent dead cluster ball #9 to remain undisturbed, moved ${moved9.toFixed(2)}`);
});

test('20. Last open ball + dead own cluster: K-breaks cluster or plays legal K-safety instead of stranding', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 }); // Solids
    f.cue.position.init(-30, -22);
    // Only 1 open Solid (#1), while Solid #2 is dead/clustered by #9, #10, #11
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(35, -35);
    f.balls[2].state = f.Ball.nSTATE_IN_PLAY; f.balls[2].position.init(62, -10);
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(54.4, -12.5);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(69.6, -12.5);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(62, -2.5);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(-95, 42);

    const rec = f.auto.solveTurnSync(f.guide);
    assert.equal(rec.ok, true, rec.error);
    const sim = simulateRealShotOnTable(f, rec);
    assert.ok(sim.firstBall && (sim.firstBall.number === 1 || sim.firstBall.number === 2), 'must legally hit own ball first');
    assert.ok(!sim.potted.some(p => p.number === 0 || p.number === 8));
    // If it potted #1, it must have freed #2 (or potted #2 too) so we are not left trapped on dead #2
    if (sim.potted.some(p => p.number === 1) && f.balls[2].state === f.Ball.nSTATE_IN_PLAY) {
        const nextRec = f.auto.solveTurnSync(f.guide);
        assert.equal(nextRec.ok, true, nextRec.error);
        assert.equal(nextRec.isSafety, false, 'after potting last open ball #1, #2 must be freed for a pot');
    }
});

test('21. Human-like route filter: prefers direct pots, allows clean 1-bank/2-combo when blocked, tolerates secondary pot, blocks safety flukes', () => {
    // Part A: Clean direct pot strictly outscores 1-cushion bank
    const fA = setupEightScene({ ruleState: 2, myGroup: 1 });
    fA.cue.position.init(-40, 0);
    fA.balls[1].state = fA.Ball.nSTATE_IN_PLAY; fA.balls[1].position.init(60, -25);
    fA.balls[2].state = fA.Ball.nSTATE_IN_PLAY; fA.balls[2].position.init(15, 35);
    fA.balls[8].state = fA.Ball.nSTATE_IN_PLAY; fA.balls[8].position.init(-95, 42);
    const recA = fA.auto.solveTurnSync(fA.guide);
    assert.equal(recA.ok, true, recA.error);
    assert.equal(recA.isSafety, false);
    assert.equal(recA.shotStyle, 'direct');

    // Part B1: Direct lanes blocked, unobstructed 1-cushion bank off top rail into bottom-mid pocket allowed
    const fBank = setupEightScene({ ruleState: 2, myGroup: 1 });
    fBank.cue.position.init(42, 10);
    fBank.balls[1].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[1].position.init(22, -25);
    fBank.balls[9].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[9].position.init(-30, -40);
    fBank.balls[10].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[10].position.init(5, -49);
    fBank.balls[11].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[11].position.init(65, -40);
    fBank.balls[12].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[12].position.init(65, 12);
    fBank.balls[13].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[13].position.init(17, -5);
    fBank.balls[14].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[14].position.init(-35, 10);
    fBank.balls[8].state = fBank.Ball.nSTATE_IN_PLAY; fBank.balls[8].position.init(-95, -42);
    const recBank = fBank.auto.solveTurnSync(fBank.guide);
    assert.equal(recBank.ok, true, recBank.error);
    assert.equal(recBank.isSafety, false, 'should take clean unobstructed 1-cushion bank when direct is blocked');
    assert.equal(recBank.shotStyle, 'bank');
    const simBank = simulateRealShotOnTable(fBank, recBank);
    assert.ok(simBank.potted.some(p => p.number === 1 && p.pocketIndex === 4), 'bank must pot Solid #1 into bottom-mid pocket');

    // Part B2: Direct lanes blocked, clean 2-ball combination (#1 -> #2) allowed
    const fCombo = setupEightScene({ ruleState: 2, myGroup: 1 });
    fCombo.cue.position.init(25, 7);
    fCombo.balls[1].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[1].position.init(72, -24);
    fCombo.balls[2].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[2].position.init(104, -46);
    fCombo.balls[9].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[9].position.init(96, 18);
    fCombo.balls[10].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[10].position.init(35, -42);
    fCombo.balls[11].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[11].position.init(48, -50);
    fCombo.balls[12].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[12].position.init(94, -55);
    fCombo.balls[13].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[13].position.init(110, 5);
    fCombo.balls[14].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[14].position.init(-40, 0);
    fCombo.balls[15].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[15].position.init(60, 38);
    fCombo.balls[8].state = fCombo.Ball.nSTATE_IN_PLAY; fCombo.balls[8].position.init(-95, 42);
    const recCombo = fCombo.auto.solveTurnSync(fCombo.guide);
    assert.equal(recCombo.ok, true, recCombo.error);
    assert.equal(recCombo.isSafety, false, 'should take clean 2-ball combination when direct is blocked');
    assert.equal(recCombo.shotStyle, 'combo');
    const simCombo = simulateRealShotOnTable(fCombo, recCombo);
    assert.equal(simCombo.firstBall.number, 1);
    assert.ok(simCombo.potted.some(p => p.number === 2), 'combo must pot Solid #2');

    // Part C: Primary target cleanly enters target pocket while incidental secondary pot is tolerated
    const fSec = setupEightScene({ ruleState: 2, myGroup: 1 });
    fSec.cue.position.init(20, -25);
    fSec.balls[1].state = fSec.Ball.nSTATE_IN_PLAY; fSec.balls[1].position.init(75, -35);
    fSec.balls[2].state = fSec.Ball.nSTATE_IN_PLAY; fSec.balls[2].position.init(113, 52);
    fSec.balls[8].state = fSec.Ball.nSTATE_IN_PLAY; fSec.balls[8].position.init(-95, 42);
    const recSec = fSec.auto.solveTurnSync(fSec.guide);
    assert.equal(recSec.ok, true, recSec.error);
    assert.equal(recSec.isSafety, false);
    assert.equal(recSec.shotStyle, 'direct');
    const simSec = simulateRealShotOnTable(fSec, recSec);
    assert.ok(simSec.potted.some(p => p.number === recSec.primaryTargetBall));

    // Part D: Safety candidates must never win via accidental fluke pot
    const fSafe = setupEightScene({ ruleState: 2, myGroup: 1 });
    fSafe.cue.position.init(-40, 20);
    fSafe.balls[1].state = fSafe.Ball.nSTATE_IN_PLAY; fSafe.balls[1].position.init(45, -45);
    fSafe.balls[9].state = fSafe.Ball.nSTATE_IN_PLAY; fSafe.balls[9].position.init(60, -49);
    fSafe.balls[10].state = fSafe.Ball.nSTATE_IN_PLAY; fSafe.balls[10].position.init(25, -52);
    fSafe.balls[11].state = fSafe.Ball.nSTATE_IN_PLAY; fSafe.balls[11].position.init(55, -32);
    fSafe.balls[12].state = fSafe.Ball.nSTATE_IN_PLAY; fSafe.balls[12].position.init(40, -32);
    fSafe.balls[8].state = fSafe.Ball.nSTATE_IN_PLAY; fSafe.balls[8].position.init(-95, 42);
    const recSafe = fSafe.auto.solveTurnSync(fSafe.guide);
    assert.equal(recSafe.ok, true, recSafe.error);
    assert.equal(recSafe.isSafety, true);
    const simSafe = simulateRealShotOnTable(fSafe, recSafe);
    assert.equal(simSafe.potted.length, 0, 'safety shot must not win by accidentally potting a ball');
});

test('22. Dual style presets: steady uses new trained params + clean filter; aggressive uses legacy params + unrestricted pots', () => {
    const f = setupEightScene({ ruleState: 2, myGroup: 1 });
    assert.equal(f.auto.getStyleMode(), 'steady');
    assert.equal(f.auto.getParams().cleanDirectBonus, 950);
    assert.equal(f.auto.getParams().kSmashPowerCap, 0.78);

    const presets = f.auto.getStylePresets();
    assert.equal(presets.steady.cleanDirectBonus, 950);
    assert.equal(presets.aggressive.cleanDirectBonus, 0);
    assert.equal(presets.aggressive.secondaryPotBonusScale, 1);
    assert.equal(presets.aggressive.kSmashPowerCap, 0.92);
    assert.equal(presets.aggressive.potBaseScore, 6665.343);

    // Build a crowded cluster scenario where Solid #1 only drops via multi-ball kiss/carom (blocked in steady)
    f.cue.position.init(-40, 20);
    f.balls[1].state = f.Ball.nSTATE_IN_PLAY; f.balls[1].position.init(45, -45);
    f.balls[9].state = f.Ball.nSTATE_IN_PLAY; f.balls[9].position.init(60, -49);
    f.balls[10].state = f.Ball.nSTATE_IN_PLAY; f.balls[10].position.init(25, -52);
    f.balls[11].state = f.Ball.nSTATE_IN_PLAY; f.balls[11].position.init(55, -32);
    f.balls[12].state = f.Ball.nSTATE_IN_PLAY; f.balls[12].position.init(40, -32);
    f.balls[8].state = f.Ball.nSTATE_IN_PLAY; f.balls[8].position.init(-95, 42);

    const recSteady = f.auto.solveTurnSync(f.guide);
    assert.equal(recSteady.ok, true, recSteady.error);
    assert.equal(recSteady.isSafety, true);

    assert.equal(f.auto.setStyleMode('aggressive'), 'aggressive');
    assert.equal(f.auto.getStyleMode(), 'aggressive');
    assert.equal(f.auto.getParams().cleanDirectBonus, 0);
    assert.equal(f.auto.getParams().kSmashPowerCap, 0.92);
    const recAggr = f.auto.solveTurnSync(f.guide);
    assert.equal(recAggr.ok, true, recAggr.error);
    const simAggr = simulateRealShotOnTable(f, recAggr);
    assert.ok(simAggr.firstBall && simAggr.firstBall.number === 1, 'aggressive mode still obeys legal first contact');

    // Switching back to steady restores clean parameters and strict filter
    assert.equal(f.auto.setStyleMode('steady'), 'steady');
    assert.equal(f.auto.getParams().cleanDirectBonus, 950);
    assert.equal(f.auto.getParams().kSmashPowerCap, 0.78);
});
