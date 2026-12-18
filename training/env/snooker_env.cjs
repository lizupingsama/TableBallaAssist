'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const { fixture: bankFixture } = require(path.join(ROOT, 'tests', 'bank-fixture.cjs'));

const breakSolverCode = fs.readFileSync(path.join(ROOT, 'break_solver.js'), 'utf8');
const snookerAutoCode = fs.readFileSync(path.join(ROOT, 'snooker_auto.js'), 'utf8');

const BALL_RADIUS = 2.8575 * 1.5 * 0.823; // 3.52758375
const TABLE_LENGTH = 257;
const TABLE_WIDTH = 127;
const PHYS_SCALE = parseFloat((178.515625 * 2.07).toFixed(2)); // 369.53
const CUE_ZONE_RADIUS = 8737 / PHYS_SCALE; // ~23.643547

function trunc6(v) {
    if (!Number.isFinite(v)) return 0;
    const n = String(v);
    if (n.indexOf('.') > -1) {
        const p = n.split('.');
        return parseFloat(p[0] + '.' + p[1].substr(0, 8));
    }
    return v;
}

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

function buildSnookerTableGeometry() {
    const corner = [
        [0, 10], [-0.5, 7.8], [-1.8, 5.9], [-2.8, 5.3], [-6, 3.7],
        [-8, 2.5], [-10.5, -1.5], [-9, -8], [-4, -9.5], [0, -9.5],
        [3.2, -6], [4.8, -2.8], [5.4, -1.8], [7.3, -0.5], [10, 0]
    ];
    const side = [
        [-9.6, 0], [-8, -0.9], [-7, -2.4], [-6.5, -5.5], [-6, -9.8],
        [-3, -13], [0, -13.8], [4.5, -12], [7, -8], [6.5, -5.5],
        [7, -2.4], [8, -0.9], [9.6, 0]
    ];
    const u = TABLE_LENGTH / 2;
    const c = TABLE_WIDTH / 2;
    const shape = [];
    for (let i = 0; i < corner.length; i++) shape.push({ x: corner[i][0] - u, y: corner[i][1] - c });
    for (let i = 0; i < side.length; i++) shape.push({ x: side[i][0], y: side[i][1] - c });
    for (let i = corner.length - 1; i >= 0; i--) shape.push({ x: -corner[i][0] + u, y: corner[i][1] - c });
    for (let i = 0; i < corner.length; i++) shape.push({ x: -corner[i][0] + u, y: -corner[i][1] + c });
    for (let i = side.length - 1; i >= 0; i--) shape.push({ x: side[i][0], y: -side[i][1] + c });
    for (let i = corner.length - 1; i >= 0; i--) shape.push({ x: corner[i][0] - u, y: -corner[i][1] + c });

    const pockets = [
        { x: -132.1, y: -66.7 },
        { x: 0, y: -71.8 },
        { x: 132, y: -66.6 },
        { x: 132.1, y: 66.8 },
        { x: 0, y: 72.3 },
        { x: -132.1, y: 66.8 }
    ];
    const pRad = 8;
    const diag = Math.sin(Math.PI / 3);
    const pocketAimPoints = [
        { x: pockets[0].x + diag * pRad, y: pockets[0].y + diag * pRad },
        { x: pockets[1].x, y: pockets[1].y + 0.9 * pRad },
        { x: pockets[2].x - diag * pRad, y: pockets[2].y + diag * pRad },
        { x: pockets[3].x - diag * pRad, y: pockets[3].y - diag * pRad },
        { x: pockets[4].x, y: pockets[4].y - 0.9 * pRad },
        { x: pockets[5].x + diag * pRad, y: pockets[5].y - diag * pRad }
    ];
    return {
        shape,
        pockets,
        pocketAimPoints,
        pocketRadius: pRad,
        length: TABLE_LENGTH,
        width: TABLE_WIDTH,
        bounds: { left: -u, right: u, top: -c, bottom: c, x: -u, y: -c, width: TABLE_LENGTH, height: TABLE_WIDTH }
    };
}

function getDefaultColorSpots() {
    const n = 8650;
    return {
        2: { x: trunc6(-27040 / PHYS_SCALE), y: trunc6(n / PHYS_SCALE) },
        3: { x: trunc6(-27040 / PHYS_SCALE), y: trunc6(-n / PHYS_SCALE) },
        4: { x: trunc6(-27040 / PHYS_SCALE), y: 0 },
        5: { x: 0, y: 0 },
        6: { x: trunc6(24015 / PHYS_SCALE), y: 0 },
        7: { x: trunc6(42535 / PHYS_SCALE), y: 0 }
    };
}

function buildStandardRackBalls(cuePos) {
    const spots = getDefaultColorSpots();
    const list = [];
    list.push({
        number: 0,
        classification: 0,
        ballIndex: 0,
        x: cuePos && Number.isFinite(cuePos.x) ? cuePos.x : trunc6(-27040 / PHYS_SCALE),
        y: cuePos && Number.isFinite(cuePos.y) ? cuePos.y : trunc6((0.5 * 8650) / PHYS_SCALE)
    });

    // 15 reds in 5-row triangle matching BallPropertiesSnk.getRackTriangle
    const redInitX = parseFloat((26875 / PHYS_SCALE).toFixed(1));
    const r = BALL_RADIUS;
    const h = 0.02;
    const c = 0.02;
    const sqrt3 = Math.sqrt(3);
    let rx = redInitX;
    let idx = 1;
    for (let row = 1; row < 6; row++) {
        let ry = -(row - 1) * (r + h);
        for (let col = 0; col < row; col++) {
            let py = ry;
            if (col < row / 2) py += c / 2;
            else if (col > row / 2) py -= c / 2;
            const px = rx + Math.abs(col - row / 2) * h;
            list.push({ number: 1, classification: 1, ballIndex: idx++, x: px, y: py });
            ry += 2 * (r + h);
        }
        rx += sqrt3 * r + h;
    }

    for (let num = 2; num <= 7; num++) {
        list.push({
            number: num,
            classification: 2,
            ballIndex: 16 + (num - 2),
            x: spots[num].x,
            y: spots[num].y
        });
    }
    return list;
}

function createSnookerEnv(options = {}) {
    const f = bankFixture([], [], { physics: true });
    const s = f.s;
    const geom = buildSnookerTableGeometry();
    const spots = getDefaultColorSpots();

    s.setTimeout = setTimeout;
    s.clearTimeout = clearTimeout;
    s.BaseDef = s.BaseDef || {};
    s.BaseDef.isSnk = true;
    s.BaseDef.gameType = options.gameType || 'snooker1v1';
    s.GameType = {
        SNK: 'snooker1v1',
        RANK_BALL_SNK: 'ranksnooker1v1',
        SNK_PRIVATE: 'snooker1v1p2p',
        SNK_CLUB: 'snookerClubRoom',
        DJS_SNK: 'snookerBigPrize',
        SNK_Practice: 'snookerpractice',
        SNK_XIANShi: 'snookerxianshi',
        isSnk: g => Boolean(g && g.indexOf('snooker') > -1),
        is8Ball: () => false,
        is9Ball: () => false,
        isTSBall: () => false,
        isWUJing: () => false
    };
    s.BallPropertiesCue = {
        BALL_CLASSIFICATION_CUE: 0
    };
    s.BallPropertiesSnk = {
        BALL_CLASSIFICATION_REDBALL: 1,
        BALL_CLASSIFICATION_CAIBALL: 2
    };
    s.PoolMath.CUE_PROPERTIES_MAX_POWER = options.maxPower || 350;
    s.PoolMath.CUE_PROPERTIES_SPIN = options.maxSpin !== undefined ? options.maxSpin : 1;
    s.PoolCanvas = {
        truncateNumber(v) { return trunc6(v); }
    };
    s.Table.nRESPOT_RULE_FIND_BEST_FIT = 2;
    s.Table.nBALL_TOWARDS_POCKET_SPEED = 120;
    s.Table.nBALL_IN_POCKET_SPEED = 1.5;
    s.MainUser = { instance: { id: 'player1', tableidx: 1, isGame: true } };
    s.GameModel = { instance: { tableState: 1 } };

    vm.runInContext(breakSolverCode, s);
    vm.runInContext(snookerAutoCode, s);

    const ballConfigs = options.balls || buildStandardRackBalls(options.cuePos);
    const tableBalls = [];
    for (let i = 0; i < ballConfigs.length; i++) {
        const cfg = ballConfigs[i];
        const cls = cfg.classification !== undefined ? cfg.classification : (cfg.number === 0 ? 0 : (cfg.number === 1 ? 1 : 2));
        const b = new s.LogicalBall(cfg.number, BALL_RADIUS, cls);
        b.ballIndex = cfg.ballIndex !== undefined ? cfg.ballIndex : i;
        b.state = cfg.state !== undefined ? cfg.state : s.LogicalBall.nSTATE_IN_PLAY;
        b.position.init(cfg.x, cfg.y);
        b.mass = (4 / 3) * Math.PI * Math.pow(BALL_RADIUS, 3) * 1.667;
        tableBalls.push(b);
    }

    const cueBall = tableBalls[0];
    cueBall.movable = options.cueMovable !== undefined ? !!options.cueMovable : (options.rState === 0);

    const dZoneBounds = {
        x: spots[4].x,
        y: spots[4].y,
        width: CUE_ZONE_RADIUS,
        height: 0
    };

    const table = {
        m_cBalls: tableBalls,
        balls: tableBalls,
        cueBall,
        m_cTableShape: geom.shape,
        m_cTableCollisionBounds: geom.bounds,
        respotBounds: options.respotBounds !== undefined ? options.respotBounds : (options.rState === 0 ? dZoneBounds : null),
        m_cTableProperties: {
            length: geom.length,
            width: geom.width,
            pockets: geom.pockets,
            pocketAimPoints: geom.pocketAimPoints,
            pocketRadius: geom.pocketRadius,
            headSpot: { x: spots[4].x, y: 0 }
        },
        ballProperties: {
            curBallPos: { x: spots[4].x, y: trunc6((0.5 * 8650) / PHYS_SCALE) },
            curBallZoneRadius: CUE_ZONE_RADIUS,
            getCaiBallPosByNum(num) { return spots[num] || null; }
        },
        animator: { animating: false },
        respotBall(ball, x, y) {
            ball.state = s.LogicalBall.nSTATE_IN_PLAY;
            if (ball === cueBall && ball.movable && table.respotBounds && table.respotBounds.height === 0) {
                const clamped = s.__poolGuideBreakSolver.clampCuePosition(table, ball, x, y);
                ball.position.init(clamped.x, clamped.y);
                return;
            }
            const cx = Math.max(geom.bounds.left + BALL_RADIUS + 0.05, Math.min(geom.bounds.right - BALL_RADIUS - 0.05, x));
            const cy = Math.max(geom.bounds.top + BALL_RADIUS + 0.05, Math.min(geom.bounds.bottom - BALL_RADIUS - 0.05, y));
            ball.position.init(cx, cy);
        },
        canBallHitBall(cb, tb) {
            if (!cb || !tb || cb.state !== s.LogicalBall.nSTATE_IN_PLAY || tb.state !== s.LogicalBall.nSTATE_IN_PLAY) return false;
            const dx = tb.position.x - cb.position.x;
            const dy = tb.position.y - cb.position.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 1e-6) return true;
            const ux = dx / dist;
            const uy = dy / dist;
            const px = -uy;
            const py = ux;
            const rSum = (cb.radius || BALL_RADIUS) + (tb.radius || BALL_RADIUS);
            const offsets = [0, rSum, -rSum, rSum * 0.5, -rSum * 0.5];
            for (let oi = 0; oi < offsets.length; oi++) {
                const tx = tb.position.x + px * offsets[oi];
                const ty = tb.position.y + py * offsets[oi];
                const rvx = tx - cb.position.x;
                const rvy = ty - cb.position.y;
                const lenSq = rvx * rvx + rvy * rvy;
                if (lenSq < 1e-6) return true;
                let blocked = false;
                for (const other of tableBalls) {
                    if (!other || other === cb || other === tb || other.state !== s.LogicalBall.nSTATE_IN_PLAY) continue;
                    const wx = other.position.x - cb.position.x;
                    const wy = other.position.y - cb.position.y;
                    const t = (wx * rvx + wy * rvy) / lenSq;
                    if (t <= 0.02 || t >= 0.995) continue;
                    const ox = cb.position.x + t * rvx - other.position.x;
                    const oy = cb.position.y + t * rvy - other.position.y;
                    const r = (cb.radius || BALL_RADIUS) + (other.radius || BALL_RADIUS) - 0.12;
                    if (ox * ox + oy * oy < r * r) {
                        blocked = true;
                        break;
                    }
                }
                if (!blocked) return true;
            }
            return false;
        }
    };

    const rules = {
        constructor: { name: options.isPractice ? 'RulesSnkLianXi' : 'RulesSnk' },
        m_nState: options.rState !== undefined ? options.rState : 1,
        m_nPlayerInTurn: 0,
        playerInTurn: { chairId: 1, id: 'player1', index: 0 },
        m_nConsecutiveTurns: options.consecutiveShots || 0,
        _curCaiQiuTargetNumber: options.targetColorNum || 0,
        playerScoreArr: [options.myScore || 0, options.oppScore || 0],
        danGanScoreArr: [options.myBreak || 0, 0],
        _playerScoreArr: [options.myScore || 0, options.oppScore || 0],
        m_nominatePocket: false,
        m_nominatePocketOnlyBlack: false,
        m_nominatePocketIndex: -1,
        _isGameEnd: false,
        m_bFouled: false,
        table,
        isInBreak() { return this.m_nState === 0; },
        takeShotAllowed() { return true; },
        nominatePocket(idx) { this.m_nominatePocketIndex = idx; }
    };

    const englishControl = { englishX: 0, englishY: 0 };
    const powerView = { _enabled: true, curPower: 0, changePower(p) { this.curPower = p; } };
    const visualCue = {
        visible: true,
        logicalRotation: 0,
        power: 0,
        setPower(p) { this.power = p; },
        moveToCueBall() {},
        shootBall() {}
    };
    const view = {
        rule: rules,
        _curChairId: 1,
        myChairId: 1,
        _chairUsers: [null, { id: 'player1', tableidx: 1 }, { id: 'bot2', tableidx: 2 }],
        _powerView: powerView,
        _crossView: englishControl,
        poolCanvas: {
            rules,
            englishControl,
            visualCue
        },
        isDispose: false
    };
    visualCue._gameView = view;

    const guide = {
        m_cTable: table,
        visualCue,
        _gameView: view,
        aimAngle: 0,
        getCueBall() { return cueBall; },
        updateGuide() {}
    };

    function respotColor(ball, minRequiredColor) {
        if (!ball || ball.number < 2 || ball.number > 7) return;
        if (ball.state === s.LogicalBall.nSTATE_IN_PLAY) return;
        if (rules.m_nState === 3 && ball.number < minRequiredColor) return;
        const pos = s.__poolGuideSnookerAuto.predictColorRespotPos(
            ball.number, spots[ball.number], tableBalls, cueBall, geom.bounds, BALL_RADIUS, ball
        );
        ball.state = s.LogicalBall.nSTATE_IN_PLAY;
        ball.position.init(pos.x, pos.y);
    }

    function stepRealShot(rec) {
        if (rec.moveCue && cueBall.movable) {
            const clamped = s.__poolGuideBreakSolver.clampCuePosition(table, cueBall, rec.cueX, rec.cueY);
            cueBall.position.init(clamped.x, clamped.y);
        }
        const sim = s.__poolGuideBreakSolver.buildSimulator(table);
        sim.m_cShotResults.clear();
        sim.setTableData(geom.pocketRadius, geom.shape, geom.pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        s.__poolGuideBreakSolver.syncClonedBallMasses(sim, table.m_cBalls);
        sim.resetBalls();

        const cueClone = sim.m_cBalls[0];
        s.Table.calculateShot(cueClone, rec.power, rec.angle, rec.englishX || 0, rec.englishY || 0);
        for (let step = 0; step < 2400; step++) {
            if (!sim.process(0.01)) break;
        }
        for (let i = 0; i < tableBalls.length; i++) {
            tableBalls[i].position.init(sim.m_cBalls[i].position.x, sim.m_cBalls[i].position.y);
            tableBalls[i].state = sim.m_cBalls[i].state;
            tableBalls[i].velocity.init(0, 0);
        }
        const sr = sim.m_cShotResults;
        const inPlay = s.LogicalBall.nSTATE_IN_PLAY;
        const cuePotted = sr.isBallPocketed(sim.m_cBalls[0]) || cueBall.state !== inPlay;
        const fc = sr.firstCollision ? sr.firstCollision.number : 0;
        const pottedReds = [];
        const pottedColors = [];
        for (let i = 1; i < tableBalls.length; i++) {
            if (sr.isBallPocketed(sim.m_cBalls[i])) {
                if (tableBalls[i].number === 1) pottedReds.push(tableBalls[i]);
                else pottedColors.push(tableBalls[i]);
            }
        }
        const redsLeft = tableBalls.filter(b => b.number === 1 && b.state === inPlay).length;
        const colorsLeft = tableBalls.filter(b => b.number >= 2 && b.state === inPlay).length;

        let foul = false;
        let scored = 0;
        let turnContinues = false;
        const prevState = rules.m_nState;

        if (prevState === 0) {
            const deg = ((180 * rec.angle / Math.PI) % 360 + 360) % 360;
            if (cuePotted || (deg > 90 && deg < 270) || fc !== 1 || pottedColors.length > 0) {
                foul = true;
            } else if (pottedReds.length > 0) {
                scored = pottedReds.length;
                rules.m_nState = 2;
                turnContinues = true;
            } else {
                rules.m_nState = 1;
            }
            for (const cb of pottedColors) respotColor(cb, 2);
            if (cuePotted) {
                cueBall.state = inPlay;
                cueBall.movable = true;
                table.respotBounds = dZoneBounds;
                table.respotBall(cueBall, spots[4].x, spots[4].y);
            } else {
                cueBall.movable = false;
                table.respotBounds = null;
            }
        } else if (prevState === 1) {
            for (const cb of pottedColors) respotColor(cb, 2);
            if (cuePotted || fc !== 1 || pottedColors.length > 0) {
                foul = true;
            } else if (pottedReds.length > 0) {
                scored = pottedReds.length;
                rules.m_nState = 2;
                turnContinues = true;
            }
            if (cuePotted) {
                cueBall.state = inPlay;
                cueBall.movable = true;
                table.respotBounds = dZoneBounds;
                table.respotBall(cueBall, spots[4].x, spots[4].y);
            }
        } else if (prevState === 2) {
            for (const cb of pottedColors) respotColor(cb, 2);
            if (cuePotted || fc < 2 || fc > 7 || pottedReds.length > 0 || pottedColors.length > 1 ||
                (pottedColors.length === 1 && pottedColors[0].number !== fc)) {
                foul = true;
                rules.m_nState = redsLeft > 0 ? 1 : 3;
                if (rules.m_nState === 3) rules._curCaiQiuTargetNumber = 2;
            } else if (pottedColors.length === 1) {
                scored = pottedColors[0].number;
                if (redsLeft > 0) {
                    rules.m_nState = 1;
                } else {
                    rules.m_nState = 3;
                    rules._curCaiQiuTargetNumber = 2;
                }
                turnContinues = true;
            } else {
                if (redsLeft > 0) rules.m_nState = 1;
                else {
                    rules.m_nState = 3;
                    rules._curCaiQiuTargetNumber = 2;
                }
            }
            if (cuePotted) {
                cueBall.state = inPlay;
                cueBall.movable = true;
                table.respotBounds = dZoneBounds;
                table.respotBall(cueBall, spots[4].x, spots[4].y);
            }
        } else if (prevState === 3) {
            const targetNum = rules._curCaiQiuTargetNumber;
            if (cuePotted || fc !== targetNum || pottedReds.length > 0 || pottedColors.length > 1 ||
                (pottedColors.length === 1 && pottedColors[0].number !== targetNum)) {
                foul = true;
                for (const cb of pottedColors) respotColor(cb, targetNum);
            } else if (pottedColors.length === 1) {
                scored = pottedColors[0].number;
                rules._curCaiQiuTargetNumber = targetNum + 1;
                turnContinues = true;
                if (colorsLeft === 0) rules._isGameEnd = true;
            }
            if (cuePotted) {
                cueBall.state = inPlay;
                cueBall.movable = true;
                table.respotBounds = dZoneBounds;
                table.respotBall(cueBall, spots[4].x, spots[4].y);
            }
        }

        if (foul) {
            rules.m_nConsecutiveTurns = 0;
            rules.danGanScoreArr[0] = 0;
            rules.playerScoreArr[1] += Math.max(4, fc, ...pottedColors.map(b => b.number));
        } else if (turnContinues) {
            rules.m_nConsecutiveTurns++;
            rules.danGanScoreArr[0] += scored;
            rules.playerScoreArr[0] += scored;
        } else {
            rules.m_nConsecutiveTurns = 0;
            rules.danGanScoreArr[0] = 0;
        }

        return {
            foul,
            scored,
            turnContinues,
            firstCollision: fc,
            cuePotted,
            pottedReds: pottedReds.length,
            pottedColors: pottedColors.map(b => b.number),
            nextState: rules.m_nState,
            targetColorNum: rules._curCaiQiuTargetNumber,
            myBreak: rules.danGanScoreArr[0],
            shotResults: sr
        };
    }

    return {
        s,
        geom,
        spots,
        table,
        rules,
        view,
        guide,
        cueBall,
        tableBalls,
        stepRealShot,
        BALL_RADIUS,
        CUE_ZONE_RADIUS
    };
}

function createSnookerHeadlessEngine(options = {}) {
    const env = createSnookerEnv(options);
    const { s, geom, spots, table, rules, guide, cueBall, tableBalls } = env;
    const Ball = s.LogicalBall;
    const inPlay = Ball.nSTATE_IN_PLAY;
    const offTable = Ball.nSTATE_OFF_TABLE;
    const auto = s.__poolGuideSnookerAuto;
    const defaultMaxPower = options.maxPower || 350;
    const defaultMaxSpin = options.maxSpin !== undefined ? options.maxSpin : 1;
    const dZoneBounds = {
        x: spots[4].x,
        y: spots[4].y,
        width: CUE_ZONE_RADIUS,
        height: 0
    };

    // Fast reusable simulator with interior-AABB pruning matching snooker_auto.js
    const sim = s.__poolGuideBreakSolver.buildSimulator(table);
    sim.setTableData(geom.pocketRadius, geom.shape, geom.pockets);
    const CT = s.CollisionTest;
    const PM = s.PoolMath;
    const Tbl = s.Table;
    const innerLeft = geom.bounds.left + 15.5;
    const innerRight = geom.bounds.right - 15.5;
    const innerTop = geom.bounds.top + 18;
    const innerBottom = geom.bounds.bottom - 18;
    const shape = sim.m_cTableShape || [];
    const slen = shape.length;
    const segMeta = [];
    for (let i = 0; i < slen; i++) {
        const p1 = shape[i];
        const p2 = shape[(i + 1) % slen];
        segMeta.push({
            p1, p2,
            minX: Math.min(p1.x, p2.x), maxX: Math.max(p1.x, p2.x),
            minY: Math.min(p1.y, p2.y), maxY: Math.max(p1.y, p2.y)
        });
    }
    const origReset = sim.resetBalls;
    const origProcess = sim.process;
    let subSteps = 0;
    let stalledFrames = 0;
    sim.resetBalls = function () {
        stalledFrames = 0;
        return origReset.apply(this, arguments);
    };
    sim.findFirstCollision = function (dt) {
        if (++subSteps > 80) return null;
        const balls = this.m_cBalls;
        const len = balls.length;
        let best = null;
        let t = dt;
        const inBefore = Ball.nSTATE_IN_POCKET_BEFORE;
        const inPocket = Ball.nSTATE_IN_POCKET;
        const virt = Ball.BALL_CLASSIFICATION_VIRTUAL;
        const pockets = this.pockets;
        const pRad = this.pocketRadius;
        const moving = [];
        for (let m = 0; m < len; m++) {
            const bm = balls[m];
            if (bm.onTable && (bm.velocity.x !== 0 || bm.velocity.y !== 0 || bm.state === inBefore)) {
                moving.push(bm);
            }
        }
        for (let mi = 0; mi < moving.length; mi++) {
            const e = moving[mi];
            const g = CT.getCollision(0, null);
            let curT = t;
            if (e.state === inPlay) {
                for (let f = 0; f < len; f++) {
                    const bf = balls[f];
                    if (bf === e || bf.state !== inPlay) continue;
                    if ((bf.velocity.x !== 0 || bf.velocity.y !== 0 || bf.state === inBefore) && bf.ballIndex < e.ballIndex) continue;
                    const hb = PM.ballBallCollisionTime(e, bf, curT);
                    if (curT > hb) {
                        const bA = e.ballIndex < bf.ballIndex ? e : bf;
                        const bB = bA === e ? bf : e;
                        const cx = bA.velocity.x - bB.velocity.x;
                        const cy = bA.velocity.y - bB.velocity.y;
                        g.reset(CT.TYPE_BALLBALL, [bA, bB, hb, Math.sqrt(cx * cx + cy * cy)]);
                        curT = hb;
                    }
                }
            }
            const er = e.radius + 0.05;
            const ex0 = e.position.x;
            const ey0 = e.position.y;
            const ex1 = ex0 + e.velocity.x * curT;
            const ey1 = ey0 + e.velocity.y * curT;
            const minX = (ex0 < ex1 ? ex0 : ex1) - er;
            const maxX = (ex0 > ex1 ? ex0 : ex1) + er;
            const minY = (ey0 < ey1 ? ey0 : ey1) - er;
            const maxY = (ey0 > ey1 ? ey0 : ey1) + er;
            const strictlyInterior = (e.state === inPlay &&
                minX > innerLeft && maxX < innerRight &&
                minY > innerTop && maxY < innerBottom);
            if (!strictlyInterior) {
                if ((e.state === inPlay || e.state === inBefore) && e.classification !== virt) {
                    for (let p = 0; p < pockets.length; p++) {
                        const dx = pockets[p].x - ex0;
                        const dy = pockets[p].y - ey0;
                        const d = Math.sqrt(dx * dx + dy * dy);
                        let hit = false;
                        if (pRad > d) {
                            e.state = inBefore;
                            e.velocity.add(dx * (Tbl.nBALL_TOWARDS_POCKET_SPEED || 120) * curT, dy * (Tbl.nBALL_TOWARDS_POCKET_SPEED || 120) * curT);
                            hit = true;
                        }
                        if (d < e.radius || (e.state === inBefore && d > 1.5 * pRad)) {
                            e.state = inPocket;
                            e.inPocketTime = s.egret ? s.egret.getTimer() : 0;
                            e.enterPocketIndex = p;
                            this.m_cShotResults.ballPocketed(CT.getCollision(CT.TYPE_BALLPOCKET, [e, p, 0, e.velocity.length]));
                            hit = true;
                        }
                        if (hit) break;
                    }
                }
                for (let k = 0; k < slen; k++) {
                    const sm = segMeta[k];
                    if (sm.maxX < minX || sm.minX > maxX || sm.maxY < minY || sm.minY > maxY) continue;
                    const hl = PM.ballLineCollisionTime(e, sm.p1, sm.p2, curT);
                    if (curT > hl) { g.reset(CT.TYPE_BALLLINE, [e, sm.p1, sm.p2, hl, e.velocity.length]); curT = hl; }
                    const hp = PM.ballPointCollisionTime(e, sm.p1, curT);
                    if (curT > hp) { g.reset(CT.TYPE_BALLPOINT, [e, sm.p1, hp, e.velocity.length]); curT = hp; }
                }
            }
            if (e.state === inPocket) {
                CT.pushCollision(g);
                e.stopMoving();
                e.state = offTable;
            } else if (g.type === 0) {
                CT.pushCollision(g);
            } else {
                if (best) CT.pushCollision(best);
                best = g;
                t = best.time;
            }
        }
        return best;
    };
    sim.process = function (dt) {
        subSteps = 0;
        const res = origProcess.call(this, dt);
        if (subSteps > 80 && ++stalledFrames > 10) return false;
        return res;
    };

    function applyPlayerConfig(cfg) {
        auto.resetParams();
        if (cfg && cfg.styleMode) auto.setStyleMode(cfg.styleMode);
        if (cfg && cfg.params) auto.setParams(cfg.params);
        if (cfg && cfg.valueModel) auto.setValueModel(cfg.valueModel);
        else auto.setValueModel(null);
    }

    function respotColorBall(ball, minRequiredColor) {
        if (!ball || ball.number < 2 || ball.number > 7) return;
        if (ball.state === inPlay) return;
        if (rules.m_nState === 3 && ball.number < minRequiredColor) return;
        const pos = auto.predictColorRespotPos(
            ball.number, spots[ball.number], tableBalls, cueBall, geom.bounds, BALL_RADIUS, ball
        );
        ball.state = inPlay;
        ball.position.init(pos.x, pos.y);
    }

    function resetCueInDZone(preferX, preferY) {
        cueBall.state = inPlay;
        cueBall.movable = true;
        table.respotBounds = dZoneBounds;
        const px = preferX !== undefined ? preferX : spots[4].x;
        const py = preferY !== undefined ? preferY : trunc6((0.5 * 8650) / PHYS_SCALE);
        table.respotBall(cueBall, px, py);
    }

    function placeRack(seed) {
        const rng = createRng(seed);
        const rack = buildStandardRackBalls();
        for (let i = 0; i < tableBalls.length && i < rack.length; i++) {
            const b = tableBalls[i];
            const r = rack[i];
            b.state = inPlay;
            b.velocity.init(0, 0);
            b.spin.init(0, 0, 0);
            if (i === 0) {
                b.position.init(spots[4].x - 1.2, (rng() < 0.5 ? 1 : -1) * (15 + rng() * 5));
            } else {
                const jx = (rng() - 0.5) * 0.04;
                const jy = (rng() - 0.5) * 0.04;
                b.position.init(r.x + jx, r.y + jy);
            }
        }
        cueBall.movable = true;
        table.respotBounds = dZoneBounds;
        s.PoolMath.CUE_PROPERTIES_MAX_POWER = defaultMaxPower;
        s.PoolMath.CUE_PROPERTIES_SPIN = defaultMaxSpin;
    }

    function snapshotBoard() {
        const list = [];
        for (let i = 0; i < tableBalls.length; i++) {
            const b = tableBalls[i];
            if (b.state === inPlay) {
                list.push({
                    ballIndex: b.ballIndex,
                    number: b.number,
                    classification: b.classification,
                    x: Math.round(b.position.x * 1000) / 1000,
                    y: Math.round(b.position.y * 1000) / 1000
                });
            }
        }
        return {
            gameMode: 'snooker',
            ruleState: rules.m_nState,
            targetColorNum: rules._curCaiQiuTargetNumber,
            playerInTurn: rules.m_nPlayerInTurn,
            scores: rules.playerScoreArr.slice(),
            breaks: rules.danGanScoreArr.slice(),
            cueMovable: !!cueBall.movable,
            balls: list
        };
    }

    function loadSnapshot(snap) {
        rules.m_nState = snap.ruleState !== undefined ? snap.ruleState : 1;
        rules._curCaiQiuTargetNumber = snap.targetColorNum !== undefined ? snap.targetColorNum : 0;
        rules.m_nPlayerInTurn = snap.playerInTurn !== undefined ? snap.playerInTurn : 0;
        rules.m_nConsecutiveTurns = 0;
        rules._isGameEnd = false;
        rules.m_nominatePocket = false;
        rules.m_nominatePocketIndex = -1;
        if (Array.isArray(snap.scores) && snap.scores.length >= 2) {
            rules.playerScoreArr = [Number(snap.scores[0]) || 0, Number(snap.scores[1]) || 0];
        } else {
            rules.playerScoreArr = [0, 0];
        }
        rules._playerScoreArr = rules.playerScoreArr.slice();
        if (Array.isArray(snap.breaks) && snap.breaks.length >= 2) {
            rules.danGanScoreArr = [Number(snap.breaks[0]) || 0, Number(snap.breaks[1]) || 0];
        } else {
            rules.danGanScoreArr = [Number(snap.myBreak) || 0, 0];
        }

        const cp = snap.cueProps || null;
        s.PoolMath.CUE_PROPERTIES_MAX_POWER = (cp && Number.isFinite(cp.maxPower) && cp.maxPower > 0)
            ? cp.maxPower : defaultMaxPower;
        s.PoolMath.CUE_PROPERTIES_SPIN = (cp && Number.isFinite(cp.maxSpin) && cp.maxSpin > 0)
            ? Math.min(1, cp.maxSpin) : defaultMaxSpin;
        if (cp && Number.isFinite(cp.accuracy)) {
            s.PoolMath.CUE_PROPERTIES_ACCURACY = cp.accuracy;
        }

        for (let i = 0; i < tableBalls.length; i++) {
            tableBalls[i].state = offTable;
            tableBalls[i].velocity.init(0, 0);
            tableBalls[i].spin.init(0, 0, 0);
        }
        let redSlot = 1;
        for (const item of snap.balls) {
            let b = null;
            if (item.number === 0) {
                b = tableBalls[0];
            } else if (item.number >= 2 && item.number <= 7) {
                b = tableBalls[16 + (item.number - 2)];
            } else if (item.number === 1) {
                if (Number.isInteger(item.ballIndex) && item.ballIndex >= 1 && item.ballIndex <= 15 &&
                    tableBalls[item.ballIndex].state === offTable) {
                    b = tableBalls[item.ballIndex];
                } else {
                    while (redSlot <= 15 && tableBalls[redSlot].state === inPlay) redSlot++;
                    if (redSlot <= 15) b = tableBalls[redSlot++];
                }
            }
            if (!b) continue;
            b.state = inPlay;
            b.position.init(item.x, item.y);
        }
        cueBall.movable = !!snap.cueMovable;
        table.respotBounds = cueBall.movable ? dZoneBounds : null;
    }

    function executePhysicsShot(rec, noiseRng = null, noiseOpts = null) {
        if (rec.moveCue && cueBall.movable) {
            const clamped = s.__poolGuideBreakSolver.clampCuePosition(table, cueBall, rec.cueX, rec.cueY);
            cueBall.position.init(clamped.x, clamped.y);
        }
        const prevPos = {};
        for (let i = 1; i < tableBalls.length; i++) {
            if (tableBalls[i].state === inPlay) {
                prevPos[tableBalls[i].ballIndex] = { x: tableBalls[i].position.x, y: tableBalls[i].position.y };
            }
        }

        sim.m_cShotResults.clear();
        sim.setTableData(geom.pocketRadius, geom.shape, geom.pockets);
        sim.setBalls(tableBalls, null, 0, false);
        s.__poolGuideBreakSolver.syncClonedBallMasses(sim, tableBalls);
        sim.resetBalls();

        const simCue = sim.m_cBalls[0];
        const trunc = s.__poolGuideBreakSolver.truncate;
        const maxP = s.PoolMath.CUE_PROPERTIES_MAX_POWER || defaultMaxPower;
        const maxSpin = s.PoolMath.CUE_PROPERTIES_SPIN || defaultMaxSpin;
        let ang = trunc(rec.angle);
        let pow = trunc(rec.power);
        let ex = trunc(rec.englishX || 0);
        let ey = trunc(rec.englishY || 0);
        if (noiseOpts && noiseOpts.enabled && noiseRng) {
            const pRatio = Math.min(1, Math.max(0, pow / maxP));
            const angScale = noiseOpts.angSigma || (0.0016 * (0.75 + 0.65 * pRatio));
            const powScale = noiseOpts.powSigma || 0.011;
            ang = trunc(ang + gaussianNoise(noiseRng) * angScale);
            pow = trunc(Math.min(maxP, Math.max(18, pow * (1 + gaussianNoise(noiseRng) * powScale))));
            ex = trunc(Math.min(maxSpin, Math.max(-maxSpin, ex + gaussianNoise(noiseRng) * 0.025)));
            ey = trunc(Math.min(maxSpin, Math.max(-maxSpin, ey + gaussianNoise(noiseRng) * 0.025)));
        }
        s.Table.calculateShot(simCue, pow, ang, ex, ey);
        for (let step = 0; step < 2400; step++) {
            if (!sim.process(0.01)) break;
        }
        for (let i = 0; i < tableBalls.length; i++) {
            tableBalls[i].position.init(sim.m_cBalls[i].position.x, sim.m_cBalls[i].position.y);
            tableBalls[i].state = sim.m_cBalls[i].state;
            tableBalls[i].velocity.init(0, 0);
            tableBalls[i].spin.init(0, 0, 0);
        }

        const sr = sim.m_cShotResults;
        const cuePotted = (sr && typeof sr.isBallPocketed === 'function' && sr.isBallPocketed(simCue)) || cueBall.state !== inPlay;
        const fc = sr.firstCollision ? sr.firstCollision.number : 0;
        const pottedReds = [];
        const pottedColors = [];
        let movedBallsCount = 0;
        let sumBallDisplacement = 0;
        for (let i = 1; i < tableBalls.length; i++) {
            const b = tableBalls[i];
            const wasPotted = (sr && typeof sr.isBallPocketed === 'function' && sr.isBallPocketed(sim.m_cBalls[i])) ||
                (prevPos[b.ballIndex] && b.state !== inPlay);
            if (wasPotted) {
                if (b.number === 1) pottedReds.push(b);
                else if (b.number >= 2 && b.number <= 7) pottedColors.push(b);
            } else if (b.state === inPlay && prevPos[b.ballIndex]) {
                const dx = b.position.x - prevPos[b.ballIndex].x;
                const dy = b.position.y - prevPos[b.ballIndex].y;
                const disp = Math.sqrt(dx * dx + dy * dy);
                sumBallDisplacement += disp;
                if (disp > 3.5) movedBallsCount++;
            }
        }
        const traj = auto.analyzeSnookerTrajectory(sr, geom.bounds);
        const powerPct = Math.max(1, Math.min(100, Math.round(pow / maxP * 100)));
        return {
            cuePotted,
            firstCollision: fc,
            pottedReds,
            pottedColors,
            movedBallsCount,
            sumBallDisplacement,
            traj,
            powerPct,
            sr
        };
    }

    function applySnookerShotRules(rec, shotRes, curPlayer) {
        const opp = 1 - curPlayer;
        const prevState = rules.m_nState;
        const redsLeft = tableBalls.filter(b => b.number === 1 && b.state === inPlay).length;
        const colorsLeft = tableBalls.filter(b => b.number >= 2 && b.state === inPlay).length;
        const fc = shotRes.firstCollision;
        const cuePotted = shotRes.cuePotted;
        const pottedReds = shotRes.pottedReds;
        const pottedColors = shotRes.pottedColors;

        let foul = false;
        let scored = 0;
        let turnContinues = false;

        if (prevState === 0) {
            const deg = ((180 * rec.angle / Math.PI) % 360 + 360) % 360;
            if (cuePotted || (deg > 90 && deg < 270) || fc !== 1 || pottedColors.length > 0) {
                foul = true;
            } else if (pottedReds.length > 0) {
                scored = pottedReds.length;
                rules.m_nState = 2;
                turnContinues = true;
            } else {
                rules.m_nState = 1;
            }
            for (const cb of pottedColors) respotColorBall(cb, 2);
            if (cuePotted) resetCueInDZone(spots[4].x, spots[4].y);
            else { cueBall.movable = false; table.respotBounds = null; }
        } else if (prevState === 1) {
            for (const cb of pottedColors) respotColorBall(cb, 2);
            if (cuePotted || fc !== 1 || pottedColors.length > 0) {
                foul = true;
                if (redsLeft === 0) {
                    rules.m_nState = 3;
                    rules._curCaiQiuTargetNumber = 2;
                }
            } else if (pottedReds.length > 0) {
                scored = pottedReds.length;
                rules.m_nState = 2;
                turnContinues = true;
            }
            if (cuePotted) resetCueInDZone(spots[4].x, spots[4].y);
            else { cueBall.movable = false; table.respotBounds = null; }
        } else if (prevState === 2) {
            for (const cb of pottedColors) respotColorBall(cb, 2);
            if (cuePotted || fc < 2 || fc > 7 || pottedReds.length > 0 || pottedColors.length > 1 ||
                (pottedColors.length === 1 && pottedColors[0].number !== fc)) {
                foul = true;
                rules.m_nState = redsLeft > 0 ? 1 : 3;
                if (rules.m_nState === 3) rules._curCaiQiuTargetNumber = 2;
            } else if (pottedColors.length === 1) {
                scored = pottedColors[0].number;
                if (redsLeft > 0) {
                    rules.m_nState = 1;
                } else {
                    rules.m_nState = 3;
                    rules._curCaiQiuTargetNumber = 2;
                }
                turnContinues = true;
            } else {
                if (redsLeft > 0) rules.m_nState = 1;
                else {
                    rules.m_nState = 3;
                    rules._curCaiQiuTargetNumber = 2;
                }
            }
            if (cuePotted) resetCueInDZone(spots[4].x, spots[4].y);
            else { cueBall.movable = false; table.respotBounds = null; }
        } else if (prevState === 3) {
            const targetNum = rules._curCaiQiuTargetNumber;
            if (cuePotted || fc !== targetNum || pottedReds.length > 0 || pottedColors.length > 1 ||
                (pottedColors.length === 1 && pottedColors[0].number !== targetNum)) {
                foul = true;
                for (const cb of pottedColors) respotColorBall(cb, targetNum);
            } else if (pottedColors.length === 1) {
                scored = pottedColors[0].number;
                let nextTarget = targetNum + 1;
                while (nextTarget <= 7 && tableBalls[16 + (nextTarget - 2)].state !== inPlay) nextTarget++;
                rules._curCaiQiuTargetNumber = nextTarget;
                turnContinues = true;
                if (colorsLeft === 0) rules._isGameEnd = true;
            }
            if (cuePotted) resetCueInDZone(spots[4].x, spots[4].y);
            else { cueBall.movable = false; table.respotBounds = null; }
        }

        if (foul) {
            rules.m_nConsecutiveTurns = 0;
            rules.danGanScoreArr[curPlayer] = 0;
            const foulPts = Math.max(4, fc, ...pottedColors.map(b => b.number));
            rules.playerScoreArr[opp] += foulPts;
            rules._playerScoreArr[opp] = rules.playerScoreArr[opp];
            rules.m_nPlayerInTurn = opp;
        } else if (turnContinues) {
            rules.m_nConsecutiveTurns++;
            rules.danGanScoreArr[curPlayer] += scored;
            rules.playerScoreArr[curPlayer] += scored;
            rules._playerScoreArr[curPlayer] = rules.playerScoreArr[curPlayer];
        } else {
            rules.m_nConsecutiveTurns = 0;
            rules.danGanScoreArr[curPlayer] = 0;
            rules.m_nPlayerInTurn = opp;
        }

        return {
            foul,
            scored,
            turnContinues,
            redsLeft: tableBalls.filter(b => b.number === 1 && b.state === inPlay).length,
            colorsLeft: tableBalls.filter(b => b.number >= 2 && b.state === inPlay).length
        };
    }

    function classifySnookerShot(rec, shotRes) {
        const allPots = [...shotRes.pottedReds, ...shotRes.pottedColors];
        if (!allPots.length) {
            return {
                kind: 'safety',
                potStyle: 'none',
                cleanSafety: shotRes.movedBallsCount <= 3,
                safetySmash: shotRes.movedBallsCount >= 4
            };
        }
        const primary = allPots[0];
        const pd = (shotRes.traj && shotRes.traj.potDetails && shotRes.traj.potDetails[primary.ballIndex]) || {
            ownRails: 0, totalRails: 0, kisses: 0, viaCueCarom: false, cuePreHitRails: 0
        };
        if (pd.viaCueCarom || pd.cuePreHitRails >= 1 || pd.totalRails >= 2 || pd.kisses >= 4) {
            return { kind: 'pot', potStyle: 'fluke' };
        }
        if (pd.cuePreHitRails === 0 && pd.totalRails === 0 && pd.kisses === 0) {
            return { kind: 'pot', potStyle: 'cleanDirect' };
        }
        if (primary.number === 1 && pd.cuePreHitRails === 0 && pd.totalRails <= 1 && pd.kisses >= 1 && pd.kisses <= 3) {
            return { kind: 'pot', potStyle: 'cleanPlant' };
        }
        if (pd.cuePreHitRails === 0 && pd.ownRails === 1 && pd.totalRails <= 2 && pd.kisses <= 1) {
            return { kind: 'pot', potStyle: 'cleanBank' };
        }
        return { kind: 'pot', potStyle: 'fluke' };
    }

    function runFastBreak(seed, openBreak) {
        const rng = createRng(seed ^ 0x9E3779B9);
        const side = rng() < 0.5 ? 1 : -1;
        const cueX = spots[4].x - 1.2;
        const cueY = side * (17.5 + (rng() - 0.5) * 3.0);
        cueBall.position.init(cueX, cueY);
        const wingRed = side > 0 ? tableBalls[15] : tableBalls[11];
        const offScale = openBreak ? (1.42 + rng() * 0.14) : (1.66 + rng() * 0.14);
        const tx = wingRed.position.x + 0.3 * BALL_RADIUS;
        const ty = wingRed.position.y + side * offScale * BALL_RADIUS;
        const ang = Math.atan2(ty - cueY, tx - cueX);
        const maxP = s.PoolMath.CUE_PROPERTIES_MAX_POWER || defaultMaxPower;
        const pow = maxP * (openBreak ? (0.86 + rng() * 0.08) : (0.74 + rng() * 0.10));
        return {
            moveCue: true,
            cueX,
            cueY,
            angle: ang,
            power: pow,
            englishX: side * 0.50,
            englishY: 0.25,
            isSafety: true
        };
    }

    function remainingPointsOnTable() {
        const redsLeft = tableBalls.filter(b => b.number === 1 && b.state === inPlay).length;
        if (redsLeft > 0 || rules.m_nState === 2) {
            return redsLeft * 8 + (rules.m_nState === 2 ? 7 : 0) + 27;
        }
        let sum = 0;
        for (let num = 2; num <= 7; num++) {
            const b = tableBalls[16 + (num - 2)];
            if (b && b.state === inPlay) sum += num;
        }
        return sum;
    }

    function playGame(player0Cfg, player1Cfg, opts = {}) {
        const seed = opts.seed !== undefined ? opts.seed : 1;
        const breaker = opts.breaker ? 1 : 0;
        const fastBreak = opts.fastBreak !== undefined ? opts.fastBreak : true;
        const openBreak = !!opts.openBreak;
        const humanNoise = !!opts.humanNoise;
        const startSnapshot = opts.startSnapshot || null;
        const maxShots = opts.maxShots || 95;
        const recordStates = !!opts.recordStates;
        const configs = [player0Cfg || {}, player1Cfg || {}];

        const recorded = [];
        const makeStyleStats = () => ({
            cleanDirect: 0,
            cleanPlant: 0,
            cleanBank: 0,
            fluke: 0,
            potShots: 0,
            sumPotPowerPct: 0,
            safetyShots: 0,
            cleanSafety: 0,
            safetySmash: 0,
            snookersLaid: 0
        });
        const stats = {
            scores: [0, 0],
            maxBreaks: [0, 0],
            shots: [0, 0],
            pots: [0, 0],
            fouls: [0, 0],
            safeties: [0, 0],
            fiftyBreaks: [0, 0],
            centuryBreaks: [0, 0],
            potStyles: [makeStyleStats(), makeStyleStats()]
        };

        let totalShots = 0;
        let consecutiveScoreless = 0;
        let winner = -1;
        let reason = 'max-shots';

        if (startSnapshot) {
            loadSnapshot(startSnapshot);
            const snapActive = startSnapshot.playerInTurn ? 1 : 0;
            const origScores = rules.playerScoreArr.slice();
            const origBreaks = rules.danGanScoreArr.slice();
            if (breaker !== snapActive) {
                rules.m_nPlayerInTurn = breaker;
                rules.playerScoreArr = [origScores[1], origScores[0]];
                rules._playerScoreArr = rules.playerScoreArr.slice();
                rules.danGanScoreArr = [origBreaks[1], origBreaks[0]];
            } else {
                rules.m_nPlayerInTurn = breaker;
            }
        } else {
            placeRack(seed);
            rules.m_nState = 0;
            rules.m_nPlayerInTurn = breaker;
            rules.m_nConsecutiveTurns = 0;
            rules._curCaiQiuTargetNumber = 0;
            rules.playerScoreArr = [0, 0];
            rules._playerScoreArr = [0, 0];
            rules.danGanScoreArr = [0, 0];
            rules._isGameEnd = false;

            let breakRec;
            if (fastBreak) {
                breakRec = runFastBreak(seed, openBreak);
            } else {
                applyPlayerConfig(configs[breaker]);
                breakRec = auto.solveTurnSync(guide);
                if (!breakRec || !breakRec.ok) breakRec = runFastBreak(seed, openBreak);
            }
            const breakShotRes = executePhysicsShot(breakRec, null, null);
            const breakOutcome = applySnookerShotRules(breakRec, breakShotRes, breaker);
            stats.shots[breaker]++;
            stats.safeties[breaker]++;
            totalShots = 1;
            if (breakOutcome.foul) stats.fouls[breaker]++;
            else if (breakShotRes.pottedReds.length > 0) stats.pots[breaker] += breakShotRes.pottedReds.length;
            if (rules.danGanScoreArr[breaker] > stats.maxBreaks[breaker]) {
                stats.maxBreaks[breaker] = rules.danGanScoreArr[breaker];
            }
        }

        let respottedBlackUsed = false;

        while (totalShots < maxShots) {
            const cur = rules.m_nPlayerInTurn;
            const opp = 1 - cur;
            applyPlayerConfig(configs[cur]);

            if (recordStates) {
                const feats = auto.extractBoardFeatures(guide, {
                    myScore: rules.playerScoreArr[cur],
                    oppScore: rules.playerScoreArr[opp],
                    myBreak: rules.danGanScoreArr[cur]
                });
                if (feats) {
                    recorded.push({ player: cur, features: feats, shotNum: totalShots });
                }
            }

            const rec = auto.solveTurnSync(guide);
            if (!rec || !rec.ok) {
                stats.fouls[cur]++;
                rules.m_nConsecutiveTurns = 0;
                rules.danGanScoreArr[cur] = 0;
                rules.playerScoreArr[opp] += 4;
                rules._playerScoreArr[opp] = rules.playerScoreArr[opp];
                rules.m_nPlayerInTurn = opp;
                totalShots++;
                consecutiveScoreless++;
                continue;
            }

            // Symmetric stalemate breaker if prolonged safety duel occurs in deterministic mode
            const needStalemateJitter = consecutiveScoreless >= 12;
            const noiseRng = (humanNoise || needStalemateJitter)
                ? createRng((seed * 2654435761 + totalShots * 40503) >>> 0)
                : null;
            const noiseOpts = humanNoise
                ? { enabled: true }
                : (needStalemateJitter ? { enabled: true, angSigma: 0.0025, powSigma: 0.015 } : null);

            const shotRes = executePhysicsShot(rec, noiseRng, noiseOpts);
            const prevBreak = rules.danGanScoreArr[cur];
            const outcome = applySnookerShotRules(rec, shotRes, cur);
            totalShots++;
            stats.shots[cur]++;
            if (rec.isSafety) stats.safeties[cur]++;

            const st = stats.potStyles[cur];
            if (outcome.foul) {
                stats.fouls[cur]++;
                consecutiveScoreless = 0;
            } else if (outcome.scored > 0) {
                const pottedCnt = shotRes.pottedReds.length + shotRes.pottedColors.length;
                stats.pots[cur] += pottedCnt;
                const cls = classifySnookerShot(rec, shotRes);
                st.potShots++;
                st.sumPotPowerPct += shotRes.powerPct;
                if (st[cls.potStyle] !== undefined) st[cls.potStyle]++;
                consecutiveScoreless = 0;
            } else {
                const cls = classifySnookerShot(rec, shotRes);
                st.safetyShots++;
                if (cls.cleanSafety) st.cleanSafety++;
                if (cls.safetySmash) st.safetySmash++;
                if (rec.snookeredOpp) st.snookersLaid++;
                consecutiveScoreless++;
            }

            const newBreak = rules.danGanScoreArr[cur];
            if (newBreak > stats.maxBreaks[cur]) stats.maxBreaks[cur] = newBreak;
            if (prevBreak < 50 && newBreak >= 50) stats.fiftyBreaks[cur]++;
            if (prevBreak < 100 && newBreak >= 100) stats.centuryBreaks[cur]++;

            // Frame completion or mathematically decided endgame concession
            if (outcome.redsLeft === 0 && outcome.colorsLeft === 0) {
                if (rules.playerScoreArr[0] > rules.playerScoreArr[1]) {
                    winner = 0; reason = 'frame-cleared'; break;
                } else if (rules.playerScoreArr[1] > rules.playerScoreArr[0]) {
                    winner = 1; reason = 'frame-cleared'; break;
                } else if (!respottedBlackUsed) {
                    // Re-spotted Black tie-breaker
                    respottedBlackUsed = true;
                    const blk = tableBalls[21];
                    blk.state = inPlay;
                    blk.position.init(spots[7].x, spots[7].y);
                    rules.m_nState = 3;
                    rules._curCaiQiuTargetNumber = 7;
                    rules._isGameEnd = false;
                    resetCueInDZone(spots[4].x, spots[4].y);
                    continue;
                }
            }
            const remPts = remainingPointsOnTable();
            if (outcome.redsLeft === 0 && outcome.colorsLeft <= 3 &&
                Math.abs(rules.playerScoreArr[0] - rules.playerScoreArr[1]) > remPts + 12) {
                winner = rules.playerScoreArr[0] > rules.playerScoreArr[1] ? 0 : 1;
                reason = 'conceded-endgame';
                break;
            }
        }

        stats.scores = [rules.playerScoreArr[0], rules.playerScoreArr[1]];
        if (winner < 0) {
            if (rules.playerScoreArr[0] > rules.playerScoreArr[1]) {
                winner = 0; reason = 'max-shots-score';
            } else if (rules.playerScoreArr[1] > rules.playerScoreArr[0]) {
                winner = 1; reason = 'max-shots-score';
            } else if (stats.maxBreaks[0] !== stats.maxBreaks[1]) {
                winner = stats.maxBreaks[0] > stats.maxBreaks[1] ? 0 : 1;
                reason = 'max-shots-break';
            } else {
                winner = -1; reason = 'draw';
            }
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

    function runSoloDrill(drill, cfg, opts = {}) {
        const isSafetyDrill = drill.tier === 'safety';
        const maxVisitShots = opts.maxVisitShots || (isSafetyDrill ? 2 : 38);
        const humanNoise = !!opts.humanNoise;
        const noiseOpts = humanNoise ? { enabled: true } : null;
        loadSnapshot(drill);
        applyPlayerConfig(cfg || {});

        const startReds = tableBalls.filter(b => b.number === 1 && b.state === inPlay).length;
        const startColors = tableBalls.filter(b => b.number >= 2 && b.state === inPlay).length;
        const startPts = remainingPointsOnTable();

        let breakPoints = 0;
        let ballsPotted = 0;
        let redsPotted = 0;
        let blacksPotted = 0;
        let kBallBreakouts = 0;
        let shots = 0;
        let cleanDirectPots = 0;
        let plannedTrickPots = 0;
        let flukePots = 0;
        let excessPowerShots = 0;
        let cleared = false;
        let fouled = false;
        let endedWithSafety = false;
        let snookeredOpp = false;
        let oppPotThreats = 0;
        let smashedPack = false;

        while (shots < maxVisitShots) {
            const cur = rules.m_nPlayerInTurn;
            const rec = auto.solveTurnSync(guide);
            if (!rec || !rec.ok) {
                fouled = true;
                break;
            }
            const noiseRng = humanNoise
                ? createRng((((drill.seed || 1) * 2654435761) ^ ((opts.noiseSeed || 0x5A5AA5A5) + shots * 40503)) >>> 0)
                : null;
            const shotRes = executePhysicsShot(rec, noiseRng, noiseOpts);
            const outcome = applySnookerShotRules(rec, shotRes, cur);
            shots++;

            if (outcome.foul) {
                fouled = true;
                break;
            }

            if (outcome.scored > 0) {
                breakPoints += outcome.scored;
                const potsThisShot = shotRes.pottedReds.length + shotRes.pottedColors.length;
                ballsPotted += potsThisShot;
                redsPotted += shotRes.pottedReds.length;
                blacksPotted += shotRes.pottedColors.filter(b => b.number === 7).length;
                if (rec.liberatedReds > 0) kBallBreakouts += rec.liberatedReds;
                const cls = classifySnookerShot(rec, shotRes);
                if (cls.potStyle === 'cleanDirect') cleanDirectPots++;
                else if (cls.potStyle === 'cleanPlant' || cls.potStyle === 'cleanBank') plannedTrickPots++;
                else if (cls.potStyle === 'fluke') flukePots++;
                if (shotRes.powerPct > 84 && (!rec.liberatedReds || rec.liberatedReds <= 0)) {
                    excessPowerShots++;
                }
                if (outcome.redsLeft === 0 && outcome.colorsLeft === 0) {
                    cleared = true;
                    break;
                }
            } else {
                endedWithSafety = true;
                snookeredOpp = !!rec.snookeredOpp;
                oppPotThreats = rec.oppPotThreatCount !== undefined ? rec.oppPotThreatCount : 0;
                smashedPack = shotRes.movedBallsCount >= 4 || shotRes.sumBallDisplacement > 75;
                break;
            }
        }

        const ptsRatio = startPts > 0 ? Math.min(1, breakPoints / startPts) : 0;
        let fitness = breakPoints * 0.22 +
            blacksPotted * 0.65 +
            kBallBreakouts * 1.10 +
            cleanDirectPots * 0.70 +
            plannedTrickPots * 0.45 -
            flukePots * 2.20 +
            (cleared ? 5.0 : 0) +
            ptsRatio * 3.0 -
            excessPowerShots * 0.15;

        if (endedWithSafety) {
            if (smashedPack) fitness -= 4.5;
            else if (snookeredOpp && oppPotThreats === 0) fitness += 2.2;
            else if (oppPotThreats === 0) fitness += 1.0;
            else fitness -= Math.min(2.5, oppPotThreats * 0.7);
        }
        if (fouled) fitness -= 3.5;

        return {
            cleared,
            breakPoints,
            ballsPotted,
            redsPotted,
            blacksPotted,
            kBallBreakouts,
            startReds,
            startColors,
            ptsRatio,
            shots,
            cleanDirectPots,
            plannedTrickPots,
            flukePots,
            excessPowerShots,
            fouled,
            endedWithSafety,
            snookeredOpp,
            oppPotThreats,
            smashedPack,
            fitness
        };
    }

    function generateMidgameDrill(seed, cfg, opts = {}) {
        const tier = opts.tier || 'redBlack';
        const rng = createRng(seed ^ 0x517CC1B7);
        placeRack(seed);
        rules.m_nState = 1;
        rules.m_nPlayerInTurn = 0;
        rules._curCaiQiuTargetNumber = 0;
        rules.playerScoreArr = [0, 0];
        rules._playerScoreArr = [0, 0];
        rules.danGanScoreArr = [0, 0];
        rules._isGameEnd = false;
        cueBall.movable = false;
        table.respotBounds = null;

        const minSep = BALL_RADIUS * 2 + 0.35;
        const posFree = (x, y, skip) => {
            if (x < geom.bounds.left + BALL_RADIUS + 2 || x > geom.bounds.right - BALL_RADIUS - 2 ||
                y < geom.bounds.top + BALL_RADIUS + 2 || y > geom.bounds.bottom - BALL_RADIUS - 2) return false;
            for (const b of tableBalls) {
                if (!b || b === skip || b.state !== inPlay) continue;
                const dx = x - b.position.x;
                const dy = y - b.position.y;
                if (dx * dx + dy * dy < minSep * minSep) return false;
            }
            return true;
        };

        if (tier === 'endgame') {
            for (let i = 1; i <= 15; i++) tableBalls[i].state = offTable;
            const startColor = 2 + Math.floor(rng() * 3); // 2, 3, or 4
            for (let num = 2; num < startColor; num++) tableBalls[16 + (num - 2)].state = offTable;
            for (let num = startColor; num <= 7; num++) {
                const b = tableBalls[16 + (num - 2)];
                b.state = inPlay;
                if (rng() < 0.45) {
                    const rx = spots[num].x + (rng() - 0.5) * 28;
                    const ry = spots[num].y + (rng() - 0.5) * 32;
                    if (posFree(rx, ry, b)) b.position.init(rx, ry);
                    else b.position.init(spots[num].x, spots[num].y);
                } else {
                    b.position.init(spots[num].x, spots[num].y);
                }
            }
            const firstTarget = tableBalls[16 + (startColor - 2)];
            let placed = false;
            for (let attempt = 0; attempt < 25 && !placed; attempt++) {
                const ang = rng() * Math.PI * 2;
                const dist = 22 + rng() * 48;
                const cx = firstTarget.position.x + Math.cos(ang) * dist;
                const cy = firstTarget.position.y + Math.sin(ang) * dist;
                if (posFree(cx, cy, cueBall)) {
                    cueBall.position.init(cx, cy);
                    placed = true;
                }
            }
            if (!placed) return null;
            rules.m_nState = 3;
            rules._curCaiQiuTargetNumber = startColor;
        } else if (tier === 'safety') {
            const breakRec = runFastBreak(seed, false);
            executePhysicsShot(breakRec, null, null);
            rules.m_nState = 1;
            cueBall.movable = false;
            table.respotBounds = null;
            const steps = 1 + Math.floor(rng() * 2);
            applyPlayerConfig(cfg || {});
            for (let st = 0; st < steps; st++) {
                const r = auto.solveTurnSync(guide);
                if (!r || !r.ok) break;
                const sr = executePhysicsShot(r);
                applySnookerShotRules(r, sr, rules.m_nPlayerInTurn);
                if (rules.m_nState === 2) break;
            }
            if (rules.m_nState !== 1) return null;
        } else if (tier === 'cluster') {
            // Post-break tight pack with 1-2 loose reds via thin-clip break
            const breakRec = runFastBreak(seed, false);
            executePhysicsShot(breakRec, null, null);
            rules.m_nState = 1;
            cueBall.movable = false;
            table.respotBounds = null;
            const looseIndices = rng() < 0.35 ? [15, 11] : [15];
            for (const idx of looseIndices) {
                const rb = tableBalls[idx];
                if (!rb || rb.state !== inPlay) continue;
                const lx = 48 + rng() * 54;
                const ly = (rng() < 0.5 ? 1 : -1) * (18 + rng() * 24);
                if (posFree(lx, ly, rb)) rb.position.init(lx, ly);
            }
            let cueOk = false;
            for (let a = 0; a < 20 && !cueOk; a++) {
                const cx = -25 + rng() * 115;
                const cy = (rng() - 0.5) * 86;
                if (posFree(cx, cy, cueBall)) { cueBall.position.init(cx, cy); cueOk = true; }
            }
            if (!cueOk) return null;
        } else if (tier === 'tightPack') {
            const targetReds = 8 + Math.floor(rng() * 5);
            for (let i = targetReds + 1; i <= 15; i++) tableBalls[i].state = offTable;
            const cxP = 68 + rng() * 26;
            const cyP = (rng() - 0.5) * 20;
            for (let i = 1; i <= targetReds - 1; i++) {
                const rb = tableBalls[i];
                let ok = false;
                for (let t = 0; t < 24 && !ok; t++) {
                    const ang = rng() * Math.PI * 2;
                    const rad = rng() * 14;
                    const rx = cxP + Math.cos(ang) * rad;
                    const ry = cyP + Math.sin(ang) * rad;
                    if (posFree(rx, ry, rb)) { rb.position.init(rx, ry); ok = true; }
                }
                if (!ok) return null;
            }
            {
                const rb = tableBalls[targetReds];
                const lx = 40 + rng() * 62;
                const ly = (rng() < 0.5 ? 1 : -1) * (18 + rng() * 24);
                if (posFree(lx, ly, rb)) rb.position.init(lx, ly);
            }
            if (rng() < 0.4) {
                const colorIdx = rng() < 0.5 ? 20 : 19; // Pink (6) or Blue (5)
                const cb = tableBalls[colorIdx];
                const nx = cb.position.x + (rng() - 0.5) * 14;
                const ny = cb.position.y + (rng() - 0.5) * 14;
                if (posFree(nx, ny, cb)) cb.position.init(nx, ny);
            }
            let cueOk = false;
            for (let a = 0; a < 24 && !cueOk; a++) {
                const cx = -20 + rng() * 115;
                const cy = (rng() - 0.5) * 88;
                if (posFree(cx, cy, cueBall)) { cueBall.position.init(cx, cy); cueOk = true; }
            }
            if (!cueOk) return null;
        } else {
            // 'redBlack' break-building drill: 8-14 reds, some open in black zone, cue near Black/Pink
            const targetReds = 7 + Math.floor(rng() * 7);
            for (let i = targetReds + 1; i <= 15; i++) tableBalls[i].state = offTable;
            for (let i = 1; i <= targetReds; i++) {
                const rb = tableBalls[i];
                let ok = false;
                for (let a = 0; a < 20 && !ok; a++) {
                    const rx = i <= 4 ? (62 + rng() * 52) : (15 + rng() * 98);
                    const ry = (rng() - 0.5) * 102;
                    if (posFree(rx, ry, rb)) { rb.position.init(rx, ry); ok = true; }
                }
                if (!ok) return null;
            }
            let cueOk = false;
            for (let a = 0; a < 25 && !cueOk; a++) {
                const cx = 48 + rng() * 62;
                const cy = (rng() - 0.5) * 76;
                if (posFree(cx, cy, cueBall)) { cueBall.position.init(cx, cy); cueOk = true; }
            }
            if (!cueOk) return null;
        }

        const redsLeft = tableBalls.filter(b => b.number === 1 && b.state === inPlay).length;
        const colorsLeft = tableBalls.filter(b => b.number >= 2 && b.state === inPlay).length;
        if (redsLeft + colorsLeft < 3) return null;

        const snap = {
            id: `snk_drill_${seed}`,
            seed,
            tier,
            ...snapshotBoard()
        };

        const baseCheck = runSoloDrill(snap, cfg || {});
        if ((tier === 'cluster' || tier === 'tightPack') && baseCheck.cleared && !opts.allowBaselineCleared) {
            return null;
        }
        snap.baselineBreak = baseCheck.breakPoints;
        snap.baselineCleared = baseCheck.cleared;
        snap.baselineFitness = Math.round(baseCheck.fitness * 1000) / 1000;
        return snap;
    }

    function generateArenaBoard(seed, opts = {}) {
        const requestedTier = opts.tier || (seed % 3 === 0 ? 'cluster15' : seed % 3 === 1 ? 'tightPack' : 'railCluster');
        const minSep = BALL_RADIUS * 2 + 0.35;
        const minSepTight = BALL_RADIUS * 2 + 0.18;
        const posFree = (x, y, skip) => {
            if (x < geom.bounds.left + BALL_RADIUS + 2 || x > geom.bounds.right - BALL_RADIUS - 2 ||
                y < geom.bounds.top + BALL_RADIUS + 2 || y > geom.bounds.bottom - BALL_RADIUS - 2) return false;
            for (const b of tableBalls) {
                if (!b || b === skip || b.state !== inPlay) continue;
                const dx = x - b.position.x;
                const dy = y - b.position.y;
                if (dx * dx + dy * dy < minSep * minSep) return false;
            }
            return true;
        };
        const posFreeTight = (x, y, skip) => {
            if (x < geom.bounds.left + BALL_RADIUS + 1.5 || x > geom.bounds.right - BALL_RADIUS - 1.5 ||
                y < geom.bounds.top + BALL_RADIUS + 1.5 || y > geom.bounds.bottom - BALL_RADIUS - 1.5) return false;
            for (const b of tableBalls) {
                if (!b || b === skip || b.state !== inPlay) continue;
                const dx = x - b.position.x;
                const dy = y - b.position.y;
                if (dx * dx + dy * dy < minSepTight * minSepTight) return false;
            }
            return true;
        };

        const initBaseBoard = (subSeed) => {
            placeRack(subSeed);
            rules.m_nState = 1;
            rules.m_nPlayerInTurn = 0;
            rules._curCaiQiuTargetNumber = 0;
            rules.playerScoreArr = [0, 0];
            rules._playerScoreArr = [0, 0];
            rules.danGanScoreArr = [0, 0];
            rules._isGameEnd = false;
            cueBall.movable = false;
            table.respotBounds = null;
        };

        for (let retry = 0; retry < 16; retry++) {
            const subSeed = ((seed * 131 + retry * 977) ^ 0x517CC1B7) >>> 0;
            const rng = createRng(subSeed);
            const tier = retry >= 9 ? (requestedTier === 'endgame' ? 'endgame' : 'tightPack') : requestedTier;
            initBaseBoard(subSeed);

            if (tier === 'endgame') {
                for (let i = 1; i <= 15; i++) tableBalls[i].state = offTable;
                const startColor = 2 + Math.floor(rng() * 3); // 2, 3, or 4
                for (let num = 2; num < startColor; num++) tableBalls[16 + (num - 2)].state = offTable;
                for (let num = startColor; num <= 7; num++) {
                    const b = tableBalls[16 + (num - 2)];
                    b.state = inPlay;
                    if (rng() < 0.45) {
                        const rx = spots[num].x + (rng() - 0.5) * 28;
                        const ry = spots[num].y + (rng() - 0.5) * 32;
                        if (posFree(rx, ry, b)) b.position.init(rx, ry);
                        else b.position.init(spots[num].x, spots[num].y);
                    } else {
                        b.position.init(spots[num].x, spots[num].y);
                    }
                }
                const firstTarget = tableBalls[16 + (startColor - 2)];
                rules.m_nState = 3;
                rules._curCaiQiuTargetNumber = startColor;
                for (let attempt = 0; attempt < 24; attempt++) {
                    const ang = rng() * Math.PI * 2;
                    const dist = 20 + rng() * 48;
                    const cx = firstTarget.position.x + Math.cos(ang) * dist;
                    const cy = firstTarget.position.y + Math.sin(ang) * dist;
                    if (!posFree(cx, cy, cueBall)) continue;
                    cueBall.position.init(cx, cy);
                    const feats = auto.extractBoardFeatures(guide);
                    if (feats && feats[16] > 0) {
                        const snap = snapshotBoard();
                        snap.seed = seed;
                        snap.tier = requestedTier;
                        snap.source = 'arena-board';
                        return snap;
                    }
                }
            } else if (tier === 'full15') {
                const breakRec = runFastBreak(subSeed, true);
                executePhysicsShot(breakRec, null, null);
                rules.m_nState = 1;
                rules.m_nPlayerInTurn = 0;
                rules._curCaiQiuTargetNumber = 0;
                rules.playerScoreArr = [0, 0];
                rules._playerScoreArr = [0, 0];
                rules.danGanScoreArr = [0, 0];
                rules._isGameEnd = false;
                cueBall.movable = false;
                table.respotBounds = null;
                const looseIndices = [1, 2];
                for (const idx of looseIndices) {
                    const rb = tableBalls[idx];
                    if (rb.state !== inPlay) continue;
                    const lx = 55 + rng() * 52;
                    const ly = (rng() < 0.5 ? 1 : -1) * (16 + rng() * 28);
                    if (posFree(lx, ly, rb)) rb.position.init(lx, ly);
                }
                for (let attempt = 0; attempt < 24; attempt++) {
                    const cx = 25 + rng() * 72;
                    const cy = (rng() - 0.5) * 68;
                    if (!posFree(cx, cy, cueBall)) continue;
                    cueBall.position.init(cx, cy);
                    const feats = auto.extractBoardFeatures(guide);
                    if (feats && feats[16] > 0) {
                        const snap = snapshotBoard();
                        snap.seed = seed;
                        snap.tier = tier;
                        snap.source = 'arena-board';
                        return snap;
                    }
                }
            } else if (tier === 'midPack') {
                // 'midPack': 6-11 reds, open break-building layout with guaranteed clear pot
                const targetReds = 6 + Math.floor(rng() * 6);
                for (let i = targetReds + 1; i <= 15; i++) tableBalls[i].state = offTable;
                for (let i = 1; i <= targetReds; i++) {
                    const rb = tableBalls[i];
                    let ok = false;
                    for (let t = 0; t < 20 && !ok; t++) {
                        const nearBlack = t < 8 && i <= 4;
                        const x = nearBlack ? (70 + rng() * 44) : (26 + rng() * 88);
                        const y = nearBlack ? ((rng() - 0.5) * 68) : ((rng() - 0.5) * 86);
                        if (posFree(x, y, rb)) {
                            rb.position.init(x, y);
                            ok = true;
                        }
                    }
                }
                for (let attempt = 0; attempt < 24; attempt++) {
                    const cx = 32 + rng() * 68;
                    const cy = (rng() - 0.5) * 66;
                    if (!posFree(cx, cy, cueBall)) continue;
                    cueBall.position.init(cx, cy);
                    const feats = auto.extractBoardFeatures(guide);
                    if (feats && feats[16] > 0) {
                        const snap = snapshotBoard();
                        snap.seed = seed;
                        snap.tier = tier;
                        snap.source = 'arena-board';
                        return snap;
                    }
                }
            } else if (tier === 'cluster15') {
                const breakRec = runFastBreak(subSeed, false);
                executePhysicsShot(breakRec, null, null);
                rules.m_nState = 1;
                rules.m_nPlayerInTurn = 0;
                rules._curCaiQiuTargetNumber = 0;
                rules.playerScoreArr = [0, 0];
                rules._playerScoreArr = [0, 0];
                rules.danGanScoreArr = [0, 0];
                rules._isGameEnd = false;
                cueBall.movable = false;
                table.respotBounds = null;
                const looseIndices = (subSeed % 3 === 0) ? [15, 11] : [15];
                for (const idx of looseIndices) {
                    const rb = tableBalls[idx];
                    if (!rb || rb.state !== inPlay) continue;
                    const lx = 46 + rng() * 56;
                    const ly = (rng() < 0.5 ? 1 : -1) * (20 + rng() * 24);
                    if (posFree(lx, ly, rb)) rb.position.init(lx, ly);
                }
                for (let attempt = 0; attempt < 28; attempt++) {
                    const cx = -30 + rng() * 125;
                    const cy = (rng() - 0.5) * 92;
                    if (!posFree(cx, cy, cueBall)) continue;
                    cueBall.position.init(cx, cy);
                    const feats = auto.extractBoardFeatures(guide);
                    if (feats && feats[16] > 0) {
                        const snap = snapshotBoard();
                        snap.seed = seed;
                        snap.tier = tier;
                        snap.source = 'arena-board';
                        return snap;
                    }
                }
            } else if (tier === 'railCluster') {
                const targetReds = 7 + Math.floor(rng() * 4);
                for (let i = targetReds + 1; i <= 15; i++) tableBalls[i].state = offTable;
                for (let i = 1; i <= 3 && i <= targetReds; i++) {
                    const rb = tableBalls[i];
                    let ok = false;
                    for (let t = 0; t < 20 && !ok; t++) {
                        const onSide = rng() < 0.7;
                        const rx = onSide ? (20 + rng() * 92) : (118 + rng() * 5.2);
                        const ry = onSide ? ((rng() < 0.5 ? 1 : -1) * (54.5 + rng() * 4.2)) : ((rng() - 0.5) * 88);
                        if (posFree(rx, ry, rb)) { rb.position.init(rx, ry); ok = true; }
                    }
                }
                const cxR = 74 + (rng() - 0.5) * 18;
                const cyR = (rng() - 0.5) * 18;
                for (let i = 4; i <= targetReds - 1; i++) {
                    const rb = tableBalls[i];
                    let ok = false;
                    for (let t = 0; t < 24 && !ok; t++) {
                        const ang = rng() * Math.PI * 2;
                        const rad = rng() * 12;
                        const rx = cxR + Math.cos(ang) * rad;
                        const ry = cyR + Math.sin(ang) * rad;
                        if (posFreeTight(rx, ry, rb)) { rb.position.init(rx, ry); ok = true; }
                    }
                }
                const starter = tableBalls[targetReds];
                if (starter && starter.state === inPlay) {
                    const lx = 42 + rng() * 58;
                    const ly = (rng() < 0.5 ? 1 : -1) * (16 + rng() * 22);
                    if (posFree(lx, ly, starter)) starter.position.init(lx, ly);
                }
                for (let attempt = 0; attempt < 28; attempt++) {
                    const cx = -20 + rng() * 115;
                    const cy = (rng() - 0.5) * 90;
                    if (!posFree(cx, cy, cueBall)) continue;
                    cueBall.position.init(cx, cy);
                    const feats = auto.extractBoardFeatures(guide);
                    if (feats && feats[16] > 0) {
                        const snap = snapshotBoard();
                        snap.seed = seed;
                        snap.tier = tier;
                        snap.source = 'arena-board';
                        return snap;
                    }
                }
            } else {
                // 'tightPack': 8-12 reds with 2 tight clusters + 1 starter red + optional color nudge
                const targetReds = 8 + Math.floor(rng() * 5);
                for (let i = targetReds + 1; i <= 15; i++) tableBalls[i].state = offTable;
                const c1 = { x: 70 + rng() * 26, y: (rng() - 0.5) * 20 };
                const c2 = { x: 54 + rng() * 34, y: (rng() - 0.5) * 28 };
                for (let i = 1; i <= targetReds - 1; i++) {
                    const rb = tableBalls[i];
                    const ctr = (i % 2 === 0) ? c1 : c2;
                    let ok = false;
                    for (let t = 0; t < 24 && !ok; t++) {
                        const ang = rng() * Math.PI * 2;
                        const rad = rng() * 14;
                        const rx = ctr.x + Math.cos(ang) * rad;
                        const ry = ctr.y + Math.sin(ang) * rad;
                        if (posFreeTight(rx, ry, rb)) { rb.position.init(rx, ry); ok = true; }
                    }
                }
                {
                    const rb = tableBalls[targetReds];
                    const lx = 40 + rng() * 64;
                    const ly = (rng() < 0.5 ? 1 : -1) * (18 + rng() * 24);
                    if (posFree(lx, ly, rb)) rb.position.init(lx, ly);
                }
                if (rng() < 0.4) {
                    const cb = tableBalls[rng() < 0.5 ? 20 : 19];
                    const nx = cb.position.x + (rng() - 0.5) * 14;
                    const ny = cb.position.y + (rng() - 0.5) * 14;
                    if (posFree(nx, ny, cb)) cb.position.init(nx, ny);
                }
                for (let attempt = 0; attempt < 28; attempt++) {
                    const cx = -25 + rng() * 120;
                    const cy = (rng() - 0.5) * 92;
                    if (!posFree(cx, cy, cueBall)) continue;
                    cueBall.position.init(cx, cy);
                    const feats = auto.extractBoardFeatures(guide);
                    if (feats && feats[16] > 0) {
                        const snap = snapshotBoard();
                        snap.seed = seed;
                        snap.tier = requestedTier === 'endgame' ? 'tightPack' : tier;
                        snap.source = 'arena-board';
                        return snap;
                    }
                }
            }
        }
        return null;
    }

    function runArenaVisit(boardOrSeed, cfg, opts = {}) {
        let board = boardOrSeed;
        if (!board || typeof board !== 'object' || !Array.isArray(board.balls)) {
            const seedNum = typeof boardOrSeed === 'number' ? boardOrSeed : (opts.seed || 1);
            board = generateArenaBoard(seedNum, opts);
        }
        if (!board) throw new Error('Failed to generate Snooker arena board');

        loadSnapshot(board);
        applyPlayerConfig(cfg || {});

        const boardSeed = board.seed || opts.seed || 1;
        const maxVisitShots = opts.maxVisitShots || 38;
        const humanNoise = !!opts.humanNoise;
        const noiseOpts = humanNoise ? { enabled: true } : null;
        const recordStates = !!opts.recordStates;
        const recorded = [];

        let breakPoints = 0;
        let foulPenalty = 0;
        let shots = 0;
        let ballsPotted = 0;
        let redsPotted = 0;
        let blacksPotted = 0;
        let kBallBreakouts = 0;
        const potStyles = {
            cleanDirect: 0,
            cleanPlant: 0,
            cleanBank: 0,
            fluke: 0,
            cleanSafety: 0,
            safetySmash: 0
        };
        let cleared = false;
        let fouled = false;
        let endedWithSafety = false;
        let snookeredOpp = false;
        let oppPotThreats = 0;
        let smashedPack = false;

        while (shots < maxVisitShots) {
            const cur = rules.m_nPlayerInTurn;
            const oppScoreBefore = rules.playerScoreArr[1 - cur] || 0;
            const feat = recordStates ? auto.extractBoardFeatures(guide) : null;

            const rec = auto.solveTurnSync(guide);
            if (!rec || !rec.ok) {
                fouled = true;
                foulPenalty = 4;
                break;
            }

            const noiseRng = humanNoise
                ? createRng((((boardSeed || 1) * 2654435761) ^ ((opts.noiseSeed || 0x5A5AA5A5) + shots * 40503)) >>> 0)
                : null;
            const shotRes = executePhysicsShot(rec, noiseRng, noiseOpts);
            const outcome = applySnookerShotRules(rec, shotRes, cur);
            shots++;
            if (recordStates && feat) {
                recorded.push({ features: feat });
            }

            if (outcome.foul) {
                fouled = true;
                foulPenalty = Math.max(4, (rules.playerScoreArr[1 - cur] || 0) - oppScoreBefore);
                break;
            }

            if (outcome.scored > 0) {
                breakPoints += outcome.scored;
                const potsThisShot = shotRes.pottedReds.length + shotRes.pottedColors.length;
                ballsPotted += potsThisShot;
                redsPotted += shotRes.pottedReds.length;
                blacksPotted += shotRes.pottedColors.filter(b => b.number === 7).length;
                if (rec.liberatedReds > 0) kBallBreakouts += rec.liberatedReds;
                const cls = classifySnookerShot(rec, shotRes);
                if (cls.potStyle && Object.prototype.hasOwnProperty.call(potStyles, cls.potStyle)) {
                    potStyles[cls.potStyle]++;
                }
                if (outcome.redsLeft === 0 && outcome.colorsLeft === 0) {
                    cleared = true;
                    break;
                }
            } else {
                endedWithSafety = true;
                const cls = classifySnookerShot(rec, shotRes);
                if (cls.cleanSafety) potStyles.cleanSafety++;
                if (cls.safetySmash) potStyles.safetySmash++;
                snookeredOpp = !!rec.snookeredOpp;
                oppPotThreats = rec.oppPotThreatCount !== undefined ? rec.oppPotThreatCount : 0;
                smashedPack = shotRes.movedBallsCount >= 4 || shotRes.sumBallDisplacement > 75;
                break;
            }
        }

        const netScore = breakPoints - foulPenalty;
        return {
            seed: boardSeed,
            tier: board.tier || opts.tier || 'mixed',
            breakPoints,
            foulPenalty,
            netScore,
            cleared,
            fouled,
            endedWithSafety,
            snookeredOpp,
            oppPotThreats,
            smashedPack,
            shots,
            ballsPotted,
            redsPotted,
            blacksPotted,
            kBallBreakouts,
            potStyles,
            recorded: recordStates ? recorded : undefined
        };
    }

    return {
        ...env,
        auto,
        applyPlayerConfig,
        playGame,
        runSoloDrill,
        generateMidgameDrill,
        generateArenaBoard,
        runArenaVisit,
        snapshotBoard,
        loadSnapshot
    };
}

module.exports = {
    BALL_RADIUS,
    TABLE_LENGTH,
    TABLE_WIDTH,
    PHYS_SCALE,
    CUE_ZONE_RADIUS,
    buildSnookerTableGeometry,
    getDefaultColorSpots,
    buildStandardRackBalls,
    createSnookerEnv,
    createSnookerHeadlessEngine,
    createRng
};
