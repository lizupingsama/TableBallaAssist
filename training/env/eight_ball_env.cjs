'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const { fixture: bankFixture } = require(path.join(ROOT, 'tests', 'bank-fixture.cjs'));

const breakSolverCode = fs.readFileSync(path.join(ROOT, 'break_solver.js'), 'utf8');
const eightBallAutoCode = fs.readFileSync(path.join(ROOT, 'eight_ball_auto.js'), 'utf8');

const BALL_RADIUS = 3.52758375;
const TABLE_LENGTH = 246;
const TABLE_WIDTH = 123;

function createRng(seed) {
    let a = (seed >>> 0) || 1;
    return function next() {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function gaussianNoise(rng) {
    const u1 = Math.max(1e-7, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function classifyShotOutcome(shot, pottedGroupBalls, traj) {
    if (!pottedGroupBalls || pottedGroupBalls.length === 0) {
        return { potStyle: 'none', secondaryOwnPots: 0 };
    }
    const targetBall = (shot && shot.primaryTargetBall > 0)
        ? shot.primaryTargetBall
        : (shot && shot.targetBall > 0 ? shot.targetBall : -1);
    const targetPocket = (shot && shot.primaryPocketIndex >= 0)
        ? shot.primaryPocketIndex
        : (shot && shot.nominatePocketIndex >= 0 ? shot.nominatePocketIndex : -1);

    let primary = null;
    if (targetBall > 0) {
        primary = pottedGroupBalls.find(p => p.number === targetBall && (targetPocket < 0 || p.pocketIndex === targetPocket));
        if (!primary) {
            return { potStyle: 'fluke', secondaryOwnPots: Math.max(0, pottedGroupBalls.length - 1) };
        }
    } else {
        primary = pottedGroupBalls[0];
    }

    const pd = (traj && traj.potDetails && traj.potDetails[primary.number]) || {
        ownRails: 0,
        totalRails: 0,
        kisses: 0,
        viaCueCarom: false,
        cuePreHitRails: 0
    };
    const secondaryOwnPots = Math.max(0, pottedGroupBalls.length - 1);
    if (pd.viaCueCarom || pd.kisses >= 2 || pd.totalRails >= 2 || pd.cuePreHitRails >= 2 || (pd.cuePreHitRails > 0 && pd.totalRails > 0)) {
        return { potStyle: 'fluke', secondaryOwnPots };
    }
    if (pd.cuePreHitRails === 0 && pd.totalRails === 0 && pd.kisses === 0) {
        return { potStyle: 'cleanDirect', secondaryOwnPots };
    }
    if (pd.cuePreHitRails === 0 && pd.ownRails === 1 && pd.totalRails === 1 && pd.kisses === 0) {
        return { potStyle: 'cleanBank', secondaryOwnPots };
    }
    if (pd.cuePreHitRails === 0 && pd.totalRails === 0 && pd.kisses === 1) {
        return { potStyle: 'cleanCombo', secondaryOwnPots };
    }
    if (pd.cuePreHitRails === 1 && pd.totalRails === 0 && pd.kisses === 0) {
        return { potStyle: 'cleanKick', secondaryOwnPots };
    }
    return { potStyle: 'fluke', secondaryOwnPots };
}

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

function groupOfNumber(n) {
    if (n === 8) return 3;
    if (n >= 9 && n <= 15) return 2;
    if (n >= 1 && n <= 7) return 1;
    return 0;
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

function collisionOrderInfo(sr) {
    const cols = sr && sr.collisions;
    const balls = (sr && sr.ballCollisions) || [];
    const cushions = (sr && sr.cushionCollisions) || [];
    let firstBallSeq = -1;
    let lastCushionSeq = -1;
    if (cols && cols.length) {
        for (let k = 0; k < cols.length; k++) {
            const item = cols[k];
            const cur = item && (item.curCollision || item);
            if (!cur) continue;
            const isBallCol = (balls.indexOf(cur) >= 0) || (item.type === 2);
            if (isBallCol && firstBallSeq < 0) firstBallSeq = k;
            if (cushions.indexOf(cur) >= 0) lastCushionSeq = k;
        }
    }
    return {
        useSeq: firstBallSeq >= 0,
        firstBallSeq,
        lastCushionSeq
    };
}

function createHeadlessEngine(options = {}) {
    const f = bankFixture([], [], { physics: true });
    const s = f.s;
    const length = options.length || TABLE_LENGTH;
    const width = options.width || TABLE_WIDTH;
    const radius = BALL_RADIUS;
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
    const defaultMaxPower = options.maxPower || 900;
    const defaultMaxSpin = options.maxSpin || 1;
    s.PoolMath.CUE_PROPERTIES_MAX_POWER = defaultMaxPower;
    s.PoolMath.CUE_PROPERTIES_SPIN = defaultMaxSpin;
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

    const Ball = s.LogicalBall;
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

    Object.assign(f.table, {
        cueBall: cue,
        m_cBalls: balls,
        _isTuiQiu: false,
        m_cTableShape: geom.shape,
        m_cTableCollisionBounds: geom.bounds,
        respotBounds: geom.bounds,
        m_cTableProperties: {
            length,
            width,
            pockets: geom.pockets,
            pocketRadius: geom.pocketRadius,
            headSpot: { x: -63.5, y: 0 },
            centerSpot: { x: 0, y: 0 },
            footSpot: { x: 63.5, y: 0 }
        },
        respotBall(ball, x, y) {
            ball.position.init(x, y);
        }
    });

    const rules = {
        STATE_BREAK: 0,
        STATE_TABLE_OPEN: 1,
        STATE_TABLE_CLOSED: 2,
        BALLS_NONE: -1,
        BALLS_SOLIDS: 1,
        BALLS_STRIPED: 2,
        BALLS_EIGHT: 3,
        m_nState: 1,
        m_nPlayerInTurn: 0,
        m_nConsecutiveTurns: 0,
        m_cPlayerBallGroup: [-1, -1],
        m_nominatePocket: false,
        m_nominatePocketOnlyBlack: true,
        m_nominatePocketIndex: -1,
        isNeedNominate: false,
        _isTargetBallContactCushion: false,
        _isDingBall: false,
        _dingBallIndex: -1,
        isTuiQiu: false,
        _isGameEnd: false,
        isInBreak() { return this.m_nState === 0; },
        takeShotAllowed() { return !this.isNeedNominate; },
        getPlayerBallGroup() { return this.m_cPlayerBallGroup[this.m_nPlayerInTurn]; },
        getLockPocketsArr() { return null; },
        nominatePocket(pk) {
            this.m_nominatePocketIndex = pk;
            this.isNeedNominate = false;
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
        _powerView: { isEnabled: true },
        m_cAimEventQueue: { lock: false, push() {} },
        rule: rules,
        poolCanvas: {
            rules,
            m_isCallingPockets: false,
            englishControl: { englishX: 0, englishY: 0 },
            visualCue: f.guide.visualCue
        }
    };
    f.guide.visualCue._gameView = f.guide._gameView;
    f.guide.visualCue.visible = true;
    f.guide.visualCue.logicalRotation = 0;
    f.guide.visualCue.power = 0;
    f.guide.visualCue.setPower = function (p) { this.power = p; };
    f.guide.visualCue.shootBall = function () {};
    f.guide.updateGuide = function () {};

    vm.runInContext(breakSolverCode, s);
    vm.runInContext(eightBallAutoCode, s);

    // Reusable physics simulator instance
    const sim = new s.TableTest();
    const props = f.table.m_cTableProperties;
    sim.init(props.pocketRadius, f.table.m_cTableShape, props.pockets, props.length, props.width, false);
    sim.m_cTableCollisionBounds = geom.bounds;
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
        const margin = radius + 1.0;
        const b = geom.bounds;
        const candidates = [[preferX, preferY]];
        for (let r = 8; r <= 90; r += 8) {
            for (let a = 0; a < 12; a++) {
                const ang = (a * Math.PI * 2) / 12;
                candidates.push([preferX + Math.cos(ang) * r, preferY + Math.sin(ang) * r]);
            }
        }
        for (const [cx, cy] of candidates) {
            if (cx < b.left + margin || cx > b.right - margin || cy < b.top + margin || cy > b.bottom - margin) {
                continue;
            }
            let ok = true;
            for (let i = 0; i < balls.length; i++) {
                const other = balls[i];
                if (!other || other === skipBall || other.state !== Ball.nSTATE_IN_PLAY) continue;
                const dx = cx - other.position.x;
                const dy = cy - other.position.y;
                const minSep = radius * 2 + 0.5;
                if (dx * dx + dy * dy < minSep * minSep) {
                    ok = false;
                    break;
                }
            }
            if (ok) return { x: cx, y: cy };
        }
        return { x: preferX, y: preferY };
    }

    function placeRack(seed) {
        const rng = createRng(seed);
        const s3 = Math.sqrt(3);
        const sp = 0.025;
        const coords = [];
        let a = 63.5;
        for (let r = 1; r <= 5; r++) {
            let t = -(r - 1) * (radius + sp);
            for (let i = 0; i < r; i++) {
                const jx = (rng() - 0.5) * 0.08;
                const jy = (rng() - 0.5) * 0.08;
                coords.push([a + jx, t + jy]);
                t += 2 * (radius + sp);
            }
            a += s3 * radius + sp;
        }
        // Standard 8-ball rack: 8 in center (slot 4), 1 solid & 1 stripe in back corners (slots 10, 14)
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
            if (order[slot] === undefined) {
                order[slot] = pool[pIdx++];
            }
        }

        cue.state = Ball.nSTATE_IN_PLAY;
        cue.movable = false;
        cue.velocity.init(0, 0);
        cue.spin.init(0, 0, 0);
        cue.position.init(-63.5, (rng() - 0.5) * 26);

        for (let idx = 0; idx < 15; idx++) {
            const b = balls[order[idx]];
            b.state = Ball.nSTATE_IN_PLAY;
            b.velocity.init(0, 0);
            b.spin.init(0, 0, 0);
            b.position.init(coords[idx][0], coords[idx][1]);
        }
    }

    function executePhysicsShot(shot, noiseRng = null, noiseOpts = null) {
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, f.table.m_cTableShape, props.pockets);
        sim.setBalls(balls, null, 0, false);
        sim.resetBalls();
        const simCue = sim.m_cBalls[0];
        const trunc = s.__poolGuideBreakSolver.truncate;
        simCue.position.init(trunc(cue.position.x), trunc(cue.position.y));
        const maxP = s.PoolMath.CUE_PROPERTIES_MAX_POWER || 900;
        const maxSpin = s.PoolMath.CUE_PROPERTIES_SPIN || 1;
        let ang = trunc(shot.angle);
        let pow = trunc(shot.power);
        let ex = trunc(shot.englishX || 0);
        let ey = trunc(shot.englishY || 0);
        if (noiseOpts && noiseOpts.enabled && noiseRng && !shot.isBreak && shot.kind !== 'break' && shot.kind !== 'lag') {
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
        for (let i = 0; i < balls.length; i++) {
            balls[i].position.init(sim.m_cBalls[i].position.x, sim.m_cBalls[i].position.y);
            balls[i].state = sim.m_cBalls[i].state;
            balls[i].velocity.init(0, 0);
            balls[i].spin.init(0, 0, 0);
        }
        const sr = sim.m_cShotResults;
        const firstBall = sr.ballCollisions.length
            ? (sr.ballCollisions[0].ballA.number === 0 ? sr.ballCollisions[0].ballB : sr.ballCollisions[0].ballA)
            : null;
        const potted = (sr.pocketCollisions || []).map(c => ({
            number: c.ball.number,
            ballIndex: c.ball.ballIndex,
            group: groupOfNumber(c.ball.number),
            pocketIndex: s.__poolGuideBreakSolver.resolvePocketIndex(f.table, c, c.ball)
        }));
        const cushions = (sr.cushionCollisions || []).map(c => ({
            number: c.ball ? c.ball.number : -1,
            time: c.time,
            cushionIndex: cushionIndexFromCollision(c, geom.bounds)
        }));
        const order = collisionOrderInfo(sr);
        const railAfterHit = cushions.length > 0 && sr.ballCollisions.length > 0 && (
            order.useSeq
                ? (order.lastCushionSeq > order.firstBallSeq)
                : (cushions[cushions.length - 1].time >= sr.ballCollisions[0].time)
        );
        const traj = s.__poolGuideEightBallAuto.analyzeShotTrajectory(sr, f.table);
        const powerPct = Math.max(1, Math.min(100, Math.round(pow / maxP * 100)));
        return {
            scratch: !cue.onTable || potted.some(p => p.number === 0),
            firstBall: firstBall ? { number: firstBall.number, group: groupOfNumber(firstBall.number) } : null,
            potted,
            cushions,
            railAfterHit,
            traj,
            powerPct
        };
    }

    function countRemainingByGroup() {
        let solids = 0;
        let stripes = 0;
        let eight = false;
        for (let n = 1; n <= 15; n++) {
            if (balls[n].state !== Ball.nSTATE_IN_PLAY) continue;
            if (n === 8) eight = true;
            else if (n <= 7) solids++;
            else stripes++;
        }
        return { solids, stripes, eight };
    }

    function syncEndgameGroups() {
        const rem = countRemainingByGroup();
        for (let p = 0; p < 2; p++) {
            if (rules.m_cPlayerBallGroup[p] === 1 && rem.solids === 0) {
                rules.m_cPlayerBallGroup[p] = 3;
            } else if (rules.m_cPlayerBallGroup[p] === 2 && rem.stripes === 0) {
                rules.m_cPlayerBallGroup[p] = 3;
            }
        }
    }

    function snapshotBoard() {
        const list = [];
        for (let i = 0; i < balls.length; i++) {
            const b = balls[i];
            if (b.state === Ball.nSTATE_IN_PLAY) {
                list.push({
                    number: b.number,
                    x: Math.round(b.position.x * 1000) / 1000,
                    y: Math.round(b.position.y * 1000) / 1000
                });
            }
        }
        return {
            ruleState: rules.m_nState,
            playerInTurn: rules.m_nPlayerInTurn,
            playerGroups: rules.m_cPlayerBallGroup.slice(),
            cueMovable: !!cue.movable,
            balls: list
        };
    }

    function loadSnapshot(snap) {
        rules.m_nState = snap.ruleState !== undefined ? snap.ruleState : 1;
        rules.m_nPlayerInTurn = snap.playerInTurn !== undefined ? snap.playerInTurn : 0;
        rules.m_cPlayerBallGroup = Array.isArray(snap.playerGroups)
            ? snap.playerGroups.slice()
            : [snap.myGroup !== undefined ? snap.myGroup : -1, snap.oppGroup !== undefined ? snap.oppGroup : -1];
        rules.m_nConsecutiveTurns = 0;
        rules._isGameEnd = false;
        rules.isNeedNominate = false;
        rules.m_nominatePocketIndex = -1;
        rules.m_nominatePocket = !!snap.nominatePocket;

        // Reproduce exact cue attributes if present in live-captured drill snapshot
        const cp = snap.cueProps || null;
        s.PoolMath.CUE_PROPERTIES_MAX_POWER = (cp && Number.isFinite(cp.maxPower) && cp.maxPower > 0)
            ? cp.maxPower : defaultMaxPower;
        s.PoolMath.CUE_PROPERTIES_SPIN = (cp && Number.isFinite(cp.maxSpin) && cp.maxSpin > 0)
            ? Math.min(1, cp.maxSpin) : defaultMaxSpin;
        if (cp && Number.isFinite(cp.accuracy)) {
            s.PoolMath.CUE_PROPERTIES_ACCURACY = cp.accuracy;
        }

        for (let i = 0; i < balls.length; i++) {
            balls[i].state = Ball.nSTATE_OFF_TABLE;
            balls[i].velocity.init(0, 0);
            balls[i].spin.init(0, 0, 0);
        }
        for (const item of snap.balls) {
            const b = balls[item.number];
            if (!b) continue;
            b.state = Ball.nSTATE_IN_PLAY;
            b.position.init(item.x, item.y);
        }
        cue.movable = !!snap.cueMovable;
        syncEndgameGroups();
    }

    function applyPlayerConfig(cfg) {
        const auto = s.__poolGuideEightBallAuto;
        auto.resetParams();
        if (cfg && cfg.params) {
            auto.setParams(cfg.params);
        }
        if (cfg && cfg.valueModel) {
            auto.setValueModel(cfg.valueModel);
        } else {
            auto.setValueModel(null);
        }
    }

    function runFastBreak(seed, hardBreak) {
        const rng = createRng(seed ^ 0x9E3779B9);
        const dx = 63.5 - cue.position.x;
        const dy = ((rng() - 0.5) * (hardBreak ? 4.4 : 2.2)) - cue.position.y;
        const angle = Math.atan2(dy, dx);
        const power = hardBreak
            ? (0.60 + rng() * 0.18) * s.PoolMath.CUE_PROPERTIES_MAX_POWER
            : (0.90 + rng() * 0.10) * s.PoolMath.CUE_PROPERTIES_MAX_POWER;
        const ey = (rng() - 0.5) * (hardBreak ? 0.6 : 0.4);
        return executePhysicsShot({ angle, power, englishX: 0, englishY: ey });
    }

    /**
     * Play a complete 2-player Chinese 8-Ball game.
     * player0Cfg / player1Cfg: { params?: object, valueModel?: object }
     * opts: { seed, breaker=0, fastBreak=true, hardBreak=false, startSnapshot=null, maxShots=80, recordStates=false, nominateBlack=false }
     */
    function playGame(player0Cfg, player1Cfg, opts = {}) {
        const seed = opts.seed !== undefined ? opts.seed : 1;
        const breaker = opts.breaker ? 1 : 0;
        const fastBreak = opts.fastBreak !== undefined ? opts.fastBreak : true;
        const hardBreak = !!opts.hardBreak;
        const startSnapshot = opts.startSnapshot || null;
        const maxShots = opts.maxShots || 80;
        const recordStates = !!opts.recordStates;
        const configs = [player0Cfg || {}, player1Cfg || {}];
        const auto = s.__poolGuideEightBallAuto;

        const recorded = [];
        const makeStyleStats = () => ({
            cleanDirect: 0,
            cleanBank: 0,
            cleanCombo: 0,
            cleanKick: 0,
            fluke: 0,
            secondaryBonus: 0,
            potShots: 0,
            sumPotPowerPct: 0
        });
        const stats = {
            shots: [0, 0],
            pots: [0, 0],
            fouls: [0, 0],
            safeties: [0, 0],
            potStyles: [makeStyleStats(), makeStyleStats()]
        };
        const humanNoise = !!opts.humanNoise;

        let totalShots = 0;

        if (startSnapshot) {
            loadSnapshot(startSnapshot);
            // Map snapshot's active player to `breaker` (0 or 1) so mirrored pairs swap who shoots first
            const snapActive = startSnapshot.playerInTurn ? 1 : 0;
            const snapGroups = Array.isArray(startSnapshot.playerGroups)
                ? startSnapshot.playerGroups.slice()
                : [-1, -1];
            if (breaker !== snapActive) {
                rules.m_nPlayerInTurn = breaker;
                rules.m_cPlayerBallGroup = [snapGroups[1], snapGroups[0]];
            } else {
                rules.m_nPlayerInTurn = breaker;
                rules.m_cPlayerBallGroup = snapGroups;
            }
            rules.m_nominatePocket = !!opts.nominateBlack;
            rules.m_nominatePocketOnlyBlack = true;
            syncEndgameGroups();
        } else {
            placeRack(seed);
            rules.m_nState = 0; // BREAK
            rules.m_nPlayerInTurn = breaker;
            rules.m_cPlayerBallGroup = [-1, -1];
            rules.m_nConsecutiveTurns = 0;
            rules._isGameEnd = false;
            rules.m_nominatePocket = !!opts.nominateBlack;
            rules.m_nominatePocketOnlyBlack = true;

            // 1. Break shot
            let breakRes;
            if (fastBreak) {
                breakRes = runFastBreak(seed, hardBreak);
            } else {
                applyPlayerConfig(configs[breaker]);
                const rec = auto.solveTurnSync(f.guide);
                breakRes = rec && rec.ok ? executePhysicsShot(rec) : runFastBreak(seed, hardBreak);
            }
            stats.shots[breaker]++;
            totalShots = 1;

            const breakEight = breakRes.potted.some(p => p.number === 8);
            const breakNonEight = breakRes.potted.filter(p => p.number > 0 && p.number !== 8);
            const railBalls = new Set(breakRes.cushions.filter(c => c.number > 0).map(c => c.number));

            rules.m_nState = 1; // OPEN TABLE after break
            if (breakEight && breakRes.scratch) {
                const winner = 1 - breaker;
                return { winner, reason: 'break-eight-scratch', totalShots: 1, stats, recorded, breaker };
            }
            if (breakEight) {
                // Standard Chinese 8-ball: respot 8-ball on foot spot
                const spot = findSafeSpot(63.5, 0, balls[8]);
                balls[8].state = Ball.nSTATE_IN_PLAY;
                balls[8].position.init(spot.x, spot.y);
            }
            if (breakRes.scratch) {
                stats.fouls[breaker]++;
                const spot = findSafeSpot(-63.5, 0, cue);
                cue.state = Ball.nSTATE_IN_PLAY;
                cue.position.init(spot.x, spot.y);
                cue.movable = true;
                rules.m_nPlayerInTurn = 1 - breaker;
            } else if (breakNonEight.length > 0) {
                stats.pots[breaker] += breakNonEight.length;
                cue.movable = false;
                rules.m_nPlayerInTurn = breaker;
            } else if (railBalls.size < 4) {
                // Dry/illegal break -> opponent takes over
                cue.movable = false;
                rules.m_nPlayerInTurn = 1 - breaker;
            } else {
                cue.movable = false;
                rules.m_nPlayerInTurn = 1 - breaker;
            }
        }
        let winner = -1;
        let reason = 'max-shots';

        while (totalShots < maxShots) {
            syncEndgameGroups();
            const cur = rules.m_nPlayerInTurn;
            const opp = 1 - cur;
            const myGroup = rules.m_cPlayerBallGroup[cur];
            const oppGroup = rules.m_cPlayerBallGroup[opp];

            applyPlayerConfig(configs[cur]);

            if (recordStates) {
                const feats = auto.extractBoardFeatures(f.guide, {
                    myGroup,
                    oppGroup,
                    isBallInHand: !!cue.movable
                });
                if (feats) {
                    recorded.push({ player: cur, features: feats, shotNum: totalShots });
                }
            }

            const rec = auto.solveTurnSync(f.guide);
            if (!rec || !rec.ok) {
                // Emergency: cannot find shot -> foul
                stats.fouls[cur]++;
                cue.movable = true;
                rules.m_nPlayerInTurn = opp;
                rules.m_nConsecutiveTurns = 0;
                totalShots++;
                continue;
            }

            if (cue.movable && rec.moveCue && Number.isFinite(rec.cueX) && Number.isFinite(rec.cueY)) {
                cue.position.init(rec.cueX, rec.cueY);
            }
            const noiseRng = humanNoise ? createRng((seed * 2654435761 + totalShots * 40503) >>> 0) : null;
            const res = executePhysicsShot(rec, noiseRng, humanNoise ? { enabled: true } : null);
            totalShots++;
            stats.shots[cur]++;
            if (rec.isSafety) stats.safeties[cur]++;

            const eightPotted = res.potted.find(p => p.number === 8);
            const firstGrp = res.firstBall ? res.firstBall.group : 0;

            let legalFirst = false;
            if (rules.m_nState === 1) {
                legalFirst = firstGrp === 1 || firstGrp === 2;
            } else if (myGroup === 3) {
                legalFirst = firstGrp === 3;
            } else {
                legalFirst = firstGrp === myGroup;
            }

            const recordPotStyle = (legalPots) => {
                const st = stats.potStyles[cur];
                const outcome = classifyShotOutcome(rec, legalPots, res.traj);
                st.potShots++;
                st.sumPotPowerPct += res.powerPct;
                st.secondaryBonus += outcome.secondaryOwnPots;
                if (st[outcome.potStyle] !== undefined) {
                    st[outcome.potStyle]++;
                }
            };

            // 1. Check 8-ball potted
            if (eightPotted) {
                if (myGroup !== 3) {
                    winner = opp;
                    reason = 'early-eight';
                    break;
                }
                const wrongPocket = rules.m_nominatePocket && rec.nominatePocketIndex >= 0 &&
                    eightPotted.pocketIndex !== rec.nominatePocketIndex;
                if (res.scratch || !legalFirst || wrongPocket) {
                    winner = opp;
                    reason = res.scratch ? 'eight-scratch' : (wrongPocket ? 'eight-wrong-pocket' : 'eight-foul');
                    break;
                }
                recordPotStyle([eightPotted]);
                winner = cur;
                reason = 'eight-pot-win';
                break;
            }

            // 2. Check fouls
            const nonCuePotted = res.potted.filter(p => p.number > 0 && p.number !== 8);
            const isFoul = res.scratch || !res.firstBall || !legalFirst || (nonCuePotted.length === 0 && !res.railAfterHit);

            if (isFoul) {
                stats.fouls[cur]++;
                if (res.scratch || cue.state !== Ball.nSTATE_IN_PLAY) {
                    const spot = findSafeSpot(-63.5, 0, cue);
                    cue.state = Ball.nSTATE_IN_PLAY;
                    cue.position.init(spot.x, spot.y);
                }
                cue.movable = true;
                rules.m_nPlayerInTurn = opp;
                rules.m_nConsecutiveTurns = 0;
                continue;
            }

            // 3. Legal shot (non-8)
            cue.movable = false;
            if (rules.m_nState === 1) {
                if (nonCuePotted.length > 0) {
                    const claimed = nonCuePotted[0].group;
                    rules.m_cPlayerBallGroup[cur] = claimed;
                    rules.m_cPlayerBallGroup[opp] = claimed === 1 ? 2 : 1;
                    rules.m_nState = 2;
                    const ownClaimed = nonCuePotted.filter(p => p.group === claimed);
                    stats.pots[cur] += ownClaimed.length;
                    recordPotStyle(ownClaimed);
                    rules.m_nConsecutiveTurns++;
                    // keep turn
                } else {
                    rules.m_nPlayerInTurn = opp;
                    rules.m_nConsecutiveTurns = 0;
                }
            } else {
                const ownPotted = nonCuePotted.filter(p => p.group === myGroup);
                if (ownPotted.length > 0) {
                    stats.pots[cur] += ownPotted.length;
                    recordPotStyle(ownPotted);
                    rules.m_nConsecutiveTurns++;
                    // keep turn
                } else {
                    rules.m_nPlayerInTurn = opp;
                    rules.m_nConsecutiveTurns = 0;
                }
            }
        }

        if (winner < 0) {
            // Tie-breaker by remaining own balls if maxShots hit
            const rem = countRemainingByGroup();
            const r0 = rules.m_cPlayerBallGroup[0] === 1 ? rem.solids : (rules.m_cPlayerBallGroup[0] === 2 ? rem.stripes : 7);
            const r1 = rules.m_cPlayerBallGroup[1] === 1 ? rem.solids : (rules.m_cPlayerBallGroup[1] === 2 ? rem.stripes : 7);
            if (r0 < r1) { winner = 0; reason = 'max-shots-balls'; }
            else if (r1 < r0) { winner = 1; reason = 'max-shots-balls'; }
            else { winner = -1; reason = 'draw'; }
        }

        const labeledRecords = recordStates && winner >= 0
            ? recorded.map(r => ({
                features: r.features,
                label: r.player === winner ? 1 : 0,
                shotNum: r.shotNum
            }))
            : [];

        return {
            winner,
            reason,
            totalShots,
            stats,
            breaker,
            recorded: labeledRecords
        };
    }

    /**
     * Run a solo runout drill from a saved midgame snapshot.
     * Measures how many own balls the strategy clears in a single continuous visit,
     * whether it completes the full runout (including 8-ball), and whether it plays clean safety if blocked.
     */
    function runSoloDrill(drill, cfg, opts = {}) {
        const maxVisitShots = opts.maxVisitShots || 12;
        const humanNoise = !!opts.humanNoise;
        const noiseOpts = humanNoise ? { enabled: true } : null;
        const auto = s.__poolGuideEightBallAuto;
        loadSnapshot(drill);
        applyPlayerConfig(cfg || {});

        const startRem = countRemainingByGroup();
        const startGroup = rules.m_cPlayerBallGroup[rules.m_nPlayerInTurn];
        const startOwnCount = startGroup === 1 ? startRem.solids
            : (startGroup === 2 ? startRem.stripes : (startGroup === 3 ? 0 : Math.min(startRem.solids, startRem.stripes)));
        const totalToClear = startOwnCount + (startRem.eight ? 1 : 0);

        let ballsPotted = 0;
        let cleanDirectPots = 0;
        let plannedTrickPots = 0;
        let secondaryBonusPots = 0;
        let flukePots = 0;
        let excessPowerShots = 0;
        let shots = 0;
        let cleared = false;
        let fouled = false;
        let earlyEightLoss = false;
        let endedWithSafety = false;
        let safetyOppOpenPots = 0;

        while (shots < maxVisitShots) {
            syncEndgameGroups();
            const cur = rules.m_nPlayerInTurn;
            const myGroup = rules.m_cPlayerBallGroup[cur];
            const rec = auto.solveTurnSync(f.guide);
            if (!rec || !rec.ok) {
                fouled = true;
                break;
            }
            if (cue.movable && rec.moveCue && Number.isFinite(rec.cueX) && Number.isFinite(rec.cueY)) {
                cue.position.init(rec.cueX, rec.cueY);
            }
            const noiseRng = humanNoise
                ? createRng((((drill.seed || 1) * 2654435761) ^ ((opts.noiseSeed || 0x5A5AA5A5) + shots * 40503)) >>> 0)
                : null;
            const res = executePhysicsShot(rec, noiseRng, noiseOpts);
            shots++;

            const eightPotted = res.potted.find(p => p.number === 8);
            const firstGrp = res.firstBall ? res.firstBall.group : 0;
            const legalFirst = rules.m_nState === 1
                ? (firstGrp === 1 || firstGrp === 2)
                : (myGroup === 3 ? firstGrp === 3 : firstGrp === myGroup);

            const recordSoloStyle = (legalPots) => {
                const outcome = classifyShotOutcome(rec, legalPots, res.traj);
                if (outcome.potStyle === 'cleanDirect') cleanDirectPots++;
                else if (outcome.potStyle === 'cleanBank' || outcome.potStyle === 'cleanCombo' || outcome.potStyle === 'cleanKick') plannedTrickPots++;
                else if (outcome.potStyle === 'fluke') flukePots++;
                secondaryBonusPots += outcome.secondaryOwnPots;
                if (res.powerPct > 78 && (!rec.liberatedDead || rec.liberatedDead <= 0)) {
                    excessPowerShots++;
                }
            };

            if (eightPotted) {
                if (myGroup === 3 && !res.scratch && legalFirst) {
                    ballsPotted++;
                    recordSoloStyle([eightPotted]);
                    cleared = true;
                } else {
                    earlyEightLoss = true;
                    fouled = true;
                }
                break;
            }

            const nonCuePotted = res.potted.filter(p => p.number > 0 && p.number !== 8);
            const isFoul = res.scratch || !res.firstBall || !legalFirst || (nonCuePotted.length === 0 && !res.railAfterHit);
            if (isFoul) {
                fouled = true;
                break;
            }

            cue.movable = false;
            if (rules.m_nState === 1) {
                if (nonCuePotted.length > 0) {
                    const claimed = nonCuePotted[0].group;
                    rules.m_cPlayerBallGroup[cur] = claimed;
                    rules.m_cPlayerBallGroup[1 - cur] = claimed === 1 ? 2 : 1;
                    rules.m_nState = 2;
                    const ownClaimed = nonCuePotted.filter(p => p.group === claimed);
                    ballsPotted += ownClaimed.length;
                    recordSoloStyle(ownClaimed);
                    rules.m_nConsecutiveTurns++;
                } else {
                    endedWithSafety = true;
                    safetyOppOpenPots = rec.oppOpenPots !== undefined ? rec.oppOpenPots : 1;
                    break;
                }
            } else {
                const ownPotted = nonCuePotted.filter(p => p.group === myGroup);
                if (ownPotted.length > 0) {
                    ballsPotted += ownPotted.length;
                    recordSoloStyle(ownPotted);
                    rules.m_nConsecutiveTurns++;
                } else {
                    endedWithSafety = true;
                    safetyOppOpenPots = rec.oppOpenPots !== undefined ? rec.oppOpenPots : 1;
                    break;
                }
            }
        }

        const clearRatio = totalToClear > 0 ? Math.min(1, ballsPotted / totalToClear) : 0;
        // Human-aligned composite fitness for CMA-ES screening
        let fitness = cleanDirectPots * 1.15 +
            plannedTrickPots * 0.85 +
            secondaryBonusPots * 0.40 -
            flukePots * 2.00 +
            (cleared ? 4.2 : 0) +
            clearRatio * 2.5 -
            excessPowerShots * 0.12;
        if (endedWithSafety) {
            fitness += safetyOppOpenPots === 0 ? 1.00 : 0.25;
        }
        if (fouled) fitness -= 2.6;
        if (earlyEightLoss) fitness -= 5.0;

        return {
            cleared,
            ballsPotted,
            totalToClear,
            clearRatio,
            shots,
            cleanDirectPots,
            plannedTrickPots,
            secondaryBonusPots,
            flukePots,
            excessPowerShots,
            fouled,
            earlyEightLoss,
            endedWithSafety,
            safetyOppOpenPots,
            fitness
        };
    }

    /**
     * Generate a realistic midgame/post-break drill snapshot.
     * Supports opts.tier ('flow' | 'cluster' | 'endgame') or legacy opts.hardMode.
     */
    function generateMidgameDrill(seed, cfg, opts = {}) {
        const tier = opts.tier || (opts.hardMode ? 'cluster' : 'flow');
        const isCluster = tier === 'cluster';
        const isEndgame = tier === 'endgame';
        const rng = createRng(seed ^ 0x517CC1B7);
        placeRack(seed);
        rules.m_nState = 0;
        rules.m_nPlayerInTurn = 0;
        rules.m_cPlayerBallGroup = [-1, -1];
        rules.m_nConsecutiveTurns = 0;
        rules._isGameEnd = false;

        let breakRes;
        if (isCluster) {
            const dx = 63.5 - cue.position.x;
            const dy = ((rng() - 0.5) * 3.8) - cue.position.y;
            const angle = Math.atan2(dy, dx);
            const power = (0.68 + rng() * 0.28) * s.PoolMath.CUE_PROPERTIES_MAX_POWER;
            const ey = (rng() - 0.5) * 0.6;
            breakRes = executePhysicsShot({ angle, power, englishX: 0, englishY: ey });
        } else {
            breakRes = runFastBreak(seed);
        }
        rules.m_nState = 1;
        if (breakRes.potted.some(p => p.number === 8)) {
            const spot = findSafeSpot(63.5, 0, balls[8]);
            balls[8].state = Ball.nSTATE_IN_PLAY;
            balls[8].position.init(spot.x, spot.y);
        }
        if (breakRes.scratch) {
            const spot = findSafeSpot(-63.5, 0, cue);
            cue.state = Ball.nSTATE_IN_PLAY;
            cue.position.init(spot.x, spot.y);
            cue.movable = false;
        }

        const targetSteps = isCluster ? Math.floor(rng() * 2) : (isEndgame ? 16 : (2 + Math.floor(rng() * 3)));
        const auto = s.__poolGuideEightBallAuto;
        applyPlayerConfig(cfg || {});

        let endgameReady = false;
        for (let step = 0; step < targetSteps; step++) {
            syncEndgameGroups();
            if (isEndgame && rules.m_nState === 2) {
                const curG = rules.m_cPlayerBallGroup[rules.m_nPlayerInTurn];
                const remCheck = countRemainingByGroup();
                const ownRem = curG === 1 ? remCheck.solids : (curG === 2 ? remCheck.stripes : 0);
                if (remCheck.eight && ownRem >= 2 && ownRem <= 3) {
                    endgameReady = true;
                    break;
                }
            }
            const cur = rules.m_nPlayerInTurn;
            const opp = 1 - cur;
            const myGroup = rules.m_cPlayerBallGroup[cur];
            const rec = auto.solveTurnSync(f.guide);
            if (!rec || !rec.ok) break;
            if (cue.movable && rec.moveCue && Number.isFinite(rec.cueX) && Number.isFinite(rec.cueY)) {
                cue.position.init(rec.cueX, rec.cueY);
            }
            const res = executePhysicsShot(rec);
            if (res.potted.some(p => p.number === 8)) {
                return null;
            }
            const nonCue = res.potted.filter(p => p.number > 0 && p.number !== 8);
            const firstGrp = res.firstBall ? res.firstBall.group : 0;
            const legalFirst = rules.m_nState === 1
                ? (firstGrp === 1 || firstGrp === 2)
                : (myGroup === 3 ? firstGrp === 3 : firstGrp === myGroup);
            const isFoul = res.scratch || !res.firstBall || !legalFirst || (nonCue.length === 0 && !res.railAfterHit);
            if (isFoul) {
                if (res.scratch || cue.state !== Ball.nSTATE_IN_PLAY) {
                    const spot = findSafeSpot(-63.5, 0, cue);
                    cue.state = Ball.nSTATE_IN_PLAY;
                    cue.position.init(spot.x, spot.y);
                }
                cue.movable = false;
                rules.m_nPlayerInTurn = opp;
            } else {
                cue.movable = false;
                if (rules.m_nState === 1 && nonCue.length > 0) {
                    const claimed = nonCue[0].group;
                    rules.m_cPlayerBallGroup[cur] = claimed;
                    rules.m_cPlayerBallGroup[opp] = claimed === 1 ? 2 : 1;
                    rules.m_nState = 2;
                } else if (rules.m_nState === 2) {
                    const ownP = nonCue.filter(p => p.group === myGroup);
                    if (ownP.length === 0) rules.m_nPlayerInTurn = opp;
                } else {
                    rules.m_nPlayerInTurn = opp;
                }
            }
        }

        if (isEndgame && !endgameReady) {
            syncEndgameGroups();
            const curG = rules.m_cPlayerBallGroup[rules.m_nPlayerInTurn];
            const remCheck = countRemainingByGroup();
            const ownRem = curG === 1 ? remCheck.solids : (curG === 2 ? remCheck.stripes : 0);
            if (!(rules.m_nState === 2 && remCheck.eight && ownRem >= 2 && ownRem <= 3)) {
                return null;
            }
        }

        if (isCluster && rules.m_nState === 1) {
            const grp = (rng() < 0.5) ? 1 : 2;
            rules.m_cPlayerBallGroup[rules.m_nPlayerInTurn] = grp;
            rules.m_cPlayerBallGroup[1 - rules.m_nPlayerInTurn] = grp === 1 ? 2 : 1;
            rules.m_nState = 2;
            cue.movable = false;
        }

        syncEndgameGroups();
        const rem = countRemainingByGroup();
        if (!rem.eight || (rem.solids + rem.stripes) < (isCluster ? 9 : (isEndgame ? 2 : 4))) return null;

        const snap = {
            id: `drill_${seed}`,
            seed,
            tier,
            ...snapshotBoard()
        };

        if (isCluster) {
            const baseCheck = runSoloDrill(snap, cfg || {}, { maxVisitShots: 12 });
            if (baseCheck.cleared && !opts.allowBaselineCleared) {
                return null;
            }
            snap.baselinePotted = baseCheck.ballsPotted;
            snap.baselineCleared = baseCheck.cleared;
            snap.baselineFitness = Math.round(baseCheck.fitness * 1000) / 1000;
        }
        return snap;
    }

    return {
        sandbox: s,
        table: f.table,
        guide: f.guide,
        rules,
        balls,
        cue,
        auto: s.__poolGuideEightBallAuto,
        playGame,
        runSoloDrill,
        generateMidgameDrill,
        snapshotBoard,
        loadSnapshot
    };
}

module.exports = {
    createHeadlessEngine,
    createRng,
    BALL_RADIUS,
    TABLE_LENGTH,
    TABLE_WIDTH
};
