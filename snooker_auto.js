/* Pure-physics full-auto Snooker solver & turn controller (aiming for 147 + pro safety). Strict ES5 for Android WebView. */
(function (root) {
    'use strict';

    var DT = 0.01;
    var MAX_SIM_STEPS = 2400;
    var NOMINATE_DELAY_MS = 350;
    var DEFAULT_BALL_RADIUS = 2.8575 * 1.5 * 0.823; // 3.52758375 (PoolCanvas.truncateNumber -> 3.52758375)

    // Default Snk spots matching BallPropertiesSnk (physScale = 369.53)
    var DEFAULT_COLOR_SPOTS = {
        2: {x: -73.174031, y: 23.408113},
        3: {x: -73.174031, y: -23.408113},
        4: {x: -73.174031, y: 0},
        5: {x: 0, y: 0},
        6: {x: 64.987957, y: 0},
        7: {x: 115.105674, y: 0}
    };

    var COLOR_NAMES = {
        1: '红球',
        2: '黄2',
        3: '绿3',
        4: '棕4',
        5: '蓝5',
        6: '粉6',
        7: '黑7'
    };

    var DEFAULT_PARAMS = {
        clusterTightScale: 2.32,
        clusterPackScale: 2.65,
        geomCosWeight: 900,
        geomDistCGWeight: 4,
        geomDistBPWeight: 3.8,
        geomBlockingBlackBonus: 1200,
        geomPlayableBlackRedBonus: 550,
        geomBaulkRedPenalty: 250,
        geomColorValueScale: 450,
        directBaseScore: 1750,
        cutStraightScore: 760,
        cutIdealScore: 920,
        cutMidFloor: 360,
        cutThinFloor: -260,
        directDistCGWeight: 4.5,
        directDistBPWeight: 4.2,
        idealCosBonus: 280,
        colorIdealDistBonus: 260,
        cueRailPenalty: 220,
        cueJawPenalty: 380,
        redToBlack147Bonus: 6200,
        redToBlackNormalBonus: 2800,
        redToPink147Bonus: 1200,
        redToPinkNormalBonus: 900,
        redToBlueBonus: 500,
        redKBallZonePrimeBonus: 2400,
        redKBallZoneSubBonus: 1500,
        redLiberatedBonus: 1800,
        redExcessScatterPenalty: 2200,
        colorPointWeight: 800,
        black147Bonus: 11000,
        blackNormalBonus: 4500,
        pinkBonus: 1200,
        noNextRedPenalty: 14000,
        kBallUrgentGainWeight: 4200,
        kBallNormalGainWeight: 2800,
        kBallMovedPackBonus: 420,
        lastColorToYellowPenalty: 10500,
        endgameNextColorBonus: 1200,
        endgameNoNextPenalty: 7000,
        directStyleBonus: 900,
        plantStyleBonus: 620,
        bankStyleBonus: 480,
        potPowerPenalty: 4.5,
        offenseRejectFloor: -1500,
        breakSnookerBonus: 5200,
        breakBaulkBonus: 2600,
        safetyNoThreatBonus: 2400,
        safetySnookerBonus: 9500,
        safetyThreatBasePenalty: 18000,
        safetyThreatPerPotPenalty: 3000,
        safetyExposedRedPenalty: 550,
        safetyMovedBallPenalty: 650,
        safetyBaulkBonus: 900,
        safetyRailBonus: 320,
        safetyDistWeight: 2.2,
        valueNetWeight: 0,
        valueNetBlend: 0
    };

    var AGGRESSIVE_PARAMS = {
        clusterTightScale: 2.32,
        clusterPackScale: 2.65,
        geomCosWeight: 900,
        geomDistCGWeight: 4.0,
        geomDistBPWeight: 3.8,
        geomBlockingBlackBonus: 1200,
        geomPlayableBlackRedBonus: 550,
        geomBaulkRedPenalty: 250,
        geomColorValueScale: 450,
        directBaseScore: 1750,
        cutStraightScore: 760,
        cutIdealScore: 920,
        cutMidFloor: 360,
        cutThinFloor: -260,
        directDistCGWeight: 4.5,
        directDistBPWeight: 4.2,
        idealCosBonus: 280,
        colorIdealDistBonus: 260,
        cueRailPenalty: 220,
        cueJawPenalty: 380,
        redToBlack147Bonus: 6200,
        redToBlackNormalBonus: 2800,
        redToPink147Bonus: 1200,
        redToPinkNormalBonus: 900,
        redToBlueBonus: 500,
        redKBallZonePrimeBonus: 2400,
        redKBallZoneSubBonus: 1500,
        redLiberatedBonus: 1800,
        redExcessScatterPenalty: 2200,
        colorPointWeight: 800,
        black147Bonus: 11000,
        blackNormalBonus: 4500,
        pinkBonus: 1200,
        noNextRedPenalty: 14000,
        kBallUrgentGainWeight: 5200,
        kBallNormalGainWeight: 3600,
        kBallMovedPackBonus: 420,
        lastColorToYellowPenalty: 10500,
        endgameNextColorBonus: 1200,
        endgameNoNextPenalty: 7000,
        directStyleBonus: 600,
        plantStyleBonus: 950,
        bankStyleBonus: 900,
        potPowerPenalty: 1.8,
        offenseRejectFloor: -3200,
        breakSnookerBonus: 5200,
        breakBaulkBonus: 2600,
        safetyNoThreatBonus: 2400,
        safetySnookerBonus: 9500,
        safetyThreatBasePenalty: 18000,
        safetyThreatPerPotPenalty: 3000,
        safetyExposedRedPenalty: 550,
        safetyMovedBallPenalty: 650,
        safetyBaulkBonus: 900,
        safetyRailBonus: 320,
        safetyDistWeight: 2.2,
        valueNetWeight: 0,
        valueNetBlend: 0
    };

    var PARAMS = {};
    var VALUE_MODEL = null;
    var STYLE_MODE = 'steady';

    function cloneParams(src) {
        var out = {};
        for (var k in src) {
            if (Object.prototype.hasOwnProperty.call(src, k)) {
                out[k] = src[k];
            }
        }
        return out;
    }

    function applyValueModelWeightsToParams() {
        if (STYLE_MODE === 'steady' && VALUE_MODEL && Array.isArray(VALUE_MODEL.layers) && VALUE_MODEL.layers.length) {
            if (PARAMS.valueNetWeight === 0 && typeof VALUE_MODEL.valueNetWeight === 'number' && isFinite(VALUE_MODEL.valueNetWeight)) {
                PARAMS.valueNetWeight = VALUE_MODEL.valueNetWeight;
            }
            if (PARAMS.valueNetBlend === 0 && typeof VALUE_MODEL.valueNetBlend === 'number' && isFinite(VALUE_MODEL.valueNetBlend)) {
                PARAMS.valueNetBlend = VALUE_MODEL.valueNetBlend;
            }
        }
    }

    function resetParams() {
        STYLE_MODE = 'steady';
        PARAMS = cloneParams(DEFAULT_PARAMS);
        applyValueModelWeightsToParams();
        return cloneParams(PARAMS);
    }

    function setStyleMode(mode) {
        STYLE_MODE = (mode === 'aggressive') ? 'aggressive' : 'steady';
        PARAMS = cloneParams(STYLE_MODE === 'aggressive' ? AGGRESSIVE_PARAMS : DEFAULT_PARAMS);
        applyValueModelWeightsToParams();
        return STYLE_MODE;
    }

    function getStyleMode() {
        return STYLE_MODE;
    }

    function getStylePresets() {
        return {
            steady: cloneParams(DEFAULT_PARAMS),
            aggressive: cloneParams(AGGRESSIVE_PARAMS)
        };
    }

    function setParams(overrides) {
        if (!overrides || typeof overrides !== 'object') {
            return cloneParams(PARAMS);
        }
        for (var k in DEFAULT_PARAMS) {
            if (Object.prototype.hasOwnProperty.call(DEFAULT_PARAMS, k) &&
                Object.prototype.hasOwnProperty.call(overrides, k)) {
                var v = Number(overrides[k]);
                if (isFinite(v)) {
                    PARAMS[k] = v;
                }
            }
        }
        return cloneParams(PARAMS);
    }

    function getParams() {
        return cloneParams(PARAMS);
    }

    function getDefaultParams() {
        return cloneParams(DEFAULT_PARAMS);
    }

    function setValueModel(model) {
        if (!model || !Array.isArray(model.layers) || !model.layers.length) {
            VALUE_MODEL = null;
            PARAMS.valueNetWeight = DEFAULT_PARAMS.valueNetWeight;
            PARAMS.valueNetBlend = DEFAULT_PARAMS.valueNetBlend;
            return false;
        }
        VALUE_MODEL = model;
        if (typeof model.valueNetWeight === 'number' && isFinite(model.valueNetWeight)) {
            PARAMS.valueNetWeight = model.valueNetWeight;
        }
        if (typeof model.valueNetBlend === 'number' && isFinite(model.valueNetBlend)) {
            PARAMS.valueNetBlend = model.valueNetBlend;
        }
        return true;
    }

    function getValueModel() {
        return VALUE_MODEL;
    }

    resetParams();

    function bs() {
        return root.__poolGuideBreakSolver || null;
    }

    function nowMs() {
        return typeof Date.now === 'function' ? Date.now() : new Date().getTime();
    }

    function clamp(val, lo, hi) {
        return Math.max(lo, Math.min(hi, val));
    }

    function isClass(object, name) {
        if (!object) { return false; }
        if (root.egret && typeof root.egret.is === 'function' && root.egret.is(object, name)) {
            return true;
        }
        return !!(object.constructor && object.constructor.name === name);
    }

    function readVisible(node) {
        if (!node) { return false; }
        try { return node.visible; }
        catch (ignored) { return node.$visible; }
    }

    function ballUid(ball, fallbackIdx) {
        if (ball && typeof ball.ballIndex === 'number' && ball.ballIndex >= 0) {
            return ball.ballIndex;
        }
        return fallbackIdx !== undefined ? fallbackIdx : -1;
    }

    function isSnookerRed(ball) {
        if (!ball || ball.number !== 1) { return false; }
        if (root.BallPropertiesSnk && root.BallPropertiesSnk.BALL_CLASSIFICATION_REDBALL !== undefined) {
            return ball.classification === root.BallPropertiesSnk.BALL_CLASSIFICATION_REDBALL;
        }
        return ball.classification === 1;
    }

    function isSnookerColor(ball) {
        if (!ball || ball.number < 2 || ball.number > 7) { return false; }
        if (root.BallPropertiesSnk && root.BallPropertiesSnk.BALL_CLASSIFICATION_CAIBALL !== undefined) {
            return ball.classification === root.BallPropertiesSnk.BALL_CLASSIFICATION_CAIBALL;
        }
        return ball.classification === 2;
    }

    function isPhysicallyMoving(ctx) {
        if (ctx.table && ctx.table.animator && ctx.table.animator.animating) { return true; }
        if (ctx.cue && typeof ctx.cue.isMoving === 'function' && ctx.cue.isMoving()) { return true; }
        var balls = (ctx.table && ctx.table.m_cBalls) || [];
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b.state !== inPlay) { continue; }
            if (b.velocity && (Math.abs(b.velocity.x) > 1e-4 || Math.abs(b.velocity.y) > 1e-4)) {
                return true;
            }
        }
        return false;
    }

    function isStrictOwnTurn(guide, ctx) {
        var solver = bs();
        if (!solver || !solver.isOwnTurn(guide)) { return false; }
        if (root.GameModel && root.GameModel.instance && root.GameModel.instance.tableState === 10) {
            return false;
        }
        if (ctx.rules && ctx.rules._isGameEnd === true) { return false; }
        var view = ctx.view;
        if (view && view._isDispose === true) { return false; }
        if (view && view.isDispose === true) { return false; }
        if (view && Array.isArray(view._chairUsers) && view._chairUsers.length > 0) {
            var chair = Number(view._curChairId);
            var userId = root.MainUser && root.MainUser.instance ? root.MainUser.instance.id : null;
            if (isFinite(chair) && chair > 0 && view._chairUsers[chair] &&
                userId !== undefined && userId !== null &&
                String(view._chairUsers[chair].id) !== String(userId)) {
                return false;
            }
        }
        return true;
    }

    function readColorSpots(table) {
        var spots = {};
        var num;
        for (num = 2; num <= 7; num++) {
            spots[num] = {x: DEFAULT_COLOR_SPOTS[num].x, y: DEFAULT_COLOR_SPOTS[num].y};
        }
        var bp = table && table.ballProperties;
        if (bp && typeof bp.getCaiBallPosByNum === 'function') {
            for (num = 2; num <= 7; num++) {
                try {
                    var p = bp.getCaiBallPosByNum(num);
                    if (p && isFinite(p.x) && isFinite(p.y)) {
                        spots[num] = {x: Number(p.x), y: Number(p.y)};
                    }
                } catch (ignored) {}
            }
        }
        return spots;
    }

    function getBoundsRect(bounds) {
        var left = bounds.left !== undefined ? bounds.left : bounds.x;
        var top = bounds.top !== undefined ? bounds.top : bounds.y;
        var right = bounds.right !== undefined ? bounds.right : (left + bounds.width);
        var bottom = bounds.bottom !== undefined ? bounds.bottom : (top + bounds.height);
        return {left: left, right: right, top: top, bottom: bottom};
    }

    function getSnookerPocketTargets(table, lockedPockets) {
        var props = table.m_cTableProperties;
        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var pockets = (props && props.pockets) || [];
        var pRad = (props && props.pocketRadius) || 8;
        var aimPoints = (props && props.pocketAimPoints) || null;
        var diag = Math.sin(Math.PI / 3);
        var fallbacks = [
            {x: pockets[0] ? pockets[0].x + diag * pRad : bounds.left + 2, y: pockets[0] ? pockets[0].y + diag * pRad : bounds.top + 2},
            {x: pockets[1] ? pockets[1].x : 0, y: pockets[1] ? pockets[1].y + 0.9 * pRad : bounds.top + 0.6},
            {x: pockets[2] ? pockets[2].x - diag * pRad : bounds.right - 2, y: pockets[2] ? pockets[2].y + diag * pRad : bounds.top + 2},
            {x: pockets[3] ? pockets[3].x - diag * pRad : bounds.right - 2, y: pockets[3] ? pockets[3].y - diag * pRad : bounds.bottom - 2},
            {x: pockets[4] ? pockets[4].x : 0, y: pockets[4] ? pockets[4].y - 0.9 * pRad : bounds.bottom - 0.6},
            {x: pockets[5] ? pockets[5].x + diag * pRad : bounds.left + 2, y: pockets[5] ? pockets[5].y - diag * pRad : bounds.bottom - 2}
        ];
        var out = [];
        for (var pk = 0; pk < pockets.length; pk++) {
            if (lockedPockets && lockedPockets[pk]) { continue; }
            var center = pockets[pk];
            var mouth = (aimPoints && aimPoints[pk]) ? aimPoints[pk] : (fallbacks[pk] || center);
            var ex = center.x - mouth.x;
            var ey = center.y - mouth.y;
            var eLen = Math.sqrt(ex * ex + ey * ey) || 1;
            out.push({
                index: pk,
                center: center,
                mouth: {x: mouth.x, y: mouth.y},
                latX: -ey / eLen,
                latY: ex / eLen
            });
        }
        return out;
    }

    function allInPlayBalls(table, cue) {
        var solver = bs();
        var list = [];
        var balls = table.m_cBalls || [];
        for (var i = 0; i < balls.length; i++) {
            if (solver.onPlayTable(balls[i], cue)) { list.push(balls[i]); }
        }
        return list;
    }

    function segmentBlocked(ax, ay, bx, by, balls, skipA, skipB, moverRadius, tEnd) {
        var vx = bx - ax;
        var vy = by - ay;
        var lenSq = vx * vx + vy * vy;
        if (lenSq < 1e-6) { return false; }
        var maxT = tEnd !== undefined ? tEnd : 0.98;
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b === skipA || b === skipB) { continue; }
            var r = (b.radius || DEFAULT_BALL_RADIUS) + moverRadius - 0.12;
            var wx = b.position.x - ax;
            var wy = b.position.y - ay;
            var t = (wx * vx + wy * vy) / lenSq;
            if (t <= 0.02 || t >= maxT) { continue; }
            var px = ax + t * vx - b.position.x;
            var py = ay + t * vy - b.position.y;
            if (px * px + py * py < r * r) { return true; }
        }
        return false;
    }

    function canCueTouchBallAnyEdge(cx, cy, target, balls, skipBall, cueR, extraMargin) {
        if (!target || target === skipBall) { return false; }
        var tx = target.position.x;
        var ty = target.position.y;
        var dx = tx - cx;
        var dy = ty - cy;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 1e-4) { return true; }
        var ux = dx / dist;
        var uy = dy / dist;
        var px = -uy;
        var py = ux;
        var tbR = target.radius || cueR;
        var span = cueR + tbR + (extraMargin !== undefined ? extraMargin : 0.22);
        var moverR = cueR * 0.95;
        var fracs = [0, -0.22, 0.22, -0.44, 0.44, -0.64, 0.64, -0.82, 0.82, -1, 1];
        for (var i = 0; i < fracs.length; i++) {
            var lat = fracs[i] * span;
            var ax = tx + px * lat;
            var ay = ty + py * lat;
            if (!segmentBlocked(cx, cy, ax, ay, balls, skipBall, target, moverR, 0.995)) {
                return true;
            }
        }
        return false;
    }

    function evaluateSnookerShadow(cueX, cueY, oppTargets, simBalls, cueClone, cueR) {
        if (!oppTargets || !oppTargets.length) {
            return {fullSnooker: false, exposedCount: 0, minBlockerDist: 999};
        }
        var exposedCount = 0;
        var minBlockerDist = 999;
        for (var i = 0; i < oppTargets.length; i++) {
            var tb = oppTargets[i];
            if (!tb || tb === cueClone) { continue; }
            if (canCueTouchBallAnyEdge(cueX, cueY, tb, simBalls, cueClone, cueR, 0.22)) {
                exposedCount++;
            } else {
                var vx = tb.position.x - cueX;
                var vy = tb.position.y - cueY;
                var lenSq = vx * vx + vy * vy;
                if (lenSq > 1e-6) {
                    for (var j = 0; j < simBalls.length; j++) {
                        var b = simBalls[j];
                        if (!b || b === cueClone || b === tb) { continue; }
                        var wx = b.position.x - cueX;
                        var wy = b.position.y - cueY;
                        var t = (wx * vx + wy * vy) / lenSq;
                        if (t > 0.02 && t < 0.98) {
                            var bd = Math.sqrt(wx * wx + wy * wy);
                            if (bd < minBlockerDist) { minBlockerDist = bd; }
                        }
                    }
                }
            }
        }
        return {
            fullSnooker: exposedCount === 0,
            exposedCount: exposedCount,
            minBlockerDist: minBlockerDist
        };
    }

    function isGhostBallAccessible(gx, gy, ball, cue, allBalls, bounds, cueR) {
        if (bounds) {
            var margin = cueR - 0.3;
            if (gx < bounds.left + margin || gx > bounds.right - margin ||
                gy < bounds.top + margin || gy > bounds.bottom - margin) {
                return false;
            }
        }
        for (var i = 0; i < allBalls.length; i++) {
            var other = allBalls[i];
            if (!other || other === ball || other === cue) { continue; }
            var minSep = cueR + (other.radius || cueR) - 0.25;
            var dx = gx - other.position.x;
            var dy = gy - other.position.y;
            if (dx * dx + dy * dy < minSep * minSep) {
                return false;
            }
        }
        return true;
    }

    function isValidCuePlacement(table, cue, x, y, allInPlay) {
        var cueR = (cue && cue.radius) || DEFAULT_BALL_RADIUS;
        var rb = table.respotBounds;
        var isSnkDZone = !!(rb && ((root.BaseDef && root.BaseDef.isSnk) || (rb.height === 0 && rb.width > 0 && rb.x < 0)));
        if (isSnkDZone) {
            var dx = Number(rb.x) || 0;
            var dy = Number(rb.y) || 0;
            var rad = (Number(rb.width) || 23.6) - 0.05;
            if (x > dx + 1e-4) { return false; }
            var ox = x - dx;
            var oy = y - dy;
            if (ox * ox + oy * oy > rad * rad) { return false; }
        } else {
            var margin = cueR + 0.6;
            var rect = getBoundsRect(rb || table.m_cTableCollisionBounds);
            if (x < rect.left + margin || x > rect.right - margin ||
                y < rect.top + margin || y > rect.bottom - margin) {
                return false;
            }
        }
        for (var i = 0; i < allInPlay.length; i++) {
            var b = allInPlay[i];
            if (!b || b === cue) { continue; }
            var sep = cueR + (b.radius || cueR) + 0.15;
            var bx = x - b.position.x;
            var by = y - b.position.y;
            if (bx * bx + by * by < sep * sep) { return false; }
        }
        return true;
    }

    var uiState = {
        stepKey: '',
        stepSeenAt: 0,
        cooldownUntil: 0
    };

    function noteUiStep(key, now) {
        if (uiState.stepKey !== key) {
            uiState.stepKey = key;
            uiState.stepSeenAt = now;
        }
        return now - uiState.stepSeenAt;
    }

    function findActiveSnookerView() {
        var mm = root.ModuleManager;
        if (mm && mm.snkModule && mm.snkModule.snkOneVOne) {
            return mm.snkModule.snkOneVOne;
        }
        var ext = root.__poolGuideExtender;
        if (ext && typeof ext.findGuides === 'function') {
            var guides = ext.findGuides();
            for (var i = 0; i < guides.length; i++) {
                var g = guides[i];
                var vc = g && g.visualCue;
                var vw = (g && g._gameView) || (vc && vc._gameView);
                if (vw && vw.rangGanGroup) { return vw; }
            }
        }
        return null;
    }

    function stepUiFlow(options) {
        options = options || {};
        if (!options.autoSnooker) {
            uiState.stepKey = '';
            uiState.stepSeenAt = 0;
            uiState.cooldownUntil = 0;
            return null;
        }
        var now = nowMs();
        if (now < uiState.cooldownUntil) { return null; }
        var view = findActiveSnookerView();
        if (view && view.rangGanGroup && view.rangGanGroup.parent && readVisible(view.rangGanGroup) !== false) {
            if (noteUiStep('snk-ranggan', now) >= 650) {
                uiState.cooldownUntil = now + 1500;
                if (typeof view.onBtnClick === 'function' && view.queDingBtn) {
                    try { view.onBtnClick(view.queDingBtn); } catch (ignored) {}
                } else if (root.FightMessageHelper && typeof root.FightMessageHelper.sendSnkRangGan === 'function') {
                    try { root.FightMessageHelper.sendSnkRangGan(true); } catch (ignored) {}
                }
                return {action: 'ranggan-accepted', message: '斯诺克：对手犯规留斯诺克，已自动选择【让杆】让对手重打'};
            }
            return null;
        }
        uiState.stepKey = '';
        return null;
    }

    function inspectTurn(guide) {
        var solver = bs();
        if (!solver || !solver.available() || !guide) {
            return {ready: false, reason: 'physics-unavailable'};
        }
        var ctx = solver.detectContext(guide);
        if (ctx.mode !== 'snooker' || !ctx.table || !ctx.cue ||
            !ctx.table.m_cTableShape || !ctx.table.m_cTableCollisionBounds || !ctx.table.m_cTableProperties) {
            return {ready: false, reason: 'not-snooker'};
        }
        if (!isStrictOwnTurn(guide, ctx)) {
            return {ready: false, reason: 'not-own-turn'};
        }
        if ((ctx.rules && ctx.rules.isTuiQiu) || ctx.table._isTuiQiu) {
            return {ready: false, reason: 'tuiqiu-active'};
        }
        if (ctx.view && ctx.view.rangGanGroup && ctx.view.rangGanGroup.parent && readVisible(ctx.view.rangGanGroup) !== false) {
            return {ready: false, reason: 'ranggan-modal-open'};
        }
        if (isPhysicallyMoving(ctx)) {
            return {ready: false, reason: 'balls-moving'};
        }

        var pool = ctx.view && ctx.view.poolCanvas;
        var needNominate = !!(ctx.rules && ctx.rules.isNeedNominate) || !!(pool && pool.m_isCallingPockets);
        if (!needNominate) {
            if (!solver.isPowerControlEnabled(ctx.view)) {
                return {ready: false, reason: 'power-disabled'};
            }
            if (guide.visualCue && readVisible(guide.visualCue) === false) {
                return {ready: false, reason: 'cue-hidden'};
            }
            if (ctx.rules && typeof ctx.rules.takeShotAllowed === 'function' && !ctx.rules.takeShotAllowed()) {
                return {ready: false, reason: 'shot-not-allowed'};
            }
        }

        var balls = ctx.table.m_cBalls || [];
        var reds = [];
        var colors = [];
        var colorsByNum = {};
        var minColorNum = 99;
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!solver.onPlayTable(b, ctx.cue)) { continue; }
            if (isSnookerRed(b)) {
                reds.push(b);
            } else if (isSnookerColor(b)) {
                colors.push(b);
                colorsByNum[b.number] = b;
                if (b.number < minColorNum) { minColorNum = b.number; }
            }
        }
        if (reds.length === 0 && colors.length === 0) {
            return {ready: false, reason: 'no-balls'};
        }

        var rules = ctx.rules;
        var isPractice = isClass(rules, 'RulesSnkLianXi');
        var rState = (rules && typeof rules.m_nState === 'number') ? rules.m_nState : (reds.length > 0 ? 1 : 3);
        var phase = 'red';
        var targetColorNum = -1;

        if (rState === 0) {
            phase = 'break';
        } else if (rState === 2) {
            phase = 'freeColor';
            if (colors.length === 0) {
                return {ready: false, reason: 'no-colors'};
            }
        } else if (rState === 3 || reds.length === 0) {
            phase = 'endgameColor';
            var curTarget = rules && typeof rules._curCaiQiuTargetNumber === 'number' ? rules._curCaiQiuTargetNumber : 0;
            if (curTarget >= 2 && colorsByNum[curTarget]) {
                targetColorNum = curTarget;
            } else {
                targetColorNum = minColorNum < 99 ? minColorNum : -1;
            }
            if (targetColorNum < 2) {
                return {ready: false, reason: 'no-endgame-target'};
            }
        } else {
            phase = 'red';
        }

        var myLocalIdx = isPractice ? 0 : ((rules && typeof rules.m_nPlayerInTurn === 'number' && rules.m_nPlayerInTurn >= 0) ? rules.m_nPlayerInTurn : 0);
        var myBreak = 0;
        if (rules && Array.isArray(rules.danGanScoreArr) && rules.danGanScoreArr.length > myLocalIdx) {
            myBreak = Number(rules.danGanScoreArr[myLocalIdx]) || 0;
        } else if (isPractice && rules && Array.isArray(rules._playerScoreArr) && rules._playerScoreArr.length > 0) {
            myBreak = Number(rules._playerScoreArr[0]) || 0;
        }
        var scoreArr = (rules && Array.isArray(rules.playerScoreArr)) ? rules.playerScoreArr :
            ((rules && Array.isArray(rules._playerScoreArr)) ? rules._playerScoreArr : null);
        var myScore = (scoreArr && scoreArr.length > myLocalIdx) ? (Number(scoreArr[myLocalIdx]) || 0) : 0;
        var oppScore = (scoreArr && scoreArr.length > (1 - myLocalIdx)) ? (Number(scoreArr[1 - myLocalIdx]) || 0) : 0;

        var endgameSum = 0;
        if (reds.length > 0 || phase === 'freeColor') {
            endgameSum = 27;
        } else {
            for (var c = 0; c < colors.length; c++) {
                endgameSum += colors[c].number;
            }
        }

        var maxBreakPossible = myBreak;
        if (phase === 'break' || phase === 'red') {
            maxBreakPossible = myBreak + 8 * reds.length + 27;
        } else if (phase === 'freeColor') {
            maxBreakPossible = myBreak + 7 + 8 * reds.length + 27;
        } else {
            maxBreakPossible = myBreak + endgameSum;
        }
        var is147Alive = maxBreakPossible >= 147;
        var consecutiveShots = (rules && typeof rules.m_nConsecutiveTurns === 'number') ? rules.m_nConsecutiveTurns : 0;
        var lockedPockets = (rules && typeof rules.getLockPocketsArr === 'function') ? rules.getLockPocketsArr() : null;

        return {
            ready: true,
            phase: phase,
            rState: rState,
            isPractice: isPractice,
            targetColorNum: targetColorNum,
            reds: reds,
            colors: colors,
            colorsByNum: colorsByNum,
            colorSpots: readColorSpots(ctx.table),
            myBreak: myBreak,
            myScore: myScore,
            oppScore: oppScore,
            maxBreakPossible: maxBreakPossible,
            is147Alive: is147Alive,
            consecutiveShots: consecutiveShots,
            needNominate: needNominate,
            lockedPockets: lockedPockets,
            ctx: ctx,
            guide: guide
        };
    }

    function turnSignature(guide, info) {
        if (!info) { info = inspectTurn(guide); }
        if (!info || !info.ready) { return ''; }
        var ctx = info.ctx;
        var balls = (ctx.table && ctx.table.m_cBalls) || [];
        var parts = [
            'snk',
            info.phase,
            info.targetColorNum,
            ctx.cueMovable ? 1 : 0,
            info.consecutiveShots,
            info.myBreak
        ];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b) { continue; }
            parts.push(ballUid(b, i) + ':' + b.number + ':' + b.state + ':' +
                Math.round(b.position.x * 10) + ',' + Math.round(b.position.y * 10));
        }
        return parts.join('|');
    }

    function predictColorRespotPos(colorNum, spotPos, simBalls, cueClone, bounds, ballR, skipBall) {
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        function spotFree(px, py) {
            if (bounds) {
                var m = ballR + 0.05;
                if (px < bounds.left + m || px > bounds.right - m ||
                    py < bounds.top + m || py > bounds.bottom - m) {
                    return false;
                }
            }
            for (var i = 0; i < simBalls.length; i++) {
                var ob = simBalls[i];
                if (!ob || ob === skipBall || ob.state !== inPlay) { continue; }
                var minD = ballR + (ob.radius || ballR) - 0.01;
                var dx = px - ob.position.x;
                var dy = py - ob.position.y;
                if (dx * dx + dy * dy < minD * minD) { return false; }
            }
            return true;
        }
        if (!spotPos) {
            spotPos = DEFAULT_COLOR_SPOTS[colorNum] || {x: 0, y: 0};
        }
        if (spotFree(spotPos.x, spotPos.y)) {
            return {x: spotPos.x, y: spotPos.y};
        }
        var best = {x: spotPos.x, y: spotPos.y};
        var bestDistSq = Infinity;
        for (var i = 0; i < simBalls.length; i++) {
            var ob = simBalls[i];
            if (!ob || ob === skipBall || ob.state !== inPlay) { continue; }
            var rad = ballR + (ob.radius || ballR) + 0.06;
            for (var a = 0; a < 16; a++) {
                var ang = (a * Math.PI) / 8;
                var cx = ob.position.x + Math.cos(ang) * rad;
                var cy = ob.position.y + Math.sin(ang) * rad;
                if (!spotFree(cx, cy)) { continue; }
                var dSq = (cx - spotPos.x) * (cx - spotPos.x) + (cy - spotPos.y) * (cy - spotPos.y);
                if (dSq < bestDistSq) {
                    bestDistSq = dSq;
                    best = {x: cx, y: cy};
                }
            }
        }
        return best;
    }

    function cushionIndexForStraightRail(col, bounds) {
        if (!col || !col.point1 || !col.point2 || !bounds) { return -1; }
        var tol = 2.0;
        var p1 = col.point1;
        var p2 = col.point2;
        if (Math.abs(p1.y - bounds.top) < tol && Math.abs(p2.y - bounds.top) < tol && Math.abs(p2.x - p1.x) > 10) {
            return (p1.x + p2.x) * 0.5 < (bounds.left + bounds.right) * 0.5 ? 0 : 1;
        }
        if (Math.abs(p1.x - bounds.right) < tol && Math.abs(p2.x - bounds.right) < tol && Math.abs(p2.y - p1.y) > 10) {
            return 2;
        }
        if (Math.abs(p1.y - bounds.bottom) < tol && Math.abs(p2.y - bounds.bottom) < tol && Math.abs(p2.x - p1.x) > 10) {
            return (p1.x + p2.x) * 0.5 >= (bounds.left + bounds.right) * 0.5 ? 3 : 4;
        }
        if (Math.abs(p1.x - bounds.left) < tol && Math.abs(p2.x - bounds.left) < tol && Math.abs(p2.y - p1.y) > 10) {
            return 5;
        }
        return -1;
    }

    function analyzeSnookerTrajectory(sr, bounds) {
        var cols = (sr && sr.collisions) || [];
        var ballRails = {};
        var chainState = {};
        var potDetails = {};
        var firstBallUid = -1;
        var cuePreHitRails = 0;

        for (var k = 0; k < cols.length; k++) {
            var ev = cols[k];
            var cur = ev && (ev.curCollision || ev);
            if (!cur) { continue; }

            if (ev.type === 4 || (cur.pocketIndex !== undefined && cur.ball)) {
                var pBall = cur.ball;
                var pUid = ballUid(pBall, -1);
                if (pBall && pBall.number > 0 && pUid >= 0 && !potDetails[pUid]) {
                    var rails = ballRails[pUid] || [];
                    var st = chainState[pUid] || {kisses: 0, inheritedRails: 0, viaCueCarom: false};
                    potDetails[pUid] = {
                        ownRails: rails.length,
                        totalRails: rails.length + st.inheritedRails,
                        kisses: st.kisses,
                        viaCueCarom: st.viaCueCarom,
                        cuePreHitRails: cuePreHitRails
                    };
                }
                continue;
            }

            if (ev.type === 2 || (cur.ballA && cur.ballB)) {
                var bA = cur.ballA;
                var bB = cur.ballB;
                if (!bA || !bB) { continue; }
                var uA = ballUid(bA, -1);
                var uB = ballUid(bB, -1);
                if (bA.number === 0 || bB.number === 0) {
                    var objBall = bA.number === 0 ? bB : bA;
                    var objUid = bA.number === 0 ? uB : uA;
                    if (objBall.number <= 0 || objUid < 0) { continue; }
                    if (firstBallUid < 0) {
                        firstBallUid = objUid;
                        cuePreHitRails = ballRails[0] ? ballRails[0].length : 0;
                        chainState[objUid] = {kisses: 0, inheritedRails: 0, viaCueCarom: false};
                    } else if (objUid === firstBallUid) {
                        if (chainState[objUid]) { chainState[objUid].kisses += 1; }
                    } else {
                        if (!chainState[objUid]) {
                            chainState[objUid] = {kisses: 0, inheritedRails: 0, viaCueCarom: true};
                        } else {
                            chainState[objUid].kisses += 1;
                            chainState[objUid].viaCueCarom = true;
                        }
                    }
                } else if (uA >= 0 && uB >= 0) {
                    var stA = chainState[uA];
                    var stB = chainState[uB];
                    if (stA && !stB) {
                        chainState[uB] = {
                            kisses: stA.kisses + 1,
                            inheritedRails: (ballRails[uA] ? ballRails[uA].length : 0) + stA.inheritedRails,
                            viaCueCarom: stA.viaCueCarom
                        };
                        stA.kisses += 1;
                    } else if (stB && !stA) {
                        chainState[uA] = {
                            kisses: stB.kisses + 1,
                            inheritedRails: (ballRails[uB] ? ballRails[uB].length : 0) + stB.inheritedRails,
                            viaCueCarom: stB.viaCueCarom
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
                var rIdx = cushionIndexForStraightRail(cur, bounds);
                if (rIdx >= 0) {
                    var bUid = cur.ball.number === 0 ? 0 : ballUid(cur.ball, -1);
                    if (bUid >= 0) {
                        if (!ballRails[bUid]) { ballRails[bUid] = []; }
                        var arr = ballRails[bUid];
                        if (arr.length === 0 || arr[arr.length - 1] !== rIdx) {
                            arr.push(rIdx);
                        }
                    }
                }
            }
        }

        return {
            firstBallUid: firstBallUid,
            cuePreHitRails: cuePreHitRails,
            potDetails: potDetails
        };
    }

    function createFastSnookerSim(table, bounds) {
        var solver = bs();
        var sim = solver.buildSimulator(table);
        sim.setTableData(table.m_cTableProperties.pocketRadius, table.m_cTableShape, table.m_cTableProperties.pockets);
        var LB = root.LogicalBall;
        var CT = root.CollisionTest;
        var PM = root.PoolMath;
        var Tbl = root.Table;
        if (!LB || !CT || !PM || !Tbl || typeof CT.getCollision !== 'function') {
            return sim;
        }
        var simBounds = bounds || getBoundsRect(table.m_cTableCollisionBounds);
        var innerLeft = simBounds ? simBounds.left + 15.5 : -Infinity;
        var innerRight = simBounds ? simBounds.right - 15.5 : Infinity;
        var innerTop = simBounds ? simBounds.top + 18 : -Infinity;
        var innerBottom = simBounds ? simBounds.bottom - 18 : Infinity;
        var shape = sim.m_cTableShape || [];
        var slen = shape.length;
        var segMeta = [];
        for (var s = 0; s < slen; s++) {
            var p1 = shape[s];
            var p2 = shape[(s + 1) % slen];
            segMeta.push({
                p1: p1,
                p2: p2,
                minX: Math.min(p1.x, p2.x),
                maxX: Math.max(p1.x, p2.x),
                minY: Math.min(p1.y, p2.y),
                maxY: Math.max(p1.y, p2.y)
            });
        }

        var origReset = sim.resetBalls;
        var origProcess = sim.process;
        var subSteps = 0;
        var stalledFrames = 0;
        sim.resetBalls = function () {
            stalledFrames = 0;
            return origReset.apply(this, arguments);
        };
        sim.findFirstCollision = function (dt) {
            if (++subSteps > 80) { return null; }
            var balls = this.m_cBalls;
            var len = balls.length;
            var best = null;
            var t = dt;
            var inPlay = LB.nSTATE_IN_PLAY;
            var inBefore = LB.nSTATE_IN_POCKET_BEFORE;
            var inPocket = LB.nSTATE_IN_POCKET;
            var offTable = LB.nSTATE_OFF_TABLE;
            var virt = LB.BALL_CLASSIFICATION_VIRTUAL;
            var pockets = this.pockets;
            var pRad = this.pocketRadius;
            var moving = [];
            for (var m = 0; m < len; m++) {
                var bm = balls[m];
                if (bm.onTable && (bm.velocity.x !== 0 || bm.velocity.y !== 0 || bm.state === inBefore)) {
                    moving.push(bm);
                }
            }
            for (var mi = 0; mi < moving.length; mi++) {
                var e = moving[mi];
                var g = CT.getCollision(0, null);
                var curT = t;
                if (e.state === inPlay) {
                    for (var f = 0; f < len; f++) {
                        var bf = balls[f];
                        if (bf === e || bf.state !== inPlay) { continue; }
                        if ((bf.velocity.x !== 0 || bf.velocity.y !== 0 || bf.state === inBefore) && bf.ballIndex < e.ballIndex) {
                            continue;
                        }
                        var hb = PM.ballBallCollisionTime(e, bf, curT);
                        if (curT > hb) {
                            var bA = e.ballIndex < bf.ballIndex ? e : bf;
                            var bB = bA === e ? bf : e;
                            var cx = bA.velocity.x - bB.velocity.x;
                            var cy = bA.velocity.y - bB.velocity.y;
                            g.reset(CT.TYPE_BALLBALL, [bA, bB, hb, Math.sqrt(cx * cx + cy * cy)]);
                            curT = hb;
                        }
                    }
                }
                var er = e.radius + 0.05;
                var ex0 = e.position.x;
                var ey0 = e.position.y;
                var ex1 = ex0 + e.velocity.x * curT;
                var ey1 = ey0 + e.velocity.y * curT;
                var minX = (ex0 < ex1 ? ex0 : ex1) - er;
                var maxX = (ex0 > ex1 ? ex0 : ex1) + er;
                var minY = (ey0 < ey1 ? ey0 : ey1) - er;
                var maxY = (ey0 > ey1 ? ey0 : ey1) + er;
                var strictlyInterior = (e.state === inPlay &&
                    minX > innerLeft && maxX < innerRight &&
                    minY > innerTop && maxY < innerBottom);
                if (!strictlyInterior) {
                    if ((e.state === inPlay || e.state === inBefore) && e.classification !== virt) {
                        for (var p = 0; p < pockets.length; p++) {
                            var dx = pockets[p].x - ex0;
                            var dy = pockets[p].y - ey0;
                            var d = Math.sqrt(dx * dx + dy * dy);
                            var hit = false;
                            if (pRad > d) {
                                e.state = inBefore;
                                e.velocity.add(dx * (Tbl.nBALL_TOWARDS_POCKET_SPEED || 120) * curT, dy * (Tbl.nBALL_TOWARDS_POCKET_SPEED || 120) * curT);
                                hit = true;
                            }
                            if (d < e.radius || (e.state === inBefore && d > 1.5 * pRad)) {
                                e.state = inPocket;
                                e.inPocketTime = root.egret ? root.egret.getTimer() : 0;
                                e.enterPocketIndex = p;
                                this.m_cShotResults.ballPocketed(CT.getCollision(CT.TYPE_BALLPOCKET, [e, p, 0, e.velocity.length]));
                                hit = true;
                            }
                            if (hit) { break; }
                        }
                    }
                    for (var k = 0; k < slen; k++) {
                        var sm = segMeta[k];
                        if (sm.maxX < minX || sm.minX > maxX || sm.maxY < minY || sm.minY > maxY) { continue; }
                        var hl = PM.ballLineCollisionTime(e, sm.p1, sm.p2, curT);
                        if (curT > hl) { g.reset(CT.TYPE_BALLLINE, [e, sm.p1, sm.p2, hl, e.velocity.length]); curT = hl; }
                        var hp = PM.ballPointCollisionTime(e, sm.p1, curT);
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
                    if (best) { CT.pushCollision(best); }
                    best = g;
                    t = best.time;
                }
            }
            return best;
        };
        sim.process = function (dt) {
            subSteps = 0;
            var res = origProcess.call(this, dt);
            if (subSteps > 80 && ++stalledFrames > 10) {
                return false;
            }
            return res;
        };
        return sim;
    }

    function runSnookerSim(ctx, cand, bounds, sharedSim, simOpts) {
        var solver = bs();
        var table = ctx.table;
        var sim = sharedSim || createFastSnookerSim(table, bounds);
        sim.m_cShotResults.clear();
        sim.setBalls(table.m_cBalls, null, 0, false);
        solver.syncClonedBallMasses(sim, table.m_cBalls);
        sim.resetBalls();

        var cueClone = sim.m_cBalls[0];
        var initPos = {};
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        for (var i = 0; i < sim.m_cBalls.length; i++) {
            var sb = sim.m_cBalls[i];
            if (sb && sb.number > 0 && sb.state === inPlay) {
                var u = ballUid(sb, i);
                initPos[u] = {x: sb.position.x, y: sb.position.y};
            }
        }
        if (cand.moveCue && ctx.cueMovable) {
            var pos = solver.clampCuePosition(table, cueClone, cand.cueX, cand.cueY);
            cueClone.position.init(solver.truncate(pos.x), solver.truncate(pos.y));
        }

        var angle = solver.truncate(cand.angle);
        var power = solver.truncate(cand.power);
        var ex = solver.truncate(solver.clampSpin(cand.englishX || 0, ctx.maxSpin));
        var ey = solver.truncate(solver.clampSpin(cand.englishY || 0, ctx.maxSpin));
        root.Table.calculateShot(cueClone, power, angle, ex, ey);

        var sr = sim.m_cShotResults;
        var maxSteps = (simOpts && simOpts.forbidPots) ? 1800 : MAX_SIM_STEPS;
        var earlyInvalid = false;
        var cueScratched = false;
        var checkedFirst = false;
        var checkedPockets = 0;
        var earlyColorPots = 0;
        var stillMoving = true;
        for (var step = 0; step < maxSteps; step++) {
            stillMoving = sim.process(DT);
            if (cueClone.state !== inPlay) {
                earlyInvalid = true;
                cueScratched = true;
                break;
            }
            if (simOpts) {
                if (!checkedFirst && sr && sr.firstCollision) {
                    checkedFirst = true;
                    var fcNum = sr.firstCollision.number;
                    if ((simOpts.phase === 'red' || simOpts.phase === 'break') && fcNum !== 1) {
                        earlyInvalid = true;
                        break;
                    }
                    if (simOpts.phase === 'freeColor' && (fcNum < 2 || fcNum > 7)) {
                        earlyInvalid = true;
                        break;
                    }
                    if (simOpts.phase === 'endgameColor' && fcNum !== simOpts.targetColorNum) {
                        earlyInvalid = true;
                        break;
                    }
                }
                if (sr && sr.pocketCollisions && sr.pocketCollisions.length > checkedPockets) {
                    while (checkedPockets < sr.pocketCollisions.length) {
                        var pcEarly = sr.pocketCollisions[checkedPockets++];
                        var pbEarly = pcEarly && pcEarly.ball;
                        if (!pbEarly) { continue; }
                        if (pbEarly === cueClone || pbEarly.number === 0) {
                            earlyInvalid = true;
                            cueScratched = true;
                            break;
                        }
                        if (simOpts.forbidPots) {
                            earlyInvalid = true;
                            break;
                        }
                        if ((simOpts.phase === 'red' || simOpts.phase === 'break') && pbEarly.number >= 2) {
                            earlyInvalid = true;
                            break;
                        }
                        if (simOpts.phase === 'freeColor' || simOpts.phase === 'endgameColor') {
                            if (pbEarly.number === 1) {
                                earlyInvalid = true;
                                break;
                            }
                            if (simOpts.phase === 'endgameColor' && pbEarly.number !== simOpts.targetColorNum) {
                                earlyInvalid = true;
                                break;
                            }
                            earlyColorPots++;
                            if (earlyColorPots > 1 || (sr.firstCollision && pbEarly.number !== sr.firstCollision.number)) {
                                earlyInvalid = true;
                                break;
                            }
                        }
                    }
                    if (earlyInvalid) { break; }
                }
            }
            if (!stillMoving) { break; }
        }
        if (earlyInvalid) {
            return {
                earlyInvalid: true,
                cuePotted: cueScratched,
                sr: sr,
                stillMoving: false,
                pottedReds: [],
                pottedColors: [],
                simBalls: [],
                initPos: initPos
            };
        }
        var cuePotted = !!(sr && typeof sr.isBallPocketed === 'function' && sr.isBallPocketed(cueClone)) ||
            (cueClone.state !== inPlay);
        var pottedReds = [];
        var pottedColors = [];
        var simBalls = [];
        var movedBallsCount = 0;
        var sumBallDisplacement = 0;

        var pocketCols = (sr && sr.pocketCollisions) || [];
        var pocketIndexByUid = {};
        for (var pc = 0; pc < pocketCols.length; pc++) {
            var col = pocketCols[pc];
            if (!col || !col.ball) { continue; }
            var cUid = ballUid(col.ball, -1);
            if (cUid >= 0) {
                pocketIndexByUid[cUid] = solver.resolvePocketIndex(table, col, col.ball);
            }
        }

        for (var k = 0; k < sim.m_cBalls.length; k++) {
            var b = sim.m_cBalls[k];
            if (!b) { continue; }
            var uid = ballUid(b, k);
            if (b !== cueClone && b.number > 0) {
                var wasPotted = (sr && typeof sr.isBallPocketed === 'function' && sr.isBallPocketed(b)) ||
                    (initPos[uid] && b.state !== inPlay);
                if (wasPotted) {
                    var pkIdx = pocketIndexByUid[uid] !== undefined ? pocketIndexByUid[uid] : solver.resolvePocketIndex(table, null, b);
                    if (b.number === 1) {
                        pottedReds.push({uid: uid, number: 1, ball: b, pocketIndex: pkIdx});
                    } else if (b.number >= 2 && b.number <= 7) {
                        pottedColors.push({uid: uid, number: b.number, ball: b, pocketIndex: pkIdx});
                    }
                } else if (b.state === inPlay && initPos[uid]) {
                    var dx = b.position.x - initPos[uid].x;
                    var dy = b.position.y - initPos[uid].y;
                    var disp = Math.sqrt(dx * dx + dy * dy);
                    sumBallDisplacement += disp;
                    if (disp > 3.5) {
                        movedBallsCount++;
                    }
                }
            }
            if (b === cueClone || b.state === inPlay) {
                simBalls.push(b);
            }
        }

        return {
            sim: sim,
            sr: sr,
            cueClone: cueClone,
            simBalls: simBalls,
            initPos: initPos,
            cuePotted: cuePotted,
            stillMoving: stillMoving,
            pottedReds: pottedReds,
            pottedColors: pottedColors,
            movedBallsCount: movedBallsCount,
            sumBallDisplacement: sumBallDisplacement,
            traj: analyzeSnookerTrajectory(sr, bounds),
            angle: angle,
            power: power,
            englishX: ex,
            englishY: ey,
            cueX: cueClone.position.x,
            cueY: cueClone.position.y
        };
    }

    function isJawBlockedApproach(ballX, ballY, pk, ux, uy, distBP) {
        if (pk.index === 1 || pk.index === 4) {
            return (distBP >= 18 && Math.abs(uy) <= 0.34) || (distBP >= 10 && Math.abs(uy) <= 0.24);
        }
        var sx = pk.center.x >= 0 ? 1 : -1;
        var sy = pk.center.y >= 0 ? 1 : -1;
        if (distBP >= 16 && (ux * sx < -0.12 || uy * sy < -0.12)) {
            return true;
        }
        return false;
    }

    function countBallOpenPockets(ball, skipBall, balls, pocketTargets, bounds, cueR, minCosCut) {
        var tbR = ball.radius || cueR;
        var sep = cueR + tbR;
        var openCount = 0;
        var bestDist = Infinity;
        for (var p = 0; p < pocketTargets.length; p++) {
            var pk = pocketTargets[p];
            var bx = pk.mouth.x - ball.position.x;
            var by = pk.mouth.y - ball.position.y;
            var distBP = Math.sqrt(bx * bx + by * by);
            if (distBP < 0.5) { continue; }
            var ux = bx / distBP;
            var uy = by / distBP;
            if (isJawBlockedApproach(ball.position.x, ball.position.y, pk, ux, uy, distBP)) { continue; }
            var gx = ball.position.x - ux * sep;
            var gy = ball.position.y - uy * sep;
            if (!isGhostBallAccessible(gx, gy, ball, skipBall, balls, bounds, cueR)) { continue; }
            if (segmentBlocked(ball.position.x, ball.position.y, pk.mouth.x, pk.mouth.y, balls, ball, skipBall, tbR * 0.96)) {
                continue;
            }
            if (minCosCut !== undefined && minCosCut > 0) {
                var vx = skipBall ? gx - skipBall.position.x : 0;
                var vy = skipBall ? gy - skipBall.position.y : 0;
                var vd = Math.sqrt(vx * vx + vy * vy);
                if (skipBall && vd > 0.5 && (vx / vd) * ux + (vy / vd) * uy < minCosCut) {
                    continue;
                }
            }
            openCount++;
            if (distBP < bestDist) { bestDist = distBP; }
        }
        return {openCount: openCount, bestDist: bestDist};
    }

    function isBallClustered(ball, balls, cue, radiusScale) {
        var r = ball.radius || DEFAULT_BALL_RADIUS;
        var thresh = r * (radiusScale || PARAMS.clusterPackScale);
        var threshSq = thresh * thresh;
        for (var i = 0; i < balls.length; i++) {
            var other = balls[i];
            if (!other || other === ball || other === cue) { continue; }
            var dx = other.position.x - ball.position.x;
            var dy = other.position.y - ball.position.y;
            if (dx * dx + dy * dy <= threshSq) { return true; }
        }
        return false;
    }

    var POST_BLACK_ZONES = [
        {x: 102, y: -30},
        {x: 102, y: 30},
        {x: 84, y: -26},
        {x: 84, y: 26}
    ];

    function analyzeRedPack(info, allBalls, pocketTargets, bounds, cueR) {
        var openBlackZoneReds = 0;
        var playableBlackReds = 0;
        var clusteredReds = 0;
        var totalReds = 0;
        var clusteredSumX = 0;
        var clusteredSumY = 0;
        var openRedUids = {};
        var blackZoneOpenRedUids = {};
        var playableBlackRedUids = {};
        var redsBlockingBlackUids = {};
        var redsBlockingBlack = 0;
        var clusteredRedUids = {};
        var cueBall = info && info.ctx ? info.ctx.cue : null;
        var blackBall = null;
        for (var bi = 0; bi < allBalls.length; bi++) {
            if (allBalls[bi] && allBalls[bi].number === 7) {
                blackBall = allBalls[bi];
                break;
            }
        }
        var bPos = blackBall ? blackBall.position :
            predictColorRespotPos(7, (info && info.colorSpots && info.colorSpots[7]) || DEFAULT_COLOR_SPOTS[7], allBalls, cueBall, bounds, cueR, null);
        for (var i = 0; i < allBalls.length; i++) {
            var b = allBalls[i];
            if (!b || !isSnookerRed(b)) { continue; }
            totalReds++;
            var uid = ballUid(b, i);
            var stats = countBallOpenPockets(b, cueBall, allBalls, pocketTargets, bounds, cueR, 0);
            var clusteredTight = isBallClustered(b, allBalls, cueBall, PARAMS.clusterTightScale);
            if (stats.openCount > 0) {
                openRedUids[uid] = true;
                if (b.position.x > 38) {
                    openBlackZoneReds++;
                    blackZoneOpenRedUids[uid] = true;
                }
                if (b.position.x > 22 && !clusteredTight) {
                    var canFromZone = false;
                    for (var z = 0; z < POST_BLACK_ZONES.length; z++) {
                        var zp = POST_BLACK_ZONES[z];
                        var zPot = scoreDirectPotFromPoint(zp.x, zp.y, b, cueBall, allBalls, cueBall, pocketTargets, bounds, cueR, {minCosCut: 0.30});
                        if (zPot.score >= 900) {
                            canFromZone = true;
                            break;
                        }
                    }
                    if (canFromZone) {
                        playableBlackReds++;
                        playableBlackRedUids[uid] = true;
                    }
                }
            }
            if (stats.openCount === 0 && isBallClustered(b, allBalls, cueBall, PARAMS.clusterPackScale)) {
                clusteredReds++;
                clusteredRedUids[uid] = true;
                clusteredSumX += b.position.x;
                clusteredSumY += b.position.y;
            }
            var dbx = b.position.x - bPos.x;
            var dby = b.position.y - bPos.y;
            if (Math.sqrt(dbx * dbx + dby * dby) < 36 && b.position.x > 70) {
                redsBlockingBlack++;
                redsBlockingBlackUids[uid] = true;
            }
        }
        var remainingPackReds = Math.max(0, totalReds - playableBlackReds);
        var needKBall = (playableBlackReds <= 2 && remainingPackReds > 0) || clusteredReds >= 3;
        var urgentKBall = playableBlackReds <= 1 && remainingPackReds > 0;
        return {
            totalReds: totalReds,
            openBlackZoneReds: openBlackZoneReds,
            playableBlackReds: playableBlackReds,
            clusteredReds: clusteredReds,
            redsBlockingBlack: redsBlockingBlack,
            needKBall: needKBall,
            urgentKBall: urgentKBall,
            clusterCenter: clusteredReds > 0 ?
                {x: clusteredSumX / clusteredReds, y: clusteredSumY / clusteredReds} :
                {x: 78, y: 0},
            openRedUids: openRedUids,
            blackZoneOpenRedUids: blackZoneOpenRedUids,
            playableBlackRedUids: playableBlackRedUids,
            redsBlockingBlackUids: redsBlockingBlackUids,
            clusteredRedUids: clusteredRedUids
        };
    }

    function scoreDirectPotFromPoint(px, py, targetBall, skipBall, simBalls, cueClone, pocketTargets, bounds, cueR, options) {
        options = options || {};
        if (!targetBall) { return {score: -4000, pocketIndex: -1, cosCut: 0, dist: 999}; }
        var tbR = targetBall.radius || cueR;
        var sep = cueR + tbR;
        var bestScore = -4000;
        var bestPk = -1;
        var bestCos = 0;
        var bestDist = 999;
        var minCosCut = options.minCosCut !== undefined ? options.minCosCut : 0.25;

        for (var p = 0; p < pocketTargets.length; p++) {
            var pk = pocketTargets[p];
            if (options.preferredPockets && options.preferredPockets.indexOf(pk.index) < 0) { continue; }
            var bx = pk.mouth.x - targetBall.position.x;
            var by = pk.mouth.y - targetBall.position.y;
            var distBP = Math.sqrt(bx * bx + by * by);
            if (distBP < 0.5) { continue; }
            var ux = bx / distBP;
            var uy = by / distBP;
            if (isJawBlockedApproach(targetBall.position.x, targetBall.position.y, pk, ux, uy, distBP)) { continue; }
            var gx = targetBall.position.x - ux * sep;
            var gy = targetBall.position.y - uy * sep;
            if (!isGhostBallAccessible(gx, gy, targetBall, skipBall, simBalls, bounds, cueR)) { continue; }
            if (segmentBlocked(targetBall.position.x, targetBall.position.y, pk.mouth.x, pk.mouth.y, simBalls, targetBall, skipBall, tbR * 0.96)) {
                continue;
            }
            if (segmentBlocked(px, py, gx, gy, simBalls, targetBall, skipBall, cueR * 0.96)) {
                continue;
            }
            var dx = gx - px;
            var dy = gy - py;
            var distCG = Math.sqrt(dx * dx + dy * dy);
            if (distCG < 0.5) { continue; }
            var cosCut = (dx / distCG) * ux + (dy / distCG) * uy;
            if (cosCut < minCosCut) { continue; }

            var cutPts = cosCut >= 0.99 ? PARAMS.cutStraightScore :
                (cosCut >= 0.78 ? PARAMS.cutIdealScore :
                    (cosCut >= 0.50 ? PARAMS.cutMidFloor + ((cosCut - 0.50) / 0.28) * (PARAMS.cutIdealScore - PARAMS.cutMidFloor) :
                        PARAMS.cutThinFloor + ((cosCut - 0.25) / 0.25) * (PARAMS.cutMidFloor - PARAMS.cutThinFloor)));
            var sc = PARAMS.directBaseScore + cutPts - distCG * PARAMS.directDistCGWeight - distBP * PARAMS.directDistBPWeight;
            if (options.idealCosMin !== undefined && options.idealCosMax !== undefined &&
                cosCut >= options.idealCosMin && cosCut <= options.idealCosMax) {
                sc += PARAMS.idealCosBonus;
            }
            if (distCG < 11) { sc -= (11 - distCG) * 55; }
            if (sc > bestScore) {
                bestScore = sc;
                bestPk = pk.index;
                bestCos = cosCut;
                bestDist = distCG;
            }
        }
        return {score: bestScore, pocketIndex: bestPk, cosCut: bestCos, dist: bestDist};
    }

    function isPointNearRailOrJaw(px, py, bounds, pocketTargets, cueR) {
        var pen = 0;
        if (bounds) {
            var m = cueR + 1.4;
            if (px < bounds.left + m || px > bounds.right - m || py < bounds.top + m || py > bounds.bottom - m) {
                pen += PARAMS.cueRailPenalty;
            }
        }
        for (var p = 0; p < pocketTargets.length; p++) {
            var pk = pocketTargets[p];
            var dx = px - pk.center.x;
            var dy = py - pk.center.y;
            if (dx * dx + dy * dy < (cueR + 10.5) * (cueR + 10.5)) {
                pen += PARAMS.cueJawPenalty;
                break;
            }
        }
        return pen;
    }

    function evaluateOpponentThreat(cueX, cueY, oppTargets, simBalls, cueClone, pocketTargets, bounds, cueR) {
        var bestScore = -4000;
        var potCount = 0;
        var hasDirectCut = false;
        if (!oppTargets || !oppTargets.length) {
            return {potCount: 0, bestScore: -4000, hasDirectCut: false};
        }
        for (var i = 0; i < oppTargets.length; i++) {
            var res = scoreDirectPotFromPoint(cueX, cueY, oppTargets[i], cueClone, simBalls, cueClone, pocketTargets, bounds, cueR, {minCosCut: 0.08});
            if (res.pocketIndex >= 0) {
                potCount++;
                hasDirectCut = true;
                if (res.score > bestScore) { bestScore = res.score; }
            }
        }
        // Also scan simple opponent 2-ball plants (when reds touch or nearly line up into a pocket)
        if (oppTargets.length >= 2 && oppTargets[0] && isSnookerRed(oppTargets[0])) {
            var sep = cueR * 2;
            var maxPlantDistSq = (cueR * 12) * (cueR * 12);
            for (var a = 0; a < oppTargets.length; a++) {
                var tA = oppTargets[a];
                if (!tA || tA === cueClone) { continue; }
                for (var b = 0; b < oppTargets.length; b++) {
                    if (a === b) { continue; }
                    var tB = oppTargets[b];
                    if (!tB || tB === cueClone) { continue; }
                    var abx = tB.position.x - tA.position.x;
                    var aby = tB.position.y - tA.position.y;
                    var distABSq = abx * abx + aby * aby;
                    if (distABSq > maxPlantDistSq || distABSq < 1) { continue; }
                    var distAB = Math.sqrt(distABSq);
                    var uxAB = abx / distAB;
                    var uyAB = aby / distAB;
                    for (var p = 0; p < pocketTargets.length; p++) {
                        var pk = pocketTargets[p];
                        var bx = pk.mouth.x - tB.position.x;
                        var by = pk.mouth.y - tB.position.y;
                        var dBP = Math.sqrt(bx * bx + by * by);
                        if (dBP < 0.5) { continue; }
                        var uxP = bx / dBP;
                        var uyP = by / dBP;
                        if (uxAB * uxP + uyAB * uyP < 0.62) { continue; }
                        if (segmentBlocked(tB.position.x, tB.position.y, pk.mouth.x, pk.mouth.y, simBalls, tB, tA, cueR * 0.94)) { continue; }
                        var gAx = tA.position.x - uxAB * sep;
                        var gAy = tA.position.y - uyAB * sep;
                        var cx = gAx - cueX;
                        var cy = gAy - cueY;
                        var dCG = Math.sqrt(cx * cx + cy * cy);
                        if (dCG < 0.5) { continue; }
                        if ((cx / dCG) * uxAB + (cy / dCG) * uyAB < 0.25) { continue; }
                        if (segmentBlocked(cueX, cueY, gAx, gAy, simBalls, cueClone, tA, cueR * 0.94)) { continue; }
                        potCount++;
                        var pScore = 950 - dCG * 3.5 - dBP * 3.5;
                        if (pScore > bestScore) { bestScore = pScore; }
                    }
                }
            }
        }
        return {potCount: potCount, bestScore: bestScore, hasDirectCut: hasDirectCut};
    }

    function isOpponentSnookered(cueX, cueY, oppTargets, simBalls, cueClone, ballR) {
        return evaluateSnookerShadow(cueX, cueY, oppTargets, simBalls, cueClone, ballR).fullSnooker;
    }

    function evaluateOpponentBestPot(cueX, cueY, oppTargets, simBalls, cueClone, pocketTargets, bounds, cueR) {
        return evaluateOpponentThreat(cueX, cueY, oppTargets, simBalls, cueClone, pocketTargets, bounds, cueR).bestScore;
    }

    function pushUniqueCand(list, seen, cand) {
        var key = [
            cand.moveCue ? Math.round(cand.cueX * 10) : 'C',
            cand.moveCue ? Math.round(cand.cueY * 10) : 'C',
            Math.round(cand.angle * 10000),
            Math.round(cand.power),
            Math.round((cand.englishX || 0) * 20),
            Math.round((cand.englishY || 0) * 20)
        ].join('|');
        if (seen[key]) { return false; }
        seen[key] = true;
        list.push(cand);
        return true;
    }

    function addCand(list, seen, origin, angle, power, ex, ey, maxP, meta) {
        var solver = bs();
        var minP = Math.max(18, maxP * 0.06);
        return pushUniqueCand(list, seen, {
            cueX: origin.x,
            cueY: origin.y,
            moveCue: !!origin.moveCue,
            angle: angle,
            power: clamp(power, minP, maxP),
            englishX: solver ? solver.clampSpin(ex) : (ex || 0),
            englishY: solver ? solver.clampSpin(ey) : (ey || 0),
            intent: (meta && meta.intent) || 'direct',
            targetBall: (meta && meta.targetBall !== undefined) ? meta.targetBall : -1,
            targetPocket: (meta && meta.targetPocket !== undefined) ? meta.targetPocket : -1
        });
    }

    function buildCueOrigins(info, targets, allBalls, pocketTargets, bounds) {
        var ctx = info.ctx;
        var cue = ctx.cue;
        var table = ctx.table;
        var cueR = cue.radius || DEFAULT_BALL_RADIUS;
        var origins = [];
        if (!ctx.cueMovable) {
            origins.push({x: cue.position.x, y: cue.position.y, moveCue: false});
            return origins;
        }
        var rb = table.respotBounds;
        var isSnkDZone = !!(rb && ((root.BaseDef && root.BaseDef.isSnk) || (rb.height === 0 && rb.width > 0 && rb.x < 0)));
        if (isSnkDZone) {
            var dx = Number(rb.x) || -73.174;
            var dy = Number(rb.y) || 0;
            var rad = (Number(rb.width) || 23.6) - 0.1;
            var presets = [
                {x: cue.position.x, y: cue.position.y},
                {x: dx - 0.5, y: dy},
                {x: dx - 0.5, y: dy + rad * 0.48},
                {x: dx - 0.5, y: dy - rad * 0.48},
                {x: dx - 0.5, y: dy + rad * 0.88},
                {x: dx - 0.5, y: dy - rad * 0.88},
                {x: dx - rad * 0.45, y: dy + rad * 0.65},
                {x: dx - rad * 0.45, y: dy - rad * 0.65},
                {x: dx - rad * 0.85, y: dy}
            ];
            for (var p = 0; p < presets.length; p++) {
                var pos = bs().clampCuePosition(table, cue, presets[p].x, presets[p].y);
                if (isValidCuePlacement(table, cue, pos.x, pos.y, allBalls)) {
                    origins.push({x: pos.x, y: pos.y, moveCue: true});
                }
            }
            if (origins.length === 0) {
                origins.push({x: cue.position.x, y: cue.position.y, moveCue: true});
            }
            return origins;
        }

        // Full-table ball in hand
        origins.push({x: cue.position.x, y: cue.position.y, moveCue: false});
        var sep = cueR * 2;
        for (var t = 0; t < targets.length && origins.length < 8; t++) {
            var tb = targets[t];
            for (var k = 0; k < pocketTargets.length && origins.length < 8; k++) {
                var pk = pocketTargets[k];
                var bx = pk.mouth.x - tb.position.x;
                var by = pk.mouth.y - tb.position.y;
                var distBP = Math.sqrt(bx * bx + by * by);
                if (distBP < 1) { continue; }
                var ux = bx / distBP;
                var uy = by / distBP;
                if (segmentBlocked(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y, allBalls, tb, cue, cueR * 0.95)) {
                    continue;
                }
                var gx = tb.position.x - ux * sep;
                var gy = tb.position.y - uy * sep;
                var candX = gx - ux * 28;
                var candY = gy - uy * 28;
                var clamped = bs().clampCuePosition(table, cue, candX, candY);
                if (isValidCuePlacement(table, cue, clamped.x, clamped.y, allBalls) &&
                    !segmentBlocked(clamped.x, clamped.y, gx, gy, allBalls, tb, cue, cueR * 0.95)) {
                    origins.push({x: clamped.x, y: clamped.y, moveCue: true});
                    break;
                }
            }
        }
        return origins;
    }

    function solveBreak(info, bounds, pocketTargets, allBalls) {
        var ctx = info.ctx;
        var table = ctx.table;
        var cue = ctx.cue;
        var solver = bs();
        var cueR = cue.radius || DEFAULT_BALL_RADIUS;
        var maxP = ctx.maxPower;
        var ms = ctx.maxSpin || 1;
        var reds = info.reds;
        if (!reds || !reds.length) { return null; }

        var topWing = reds[0];
        var botWing = reds[0];
        for (var i = 1; i < reds.length; i++) {
            if (reds[i].position.y < topWing.position.y) { topWing = reds[i]; }
            if (reds[i].position.y > botWing.position.y) { botWing = reds[i]; }
        }
        var rb = table.respotBounds;
        var dx = (rb && isFinite(rb.x)) ? Number(rb.x) : -73.174;
        var dy = (rb && isFinite(rb.y)) ? Number(rb.y) : 0;
        var dSpots = [
            {x: dx - 1.2, y: dy + 19.5},
            {x: dx - 1.2, y: dy - 19.5},
            {x: dx - 3.5, y: dy + 15.5},
            {x: dx - 3.5, y: dy - 15.5}
        ];

        var cands = [];
        var seen = {};
        var powers = [maxP * 0.68, maxP * 0.78, maxP * 0.86, maxP * 0.94];
        var offScales = [1.70, 1.80, 1.88];
        for (var s = 0; s < dSpots.length; s++) {
            var pos = solver.clampCuePosition(table, cue, dSpots[s].x, dSpots[s].y);
            if (!isValidCuePlacement(table, cue, pos.x, pos.y, allBalls)) { continue; }
            var wings = pos.y >= 0 ? [[botWing, 1], [topWing, -1]] : [[topWing, -1], [botWing, 1]];
            for (var w = 0; w < wings.length; w++) {
                var wing = wings[w][0];
                var sign = wings[w][1];
                for (var o = 0; o < offScales.length; o++) {
                    var tx = wing.position.x + 0.3 * cueR;
                    var ty = wing.position.y + sign * offScales[o] * cueR;
                    var ang = Math.atan2(ty - pos.y, tx - pos.x);
                    if (Math.cos(ang) <= 0.04) { continue; }
                    for (var p = 0; p < powers.length; p++) {
                        addCand(cands, seen, {x: pos.x, y: pos.y, moveCue: ctx.cueMovable}, ang, powers[p], sign * 0.55 * ms, 0.25 * ms, maxP, {intent: 'breakSafety'});
                        if (p === 1) {
                            addCand(cands, seen, {x: pos.x, y: pos.y, moveCue: ctx.cueMovable}, ang, powers[p], 0, 0, maxP, {intent: 'breakSafety'});
                        }
                    }
                }
            }
        }

        var sharedSim = createFastSnookerSim(table, bounds);
        var best = null;
        for (var c = 0; c < cands.length; c++) {
            var cand = cands[c];
            var simRes = runSnookerSim(ctx, cand, bounds, sharedSim, {phase: 'break', forbidPots: false});
            if (simRes.earlyInvalid) { continue; }
            var sr = simRes.sr;
            if (!sr || !sr.firstCollision || sr.firstCollision.number !== 1) { continue; }
            if (simRes.cuePotted || simRes.pottedColors.length > 0) { continue; }
            var deg = ((180 * simRes.angle / Math.PI) % 360 + 360) % 360;
            if (deg > 90 && deg < 270) { continue; }

            var simReds = [];
            for (var b = 0; b < simRes.simBalls.length; b++) {
                if (isSnookerRed(simRes.simBalls[b])) { simReds.push(simRes.simBalls[b]); }
            }
            var shadow = evaluateSnookerShadow(simRes.cueX, simRes.cueY, simReds, simRes.simBalls, simRes.cueClone, cueR);
            var threat = evaluateOpponentThreat(simRes.cueX, simRes.cueY, simReds, simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
            var snookeredOpp = shadow.fullSnooker;

            var score = 0;
            if (simRes.movedBallsCount >= 5 || simRes.sumBallDisplacement > 95) {
                score -= 15000;
            }
            if (snookeredOpp) { score += PARAMS.breakSnookerBonus; }
            if (threat.potCount > 0) {
                score -= 12000 + threat.potCount * 2200 + Math.max(0, threat.bestScore) * 2.2;
            } else {
                score += 2200;
            }
            if (simRes.cueX < -68) { score += PARAMS.breakBaulkBonus; }
            else if (simRes.cueX < -35) { score += 900; }
            else { score -= 2800; }
            if (simRes.cueX < -114) { score += 450; }
            score -= simRes.movedBallsCount * 260;
            score -= isPointNearRailOrJaw(simRes.cueX, simRes.cueY, bounds, pocketTargets, cueR) * 0.5;
            if (simRes.pottedReds.length === 1 && simRes.movedBallsCount <= 4) {
                score += 1200;
            }

            if (!best || score > best.score) {
                best = {
                    ok: true,
                    kind: 'snooker',
                    phase: 'break',
                    intent: 'breakSafety',
                    isSafety: simRes.pottedReds.length === 0,
                    snookeredOpp: snookeredOpp,
                    cueX: cand.cueX,
                    cueY: cand.cueY,
                    moveCue: cand.moveCue,
                    angle: simRes.angle,
                    power: simRes.power,
                    powerPct: Math.round(simRes.power / maxP * 100),
                    englishX: simRes.englishX,
                    englishY: simRes.englishY,
                    potted: simRes.pottedReds,
                    movedBallsCount: simRes.movedBallsCount,
                    is147Alive: info.is147Alive,
                    myBreak: info.myBreak,
                    score: score
                };
            }
        }
        return best;
    }

    function mirrorPocketTargets(pocketTargets, bounds, cueR) {
        var wallL = bounds.left + cueR;
        var wallR = bounds.right - cueR;
        var wallT = bounds.top + cueR;
        var wallB = bounds.bottom - cueR;
        var out = [];
        for (var p = 0; p < pocketTargets.length; p++) {
            var pk = pocketTargets[p];
            var mx = pk.mouth.x;
            var my = pk.mouth.y;
            out.push({pk: pk, railX: null, railY: wallT, side: 'top', mirror: {x: mx, y: 2 * wallT - my}});
            out.push({pk: pk, railX: null, railY: wallB, side: 'bottom', mirror: {x: mx, y: 2 * wallB - my}});
            out.push({pk: pk, railX: wallL, railY: null, side: 'left', mirror: {x: 2 * wallL - mx, y: my}});
            out.push({pk: pk, railX: wallR, railY: null, side: 'right', mirror: {x: 2 * wallR - mx, y: my}});
        }
        return out;
    }

    function railHitPoint(ax, ay, bx, by, mSpec, bounds, cueR) {
        var t;
        var hx;
        var hy;
        if (mSpec.railY !== null) {
            var dy = by - ay;
            if (Math.abs(dy) < 1e-4) { return null; }
            t = (mSpec.railY - ay) / dy;
            if (t <= 0.05 || t >= 0.95) { return null; }
            hx = ax + t * (bx - ax);
            hy = mSpec.railY;
            if (hx < bounds.left + 14 || hx > bounds.right - 14) { return null; }
            if (Math.abs(hx) < 11) { return null; } // Skip side pocket jaws
            return {x: hx, y: hy};
        }
        var dx = bx - ax;
        if (Math.abs(dx) < 1e-4) { return null; }
        t = (mSpec.railX - ax) / dx;
        if (t <= 0.05 || t >= 0.95) { return null; }
        hx = mSpec.railX;
        hy = ay + t * (by - ay);
        if (hy < bounds.top + 14 || hy > bounds.bottom - 14) { return null; }
        return {x: hx, y: hy};
    }

    function buildOffensiveCandidates(info, origins, allBalls, pocketTargets, bounds, packMeta) {
        var ctx = info.ctx;
        var cue = ctx.cue;
        var cueR = cue.radius || DEFAULT_BALL_RADIUS;
        var sep = cueR * 2;
        var maxP = ctx.maxPower;
        var ms = ctx.maxSpin || 1;
        var list = [];
        var seen = {};
        var directList = [];
        var kBallList = [];
        var plantList = [];
        var bankList = [];

        function addDirectSpinSet(targetArr, origin, ang, distCG, distBP, ballNum, pkIdx, isBlackBreakout, lightMode) {
            var baseP = clamp(maxP * (0.20 + (distCG + distBP) * 0.0020), maxP * 0.22, maxP * 0.72);
            var lowP = clamp(baseP * 0.78, maxP * 0.18, maxP * 0.56);
            var highP = clamp(baseP * 1.25, maxP * 0.34, maxP * 0.84);
            var meta = {intent: 'direct', targetBall: ballNum, targetPocket: pkIdx};
            if (info.phase === 'red') {
                addCand(targetArr, seen, origin, ang, baseP, 0, 0, maxP, meta);
                addCand(targetArr, seen, origin, ang, lowP, 0, 0.45 * ms, maxP, meta);
                addCand(targetArr, seen, origin, ang, baseP, 0, -0.55 * ms, maxP, meta);
                addCand(targetArr, seen, origin, ang, baseP, 0, 0.78 * ms, maxP, meta);
                addCand(targetArr, seen, origin, ang, highP, 0, -0.85 * ms, maxP, meta);
                if (!lightMode) {
                    addCand(targetArr, seen, origin, ang, highP, 0, 0.92 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, maxP * 0.88, 0, 0.98 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, maxP * 0.94, 0, 1.0 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, maxP * 0.86, 0, -0.95 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, 0.48 * ms, 0, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, -0.48 * ms, 0, maxP, meta);
                }
                return;
            }
            if (info.phase === 'freeColor') {
                if (ballNum === 7) {
                    var bPowers = [maxP * 0.26, maxP * 0.40, maxP * 0.56, maxP * 0.72, maxP * 0.85];
                    addCand(targetArr, seen, origin, ang, bPowers[1], 0, 0, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[2], 0, 0.25 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[1], 0, -0.55 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[2], 0, -0.85 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[2], 0, 0.70 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[3], 0, 0.90 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[0], 0, 0, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[2], 0.55 * ms, 0.2 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[2], -0.55 * ms, 0.2 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, bPowers[3], 0, -0.75 * ms, maxP, meta);
                    if (isBlackBreakout) {
                        var kbMeta = {intent: 'kBall', targetBall: ballNum, targetPocket: pkIdx};
                        var kbPowers = [maxP * 0.64, maxP * 0.78, maxP * 0.90, maxP * 0.97];
                        var kbSpins = lightMode ?
                            [[0, 0], [0, 0.96 * ms], [0, -0.96 * ms], [0.65 * ms, -0.60 * ms]] :
                            [[0, 0], [0, 0.96 * ms], [0, -0.96 * ms], [0.70 * ms, -0.70 * ms], [-0.70 * ms, -0.70 * ms], [0.70 * ms, 0.75 * ms], [-0.70 * ms, 0.75 * ms]];
                        for (var kp = 0; kp < kbPowers.length; kp++) {
                            if (lightMode && kp === 0) { continue; }
                            for (var ks = 0; ks < kbSpins.length; ks++) {
                                addCand(kBallList, seen, origin, ang, kbPowers[kp], kbSpins[ks][0], kbSpins[ks][1], maxP, kbMeta);
                            }
                        }
                    }
                } else if (ballNum === 6 || ballNum === 5) {
                    addCand(targetArr, seen, origin, ang, lowP, 0, 0, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, 0, 0, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, 0, -0.65 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, 0, 0.75 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, highP, 0, -0.80 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, 0.50 * ms, 0, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, -0.50 * ms, 0, maxP, meta);
                    if (isBlackBreakout) {
                        var altKbMeta = {intent: 'kBall', targetBall: ballNum, targetPocket: pkIdx};
                        addCand(kBallList, seen, origin, ang, maxP * 0.78, 0, -0.80 * ms, maxP, altKbMeta);
                        addCand(kBallList, seen, origin, ang, maxP * 0.90, 0, -0.92 * ms, maxP, altKbMeta);
                        addCand(kBallList, seen, origin, ang, maxP * 0.86, 0, 0.85 * ms, maxP, altKbMeta);
                        addCand(kBallList, seen, origin, ang, maxP * 0.94, 0, 0.96 * ms, maxP, altKbMeta);
                    }
                } else {
                    addCand(targetArr, seen, origin, ang, lowP, 0, 0, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, 0, -0.55 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, baseP, 0, 0.65 * ms, maxP, meta);
                    addCand(targetArr, seen, origin, ang, highP, 0, 0, maxP, meta);
                }
                return;
            }
            // Endgame color 2..7
            var endPowers = [lowP, baseP, highP];
            var endSpins = [
                [0, 0], [0, -0.70 * ms], [0, 0.75 * ms], [0, -0.35 * ms], [0, 0.40 * ms],
                [0.55 * ms, 0], [-0.55 * ms, 0], [0.55 * ms, -0.5 * ms], [-0.55 * ms, -0.5 * ms]
            ];
            for (var ep = 0; ep < endPowers.length; ep++) {
                for (var es = 0; es < endSpins.length; es++) {
                    if (ep === 2 && es > 4) { continue; }
                    addCand(targetArr, seen, origin, ang, endPowers[ep], endSpins[es][0], endSpins[es][1], maxP, meta);
                }
            }
        }

        for (var oi = 0; oi < origins.length; oi++) {
            var origin = origins[oi];
            var geomShots = [];
            var targets = info.phase === 'red' ? info.reds :
                (info.phase === 'freeColor' ? info.colors : [info.colorsByNum[info.targetColorNum]]);

            for (var ti = 0; ti < targets.length; ti++) {
                var tb = targets[ti];
                if (!tb) { continue; }
                var tbR = tb.radius || cueR;
                var pairSep = cueR + tbR;
                var tbUid = ballUid(tb, -1);
                for (var p = 0; p < pocketTargets.length; p++) {
                    var pk = pocketTargets[p];
                    var bx = pk.mouth.x - tb.position.x;
                    var by = pk.mouth.y - tb.position.y;
                    var distBP = Math.sqrt(bx * bx + by * by);
                    if (distBP < 0.5) { continue; }
                    var ux = bx / distBP;
                    var uy = by / distBP;
                    if (isJawBlockedApproach(tb.position.x, tb.position.y, pk, ux, uy, distBP)) { continue; }
                    var gx = tb.position.x - ux * pairSep;
                    var gy = tb.position.y - uy * pairSep;
                    if (!isGhostBallAccessible(gx, gy, tb, cue, allBalls, bounds, cueR)) { continue; }
                    if (segmentBlocked(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y, allBalls, tb, cue, tbR * 0.96)) {
                        continue;
                    }
                    if (segmentBlocked(origin.x, origin.y, gx, gy, allBalls, tb, cue, cueR * 0.96)) {
                        continue;
                    }
                    var dx = gx - origin.x;
                    var dy = gy - origin.y;
                    var distCG = Math.sqrt(dx * dx + dy * dy);
                    if (distCG < 0.5) { continue; }
                    var cosCut = (dx / distCG) * ux + (dy / distCG) * uy;
                    if (cosCut < 0.24) { continue; }

                    var gScore = cosCut * PARAMS.geomCosWeight - distCG * PARAMS.geomDistCGWeight - distBP * PARAMS.geomDistBPWeight;
                    if (info.phase === 'red') {
                        if (packMeta.redsBlockingBlackUids && packMeta.redsBlockingBlackUids[tbUid]) {
                            gScore += PARAMS.geomBlockingBlackBonus;
                        } else if (packMeta.playableBlackRedUids && packMeta.playableBlackRedUids[tbUid]) {
                            gScore += PARAMS.geomPlayableBlackRedBonus;
                        } else if (tb.position.x > 42) {
                            gScore += 450;
                        } else if (tb.position.x < -30) {
                            gScore -= PARAMS.geomBaulkRedPenalty;
                        }
                        if (tb.position.x > 22 && origin.x > 55 && Math.abs(origin.y) < 42) {
                            gScore += 450;
                        }
                    } else if (info.phase === 'freeColor') {
                        gScore += tb.number * PARAMS.geomColorValueScale;
                    }
                    geomShots.push({
                        origin: origin,
                        ball: tb,
                        pk: pk,
                        ux: ux,
                        uy: uy,
                        gx: gx,
                        gy: gy,
                        distCG: distCG,
                        distBP: distBP,
                        cosCut: cosCut,
                        gScore: gScore
                    });
                }
            }
            geomShots.sort(function (a, b) { return b.gScore - a.gScore; });

            if (info.phase === 'red') {
                var limitRed = oi === 0 ? 12 : 4;
                for (var g1 = 0; g1 < geomShots.length && g1 < limitRed; g1++) {
                    var sh = geomShots[g1];
                    var ang = Math.atan2(sh.gy - origin.y, sh.gx - origin.x);
                    addDirectSpinSet(directList, origin, ang, sh.distCG, sh.distBP, sh.ball.number, sh.pk.index, false, g1 >= 5 || oi > 0);
                    if (oi === 0 && g1 < 4) {
                        var redThroats = [-0.8, 0.8];
                        var rPerpX = -sh.uy;
                        var rPerpY = sh.ux;
                        var rSep = cueR + (sh.ball.radius || cueR);
                        for (var rti = 0; rti < redThroats.length; rti++) {
                            var rmx = sh.pk.mouth.x + rPerpX * redThroats[rti];
                            var rmy = sh.pk.mouth.y + rPerpY * redThroats[rti];
                            var rbx = rmx - sh.ball.position.x;
                            var rby = rmy - sh.ball.position.y;
                            var rbd = Math.sqrt(rbx * rbx + rby * rby);
                            if (rbd < 0.5) { continue; }
                            var rgx = sh.ball.position.x - (rbx / rbd) * rSep;
                            var rgy = sh.ball.position.y - (rby / rbd) * rSep;
                            if (!isGhostBallAccessible(rgx, rgy, sh.ball, cue, allBalls, bounds, cueR)) { continue; }
                            if (segmentBlocked(origin.x, origin.y, rgx, rgy, allBalls, sh.ball, cue, cueR * 0.96)) { continue; }
                            var rAng = Math.atan2(rgy - origin.y, rgx - origin.x);
                            addDirectSpinSet(directList, origin, rAng, sh.distCG, sh.distBP, sh.ball.number, sh.pk.index, false, true);
                        }
                    }
                }
            } else if (info.phase === 'freeColor') {
                var perColorCount = {};
                var breakoutNeeded = info.reds.length > 0 && !!packMeta.needKBall;
                var blackHasDirect = false;
                for (var g2 = 0; g2 < geomShots.length; g2++) {
                    if (geomShots[g2].ball.number === 7) { blackHasDirect = true; break; }
                }
                for (var g3 = 0; g3 < geomShots.length; g3++) {
                    var sh3 = geomShots[g3];
                    var cNum = sh3.ball.number;
                    var cap = cNum === 7 ? 2 : (cNum >= 5 ? 2 : 1);
                    perColorCount[cNum] = (perColorCount[cNum] || 0) + 1;
                    if (perColorCount[cNum] > cap) { continue; }
                    var ang3 = Math.atan2(sh3.gy - origin.y, sh3.gx - origin.x);
                    var doBreakout = breakoutNeeded && (cNum === 7 || (!blackHasDirect && (cNum === 6 || cNum === 5)));
                    addDirectSpinSet(directList, origin, ang3, sh3.distCG, sh3.distBP, cNum, sh3.pk.index, doBreakout, false);
                    if (doBreakout && cNum === 7 && perColorCount[7] === 1 && oi === 0) {
                        var kbThroats = [-1.05, -0.55, 0.55, 1.05];
                        var kPerpX = -sh3.uy;
                        var kPerpY = sh3.ux;
                        var kSep = cueR + (sh3.ball.radius || cueR);
                        for (var kti = 0; kti < kbThroats.length; kti++) {
                            var kmx = sh3.pk.mouth.x + kPerpX * kbThroats[kti];
                            var kmy = sh3.pk.mouth.y + kPerpY * kbThroats[kti];
                            var kbx = kmx - sh3.ball.position.x;
                            var kby = kmy - sh3.ball.position.y;
                            var kbd = Math.sqrt(kbx * kbx + kby * kby);
                            if (kbd < 0.5) { continue; }
                            var kgx = sh3.ball.position.x - (kbx / kbd) * kSep;
                            var kgy = sh3.ball.position.y - (kby / kbd) * kSep;
                            if (!isGhostBallAccessible(kgx, kgy, sh3.ball, cue, allBalls, bounds, cueR)) { continue; }
                            if (segmentBlocked(origin.x, origin.y, kgx, kgy, allBalls, sh3.ball, cue, cueR * 0.96)) { continue; }
                            var kAng = Math.atan2(kgy - origin.y, kgx - origin.x);
                            addDirectSpinSet(directList, origin, kAng, sh3.distCG, sh3.distBP, 7, sh3.pk.index, true, Math.abs(kbThroats[kti]) > 0.8);
                        }
                    }
                }
            } else {
                for (var g4 = 0; g4 < geomShots.length && g4 < 3; g4++) {
                    var sh4 = geomShots[g4];
                    var ang4 = Math.atan2(sh4.gy - origin.y, sh4.gx - origin.x);
                    addDirectSpinSet(directList, origin, ang4, sh4.distCG, sh4.distBP, sh4.ball.number, sh4.pk.index, false, false);
                }
            }
        }

        // Simple 2-Red Plants (Combos & touching clusters) during 'red' phase
        if (info.phase === 'red' && info.reds.length >= 2) {
            var plantOrigin = origins[0];
            var plantCands = [];
            for (var ia = 0; ia < info.reds.length; ia++) {
                var rA = info.reds[ia];
                for (var ib = 0; ib < info.reds.length; ib++) {
                    if (ia === ib) { continue; }
                    var rB = info.reds[ib];
                    var abx = rB.position.x - rA.position.x;
                    var aby = rB.position.y - rA.position.y;
                    var distAB = Math.sqrt(abx * abx + aby * aby);
                    if (distAB < sep * 0.88 || distAB > cueR * 14) { continue; }
                    for (var pkIdx = 0; pkIdx < pocketTargets.length; pkIdx++) {
                        var ppk = pocketTargets[pkIdx];
                        var bpx = ppk.mouth.x - rB.position.x;
                        var bpy = ppk.mouth.y - rB.position.y;
                        var distBP2 = Math.sqrt(bpx * bpx + bpy * bpy);
                        if (distBP2 < 1) { continue; }
                        var bux = bpx / distBP2;
                        var buy = bpy / distBP2;
                        if (isJawBlockedApproach(rB.position.x, rB.position.y, ppk, bux, buy, distBP2)) { continue; }
                        var isTouching = distAB <= sep * 1.18;
                        var axu, ayu, alignCos, gBx, gBy;
                        if (isTouching) {
                            axu = abx / distAB;
                            ayu = aby / distAB;
                            alignCos = axu * bux + ayu * buy;
                            if (alignCos < 0.62) { continue; }
                            gBx = rB.position.x;
                            gBy = rB.position.y;
                        } else {
                            gBx = rB.position.x - bux * sep;
                            gBy = rB.position.y - buy * sep;
                            var a2gx = gBx - rA.position.x;
                            var a2gy = gBy - rA.position.y;
                            var dA2G = Math.sqrt(a2gx * a2gx + a2gy * a2gy);
                            if (dA2G < 0.2) { continue; }
                            alignCos = (a2gx / dA2G) * bux + (a2gy / dA2G) * buy;
                            if (alignCos < 0.58) { continue; }
                            axu = a2gx / dA2G;
                            ayu = a2gy / dA2G;
                            if (segmentBlocked(rA.position.x, rA.position.y, gBx, gBy, allBalls, rA, rB, cueR * 0.94)) { continue; }
                        }
                        var gAx = rA.position.x - axu * sep;
                        var gAy = rA.position.y - ayu * sep;
                        if (segmentBlocked(rB.position.x, rB.position.y, ppk.mouth.x, ppk.mouth.y, allBalls, rB, cue, cueR * 0.94)) { continue; }
                        if (segmentBlocked(plantOrigin.x, plantOrigin.y, gAx, gAy, allBalls, rA, cue, cueR * 0.92)) { continue; }
                        var caX = gAx - plantOrigin.x;
                        var caY = gAy - plantOrigin.y;
                        var dCA = Math.sqrt(caX * caX + caY * caY);
                        if (dCA < 0.5) { continue; }
                        var caUx = caX / dCA;
                        var caUy = caY / dCA;
                        var cutA = caUx * axu + caUy * ayu;
                        if (cutA < 0.26) { continue; }
                        // Relax ghost overlap for touching clusters unless another ball obstructs ahead of impact plane
                        var ghostBlockedAhead = false;
                        for (var oi2 = 0; oi2 < allBalls.length; oi2++) {
                            var ob = allBalls[oi2];
                            if (!ob || ob === rA || ob === rB || ob === cue) { continue; }
                            var odx = ob.position.x - gAx;
                            var ody = ob.position.y - gAy;
                            var oDistSq = odx * odx + ody * ody;
                            var minSepPlant = cueR + (ob.radius || cueR) - 0.85;
                            if (oDistSq < minSepPlant * minSepPlant && (odx * caUx + ody * caUy) < cueR * 0.35) {
                                ghostBlockedAhead = true;
                                break;
                            }
                        }
                        if (ghostBlockedAhead) { continue; }
                        plantCands.push({
                            ang: Math.atan2(caY, caX),
                            score: alignCos * 760 + cutA * 520 - distAB * 6 - dCA * 2.8 - distBP2 * 2.2,
                            pkIndex: ppk.index
                        });
                    }
                }
            }
            plantCands.sort(function (a, b) { return b.score - a.score; });
            var plantTweaks = [0, -0.007, 0.007, -0.014, 0.014];
            var plantPowers = [maxP * 0.32, maxP * 0.48, maxP * 0.64];
            for (var pc = 0; pc < plantCands.length && pc < 8; pc++) {
                var pl = plantCands[pc];
                var ptCount = pc < 4 ? plantTweaks.length : 3;
                for (var pt = 0; pt < ptCount; pt++) {
                    var pAng = pl.ang + plantTweaks[pt];
                    for (var pp = 0; pp < plantPowers.length; pp++) {
                        addCand(plantList, seen, plantOrigin, pAng, plantPowers[pp], 0, 0, maxP, {intent: 'plant', targetBall: 1, targetPocket: pl.pkIndex});
                    }
                }
            }
        }

        // Simple 1-Rail Banks
        var bankOrigin = origins[0];
        var mirrored = mirrorPocketTargets(pocketTargets, bounds, cueR);
        var bankTargets = info.phase === 'red' ? info.reds :
            (info.phase === 'freeColor' ? info.colors : [info.colorsByNum[info.targetColorNum]]);
        var bankCands = [];
        for (var bi = 0; bi < bankTargets.length; bi++) {
            var bObj = bankTargets[bi];
            if (!bObj) { continue; }
            for (var mi = 0; mi < mirrored.length; mi++) {
                var mSpec = mirrored[mi];
                var hit = railHitPoint(bObj.position.x, bObj.position.y, mSpec.mirror.x, mSpec.mirror.y, mSpec, bounds, cueR);
                if (!hit) { continue; }
                var bx2 = hit.x - bObj.position.x;
                var by2 = hit.y - bObj.position.y;
                var dB2 = Math.sqrt(bx2 * bx2 + by2 * by2);
                if (dB2 < 1) { continue; }
                var ux2 = bx2 / dB2;
                var uy2 = by2 / dB2;
                var rpx = mSpec.pk.mouth.x - hit.x;
                var rpy = mSpec.pk.mouth.y - hit.y;
                var dRailToPocket = Math.sqrt(rpx * rpx + rpy * rpy);
                if (dRailToPocket < 1) { continue; }
                if (isJawBlockedApproach(hit.x, hit.y, mSpec.pk, rpx / dRailToPocket, rpy / dRailToPocket, dRailToPocket)) { continue; }
                var gx2 = bObj.position.x - ux2 * sep;
                var gy2 = bObj.position.y - uy2 * sep;
                if (!isGhostBallAccessible(gx2, gy2, bObj, cue, allBalls, bounds, cueR)) { continue; }
                if (segmentBlocked(bObj.position.x, bObj.position.y, hit.x, hit.y, allBalls, bObj, cue, cueR * 0.94)) { continue; }
                if (segmentBlocked(hit.x, hit.y, mSpec.pk.mouth.x, mSpec.pk.mouth.y, allBalls, bObj, cue, cueR * 0.94)) { continue; }
                if (segmentBlocked(bankOrigin.x, bankOrigin.y, gx2, gy2, allBalls, bObj, cue, cueR * 0.94)) { continue; }
                var dx2 = gx2 - bankOrigin.x;
                var dy2 = gy2 - bankOrigin.y;
                var dC2 = Math.sqrt(dx2 * dx2 + dy2 * dy2);
                if (dC2 < 0.5) { continue; }
                var cosCut2 = (dx2 / dC2) * ux2 + (dy2 / dC2) * uy2;
                if (cosCut2 < 0.35) { continue; }
                bankCands.push({
                    ang: Math.atan2(dy2, dx2),
                    ballNum: bObj.number,
                    pkIndex: mSpec.pk.index,
                    totalDist: dB2 + dRailToPocket,
                    score: cosCut2 * 700 - dC2 * 2.5 - dB2 * 3.0 - dRailToPocket * 2.4 + (info.phase === 'freeColor' ? bObj.number * 260 : 0)
                });
            }
        }
        bankCands.sort(function (a, b) { return b.score - a.score; });
        var noDirect = directList.length === 0;
        var bankCap = noDirect ? 10 : 3;
        var bankOffsets = noDirect ? [0, -0.014, 0.014, -0.028, 0.028, -0.048, 0.048] : [0, -0.014, 0.014];
        var bankPowers = noDirect ? [maxP * 0.36, maxP * 0.52, maxP * 0.68] : [maxP * 0.44, maxP * 0.64];
        for (var bc = 0; bc < bankCands.length && bc < bankCap; bc++) {
            var bk = bankCands[bc];
            for (var bo = 0; bo < bankOffsets.length; bo++) {
                var bAng = bk.ang + bankOffsets[bo];
                for (var bp = 0; bp < bankPowers.length; bp++) {
                    addCand(bankList, seen, bankOrigin, bAng, bankPowers[bp], 0, 0, maxP, {intent: 'bank', targetBall: bk.ballNum, targetPocket: bk.pkIndex});
                }
                if (bc < 4 && bk.totalDist > 115) {
                    addCand(bankList, seen, bankOrigin, bAng, maxP * 0.78, 0, 0, maxP, {intent: 'bank', targetBall: bk.ballNum, targetPocket: bk.pkIndex});
                }
            }
        }

        // Interleave direct, K-ball, and plants first; keep 1-rail banks strictly after all non-bank candidates
        var dIdx = 0;
        var kIdx = 0;
        var pIdx = 0;
        var bIdx = 0;
        while (dIdx < directList.length && dIdx < 24) {
            list.push(directList[dIdx++]);
        }
        while (dIdx < directList.length || kIdx < kBallList.length || pIdx < plantList.length) {
            for (var kk = 0; kk < 6 && kIdx < kBallList.length; kk++) { list.push(kBallList[kIdx++]); }
            for (var pp2 = 0; pp2 < 4 && pIdx < plantList.length; pp2++) { list.push(plantList[pIdx++]); }
            for (var dd2 = 0; dd2 < 4 && dIdx < directList.length; dd2++) { list.push(directList[dIdx++]); }
        }
        while (bIdx < bankList.length) {
            list.push(bankList[bIdx++]);
        }
        return list;
    }

    function scorePositionForColor(px, py, colorBall, simBalls, cueClone, pocketTargets, bounds, cueR) {
        if (!colorBall) { return {score: -4500, pocketIndex: -1}; }
        var res = scoreDirectPotFromPoint(px, py, colorBall, cueClone, simBalls, cueClone, pocketTargets, bounds, cueR, {
            minCosCut: 0.42,
            idealCosMin: 0.80,
            idealCosMax: 0.98
        });
        if (res.score < 0) {
            return {score: -4500, pocketIndex: -1};
        }
        var sc = res.score;
        if (res.dist >= 16 && res.dist <= 70) { sc += PARAMS.colorIdealDistBonus; }
        else if (res.dist > 95) { sc -= (res.dist - 95) * 4.5; }
        sc -= isPointNearRailOrJaw(px, py, bounds, pocketTargets, cueR);
        return {score: sc, pocketIndex: res.pocketIndex, cosCut: res.cosCut, dist: res.dist};
    }

    function countPlayableAfterShot(simReds, cueBall, simBalls, pocketTargets, bounds, cueR, initPos) {
        var playable = 0;
        var movedPack = 0;
        for (var i = 0; i < simReds.length; i++) {
            var b = simReds[i];
            if (!b) { continue; }
            if (initPos) {
                var u = ballUid(b, -1);
                var ip = initPos[u];
                if (ip) {
                    var mx = b.position.x - ip.x;
                    var my = b.position.y - ip.y;
                    if (mx * mx + my * my > 9) { movedPack++; }
                }
            }
            if (b.position.x <= 22 || isBallClustered(b, simBalls, cueBall, PARAMS.clusterTightScale)) { continue; }
            var st = countBallOpenPockets(b, cueBall, simBalls, pocketTargets, bounds, cueR, 0);
            if (st.openCount <= 0) { continue; }
            for (var z = 0; z < POST_BLACK_ZONES.length; z++) {
                var zp = POST_BLACK_ZONES[z];
                var zPot = scoreDirectPotFromPoint(zp.x, zp.y, b, cueBall, simBalls, cueBall, pocketTargets, bounds, cueR, {minCosCut: 0.30});
                if (zPot.score >= 900) {
                    playable++;
                    break;
                }
            }
        }
        return {playableBlackReds: playable, movedPack: movedPack};
    }

    function evaluatePotCandidate(info, cand, simRes, bounds, pocketTargets, packMeta, fallbackBucket) {
        if (!simRes || simRes.earlyInvalid) { return null; }
        var sr = simRes.sr;
        if (!sr || !sr.firstCollision || simRes.cuePotted || simRes.stillMoving) { return null; }
        var cueR = (info.ctx.cue && info.ctx.cue.radius) || DEFAULT_BALL_RADIUS;
        var powerPct = Math.round(simRes.power / info.ctx.maxPower * 100);
        var fc = sr.firstCollision;
        var traj = simRes.traj;
        var primaryPot = null;
        var extraPenalty = 0;
        var isMultiRed = false;

        if (info.phase === 'red') {
            if (fc.number !== 1 || simRes.pottedColors.length > 0 || simRes.pottedReds.length === 0) {
                return null;
            }
            if (simRes.pottedReds.length > 1) {
                if (!fallbackBucket) { return null; }
                isMultiRed = true;
                extraPenalty -= 6500 * (simRes.pottedReds.length - 1);
            }
            primaryPot = simRes.pottedReds[0];
        } else if (info.phase === 'freeColor') {
            if (fc.number < 2 || fc.number > 7 || simRes.pottedReds.length > 0 || simRes.pottedColors.length !== 1) {
                return null;
            }
            if (simRes.pottedColors[0].number !== fc.number) { return null; }
            primaryPot = simRes.pottedColors[0];
        } else {
            if (fc.number !== info.targetColorNum || simRes.pottedReds.length > 0 || simRes.pottedColors.length !== 1) {
                return null;
            }
            if (simRes.pottedColors[0].number !== info.targetColorNum) { return null; }
            primaryPot = simRes.pottedColors[0];
        }

        var pd = (traj && traj.potDetails && traj.potDetails[primaryPot.uid]) || {
            ownRails: 0, totalRails: 0, kisses: 0, viaCueCarom: false, cuePreHitRails: 0
        };
        var shotStyle = null;
        if (pd.viaCueCarom) { return null; }
        if (pd.cuePreHitRails === 0 && pd.totalRails === 0 && pd.kisses === 0) {
            shotStyle = 'direct';
        } else if (info.phase === 'red' && cand.intent !== 'bank' && pd.cuePreHitRails === 0 && pd.totalRails <= 1 && pd.kisses >= 1 && pd.kisses <= 3 &&
            simRes.pottedReds.length === 1 && powerPct <= 78) {
            shotStyle = 'plant';
        } else if (pd.cuePreHitRails === 0 && pd.ownRails === 1 && pd.totalRails <= 2 && pd.kisses <= 1 && powerPct <= 82) {
            shotStyle = 'bank';
        } else if (!isMultiRed) {
            return null;
        } else {
            shotStyle = 'plant';
        }

        // Gather simBalls and sim colors map
        var simColorsByNum = {};
        var simReds = [];
        for (var i = 0; i < simRes.simBalls.length; i++) {
            var b = simRes.simBalls[i];
            if (!b || b === simRes.cueClone) { continue; }
            if (isSnookerRed(b)) { simReds.push(b); }
            else if (isSnookerColor(b)) { simColorsByNum[b.number] = b; }
        }

        var cueX = simRes.cueX;
        var cueY = simRes.cueY;
        var posScore = 0;
        var posTargetNum = -1;
        var liberatedReds = 0;

        if (info.phase === 'red') {
            var blackPos = scorePositionForColor(cueX, cueY, simColorsByNum[7], simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
            var pinkPos = scorePositionForColor(cueX, cueY, simColorsByNum[6], simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
            var bluePos = scorePositionForColor(cueX, cueY, simColorsByNum[5], simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
            var bestAlt = Math.max(
                pinkPos.score >= 0 ? (0.85 * pinkPos.score + (info.is147Alive ? PARAMS.redToPink147Bonus : PARAMS.redToPinkNormalBonus)) : -3500,
                bluePos.score >= 0 ? (0.72 * bluePos.score + PARAMS.redToBlueBonus) : -3800
            );
            if (blackPos.score >= 0) {
                posScore = blackPos.score + (info.is147Alive ? PARAMS.redToBlack147Bonus : PARAMS.redToBlackNormalBonus);
                posTargetNum = 7;
                if (simReds.length > 0 && packMeta.needKBall) {
                    var b7 = simColorsByNum[7];
                    if (b7) {
                        var cl = packMeta.clusterCenter || {x: 78, y: 0};
                        var ccx = b7.position.x - cueX;
                        var ccy = b7.position.y - cueY;
                        var ccd = Math.sqrt(ccx * ccx + ccy * ccy);
                        var kcx = cl.x - b7.position.x;
                        var kcy = cl.y - b7.position.y;
                        var kcd = Math.sqrt(kcx * kcx + kcy * kcy);
                        if (cueX > 65 && Math.abs(cueY) > 12 && Math.abs(cueY) < 48) {
                            posScore += PARAMS.redKBallZonePrimeBonus;
                        } else if (cueX > 55 && Math.abs(cueY) < 52 && ccd > 1 && kcd > 1) {
                            posScore += PARAMS.redKBallZoneSubBonus;
                        }
                    }
                    if (simRes.movedBallsCount >= 2) {
                        var redAfter = countPlayableAfterShot(simReds, simRes.cueClone, simRes.simBalls, pocketTargets, bounds, cueR, simRes.initPos);
                        var redGain = Math.max(0, redAfter.playableBlackReds - packMeta.playableBlackReds);
                        if (redGain > 0) {
                            liberatedReds = redGain;
                            posScore += redGain * PARAMS.redLiberatedBonus;
                        }
                    }
                } else if (simReds.length === 0 && blackPos.cosCut >= 0.72 && blackPos.cosCut <= 0.94) {
                    posScore += 420;
                }
            } else {
                posScore = bestAlt;
                posTargetNum = pinkPos.score >= bluePos.score ? 6 : 5;
                if (simRes.movedBallsCount >= 5) {
                    posScore -= PARAMS.redExcessScatterPenalty;
                }
            }
        } else if (info.phase === 'freeColor') {
            var cNum = primaryPot.number;
            // Respot the potted color back onto the table before scoring next red or endgame yellow
            var respotPt = predictColorRespotPos(cNum, info.colorSpots[cNum], simRes.simBalls, simRes.cueClone, bounds, cueR, primaryPot.ball);
            primaryPot.ball.state = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
            primaryPot.ball.position.init(respotPt.x, respotPt.y);
            simRes.simBalls.push(primaryPot.ball);

            var colorBase = cNum * PARAMS.colorPointWeight +
                (cNum === 7 ? (info.is147Alive ? PARAMS.black147Bonus : PARAMS.blackNormalBonus) :
                    (cNum === 6 ? PARAMS.pinkBonus : 0));
            if (simReds.length > 0) {
                var bestNextRed = -8000;
                for (var r = 0; r < simReds.length; r++) {
                    var srBall = simReds[r];
                    var rPot = scoreDirectPotFromPoint(cueX, cueY, srBall, simRes.cueClone, simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
                    if (rPot.score >= 0) {
                        var redVal = rPot.score + (srBall.position.x > 40 ? 550 : (srBall.position.x < -25 ? -350 : 100));
                        if (redVal > bestNextRed) { bestNextRed = redVal; }
                    }
                }
                if (bestNextRed < 0) {
                    posScore = colorBase - PARAMS.noNextRedPenalty - isPointNearRailOrJaw(cueX, cueY, bounds, pocketTargets, cueR);
                } else {
                    posScore = colorBase + bestNextRed - isPointNearRailOrJaw(cueX, cueY, bounds, pocketTargets, cueR);
                    if (packMeta.needKBall) {
                        var afterColorStats = countPlayableAfterShot(simReds, simRes.cueClone, simRes.simBalls, pocketTargets, bounds, cueR, simRes.initPos);
                        var gainedPlayable = Math.max(0, afterColorStats.playableBlackReds - packMeta.playableBlackReds);
                        liberatedReds = gainedPlayable;
                        posScore += gainedPlayable * (packMeta.urgentKBall ? PARAMS.kBallUrgentGainWeight : PARAMS.kBallNormalGainWeight) +
                            Math.min(4, afterColorStats.movedPack) * PARAMS.kBallMovedPackBonus;
                    }
                }
                posTargetNum = 1;
            } else {
                var y2 = simColorsByNum[2];
                var yPos = scorePositionForColor(cueX, cueY, y2, simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
                posScore = colorBase + (yPos.score >= 0 ? yPos.score + (cueX < -20 ? 450 : 0) : -PARAMS.lastColorToYellowPenalty);
                posTargetNum = 2;
            }
        } else {
            var curColor = primaryPot.number;
            var nextColor = curColor + 1;
            if (nextColor <= 7 && simColorsByNum[nextColor]) {
                var nPos = scorePositionForColor(cueX, cueY, simColorsByNum[nextColor], simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
                posScore = nPos.score >= 0 ? (nPos.score + PARAMS.endgameNextColorBonus) : -PARAMS.endgameNoNextPenalty;
                if (curColor === 5 && cueX > 24 && cueX < 63 && nPos.score >= 0) {
                    posScore += 320;
                }
                posTargetNum = nextColor;
            } else {
                posScore = 4500;
            }
            if (simRes.movedBallsCount >= 3) {
                posScore -= 1800;
            }
        }

        var styleAdj = shotStyle === 'direct' ? PARAMS.directStyleBonus :
            (shotStyle === 'plant' ? ((cand.targetPocket !== undefined && primaryPot.pocketIndex === cand.targetPocket) ? PARAMS.plantStyleBonus : -250) : PARAMS.bankStyleBonus);
        var powerAdj = -powerPct * PARAMS.potPowerPenalty;
        if (cand.intent === 'kBall' && liberatedReds > 0) {
            powerAdj = -powerPct * 1.2;
        }
        var posComponent = posScore;
        if (VALUE_MODEL && !info.isPractice && PARAMS.valueNetWeight !== 0) {
            var nextPhasePot = info.phase === 'red' ? 'freeColor' :
                (info.phase === 'freeColor' ? (simReds.length > 0 ? 'red' : 'endgameColor') :
                    ((primaryPot.number + 1) <= 7 ? 'endgameColor' : 'endgameColor'));
            var nextTgtPot = info.phase === 'freeColor' && simReds.length === 0 ? 2 :
                (info.phase === 'endgameColor' ? Math.min(7, primaryPot.number + 1) : -1);
            var gainedPts = primaryPot.number === 1 ? simRes.pottedReds.length : primaryPot.number;
            var potFeats = extractBoardFeaturesFromBalls(simRes.simBalls, info.ctx.table, simRes.cueClone, {
                phase: nextPhasePot,
                targetColorNum: nextTgtPot,
                myScore: (info.myScore || 0) + gainedPts,
                oppScore: info.oppScore || 0,
                myBreak: (info.myBreak || 0) + gainedPts,
                isBallInHand: false,
                lockedPockets: info.lockedPockets
            });
            var winProbPot = evalValueModel(potFeats, VALUE_MODEL);
            var blendP = clamp(PARAMS.valueNetBlend, 0, 1);
            var nnScorePot = (winProbPot - 0.5) * PARAMS.valueNetWeight * blendP;
            if (posScore >= 0 && potFeats[16] > 0) {
                posComponent = posScore + nnScorePot;
            } else if (nnScorePot < 0) {
                posComponent = posScore + nnScorePot;
            }
        }
        var totalScore = posComponent + styleAdj + powerAdj + extraPenalty;

        var result = {
            ok: true,
            kind: 'snooker',
            phase: info.phase,
            intent: cand.intent,
            shotStyle: shotStyle,
            isSafety: false,
            cueX: cand.cueX,
            cueY: cand.cueY,
            moveCue: cand.moveCue,
            angle: simRes.angle,
            power: simRes.power,
            powerPct: powerPct,
            englishX: simRes.englishX,
            englishY: simRes.englishY,
            potted: primaryPot.number === 1 ? simRes.pottedReds : simRes.pottedColors,
            pottedBallNum: primaryPot.number,
            nominatePocketIndex: primaryPot.pocketIndex,
            posTargetNum: posTargetNum,
            liberatedReds: liberatedReds,
            movedBallsCount: simRes.movedBallsCount,
            is147Alive: info.is147Alive,
            myBreak: info.myBreak,
            score: totalScore,
            posScore: posScore
        };
        if (isMultiRed) {
            fallbackBucket.push(result);
            return null;
        }
        return result;
    }

    function buildSafetyCandidates(info, allBalls, bounds, pocketTargets) {
        var ctx = info.ctx;
        var cue = ctx.cue;
        var cueR = cue.radius || DEFAULT_BALL_RADIUS;
        var maxP = ctx.maxPower;
        var ms = ctx.maxSpin || 1;
        var origin = {x: cue.position.x, y: cue.position.y, moveCue: false};
        var safeOrigins = [origin];
        if (ctx.cueMovable) {
            var movOrigins = buildCueOrigins(info, info.phase === 'red' ? info.reds :
                (info.phase === 'freeColor' ? info.colors : [info.colorsByNum[info.targetColorNum]]),
                allBalls, pocketTargets, bounds);
            for (var moi = 0; moi < movOrigins.length && safeOrigins.length < 3; moi++) {
                var mo = movOrigins[moi];
                if (Math.abs(mo.x - origin.x) > 1 || Math.abs(mo.y - origin.y) > 1) {
                    safeOrigins.push(mo);
                }
            }
        }
        var list = [];
        var thinList = [];
        var containList = [];
        var rollupList = [];
        var hideList = [];
        var kickList = [];
        var seen = {};

        var legalTargets = info.phase === 'endgameColor' ?
            (info.colorsByNum[info.targetColorNum] ? [info.colorsByNum[info.targetColorNum]] : []) :
            (info.phase === 'freeColor' ? info.colors : info.reds);
        if (!legalTargets.length) { return list; }

        var targetsSorted = [];
        for (var i = 0; i < legalTargets.length; i++) {
            var tb = legalTargets[i];
            if (!tb || tb === cue) { continue; }
            var dx = tb.position.x - origin.x;
            var dy = tb.position.y - origin.y;
            targetsSorted.push({ball: tb, dist: Math.sqrt(dx * dx + dy * dy)});
        }
        targetsSorted.sort(function (a, b) { return a.dist - b.dist; });

        // Include both closest targets AND outermost wing targets (minY/maxY/maxX/minX) so outer wing reds aren't truncated
        var chosenTargets = [];
        var chosenSet = {};
        function addChosen(entry) {
            if (!entry || !entry.ball) { return; }
            var u = ballUid(entry.ball, -1);
            if (chosenSet[u]) { return; }
            chosenSet[u] = true;
            chosenTargets.push(entry);
        }
        for (var ci = 0; ci < targetsSorted.length && ci < 4; ci++) {
            addChosen(targetsSorted[ci]);
        }
        if (targetsSorted.length > 4) {
            var extMinY = targetsSorted[0], extMaxY = targetsSorted[0], extMaxX = targetsSorted[0], extMinX = targetsSorted[0];
            for (var ei = 1; ei < targetsSorted.length; ei++) {
                var e = targetsSorted[ei];
                if (e.ball.position.y < extMinY.ball.position.y) { extMinY = e; }
                if (e.ball.position.y > extMaxY.ball.position.y) { extMaxY = e; }
                if (e.ball.position.x > extMaxX.ball.position.x) { extMaxX = e; }
                if (e.ball.position.x < extMinX.ball.position.x) { extMinX = e; }
            }
            addChosen(extMinY);
            addChosen(extMaxY);
            addChosen(extMaxX);
            addChosen(extMinX);
            for (var ci2 = 4; ci2 < targetsSorted.length && chosenTargets.length < 8; ci2++) {
                addChosen(targetsSorted[ci2]);
            }
        }

        var sep = cueR * 2;
        var thinScales = [0.70, 0.81, 0.89];
        var thinPowers = [maxP * 0.22, maxP * 0.40, maxP * 0.58, maxP * 0.76, maxP * 0.90];
        var containScales = [0.0, 0.26, 0.48, 0.62];
        var containPowers = [maxP * 0.16, maxP * 0.28, maxP * 0.44, maxP * 0.60];
        for (var soi = 0; soi < safeOrigins.length; soi++) {
            var sOrig = safeOrigins[soi];
            var tgtLimit = soi === 0 ? chosenTargets.length : Math.min(3, chosenTargets.length);
            for (var dt = 0; dt < tgtLimit; dt++) {
                var tgt = chosenTargets[dt].ball;
                var vx = tgt.position.x - sOrig.x;
                var vy = tgt.position.y - sOrig.y;
                var d = Math.sqrt(vx * vx + vy * vy) || 1;
                var ux = vx / d;
                var uy = vy / d;
                var px = -uy;
                var py = ux;
                // 1) Controlled thin-clip safeties (capped at 0.89 so real-game noise never whiffs)
                for (var ts = 0; ts < thinScales.length; ts++) {
                    for (var side = -1; side <= 1; side += 2) {
                        var aimX = tgt.position.x + px * side * thinScales[ts] * sep;
                        var aimY = tgt.position.y + py * side * thinScales[ts] * sep;
                        if (segmentBlocked(sOrig.x, sOrig.y, aimX, aimY, allBalls, tgt, cue, cueR * 0.95, 0.98)) {
                            continue;
                        }
                        var ang = Math.atan2(aimY - sOrig.y, aimX - sOrig.x);
                        for (var tp = 0; tp < thinPowers.length; tp++) {
                            if (soi > 0 && (tp === 0 || tp === 4)) { continue; }
                            if (tp <= 1) {
                                addCand(thinList, seen, sOrig, ang, thinPowers[tp], 0, 0.20 * ms, maxP, {intent: 'safetyThin', targetBall: tgt.number});
                            } else {
                                addCand(thinList, seen, sOrig, ang, thinPowers[tp], 0, -0.35 * ms, maxP, {intent: 'safetyThin', targetBall: tgt.number});
                                if (soi === 0 && dt < 4 && (tp === 2 || tp === 3)) {
                                    addCand(thinList, seen, sOrig, ang, thinPowers[tp], side * 0.50 * ms, -0.30 * ms, maxP, {intent: 'safetyThin', targetBall: tgt.number});
                                    addCand(thinList, seen, sOrig, ang, thinPowers[tp], -side * 0.50 * ms, -0.30 * ms, maxP, {intent: 'safetyThin', targetBall: tgt.number});
                                }
                            }
                        }
                    }
                }
                // 2) Medium/Thick Baulk-Return Containment Safeties (high-percentage contact, pulls cue back to baulk)
                if (dt < 5) {
                    for (var cs = 0; cs < containScales.length; cs++) {
                        var cScale = containScales[cs];
                        var sides = cScale === 0 ? [0] : [-1, 1];
                        for (var csi = 0; csi < sides.length; csi++) {
                            var cSide = sides[csi];
                            var cAimX = tgt.position.x + px * cSide * cScale * sep;
                            var cAimY = tgt.position.y + py * cSide * cScale * sep;
                            if (segmentBlocked(sOrig.x, sOrig.y, cAimX, cAimY, allBalls, tgt, cue, cueR * 0.95, 0.98)) {
                                continue;
                            }
                            var cAng = Math.atan2(cAimY - sOrig.y, cAimX - sOrig.x);
                            for (var cp = 0; cp < containPowers.length; cp++) {
                                if (soi > 0 && cp === 0) { continue; }
                                addCand(containList, seen, sOrig, cAng, containPowers[cp], 0, -0.82 * ms, maxP, {intent: 'safetyContain', targetBall: tgt.number});
                                if (soi === 0 && cp <= 2) {
                                    addCand(containList, seen, sOrig, cAng, containPowers[cp], 0, 0, maxP, {intent: 'safetyContain', targetBall: tgt.number});
                                }
                            }
                            if (soi === 0 && d > 95 && cScale >= 0.26) {
                                addCand(containList, seen, sOrig, cAng, maxP * 0.72, 0, -0.92 * ms, maxP, {intent: 'safetyContain', targetBall: tgt.number});
                            }
                        }
                    }
                }
                // 3) Soft Touch-Pack / Roll-Up Safety (stops cue dead on/behind the pack)
                if (soi === 0 && dt < 4) {
                    var rollBaseP = clamp(maxP * (d / 285), maxP * 0.08, maxP * 0.26);
                    var rollScales = [0.0, 0.36, -0.36, 0.62, -0.62];
                    for (var rs = 0; rs < rollScales.length; rs++) {
                        var rAimX = tgt.position.x + px * rollScales[rs] * sep;
                        var rAimY = tgt.position.y + py * rollScales[rs] * sep;
                        if (segmentBlocked(sOrig.x, sOrig.y, rAimX, rAimY, allBalls, tgt, cue, cueR * 0.95, 0.98)) {
                            continue;
                        }
                        var rAng = Math.atan2(rAimY - sOrig.y, rAimX - sOrig.x);
                        addCand(rollupList, seen, sOrig, rAng, rollBaseP, 0, 0.25 * ms, maxP, {intent: 'safetyRollup', targetBall: tgt.number});
                        addCand(rollupList, seen, sOrig, rAng, clamp(rollBaseP * 1.32, maxP * 0.11, maxP * 0.34), 0, 0, maxP, {intent: 'safetyRollup', targetBall: tgt.number});
                    }
                }
            }
        }

        // Shadow-tuck snookerHide candidates behind blocking balls away from opponent's target centroid
        var oppThreatSet = info.phase === 'freeColor' ? info.reds : legalTargets;
        if (!oppThreatSet || !oppThreatSet.length) { oppThreatSet = legalTargets; }
        var oppSumX = 0;
        var oppSumY = 0;
        var oppCnt = 0;
        for (var oi = 0; oi < oppThreatSet.length; oi++) {
            if (oppThreatSet[oi]) {
                oppSumX += oppThreatSet[oi].position.x;
                oppSumY += oppThreatSet[oi].position.y;
                oppCnt++;
            }
        }
        var oppCx = oppCnt > 0 ? (oppSumX / oppCnt) : 70;
        var oppCy = oppCnt > 0 ? (oppSumY / oppCnt) : 0;
        var shadowDists = [14, 24];
        var tuckScales = [0.65, 0.88];
        var shadowSpots = [];
        for (var bi = 0; bi < allBalls.length; bi++) {
            var blk = allBalls[bi];
            if (!blk || blk === cue) { continue; }
            var bvx = blk.position.x - oppCx;
            var bvy = blk.position.y - oppCy;
            var bvd = Math.sqrt(bvx * bvx + bvy * bvy);
            if (bvd < 5) { continue; }
            var bux = bvx / bvd;
            var buy = bvy / bvd;
            for (var sd = 0; sd < shadowDists.length; sd++) {
                var sx = blk.position.x + bux * shadowDists[sd];
                var sy = blk.position.y + buy * shadowDists[sd];
                if (bounds && (sx < bounds.left + cueR + 1.5 || sx > bounds.right - cueR - 1.5 ||
                    sy < bounds.top + cueR + 1.5 || sy > bounds.bottom - cueR - 1.5)) {
                    continue;
                }
                shadowSpots.push({x: sx, y: sy, blk: blk, isColor: isSnookerColor(blk)});
            }
        }
        shadowSpots.sort(function (a, b) { return (b.isColor ? 1 : 0) - (a.isColor ? 1 : 0); });
        for (var ht = 0; ht < targetsSorted.length && ht < 4; ht++) {
            var hTgt = targetsSorted[ht].ball;
            var hvx = hTgt.position.x - origin.x;
            var hvy = hTgt.position.y - origin.y;
            var hd = targetsSorted[ht].dist || 1;
            var hux = hvx / hd;
            var huy = hvy / hd;
            var hpx = -huy;
            var hpy = hux;
            for (var ss = 0; ss < shadowSpots.length && ss < 10; ss++) {
                var sp = shadowSpots[ss];
                if (sp.blk === hTgt) { continue; }
                var ovx = sp.x - hTgt.position.x;
                var ovy = sp.y - hTgt.position.y;
                var ovd = Math.sqrt(ovx * ovx + ovy * ovy);
                if (ovd < 6) { continue; }
                var dotIO = hux * (ovx / ovd) + huy * (ovy / ovd);
                if (dotIO < 0.02 || dotIO > 0.94) { continue; }
                var sideOut = ((ovx / ovd) * hpx + (ovy / ovd) * hpy) >= 0 ? 1 : -1;
                var estP = clamp(maxP * ((hd + ovd) / 360), maxP * 0.10, maxP * 0.58);
                for (var ks = 0; ks < tuckScales.length; ks++) {
                    var kAimX = hTgt.position.x - hpx * sideOut * tuckScales[ks] * sep;
                    var kAimY = hTgt.position.y - hpy * sideOut * tuckScales[ks] * sep;
                    if (segmentBlocked(origin.x, origin.y, kAimX, kAimY, allBalls, hTgt, cue, cueR * 0.92, 0.98)) {
                        continue;
                    }
                    var kAng = Math.atan2(kAimY - origin.y, kAimX - origin.x);
                    addCand(hideList, seen, origin, kAng, clamp(estP * 0.90, maxP * 0.08, maxP * 0.48), 0, 0, maxP, {intent: 'snookerHide', targetBall: hTgt.number});
                    addCand(hideList, seen, origin, kAng, clamp(estP * 1.18, maxP * 0.12, maxP * 0.62), 0, -0.30 * ms, maxP, {intent: 'snookerHide', targetBall: hTgt.number});
                }
            }
        }

        var baseSafeCount = containList.length + rollupList.length + hideList.length + thinList.length;
        if (baseSafeCount < 24) {
            // Snookered or sparse edge-clips: 1-Rail Geometric Mirror Kicks
            var wallL = bounds.left + cueR;
            var wallR = bounds.right - cueR;
            var wallT = bounds.top + cueR;
            var wallB = bounds.bottom - cueR;
            var kickPowers = [maxP * 0.38, maxP * 0.54, maxP * 0.70, maxP * 0.86];
            for (var kt = 0; kt < legalTargets.length && kt < 8; kt++) {
                var kBall = legalTargets[kt];
                var kx = kBall.position.x;
                var ky = kBall.position.y;
                var mirrors = [
                    {x: kx, y: 2 * wallT - ky, railX: null, railY: wallT},
                    {x: kx, y: 2 * wallB - ky, railX: null, railY: wallB},
                    {x: 2 * wallL - kx, y: ky, railX: wallL, railY: null},
                    {x: 2 * wallR - kx, y: ky, railX: wallR, railY: null}
                ];
                var kickOffsets = [0, -0.045, 0.045, -0.09, 0.09];
                for (var m = 0; m < mirrors.length; m++) {
                    var mr = mirrors[m];
                    var bp = railHitPoint(origin.x, origin.y, mr.x, mr.y, mr, bounds, cueR);
                    if (!bp) { continue; }
                    if (segmentBlocked(origin.x, origin.y, bp.x, bp.y, allBalls, cue, null, cueR * 0.90)) { continue; }
                    var baseAng = Math.atan2(bp.y - origin.y, bp.x - origin.x);
                    for (var ko = 0; ko < kickOffsets.length; ko++) {
                        var kAng2 = baseAng + kickOffsets[ko];
                        for (var kp = 0; kp < kickPowers.length; kp++) {
                            addCand(kickList, seen, origin, kAng2, kickPowers[kp], 0, 0, maxP, {intent: 'kickEscape', targetBall: kBall.number});
                            if (ko === 0 && (kp === 1 || kp === 2)) {
                                addCand(kickList, seen, origin, kAng2, kickPowers[kp], 0.55 * ms, 0, maxP, {intent: 'kickEscape', targetBall: kBall.number});
                                addCand(kickList, seen, origin, kAng2, kickPowers[kp], -0.55 * ms, 0, maxP, {intent: 'kickEscape', targetBall: kBall.number});
                            }
                        }
                    }
                }
            }
            // Fallback 2-rail escape sweep if 1-rail candidates are sparse
            if (baseSafeCount + kickList.length < 18) {
                for (var deg = 0; deg < 360; deg += 5) {
                    var rAng = (deg * Math.PI) / 180;
                    addCand(kickList, seen, origin, rAng, maxP * 0.44, 0, 0, maxP, {intent: 'kickEscape', targetBall: legalTargets[0].number});
                    addCand(kickList, seen, origin, rAng, maxP * 0.58, 0, 0, maxP, {intent: 'kickEscape', targetBall: legalTargets[0].number});
                }
            }
        }

        // Interleave safety families so async deadlines evaluate contain, rollup, snookerHide, thin, and kickEscape evenly
        var ci3 = 0, ri3 = 0, hi3 = 0, ti3 = 0, ki3 = 0;
        while (ci3 < containList.length || ri3 < rollupList.length || hi3 < hideList.length || ti3 < thinList.length || ki3 < kickList.length) {
            for (var n1 = 0; n1 < 3 && ci3 < containList.length; n1++) { list.push(containList[ci3++]); }
            for (var n2 = 0; n2 < 2 && ri3 < rollupList.length; n2++) { list.push(rollupList[ri3++]); }
            for (var n3 = 0; n3 < 2 && hi3 < hideList.length; n3++) { list.push(hideList[hi3++]); }
            for (var n4 = 0; n4 < 3 && ti3 < thinList.length; n4++) { list.push(thinList[ti3++]); }
            for (var n5 = 0; n5 < 3 && ki3 < kickList.length; n5++) { list.push(kickList[ki3++]); }
        }
        return list;
    }

    function evaluateSafetyCandidate(info, cand, simRes, bounds, pocketTargets, packMeta) {
        if (!simRes || simRes.earlyInvalid) { return null; }
        var sr = simRes.sr;
        if (!sr || !sr.firstCollision || simRes.cuePotted || simRes.stillMoving) { return null; }
        if (simRes.pottedReds.length > 0 || simRes.pottedColors.length > 0) { return null; }
        var fc = sr.firstCollision;
        if (info.phase === 'red' && fc.number !== 1) { return null; }
        if (info.phase === 'freeColor' && (fc.number < 2 || fc.number > 7)) { return null; }
        if (info.phase === 'endgameColor' && fc.number !== info.targetColorNum) { return null; }

        var cueR = (info.ctx.cue && info.ctx.cue.radius) || DEFAULT_BALL_RADIUS;
        var simReds = [];
        var simColorsByNum = {};
        for (var i = 0; i < simRes.simBalls.length; i++) {
            var b = simRes.simBalls[i];
            if (!b || b === simRes.cueClone) { continue; }
            if (isSnookerRed(b)) { simReds.push(b); }
            else if (isSnookerColor(b)) { simColorsByNum[b.number] = b; }
        }
        var oppTargets = [];
        if (simReds.length > 0) {
            oppTargets = simReds;
        } else if (info.phase === 'endgameColor' && simColorsByNum[info.targetColorNum]) {
            oppTargets = [simColorsByNum[info.targetColorNum]];
        } else {
            for (var lc = 2; lc <= 7; lc++) {
                if (simColorsByNum[lc]) { oppTargets = [simColorsByNum[lc]]; break; }
            }
        }
        var shadow = evaluateSnookerShadow(simRes.cueX, simRes.cueY, oppTargets, simRes.simBalls, simRes.cueClone, cueR);
        var threat = evaluateOpponentThreat(simRes.cueX, simRes.cueY, oppTargets, simRes.simBalls, simRes.cueClone, pocketTargets, bounds, cueR);
        var snookeredOpp = shadow.fullSnooker;

        var minDistOpp = 999;
        for (var t = 0; t < oppTargets.length; t++) {
            var dx = oppTargets[t].position.x - simRes.cueX;
            var dy = oppTargets[t].position.y - simRes.cueY;
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d < minDistOpp) { minDistOpp = d; }
        }

        var newlyOpenedReds = 0;
        var hangingMovedRed = 0;
        for (var r = 0; r < simReds.length; r++) {
            var srBall = simReds[r];
            var uid = ballUid(srBall, -1);
            var ipR = simRes.initPos && simRes.initPos[uid];
            var movedDistSq = ipR ? ((srBall.position.x - ipR.x) * (srBall.position.x - ipR.x) + (srBall.position.y - ipR.y) * (srBall.position.y - ipR.y)) : 0;
            if (!packMeta.openRedUids[uid] || movedDistSq > 64) {
                var st = countBallOpenPockets(srBall, simRes.cueClone, simRes.simBalls, pocketTargets, bounds, cueR);
                if (st.openCount > 0) {
                    if (!packMeta.openRedUids[uid]) { newlyOpenedReds++; }
                    if (st.bestDist < 42) { hangingMovedRed++; }
                }
            }
        }

        var smashed = (simRes.movedBallsCount >= 4 || simRes.sumBallDisplacement > 75 || newlyOpenedReds >= 2);
        var score = 0;
        if (smashed) {
            score -= 120000;
        }
        if (newlyOpenedReds > 0) {
            score -= newlyOpenedReds * 2600;
        }
        if (hangingMovedRed > 0) {
            score -= hangingMovedRed * 3400;
        }
        score -= Math.max(0, simRes.movedBallsCount - 1) * PARAMS.safetyMovedBallPenalty;
        if (threat.potCount > 0) {
            score -= PARAMS.safetyThreatBasePenalty + threat.potCount * PARAMS.safetyThreatPerPotPenalty + Math.max(0, threat.bestScore) * 2.8;
            if (threat.bestScore >= 1100) { score -= 4500; }
        } else if (!smashed) {
            score += PARAMS.safetyNoThreatBonus;
            if (simReds.length > 0 && simRes.cueX < bounds.left + cueR + 12) {
                score += 650;
            }
        }
        if (snookeredOpp) {
            if (!smashed) {
                score += PARAMS.safetySnookerBonus;
                if (shadow.minBlockerDist < 32) {
                    score += (32 - shadow.minBlockerDist) * 45;
                }
                for (var c = 2; c <= 7; c++) {
                    var cb = simColorsByNum[c];
                    if (!cb) { continue; }
                    var cdx = cb.position.x - simRes.cueX;
                    var cdy = cb.position.y - simRes.cueY;
                    if (cdx * cdx + cdy * cdy < 28 * 28) {
                        score += 800;
                        break;
                    }
                }
            }
        } else {
            score -= shadow.exposedCount * PARAMS.safetyExposedRedPenalty;
        }

        if (simReds.length > 0 && simRes.cueX < -72) { score += PARAMS.safetyBaulkBonus; }
        if (simRes.cueX < bounds.left + cueR + 6.5 || simRes.cueY < bounds.top + cueR + 6.5 || simRes.cueY > bounds.bottom - cueR - 6.5) {
            score += PARAMS.safetyRailBonus;
        }
        score += Math.min(180, minDistOpp) * PARAMS.safetyDistWeight;
        score -= isPointNearRailOrJaw(simRes.cueX, simRes.cueY, bounds, pocketTargets, cueR);
        if (VALUE_MODEL && !info.isPractice && PARAMS.valueNetWeight !== 0 && !smashed) {
            var oppPhaseS = simReds.length > 0 ? 'red' : 'endgameColor';
            var oppTgtS = simReds.length > 0 ? -1 : (info.phase === 'freeColor' ? 2 : info.targetColorNum);
            var safeFeats = extractBoardFeaturesFromBalls(simRes.simBalls, info.ctx.table, simRes.cueClone, {
                phase: oppPhaseS,
                targetColorNum: oppTgtS,
                myScore: info.oppScore || 0,
                oppScore: info.myScore || 0,
                myBreak: 0,
                isBallInHand: false,
                lockedPockets: info.lockedPockets
            });
            var oppWinProb = evalValueModel(safeFeats, VALUE_MODEL);
            var blendS = clamp(PARAMS.valueNetBlend, 0, 1);
            var nnScoreSafe = (0.5 - oppWinProb) * PARAMS.valueNetWeight * blendS;
            if (threat.potCount === 0) {
                score += nnScoreSafe;
            } else if (nnScoreSafe < 0) {
                score += nnScoreSafe;
            }
        }

        return {
            ok: true,
            kind: 'snooker',
            phase: info.phase,
            intent: cand.intent,
            isSafety: true,
            snookeredOpp: snookeredOpp,
            exposedCount: shadow.exposedCount,
            oppPotThreatCount: threat.potCount,
            oppHasDirectCut: threat.hasDirectCut,
            firstTargetNumber: fc.number,
            cueX: cand.cueX,
            cueY: cand.cueY,
            moveCue: cand.moveCue,
            angle: simRes.angle,
            power: simRes.power,
            powerPct: Math.round(simRes.power / info.ctx.maxPower * 100),
            englishX: simRes.englishX,
            englishY: simRes.englishY,
            potted: [],
            movedBallsCount: simRes.movedBallsCount,
            is147Alive: info.is147Alive,
            myBreak: info.myBreak,
            score: score
        };
    }

    function isCorridorFoul(info, sRes) {
        if (!sRes || sRes.earlyInvalid || sRes.cuePotted || !sRes.sr || !sRes.sr.firstCollision) { return true; }
        var fcN = sRes.sr.firstCollision.number;
        if (info.phase === 'red') { return fcN !== 1 || sRes.pottedColors.length > 0; }
        if (info.phase === 'freeColor') {
            return fcN < 2 || fcN > 7 || sRes.pottedReds.length > 0 ||
                (sRes.pottedColors.length > 0 && (sRes.pottedColors.length !== 1 || sRes.pottedColors[0].number !== fcN));
        }
        return fcN !== info.targetColorNum || sRes.pottedReds.length > 0 ||
            (sRes.pottedColors.length > 0 && (sRes.pottedColors.length !== 1 || sRes.pottedColors[0].number !== info.targetColorNum));
    }

    function evalInnerCorridor(info, ev0, bounds, pocketTargets, packMeta, sharedSim) {
        var ctx = info.ctx;
        var simOpts = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: false};
        var eps = 0.00095;
        var cM = {
            cueX: ev0.cueX, cueY: ev0.cueY, moveCue: ev0.moveCue,
            angle: ev0.angle - eps, power: ev0.power, englishX: ev0.englishX, englishY: ev0.englishY,
            intent: ev0.intent, targetBall: ev0.pottedBallNum, targetPocket: ev0.nominatePocketIndex
        };
        var cP = {
            cueX: ev0.cueX, cueY: ev0.cueY, moveCue: ev0.moveCue,
            angle: ev0.angle + eps, power: ev0.power, englishX: ev0.englishX, englishY: ev0.englishY,
            intent: ev0.intent, targetBall: ev0.pottedBallNum, targetPocket: ev0.nominatePocketIndex
        };
        var rM = runSnookerSim(ctx, cM, bounds, sharedSim, simOpts);
        var eM = evaluatePotCandidate(info, cM, rM, bounds, pocketTargets, packMeta);
        var rP = runSnookerSim(ctx, cP, bounds, sharedSim, simOpts);
        var eP = evaluatePotCandidate(info, cP, rP, bounds, pocketTargets, packMeta);
        if (eM && eP) {
            return 0.64 * ev0.score + 0.18 * eM.score + 0.18 * eP.score;
        }
        if (eM || eP) {
            var eOk = eM || eP;
            var rFail = eM ? rP : rM;
            var pen1 = isCorridorFoul(info, rFail) ? 2600 : 850;
            return 0.82 * ev0.score + 0.18 * eOk.score - pen1;
        }
        var pen2 = (isCorridorFoul(info, rM) || isCorridorFoul(info, rP)) ? 3000 : 1150;
        return ev0.score - pen2;
    }

    function refineBestOffensive(info, topList, bounds, pocketTargets, packMeta, sharedSim) {
        var ctx = info.ctx;
        var maxP = ctx.maxPower;
        var ms = ctx.maxSpin || 1;
        var simOpts = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: false};
        var best = topList[0];
        var bestRobust = evalInnerCorridor(info, best, bounds, pocketTargets, packMeta, sharedSim);
        var pool = [best];
        for (var s = 1; s < topList.length && s < 4; s++) {
            var candEv = topList[s];
            if (best.posScore >= 0 && candEv.posScore < 0) { continue; }
            pool.push(candEv);
            var cRobust = evalInnerCorridor(info, candEv, bounds, pocketTargets, packMeta, sharedSim);
            if (cRobust > bestRobust) {
                bestRobust = cRobust;
                best = candEv;
            }
        }
        var seen = {};
        for (var i = 0; i < pool.length && i < 3; i++) {
            var seed = pool[i];
            var origin = {x: seed.cueX, y: seed.cueY, moveCue: seed.moveCue};
            var perts = [
                [0.0005, 1.0, 0, 0],
                [-0.0005, 1.0, 0, 0],
                [0.0011, 1.0, 0, 0],
                [-0.0011, 1.0, 0, 0],
                [0, 0.93, 0, 0],
                [0, 1.07, 0, 0],
                [0, 1.0, 0, 0.22 * ms],
                [0, 1.0, 0, -0.22 * ms],
                [0, 1.0, 0.25 * ms, 0],
                [0, 1.0, -0.25 * ms, 0]
            ];
            for (var p = 0; p < perts.length; p++) {
                var pt = perts[p];
                var cand = {
                    cueX: origin.x,
                    cueY: origin.y,
                    moveCue: origin.moveCue,
                    angle: seed.angle + pt[0],
                    power: clamp(seed.power * pt[1], Math.max(18, maxP * 0.06), maxP),
                    englishX: bs().clampSpin(seed.englishX + pt[2], ms),
                    englishY: bs().clampSpin(seed.englishY + pt[3], ms),
                    intent: seed.intent,
                    targetBall: seed.pottedBallNum,
                    targetPocket: seed.nominatePocketIndex
                };
                var key = Math.round(cand.angle * 10000) + '|' + Math.round(cand.power) + '|' + Math.round(cand.englishX * 20) + '|' + Math.round(cand.englishY * 20);
                if (seen[key]) { continue; }
                seen[key] = true;
                var simRes = runSnookerSim(ctx, cand, bounds, sharedSim, simOpts);
                var ev = evaluatePotCandidate(info, cand, simRes, bounds, pocketTargets, packMeta);
                if (!ev) { continue; }
                if (best.shotStyle !== 'bank' && ev.shotStyle === 'bank') { continue; }
                if (best.posScore >= 0 && ev.posScore < 0) { continue; }
                if (ev.score > best.score - 220) {
                    var pRobust = evalInnerCorridor(info, ev, bounds, pocketTargets, packMeta, sharedSim);
                    if (pRobust > bestRobust + 8) {
                        best = ev;
                        bestRobust = pRobust;
                    }
                }
            }
        }
        return best;
    }

    function evalSafetyCorridor(info, ev0, bounds, pocketTargets, packMeta, sharedSim) {
        var ctx = info.ctx;
        var maxP = ctx.maxPower;
        var simOpts = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: true};
        var probes = [
            [-0.0022, 1.0],
            [0.0022, 1.0],
            [0, 0.955],
            [0, 1.045]
        ];
        var sum = 0;
        for (var j = 0; j < probes.length; j++) {
            var pCand = {
                cueX: ev0.cueX,
                cueY: ev0.cueY,
                moveCue: ev0.moveCue,
                angle: ev0.angle + probes[j][0],
                power: clamp(ev0.power * probes[j][1], Math.max(18, maxP * 0.06), maxP),
                englishX: ev0.englishX,
                englishY: ev0.englishY,
                intent: ev0.intent,
                targetBall: ev0.firstTargetNumber
            };
            var pRes = runSnookerSim(ctx, pCand, bounds, sharedSim, simOpts);
            var pEv = evaluateSafetyCandidate(info, pCand, pRes, bounds, pocketTargets, packMeta);
            if (pEv) {
                sum += pEv.score;
            } else {
                sum += ev0.score - 36000;
            }
        }
        return 0.36 * ev0.score + 0.16 * sum;
    }

    function refineBestSafety(info, validSafes, bounds, pocketTargets, packMeta, sharedSim) {
        if (!validSafes || !validSafes.length) { return null; }
        validSafes.sort(function (a, b) { return b.score - a.score; });
        var seeds = [];
        var seenIntent = {};
        for (var i = 0; i < validSafes.length && seeds.length < 5; i++) {
            seeds.push(validSafes[i]);
            seenIntent[validSafes[i].intent] = true;
        }
        for (var j = 5; j < validSafes.length && seeds.length < 8; j++) {
            var sIt = validSafes[j];
            if ((sIt.intent === 'safetyContain' || sIt.intent === 'safetyRollup' || sIt.intent === 'snookerHide') && !seenIntent[sIt.intent]) {
                seeds.push(sIt);
                seenIntent[sIt.intent] = true;
            }
        }
        var best = seeds[0];
        var bestRobust = evalSafetyCorridor(info, best, bounds, pocketTargets, packMeta, sharedSim);
        for (var si = 1; si < seeds.length; si++) {
            var rSc = evalSafetyCorridor(info, seeds[si], bounds, pocketTargets, packMeta, sharedSim);
            if (rSc > bestRobust) {
                bestRobust = rSc;
                best = seeds[si];
            }
        }
        var ctx = info.ctx;
        var maxP = ctx.maxPower;
        var ms = ctx.maxSpin || 1;
        var simOpts = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: true};
        var perts = [
            [-0.0008, 1.0, 0],
            [0.0008, 1.0, 0],
            [0, 0.94, 0],
            [0, 1.06, 0],
            [0, 1.0, 0.22 * ms],
            [0, 1.0, -0.22 * ms]
        ];
        var origin = {x: best.cueX, y: best.cueY, moveCue: best.moveCue};
        for (var p = 0; p < perts.length; p++) {
            var pt = perts[p];
            var cand = {
                cueX: origin.x,
                cueY: origin.y,
                moveCue: origin.moveCue,
                angle: best.angle + pt[0],
                power: clamp(best.power * pt[1], Math.max(18, maxP * 0.06), maxP),
                englishX: best.englishX,
                englishY: bs().clampSpin(best.englishY + pt[2], ms),
                intent: best.intent,
                targetBall: best.firstTargetNumber
            };
            var simRes = runSnookerSim(ctx, cand, bounds, sharedSim, simOpts);
            var ev = evaluateSafetyCandidate(info, cand, simRes, bounds, pocketTargets, packMeta);
            if (ev && ev.score > best.score - 2500) {
                var pRob = evalSafetyCorridor(info, ev, bounds, pocketTargets, packMeta, sharedSim);
                if (pRob > bestRobust + 20) {
                    best = ev;
                    bestRobust = pRob;
                }
            }
        }
        return best;
    }

    function solveTurnSync(guide) {
        var info = inspectTurn(guide);
        if (!info.ready) {
            return {ok: false, error: info.reason || '当前不可击球'};
        }
        var ctx = info.ctx;
        var bounds = getBoundsRect(ctx.table.m_cTableCollisionBounds);
        var pocketTargets = getSnookerPocketTargets(ctx.table, info.lockedPockets);
        var allBalls = allInPlayBalls(ctx.table, ctx.cue);
        var cueR = (ctx.cue && ctx.cue.radius) || DEFAULT_BALL_RADIUS;

        if (info.phase === 'break') {
            var brk = solveBreak(info, bounds, pocketTargets, allBalls);
            if (brk) {
                brk.fastClock = false;
                return brk;
            }
        }

        var packMeta = analyzeRedPack(info, allBalls, pocketTargets, bounds, cueR);
        var origins = buildCueOrigins(info, info.phase === 'red' ? info.reds :
            (info.phase === 'freeColor' ? info.colors : [info.colorsByNum[info.targetColorNum]]),
            allBalls, pocketTargets, bounds);
        var offCands = buildOffensiveCandidates(info, origins, allBalls, pocketTargets, bounds, packMeta);
        var sharedSim = createFastSnookerSim(ctx.table, bounds);
        var nonBankPots = [];
        var bankPots = [];
        var fallbackMultiReds = [];
        var offSimOpts = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: false};
        for (var i = 0; i < offCands.length; i++) {
            if (offCands[i].intent === 'bank' && nonBankPots.length > 0) { break; }
            var simRes = runSnookerSim(ctx, offCands[i], bounds, sharedSim, offSimOpts);
            var ev = evaluatePotCandidate(info, offCands[i], simRes, bounds, pocketTargets, packMeta, fallbackMultiReds);
            if (ev) {
                if (offCands[i].intent === 'bank' || ev.shotStyle === 'bank') { bankPots.push(ev); }
                else { nonBankPots.push(ev); }
            }
        }
        var validPots = nonBankPots.length > 0 ? nonBankPots : bankPots;
        validPots.sort(function (a, b) { return b.score - a.score; });

        if (validPots.length > 0 && !(validPots[0].score < PARAMS.offenseRejectFloor && info.myBreak === 0)) {
            var bestPot = refineBestOffensive(info, validPots, bounds, pocketTargets, packMeta, sharedSim);
            bestPot.fastClock = !info.isPractice && info.consecutiveShots >= 3;
            return bestPot;
        }

        var safeCands = buildSafetyCandidates(info, allBalls, bounds, pocketTargets);
        var safeSimOpts = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: true};
        var validSafes = [];
        for (var s = 0; s < safeCands.length; s++) {
            var sRes = runSnookerSim(ctx, safeCands[s], bounds, sharedSim, safeSimOpts);
            var sEv = evaluateSafetyCandidate(info, safeCands[s], sRes, bounds, pocketTargets, packMeta);
            if (sEv) { validSafes.push(sEv); }
        }
        var bestSafe = refineBestSafety(info, validSafes, bounds, pocketTargets, packMeta, sharedSim);
        if (!bestSafe) {
            var sweepOrigin = {x: ctx.cue.position.x, y: ctx.cue.position.y, moveCue: false};
            var sweepSeen = {};
            var sweepList = [];
            var sweepTgt = info.phase === 'endgameColor' ? info.targetColorNum : (info.phase === 'freeColor' ? 7 : 1);
            for (var deg = 0; deg < 360; deg += 5) {
                var rAng = (deg * Math.PI) / 180;
                addCand(sweepList, sweepSeen, sweepOrigin, rAng, ctx.maxPower * 0.50, 0, 0, ctx.maxPower, {intent: 'kickEscape', targetBall: sweepTgt});
                addCand(sweepList, sweepSeen, sweepOrigin, rAng, ctx.maxPower * 0.74, 0, 0, ctx.maxPower, {intent: 'kickEscape', targetBall: sweepTgt});
            }
            for (var sw = 0; sw < sweepList.length; sw++) {
                var swRes = runSnookerSim(ctx, sweepList[sw], bounds, sharedSim, safeSimOpts);
                var swEv = evaluateSafetyCandidate(info, sweepList[sw], swRes, bounds, pocketTargets, packMeta);
                if (swEv && (!bestSafe || swEv.score > bestSafe.score)) {
                    bestSafe = swEv;
                }
            }
        }
        if (bestSafe) {
            bestSafe.fastClock = !info.isPractice && info.consecutiveShots >= 3;
            return bestSafe;
        }
        if (validPots.length > 0) {
            validPots[0].fastClock = !info.isPractice && info.consecutiveShots >= 3;
            return validPots[0];
        }
        if (fallbackMultiReds.length > 0) {
            fallbackMultiReds.sort(function (a, b) { return b.score - a.score; });
            fallbackMultiReds[0].fastClock = !info.isPractice && info.consecutiveShots >= 3;
            return fallbackMultiReds[0];
        }
        return {ok: false, error: '未找到合法斯诺克击球路线'};
    }

    function solveTurnAsync(guide, info, callbacks) {
        callbacks = callbacks || {};
        var cancelled = false;
        var timer = null;
        var startedAt = nowMs();
        var deadlineMs = info.consecutiveShots >= 3 ? 1750 : 2500;
        var ctx = info.ctx;
        var bounds = getBoundsRect(ctx.table.m_cTableCollisionBounds);
        var pocketTargets = getSnookerPocketTargets(ctx.table, info.lockedPockets);
        var allBalls = allInPlayBalls(ctx.table, ctx.cue);
        var cueR = (ctx.cue && ctx.cue.radius) || DEFAULT_BALL_RADIUS;

        if (info.phase === 'break') {
            timer = root.setTimeout(function () {
                timer = null;
                if (cancelled) { return; }
                var brk = solveBreak(info, bounds, pocketTargets, allBalls);
                if (brk) {
                    brk.fastClock = false;
                    brk.solveMs = Math.max(0, nowMs() - startedAt);
                    if (typeof callbacks.onDone === 'function') { callbacks.onDone(brk); }
                    return;
                }
                if (typeof callbacks.onDone === 'function') {
                    callbacks.onDone({ok: false, error: '斯诺克开球算解失败'});
                }
            }, 0);
            return {
                cancel: function () {
                    cancelled = true;
                    if (timer !== null) { root.clearTimeout(timer); timer = null; }
                }
            };
        }

        var sharedSim = createFastSnookerSim(ctx.table, bounds);
        var packMeta = analyzeRedPack(info, allBalls, pocketTargets, bounds, cueR);
        var origins = buildCueOrigins(info, info.phase === 'red' ? info.reds :
            (info.phase === 'freeColor' ? info.colors : [info.colorsByNum[info.targetColorNum]]),
            allBalls, pocketTargets, bounds);
        var offCands = buildOffensiveCandidates(info, origins, allBalls, pocketTargets, bounds, packMeta);
        var nonBankPots = [];
        var bankPots = [];
        var validPots = [];
        var fallbackMultiReds = [];
        var stage = offCands.length > 0 ? 'offense' : 'safety';
        var safeCands = stage === 'safety' ? buildSafetyCandidates(info, allBalls, bounds, pocketTargets) : null;
        var validSafes = [];
        var bestSafe = null;
        var idx = 0;

        function finish(res) {
            if (cancelled) { return; }
            if (res && res.ok) {
                res.fastClock = !info.isPractice && info.consecutiveShots >= 3;
                res.solveMs = Math.max(0, nowMs() - startedAt);
            }
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone(res);
            }
        }

        var offSimOptsAsync = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: false};
        var safeSimOptsAsync = {phase: info.phase, targetColorNum: info.targetColorNum, forbidPots: true};

        function stepChunk() {
            timer = null;
            if (cancelled) { return; }
            try {
                var end = idx + 16;
                if (stage === 'offense') {
                    for (; idx < offCands.length && idx < end; idx++) {
                        if (offCands[idx].intent === 'bank' && nonBankPots.length > 0) {
                            idx = offCands.length;
                            break;
                        }
                        if (nowMs() - startedAt > deadlineMs &&
                            (nonBankPots.length > 0 || (offCands[idx].intent === 'bank' && bankPots.length > 0))) {
                            idx = offCands.length;
                            break;
                        }
                        var sRes = runSnookerSim(ctx, offCands[idx], bounds, sharedSim, offSimOptsAsync);
                        var ev = evaluatePotCandidate(info, offCands[idx], sRes, bounds, pocketTargets, packMeta, fallbackMultiReds);
                        if (ev) {
                            if (offCands[idx].intent === 'bank' || ev.shotStyle === 'bank') { bankPots.push(ev); }
                            else { nonBankPots.push(ev); }
                        }
                    }
                    if (typeof callbacks.onProgress === 'function') {
                        var progList = nonBankPots.length > 0 ? nonBankPots : bankPots;
                        progList.sort(function (a, b) { return b.score - a.score; });
                        callbacks.onProgress(idx, Math.max(1, offCands.length), progList[0] || null);
                    }
                    if (idx < offCands.length) {
                        timer = root.setTimeout(stepChunk, 0);
                        return;
                    }
                    validPots = nonBankPots.length > 0 ? nonBankPots : bankPots;
                    validPots.sort(function (a, b) { return b.score - a.score; });
                    if (validPots.length > 0 && !(validPots[0].score < PARAMS.offenseRejectFloor && info.myBreak === 0)) {
                        var bestPot = (nowMs() - startedAt < deadlineMs) ?
                            refineBestOffensive(info, validPots, bounds, pocketTargets, packMeta, sharedSim) : validPots[0];
                        finish(bestPot);
                        return;
                    }
                    stage = 'safety';
                    safeCands = buildSafetyCandidates(info, allBalls, bounds, pocketTargets);
                    validSafes = [];
                    idx = 0;
                    if (!safeCands.length) {
                        if (!validPots.length && fallbackMultiReds.length > 0) {
                            fallbackMultiReds.sort(function (a, b) { return b.score - a.score; });
                            finish(fallbackMultiReds[0]);
                            return;
                        }
                        finish(validPots[0] || {ok: false, error: '未找到合法斯诺克击球路线'});
                        return;
                    }
                }

                // Safety stage
                var endSafe = idx + 16;
                for (; idx < safeCands.length && idx < endSafe; idx++) {
                    if (nowMs() - startedAt > deadlineMs && bestSafe) {
                        idx = safeCands.length;
                        break;
                    }
                    var sfRes = runSnookerSim(ctx, safeCands[idx], bounds, sharedSim, safeSimOptsAsync);
                    var sfEv = evaluateSafetyCandidate(info, safeCands[idx], sfRes, bounds, pocketTargets, packMeta);
                    if (sfEv) {
                        validSafes.push(sfEv);
                        if (!bestSafe || sfEv.score > bestSafe.score) {
                            bestSafe = sfEv;
                        }
                    }
                }
                if (typeof callbacks.onProgress === 'function') {
                    callbacks.onProgress(idx, Math.max(1, safeCands.length), bestSafe);
                }
                if (idx < safeCands.length) {
                    timer = root.setTimeout(stepChunk, 0);
                    return;
                }
                if (validSafes.length > 0) {
                    var refinedSafe = (nowMs() - startedAt < deadlineMs + 450) ?
                        refineBestSafety(info, validSafes, bounds, pocketTargets, packMeta, sharedSim) : bestSafe;
                    if (refinedSafe) { bestSafe = refinedSafe; }
                }
                if (bestSafe) {
                    finish(bestSafe);
                    return;
                }
                if (nowMs() - startedAt < deadlineMs) {
                    var swOrigin = {x: ctx.cue.position.x, y: ctx.cue.position.y, moveCue: false};
                    var swSeen = {};
                    var swList = [];
                    var swTgt = info.phase === 'endgameColor' ? info.targetColorNum : (info.phase === 'freeColor' ? 7 : 1);
                    for (var deg2 = 0; deg2 < 360; deg2 += 5) {
                        var rAng2 = (deg2 * Math.PI) / 180;
                        addCand(swList, swSeen, swOrigin, rAng2, ctx.maxPower * 0.50, 0, 0, ctx.maxPower, {intent: 'kickEscape', targetBall: swTgt});
                        addCand(swList, swSeen, swOrigin, rAng2, ctx.maxPower * 0.74, 0, 0, ctx.maxPower, {intent: 'kickEscape', targetBall: swTgt});
                    }
                    for (var sw2 = 0; sw2 < swList.length; sw2++) {
                        if (nowMs() - startedAt > deadlineMs && bestSafe) { break; }
                        var swRes2 = runSnookerSim(ctx, swList[sw2], bounds, sharedSim, safeSimOptsAsync);
                        var swEv2 = evaluateSafetyCandidate(info, swList[sw2], swRes2, bounds, pocketTargets, packMeta);
                        if (swEv2 && (!bestSafe || swEv2.score > bestSafe.score)) {
                            bestSafe = swEv2;
                        }
                    }
                    if (bestSafe) {
                        finish(bestSafe);
                        return;
                    }
                }
                if (!validPots.length && fallbackMultiReds.length > 0) {
                    fallbackMultiReds.sort(function (a, b) { return b.score - a.score; });
                    finish(fallbackMultiReds[0]);
                    return;
                }
                finish(validPots[0] || {ok: false, error: '未找到合法斯诺克击球路线'});
            } catch (err) {
                finish({ok: false, error: String(err)});
            }
        }

        timer = root.setTimeout(stepChunk, 0);
        return {
            cancel: function () {
                cancelled = true;
                if (timer !== null) {
                    root.clearTimeout(timer);
                    timer = null;
                }
            }
        };
    }

    function nominateAndExecute(guide, rec, callbacks) {
        callbacks = callbacks || {};
        var solver = bs();
        var cancelled = false;
        var timer = null;
        var shootJob = null;

        function finish(res) {
            if (!cancelled && typeof callbacks.onDone === 'function') {
                callbacks.onDone(res);
            }
        }

        function fireAsync() {
            if (cancelled) { return; }
            timer = null;
            var execFn = solver && typeof solver.executeShotAsync === 'function' ? solver.executeShotAsync : null;
            if (!execFn) {
                var fired = solver.executeShot(guide, rec);
                if (fired && fired.ok) {
                    rec.fired = true;
                    finish(rec);
                } else {
                    finish({ok: false, error: (fired && fired.reason) || '出杆失败', rec: rec});
                }
                return;
            }
            try {
                shootJob = execFn(guide, rec, {
                    onDone: function (fired) {
                        shootJob = null;
                        if (cancelled) { return; }
                        if (fired && fired.ok) {
                            rec.fired = true;
                            finish(rec);
                        } else {
                            finish({ok: false, error: (fired && fired.reason) || '出杆失败', rec: rec});
                        }
                    }
                });
            } catch (err) {
                finish({ok: false, error: String(err), rec: rec});
            }
        }

        var check = inspectTurn(guide);
        if (!check.ready) {
            finish({ok: false, error: check.reason || '回合已变更'});
            return {cancel: function () {}};
        }
        var rules = check.ctx.rules;
        var pool = check.ctx.view && check.ctx.view.poolCanvas;
        var needCall = !!(rules && (rules.isNeedNominate || (pool && pool.m_isCallingPockets)));
        var nomIdx = rec.nominatePocketIndex;
        if (needCall && (nomIdx === undefined || nomIdx < 0)) {
            nomIdx = 0;
        }
        var shouldNominate = nomIdx >= 0 && rules && rules.m_nominatePocket &&
            (needCall || !rules.m_nominatePocketOnlyBlack);

        if (shouldNominate && typeof rules.nominatePocket === 'function' && rules.m_nominatePocketIndex !== nomIdx) {
            try { rules.nominatePocket(nomIdx); } catch (ignored) {}
            var nomDelay = (solver && typeof solver.scaleDelayByShotSpeed === 'function') ?
                solver.scaleDelayByShotSpeed(NOMINATE_DELAY_MS, 150) : NOMINATE_DELAY_MS;
            timer = root.setTimeout(fireAsync, nomDelay);
        } else {
            fireAsync();
        }

        return {
            cancel: function () {
                cancelled = true;
                if (timer !== null) { root.clearTimeout(timer); timer = null; }
                if (shootJob && typeof shootJob.cancel === 'function') { shootJob.cancel(); shootJob = null; }
            }
        };
    }

    function runTurnAsync(guide, callbacks) {
        callbacks = callbacks || {};
        var info = inspectTurn(guide);
        if (!info.ready) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: info.reason || '当前不可击球'});
            }
            return {cancel: function () {}};
        }
        var cancelled = false;
        var innerJob = null;
        innerJob = solveTurnAsync(guide, info, {
            onProgress: callbacks.onProgress,
            onDone: function (res) {
                innerJob = null;
                if (cancelled) { return; }
                if (!res || !res.ok) {
                    if (typeof callbacks.onDone === 'function') {
                        callbacks.onDone(res || {ok: false, error: '斯诺克算解失败'});
                    }
                    return;
                }
                innerJob = nominateAndExecute(guide, res, callbacks);
            }
        });
        return {
            cancel: function () {
                cancelled = true;
                if (innerJob && typeof innerJob.cancel === 'function') {
                    innerJob.cancel();
                }
            }
        };
    }

    function formatAction(res) {
        if (!res) { return ''; }
        if (!res.ok) { return res.error || '未找到斯诺克方案'; }
        if (res.phase === 'break') {
            return '斯诺克开球：薄红回顶库' + (res.snookeredOpp ? '(做斯诺克)' : '') + ' · ' + res.powerPct + '%力';
        }
        if (res.isSafety) {
            if (res.intent === 'kickEscape') {
                return '斯诺克解球：一库解碰' + (COLOR_NAMES[res.firstTargetNumber] || '目标球') +
                    (res.snookeredOpp ? '(反做斯诺克)' : '') + ' · ' + res.powerPct + '%力';
            }
            return '斯诺克防守：' + (res.snookeredOpp ? '做斯诺克' : '安全球回防') + ' · ' + res.powerPct + '%力';
        }
        var tag = res.is147Alive ? ('冲147·单杆' + ((res.myBreak || 0) + (res.pottedBallNum || 1))) : '清台';
        if (res.phase === 'freeColor' && res.pottedBallNum < 7 && res.is147Alive) {
            tag = '保杆降级';
        }
        var ballLabel = COLOR_NAMES[res.pottedBallNum] || (res.pottedBallNum + '号');
        var nextLabel = '';
        if (res.posTargetNum === 7 && res.phase === 'red') { nextLabel = ' → 叫黑7'; }
        else if (res.posTargetNum >= 2 && res.posTargetNum <= 7 && res.phase !== 'freeColor') {
            nextLabel = ' → 叫' + (COLOR_NAMES[res.posTargetNum] || res.posTargetNum);
        }
        var styleTag = res.shotStyle === 'bank' ? ' [翻袋]' : (res.shotStyle === 'plant' ? ' [传球]' : '');
        var kTag = res.liberatedReds > 0 ? '(K散红堆)' : '';
        return '斯诺克[' + tag + ']：进' + ballLabel + kTag + nextLabel + ' · ' + res.powerPct + '%力' + styleTag;
    }

    function extractBoardFeaturesFromBalls(balls, table, cueBall, stateOpts) {
        stateOpts = stateOpts || {};
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        var cueR = (cueBall && cueBall.radius) || DEFAULT_BALL_RADIUS;
        var bounds = table && table.m_cTableCollisionBounds ? getBoundsRect(table.m_cTableCollisionBounds) : null;
        var pocketTargets = table ? getSnookerPocketTargets(table, stateOpts.lockedPockets) : [];
        var cx = cueBall && cueBall.position ? cueBall.position.x : 0;
        var cy = cueBall && cueBall.position ? cueBall.position.y : 0;

        var simBalls = [];
        var reds = [];
        var colors = [];
        var colorsByNum = {};
        var minColorNum = 99;
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b === cueBall || b.number <= 0 || b.state !== inPlay) { continue; }
            simBalls.push(b);
            if (isSnookerRed(b)) {
                reds.push(b);
            } else if (isSnookerColor(b)) {
                colors.push(b);
                colorsByNum[b.number] = b;
                if (b.number < minColorNum) { minColorNum = b.number; }
            }
        }

        var phase = stateOpts.phase || (reds.length > 0 ? 'red' : 'endgameColor');
        var targetColorNum = stateOpts.targetColorNum !== undefined ? stateOpts.targetColorNum :
            (minColorNum < 99 ? minColorNum : -1);
        var myScore = Number(stateOpts.myScore) || 0;
        var oppScore = Number(stateOpts.oppScore) || 0;
        var myBreak = Number(stateOpts.myBreak) || 0;
        var isBallInHand = stateOpts.isBallInHand ? 1 : 0;

        var endgameSum = 0;
        if (reds.length > 0 || phase === 'freeColor') {
            endgameSum = 27;
        } else {
            for (var ci = 0; ci < colors.length; ci++) {
                endgameSum += colors[ci].number;
            }
        }
        var pointsRem = reds.length * 8 + (phase === 'freeColor' ? 7 : 0) + endgameSum;
        var scoreDiff = myScore - oppScore;
        var myPastWinLine = scoreDiff > pointsRem ? 1 : 0;
        var oppPastWinLine = (-scoreDiff) > pointsRem ? 1 : 0;

        var openReds = 0;
        var playableBlackReds = 0;
        var clusteredReds = 0;
        var redsBlockingBlack = 0;
        var blackBall = colorsByNum[7] || null;
        var bPos = blackBall ? blackBall.position : DEFAULT_COLOR_SPOTS[7];
        for (var ri = 0; ri < reds.length; ri++) {
            var rb = reds[ri];
            var st = countBallOpenPockets(rb, null, simBalls, pocketTargets, bounds, cueR, 0);
            var tight = isBallClustered(rb, simBalls, cueBall, PARAMS.clusterTightScale);
            if (st.openCount > 0) {
                openReds++;
                if (rb.position.x > 22 && !tight) {
                    playableBlackReds++;
                }
            }
            if (st.openCount === 0 && isBallClustered(rb, simBalls, cueBall, PARAMS.clusterPackScale)) {
                clusteredReds++;
            }
            var dbx = rb.position.x - bPos.x;
            var dby = rb.position.y - bPos.y;
            if (Math.sqrt(dbx * dbx + dby * dby) < 36 && rb.position.x > 70) {
                redsBlockingBlack++;
            }
        }

        var legalTargets = phase === 'endgameColor' ?
            (colorsByNum[targetColorNum] ? [colorsByNum[targetColorNum]] : []) :
            (phase === 'freeColor' ? colors : reds);
        var clearLegalTargets = 0;
        var bestTargetCos = 0;
        var secondTargetCos = 0;
        var bestTargetDist = 320;
        var bestTargetScore = -2600;
        var exposedLegal = 0;
        for (var ti = 0; ti < legalTargets.length; ti++) {
            var tb = legalTargets[ti];
            if (!tb) { continue; }
            if (canCueTouchBallAnyEdge(cx, cy, tb, simBalls, cueBall, cueR, 0.22)) {
                exposedLegal++;
            }
            var potRes = scoreDirectPotFromPoint(cx, cy, tb, cueBall, simBalls, cueBall, pocketTargets, bounds, cueR, {minCosCut: 0.20});
            if (potRes.pocketIndex >= 0) {
                clearLegalTargets++;
                if (potRes.cosCut > bestTargetCos) {
                    secondTargetCos = bestTargetCos;
                    bestTargetCos = potRes.cosCut;
                } else if (potRes.cosCut > secondTargetCos) {
                    secondTargetCos = potRes.cosCut;
                }
                if (potRes.score > bestTargetScore) {
                    bestTargetScore = potRes.score;
                    bestTargetDist = potRes.dist;
                }
            }
        }
        var canTouchLegal = exposedLegal > 0 ? 1 : 0;
        var legalDenom = Math.max(1, legalTargets.length);

        var blackOpen = 0;
        var blackDirectFromCue = 0;
        if (blackBall) {
            var bkNoCue = countBallOpenPockets(blackBall, null, simBalls, pocketTargets, bounds, cueR, 0);
            blackOpen = bkNoCue.openCount > 0 ? 1 : 0;
            var bkFromCue = scoreDirectPotFromPoint(cx, cy, blackBall, cueBall, simBalls, cueBall, pocketTargets, bounds, cueR, {minCosCut: 0.25});
            blackDirectFromCue = bkFromCue.pocketIndex >= 0 ? 1 : 0;
        }
        var pinkOrBlueOpen = 0;
        if (colorsByNum[6]) {
            if (countBallOpenPockets(colorsByNum[6], null, simBalls, pocketTargets, bounds, cueR, 0).openCount > 0) {
                pinkOrBlueOpen = 1;
            }
        }
        if (!pinkOrBlueOpen && colorsByNum[5]) {
            if (countBallOpenPockets(colorsByNum[5], null, simBalls, pocketTargets, bounds, cueR, 0).openCount > 0) {
                pinkOrBlueOpen = 1;
            }
        }
        var baulkSpotsOk = 0;
        for (var bc = 2; bc <= 4; bc++) {
            var bcb = colorsByNum[bc];
            var sp = DEFAULT_COLOR_SPOTS[bc];
            if (bcb && sp) {
                var sdx = bcb.position.x - sp.x;
                var sdy = bcb.position.y - sp.y;
                if (sdx * sdx + sdy * sdy < 4.0) { baulkSpotsOk++; }
            }
        }

        var cueNearRail = 0;
        if (bounds) {
            var rm = cueR + 1.8;
            if (cx <= bounds.left + rm || cx >= bounds.right - rm ||
                cy <= bounds.top + rm || cy >= bounds.bottom - rm) {
                cueNearRail = 1;
            }
        }
        var cueNearJaw = 0;
        var propsPockets = (table && table.m_cTableProperties && table.m_cTableProperties.pockets) || [];
        var jawDist = ((table && table.m_cTableProperties && table.m_cTableProperties.pocketRadius) || 8) + 5.5;
        for (var jp = 0; jp < propsPockets.length; jp++) {
            var jdx = cx - propsPockets[jp].x;
            var jdy = cy - propsPockets[jp].y;
            if (jdx * jdx + jdy * jdy < jawDist * jawDist) {
                cueNearJaw = 1;
                break;
            }
        }

        return [
            Math.min(1, reds.length / 15),
            Math.min(1, colors.length / 6),
            clamp(scoreDiff / 60, -1, 1),
            Math.min(1, pointsRem / 147),
            clamp(scoreDiff / Math.max(27, pointsRem), -1, 1),
            myPastWinLine,
            oppPastWinLine,
            Math.min(1, myBreak / 147),
            phase === 'red' ? 1 : 0,
            phase === 'freeColor' ? 1 : 0,
            phase === 'endgameColor' ? 1 : 0,
            isBallInHand,
            Math.min(1, openReds / 15),
            Math.min(1, playableBlackReds / 15),
            Math.min(1, clusteredReds / 15),
            Math.min(1, redsBlockingBlack / 15),
            Math.min(1, clearLegalTargets / legalDenom),
            clamp(bestTargetCos, 0, 1),
            clamp(secondTargetCos, 0, 1),
            Math.min(1, bestTargetDist / 320),
            clamp(bestTargetScore / 2600, -1, 1),
            canTouchLegal,
            Math.min(1, exposedLegal / legalDenom),
            blackOpen,
            blackDirectFromCue,
            pinkOrBlueOpen,
            baulkSpotsOk / 3,
            clamp(cx / 128.5, -1, 1),
            Math.min(1, Math.abs(cy) / 63.5),
            cx < -72 ? 1 : 0,
            cueNearRail,
            cueNearJaw
        ];
    }

    function extractBoardFeatures(guide, overrides) {
        var info = inspectTurn(guide);
        if (!info || !info.ctx || !info.ctx.table || !info.ctx.cue) {
            return null;
        }
        overrides = overrides || {};
        return extractBoardFeaturesFromBalls(
            info.ctx.table.m_cBalls || [],
            info.ctx.table,
            info.ctx.cue,
            {
                phase: overrides.phase !== undefined ? overrides.phase : info.phase,
                targetColorNum: overrides.targetColorNum !== undefined ? overrides.targetColorNum : info.targetColorNum,
                myScore: overrides.myScore !== undefined ? overrides.myScore : info.myScore,
                oppScore: overrides.oppScore !== undefined ? overrides.oppScore : info.oppScore,
                myBreak: overrides.myBreak !== undefined ? overrides.myBreak : info.myBreak,
                isBallInHand: overrides.isBallInHand !== undefined ? !!overrides.isBallInHand : !!info.ctx.cueMovable,
                lockedPockets: info.lockedPockets
            }
        );
    }

    function evalValueModel(features, model) {
        model = model || VALUE_MODEL;
        if (!model || !Array.isArray(model.layers) || !model.layers.length) {
            return 0.5;
        }
        var x = features.slice();
        if (Array.isArray(model.mean) && Array.isArray(model.std)) {
            for (var n = 0; n < x.length; n++) {
                var sd = model.std[n];
                x[n] = (x[n] - (model.mean[n] || 0)) / (sd && sd > 1e-6 ? sd : 1);
            }
        }
        for (var l = 0; l < model.layers.length; l++) {
            var layer = model.layers[l];
            var w = layer.w;
            var b = layer.b;
            var act = layer.activation || 'relu';
            var outLen = b.length;
            var next = new Array(outLen);
            for (var j = 0; j < outLen; j++) {
                var sum = b[j];
                var row = w[j];
                for (var i = 0; i < x.length; i++) {
                    sum += row[i] * x[i];
                }
                if (act === 'relu') {
                    next[j] = sum > 0 ? sum : 0;
                } else if (act === 'tanh') {
                    var ep = Math.exp(clamp(sum, -20, 20));
                    var em = Math.exp(-clamp(sum, -20, 20));
                    next[j] = (ep - em) / (ep + em);
                } else if (act === 'sigmoid') {
                    next[j] = 1 / (1 + Math.exp(-clamp(sum, -20, 20)));
                } else {
                    next[j] = sum;
                }
            }
            x = next;
        }
        return clamp(x[0], 0, 1);
    }

    function clear() {
        uiState.stepKey = '';
        uiState.stepSeenAt = 0;
        uiState.cooldownUntil = 0;
    }

    root.__poolGuideSnookerAuto = {
        inspectTurn: inspectTurn,
        turnSignature: turnSignature,
        solveTurnSync: solveTurnSync,
        runTurnAsync: runTurnAsync,
        nominateAndExecute: nominateAndExecute,
        stepUiFlow: stepUiFlow,
        formatAction: formatAction,
        predictColorRespotPos: predictColorRespotPos,
        canCueTouchBallAnyEdge: canCueTouchBallAnyEdge,
        evaluateSnookerShadow: evaluateSnookerShadow,
        evaluateOpponentThreat: evaluateOpponentThreat,
        analyzeSnookerTrajectory: analyzeSnookerTrajectory,
        getParams: getParams,
        getDefaultParams: getDefaultParams,
        setParams: setParams,
        resetParams: resetParams,
        setStyleMode: setStyleMode,
        getStyleMode: getStyleMode,
        getStylePresets: getStylePresets,
        setValueModel: setValueModel,
        getValueModel: getValueModel,
        extractBoardFeatures: extractBoardFeatures,
        extractBoardFeaturesFromBalls: extractBoardFeaturesFromBalls,
        evalValueModel: evalValueModel,
        clear: clear
    };
}(window));
