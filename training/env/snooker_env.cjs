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

module.exports = {
    BALL_RADIUS,
    TABLE_LENGTH,
    TABLE_WIDTH,
    PHYS_SCALE,
    CUE_ZONE_RADIUS,
    buildSnookerTableGeometry,
    getDefaultColorSpots,
    buildStandardRackBalls,
    createSnookerEnv
};
