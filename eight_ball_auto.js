/* Pure-physics full-auto Chinese 8-Ball solver & turn controller. Strict ES5 for Android WebView. */
(function (root) {
    'use strict';

    var DT = 0.01;
    var MAX_SIM_STEPS = 2400;
    var NOMINATE_DELAY_MS = 450;
    var DING_BALL_DELAY_MS = 260;
    var REQUIRED_CUSHIONS = [
        [2, 3, 4],
        [2, 3, 4, 5],
        [3, 4, 5],
        [0, 1, 5],
        [0, 1, 2, 5],
        [0, 1, 2]
    ];

    var DEFAULT_PARAMS = {
        groupBiasMissingBall: 105.0722,
        groupBiasOpenBall: 36.3288,
        clusterRadiusScale: 2.7762,
        railFrozenMargin: 1.4203,
        geomCosWeight: 417.8953,
        geomDistWeight: 1.0071,
        geomBiasScale: 0.389,
        geomMoveCueBonus: 55.3615,
        geomDeadClusterRange: 120.7433,
        geomDeadClusterWeight: 0.7749,
        kLiberatedOwn: 2942.9971,
        kNewlyDeadOwn: 1877.146,
        kLiberatedOppDefault: 1684.3547,
        kLiberatedOppCleanOwn: 1558.225,
        kNewlyDeadOpp: 237.5585,
        kNewlyClusteredOwn: 893.4256,
        kEightOpened: 2647.4752,
        kEightClosed: 2115.6353,
        kTimingMultiplier: 1.4238,
        kTrapPenalty: 2847.6073,
        cutNoShapeWeight: 722.4551,
        cutDeadStraightScore: 652.0495,
        cutIdealScore: 832.5512,
        cutMidFloor: 296.275,
        cutThinFloor: -246.0364,
        posClearBase: 1695.8796,
        posDistCGWeight: 0.6981,
        posDistBPWeight: 0.8953,
        posTooClosePenalty: 77.8623,
        posLooseCosWeight: 224.9593,
        posLooseDistWeight: 0.5232,
        posSecondBallWeight: 0.5072,
        posThirdBallWeight: 0.1984,
        posTwoStepBonus: 555.0427,
        posTwoStepPenalty: 153.3616,
        posKeyBallBonus: 218.6976,
        posNoClearCanTouchBase: -2009.3463,
        posSnookerCanKickScore: -3191.3436,
        posSnookerNoKickScore: -6293.9094,
        posCueRailPenalty: 240.5266,
        posCueJawPenalty: 461.2678,
        posEmptyTargetScore: 2458.9214,
        potBaseScore: 6665.343,
        potOwnBallBonus: 1533.7798,
        potOppBallPenalty: 2366.3707,
        potPowerPenalty: 0.4228,
        safetyBaseScore: 1133.4924,
        safetyOppEvalWeight: 1.2006,
        safetyKNetWeight: 1.2006,
        safetyDistWeight: 2.1552,
        safetyRailBonus: 240.2322,
        safetyOwnNearPocketScale: 8.4596,
        safetyOwnNearPocketCap: 389.0202,
        safetyJawPenalty: 331.0804,
        safetyPowerPenalty: 0.6778,
        safetyTriggerScore: 6892.4569,
        trickTriggerScore: 7832.3154,
        refineEarlyStopPosScore: 1891.6457,
        safetyEarlyStopScore: 6397.8811,
        cleanDirectBonus: 950,
        bankPotPenalty: 1350,
        comboPotPenalty: 1100,
        kickPotPenalty: 1950,
        secondaryPotBonusScale: 0.45,
        highPowerPotPenalty: 650,
        kSmashPowerCap: 0.78,
        valueNetWeight: 0,
        valueNetBlend: 0
    };

    var AGGRESSIVE_PARAMS = {
        groupBiasMissingBall: 105.0722,
        groupBiasOpenBall: 36.3288,
        clusterRadiusScale: 2.7762,
        railFrozenMargin: 1.4203,
        geomCosWeight: 417.8953,
        geomDistWeight: 1.0071,
        geomBiasScale: 0.389,
        geomMoveCueBonus: 55.3615,
        geomDeadClusterRange: 120.7433,
        geomDeadClusterWeight: 0.7749,
        kLiberatedOwn: 2942.9971,
        kNewlyDeadOwn: 1877.146,
        kLiberatedOppDefault: 1684.3547,
        kLiberatedOppCleanOwn: 1558.225,
        kNewlyDeadOpp: 237.5585,
        kNewlyClusteredOwn: 893.4256,
        kEightOpened: 2647.4752,
        kEightClosed: 2115.6353,
        kTimingMultiplier: 1.4238,
        kTrapPenalty: 2847.6073,
        cutNoShapeWeight: 722.4551,
        cutDeadStraightScore: 652.0495,
        cutIdealScore: 832.5512,
        cutMidFloor: 296.275,
        cutThinFloor: -246.0364,
        posClearBase: 1695.8796,
        posDistCGWeight: 0.6981,
        posDistBPWeight: 0.8953,
        posTooClosePenalty: 77.8623,
        posLooseCosWeight: 224.9593,
        posLooseDistWeight: 0.5232,
        posSecondBallWeight: 0.5072,
        posThirdBallWeight: 0.1984,
        posTwoStepBonus: 555.0427,
        posTwoStepPenalty: 153.3616,
        posKeyBallBonus: 218.6976,
        posNoClearCanTouchBase: -2009.3463,
        posSnookerCanKickScore: -3191.3436,
        posSnookerNoKickScore: -6293.9094,
        posCueRailPenalty: 240.5266,
        posCueJawPenalty: 461.2678,
        posEmptyTargetScore: 2458.9214,
        potBaseScore: 6665.343,
        potOwnBallBonus: 1533.7798,
        potOppBallPenalty: 2366.3707,
        potPowerPenalty: 0.4228,
        safetyBaseScore: 1133.4924,
        safetyOppEvalWeight: 1.2006,
        safetyKNetWeight: 1.2006,
        safetyDistWeight: 2.1552,
        safetyRailBonus: 240.2322,
        safetyOwnNearPocketScale: 8.4596,
        safetyOwnNearPocketCap: 389.0202,
        safetyJawPenalty: 331.0804,
        safetyPowerPenalty: 0.6778,
        safetyTriggerScore: 6892.4569,
        trickTriggerScore: 7832.3154,
        refineEarlyStopPosScore: 1891.6457,
        safetyEarlyStopScore: 6397.8811,
        cleanDirectBonus: 0,
        bankPotPenalty: 0,
        comboPotPenalty: 0,
        kickPotPenalty: 0,
        secondaryPotBonusScale: 1,
        highPowerPotPenalty: 0,
        kSmashPowerCap: 0.92,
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

    function isRuleClass(object, name) {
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

    function clamp(val, lo, hi) {
        return Math.max(lo, Math.min(hi, val));
    }

    function ballGroup(ball) {
        if (!ball) { return 0; }
        if (ball.number === 8 || ball.classification === 3) { return 3; }
        if (ball.classification === 2 || (ball.number >= 9 && ball.number <= 15)) { return 2; }
        if (ball.classification === 1 || (ball.number >= 1 && ball.number <= 7)) { return 1; }
        return 1;
    }

    function isStrictOwnTurn(guide, ctx) {
        var solver = bs();
        if (!solver || !solver.isOwnTurn(guide)) { return false; }
        if (root.GameModel && root.GameModel.instance && root.GameModel.instance.tableState === 10) {
            return false;
        }
        if (ctx.rules && ctx.rules._isGameEnd === true) { return false; }
        var isTuiQiu = !!((ctx.rules && ctx.rules.isTuiQiu) || (ctx.table && ctx.table._isTuiQiu));
        var view = ctx.view;
        if (!isTuiQiu && view && Array.isArray(view._chairUsers) && view._chairUsers.length > 0) {
            if (view._isAddGame === false) { return false; }
            var chair = Number(view._curChairId);
            var userId = root.MainUser && root.MainUser.instance ? root.MainUser.instance.id : null;
            if (isFinite(chair) && chair > 0 && view._chairUsers[chair] &&
                userId !== undefined && userId !== null) {
                if (String(view._chairUsers[chair].id) !== String(userId)) { return false; }
            }
        }
        if (ctx.rules && ctx.rules.playerInTurn && root.egret && typeof root.egret.is === 'function' &&
            typeof root.LocalPoolPlayer === 'function') {
            if (!isRuleClass(ctx.rules, 'Rules8BallDanRenLianXi') &&
                !isRuleClass(ctx.rules, 'Rules8BallAiData') &&
                !root.egret.is(ctx.rules.playerInTurn, 'LocalPoolPlayer')) {
                return false;
            }
        }
        return true;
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

    function resolveAssignedGroup(rules) {
        if (!rules) { return -1; }
        var g = -1;
        if (typeof rules.getPlayerBallGroup === 'function') {
            try { g = rules.getPlayerBallGroup(rules.playerInTurn); } catch (ignored) {}
        }
        if ((g === undefined || g === null || g < 0) && typeof rules.playerBallGroup === 'number') {
            g = rules.playerBallGroup;
        }
        if ((g === undefined || g === null || g < 0) && Array.isArray(rules.m_cPlayerBallGroup) &&
            typeof rules.m_nPlayerInTurn === 'number' && rules.m_nPlayerInTurn >= 0) {
            g = rules.m_cPlayerBallGroup[rules.m_nPlayerInTurn];
        }
        return (g === 1 || g === 2 || g === 3) ? g : -1;
    }

    function inspectTurn(guide) {
        var solver = bs();
        if (!solver || !solver.available() || !guide) {
            return {ready: false, reason: 'physics-unavailable'};
        }
        var ctx = solver.detectContext(guide);
        if (ctx.mode !== 'eight' || !ctx.table || !ctx.cue ||
            !ctx.table.m_cTableShape || !ctx.table.m_cTableCollisionBounds || !ctx.table.m_cTableProperties) {
            return {ready: false, reason: 'not-eight-ball'};
        }
        if (!isStrictOwnTurn(guide, ctx)) {
            return {ready: false, reason: 'not-own-turn'};
        }
        if (solver.isReadyForAutoLag(guide)) {
            return {ready: true, phase: 'lag', ctx: ctx, guide: guide};
        }
        if (solver.isReadyForAutoBreak(guide)) {
            return {ready: true, phase: 'break', ctx: ctx, guide: guide};
        }
        if (ctx.isBreak || (ctx.rules && ctx.rules.isTuiQiu) || ctx.table._isTuiQiu) {
            return {ready: false, reason: 'busy-or-not-ready'};
        }
        if (isPhysicallyMoving(ctx)) {
            return {ready: false, reason: 'balls-moving'};
        }

        var pool = ctx.view && ctx.view.poolCanvas;
        var needDingBall = !!(ctx.rules && ctx.rules._isDingBall && ctx.rules._dingBallIndex < 0);
        var needNominate = !!(ctx.rules && ctx.rules.isNeedNominate) || !!(pool && pool.m_isCallingPockets);
        var waitingSelection = needDingBall || needNominate;

        if (!waitingSelection) {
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
        var solids = [];
        var stripes = [];
        var eightBall = null;
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!solver.onPlayTable(b, ctx.cue)) { continue; }
            var grp = ballGroup(b);
            if (grp === 3) { eightBall = b; }
            else if (grp === 2) { stripes.push(b); }
            else { solids.push(b); }
        }
        var totalObjectBalls = solids.length + stripes.length + (eightBall ? 1 : 0);
        if (totalObjectBalls === 0) {
            return {ready: false, reason: 'no-balls'};
        }

        var isPractice = isRuleClass(ctx.rules, 'Rules8BallDanRenLianXi');
        var rState = (ctx.rules && typeof ctx.rules.m_nState === 'number') ? ctx.rules.m_nState : 1;
        var phase = 'open';
        var myGroup = -1;

        if (isPractice) {
            if (solids.length + stripes.length > 0) {
                phase = 'practice';
                myGroup = 0;
            } else {
                phase = 'eight';
                myGroup = 3;
            }
        } else if (rState === 1) {
            if (solids.length + stripes.length === 0 && eightBall) {
                phase = 'eight';
                myGroup = 3;
            } else {
                phase = 'open';
                myGroup = -1;
            }
        } else {
            var assigned = resolveAssignedGroup(ctx.rules);
            if (assigned === 1 && solids.length === 0) { assigned = 3; }
            if (assigned === 2 && stripes.length === 0) { assigned = 3; }
            if (assigned === 3) {
                phase = 'eight';
                myGroup = 3;
            } else if (assigned === 1 || assigned === 2) {
                phase = 'group';
                myGroup = assigned;
            } else if (solids.length + stripes.length === 0 && eightBall) {
                phase = 'eight';
                myGroup = 3;
            } else {
                phase = 'open';
                myGroup = -1;
            }
        }

        var nominateFlag = !!(ctx.rules && ctx.rules.m_nominatePocket);
        var onlyBlack = !!(ctx.rules && ctx.rules.m_nominatePocketOnlyBlack);
        var mustCallPocket = needNominate || (nominateFlag && (rState === 2) && (!onlyBlack || myGroup === 3));
        var lockedPockets = (ctx.rules && typeof ctx.rules.getLockPocketsArr === 'function') ?
            ctx.rules.getLockPocketsArr() : null;
        var needEightCushion = (myGroup === 3) && nominateFlag &&
            !!((ctx.rules && ctx.rules._isTargetBallContactCushion) || (isPractice && totalObjectBalls === 1));
        var fixedDingBallIndex = (ctx.rules && ctx.rules._isDingBall && typeof ctx.rules._dingBallIndex === 'number' &&
            ctx.rules._dingBallIndex >= 0) ? ctx.rules._dingBallIndex : -1;
        var chooseDingBall = !!(ctx.rules && ctx.rules._isDingBall &&
            (ctx.rules._dingBallIndex === undefined || ctx.rules._dingBallIndex < 0));

        return {
            ready: true,
            phase: phase,
            myGroup: myGroup,
            isPractice: isPractice,
            rState: rState,
            mustCallPocket: mustCallPocket,
            needNominate: needNominate,
            needDingBall: needDingBall,
            lockedPockets: lockedPockets,
            needEightCushion: needEightCushion,
            fixedDingBallIndex: fixedDingBallIndex,
            chooseDingBall: chooseDingBall,
            solids: solids,
            stripes: stripes,
            eightBall: eightBall,
            totalObjectBalls: totalObjectBalls,
            ctx: ctx,
            guide: guide
        };
    }

    function turnSignature(guide, info) {
        var solver = bs();
        if (!info) { info = inspectTurn(guide); }
        if (!info || !info.ready) { return ''; }
        if (info.phase === 'lag') { return 'lag:' + solver.lagSignature(guide); }
        if (info.phase === 'break') { return 'break:' + solver.breakSignature(guide); }
        var ctx = info.ctx;
        var balls = (ctx.table && ctx.table.m_cBalls) || [];
        var parts = [
            info.phase,
            info.myGroup,
            ctx.cueMovable ? 1 : 0,
            info.mustCallPocket ? 1 : 0,
            info.fixedDingBallIndex,
            (ctx.rules && ctx.rules.m_nConsecutiveTurns) || 0
        ];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b) { continue; }
            parts.push(b.number + ':' + b.state + ':' + Math.round(b.position.x * 10) + ',' + Math.round(b.position.y * 10));
        }
        return parts.join('|');
    }

    function getBoundsRect(bounds) {
        var left = bounds.left !== undefined ? bounds.left : bounds.x;
        var top = bounds.top !== undefined ? bounds.top : bounds.y;
        var right = bounds.right !== undefined ? bounds.right : (left + bounds.width);
        var bottom = bounds.bottom !== undefined ? bounds.bottom : (top + bounds.height);
        return {left: left, right: right, top: top, bottom: bottom};
    }

    function getPocketTargets(table, lockedPockets) {
        var props = table.m_cTableProperties;
        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var pockets = (props && props.pockets) || [];
        var pRad = (props && props.pocketRadius) || 8;
        var inset = Math.min(3.2, pRad * 0.35);
        var mouths = [
            {x: bounds.left + inset, y: bounds.top + inset},
            {x: (bounds.left + bounds.right) / 2, y: bounds.top + 0.6},
            {x: bounds.right - inset, y: bounds.top + inset},
            {x: bounds.right - inset, y: bounds.bottom - inset},
            {x: (bounds.left + bounds.right) / 2, y: bounds.bottom - 0.6},
            {x: bounds.left + inset, y: bounds.bottom - inset}
        ];
        var out = [];
        for (var pk = 0; pk < pockets.length; pk++) {
            if (lockedPockets && lockedPockets[pk]) { continue; }
            out.push({
                index: pk,
                center: pockets[pk],
                mouth: mouths[pk] || pockets[pk]
            });
        }
        return out;
    }

    function segmentBlocked(ax, ay, bx, by, balls, skipA, skipB, clearance) {
        var vx = bx - ax;
        var vy = by - ay;
        var lenSq = vx * vx + vy * vy;
        if (lenSq < 1e-6) { return false; }
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b === skipA || b === skipB) { continue; }
            var r = (b.radius || 3.53) + clearance - 0.15;
            var wx = b.position.x - ax;
            var wy = b.position.y - ay;
            var t = (wx * vx + wy * vy) / lenSq;
            if (t <= 0.02 || t >= 0.98) { continue; }
            var px = ax + t * vx - b.position.x;
            var py = ay + t * vy - b.position.y;
            if (px * px + py * py < r * r) { return true; }
        }
        return false;
    }

    function isValidCuePlacement(table, cue, x, y, allInPlay) {
        var cueR = (cue && cue.radius) || 3.53;
        var margin = cueR + 0.6;
        var rect = getBoundsRect(table.respotBounds || table.m_cTableCollisionBounds);
        if (x < rect.left + margin || x > rect.right - margin ||
            y < rect.top + margin || y > rect.bottom - margin) {
            return false;
        }
        for (var i = 0; i < allInPlay.length; i++) {
            var b = allInPlay[i];
            if (!b || b === cue) { continue; }
            var sep = cueR + (b.radius || cueR) + 0.45;
            var dx = x - b.position.x;
            var dy = y - b.position.y;
            if (dx * dx + dy * dy < sep * sep) { return false; }
        }
        return true;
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

    function computeGroupBias(info, allBalls, pocketTargets) {
        if (info.phase !== 'open') { return {1: 0, 2: 0}; }
        var bias = {1: 0, 2: 0};
        var groups = [[1, info.solids], [2, info.stripes]];
        var cueR = (info.ctx.cue && info.ctx.cue.radius) || 3.53;
        for (var g = 0; g < groups.length; g++) {
            var grpId = groups[g][0];
            var grpBalls = groups[g][1];
            var openCount = 0;
            for (var i = 0; i < grpBalls.length; i++) {
                var b = grpBalls[i];
                var hasLane = false;
                for (var p = 0; p < pocketTargets.length; p++) {
                    var pk = pocketTargets[p];
                    if (!segmentBlocked(b.position.x, b.position.y, pk.mouth.x, pk.mouth.y,
                        allBalls, b, info.ctx.cue, b.radius || cueR)) {
                        hasLane = true;
                        break;
                    }
                }
                if (hasLane) { openCount++; }
            }
            bias[grpId] = (7 - grpBalls.length) * PARAMS.groupBiasMissingBall + openCount * PARAMS.groupBiasOpenBall;
        }
        return bias;
    }

    function isGhostBallAccessible(gx, gy, ux, uy, ball, cue, allBalls, bounds, cueR) {
        if (bounds) {
            var margin = cueR - 0.35;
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
            if (dx * dx + dy * dy < minSep * minSep) { return false; }
        }
        // Verify at least one approach corridor (0, ±38°, ±62° from pocket line) is clear for ~2.5r behind ghost ball
        var probeDist = cueR * 2.5;
        var baseAng = Math.atan2(-uy, -ux);
        var offsets = [0, 0.66, -0.66, 1.08, -1.08];
        for (var a = 0; a < offsets.length; a++) {
            var ang = baseAng + offsets[a];
            var px = gx + Math.cos(ang) * probeDist;
            var py = gy + Math.sin(ang) * probeDist;
            if (bounds) {
                if (px < bounds.left + cueR * 0.6 || px > bounds.right - cueR * 0.6 ||
                    py < bounds.top + cueR * 0.6 || py > bounds.bottom - cueR * 0.6) {
                    continue;
                }
            }
            if (!segmentBlocked(px, py, gx, gy, allBalls, ball, cue, cueR * 0.92)) {
                return true;
            }
        }
        return false;
    }

    function countBallOpenPockets(ball, cue, allBalls, pocketTargets, bounds, cueRadius) {
        var r = ball.radius || 3.53;
        var cueR = (cue && cue.radius) || cueRadius || r;
        var openCount = 0;
        var bestCos = 0;
        var nearestPocketDist = 9999;
        for (var p = 0; p < pocketTargets.length; p++) {
            var pk = pocketTargets[p];
            var dx = pk.mouth.x - ball.position.x;
            var dy = pk.mouth.y - ball.position.y;
            var distBP = Math.sqrt(dx * dx + dy * dy);
            if (distBP < nearestPocketDist) { nearestPocketDist = distBP; }
            if (distBP < 0.5) { continue; }
            var ux = dx / distBP;
            var uy = dy / distBP;
            if ((pk.index === 1 || pk.index === 4) && distBP >= 18 && Math.abs(uy) <= 0.34) {
                continue;
            }
            if (segmentBlocked(ball.position.x, ball.position.y, pk.mouth.x, pk.mouth.y, allBalls, ball, cue, r * 0.96)) {
                continue;
            }
            var ghostX = ball.position.x - ux * (cueR + r);
            var ghostY = ball.position.y - uy * (cueR + r);
            if (!cue) {
                if (isGhostBallAccessible(ghostX, ghostY, ux, uy, ball, null, allBalls, bounds, cueR)) {
                    openCount++;
                }
                continue;
            }
            var cgx = ghostX - cue.position.x;
            var cgy = ghostY - cue.position.y;
            var distCG = Math.sqrt(cgx * cgx + cgy * cgy);
            if (distCG < 0.5) { continue; }
            var cosCut = (cgx / distCG) * ux + (cgy / distCG) * uy;
            if (cosCut > 0.16 && !segmentBlocked(cue.position.x, cue.position.y, ghostX, ghostY, allBalls, cue, ball, cueR * 0.96)) {
                openCount++;
                if (cosCut > bestCos) { bestCos = cosCut; }
            }
        }
        return {
            openCount: openCount,
            bestCos: bestCos,
            nearestPocketDist: nearestPocketDist
        };
    }

    function isBallClustered(ball, allBalls, cue, radiusScale) {
        var r = ball.radius || 3.53;
        var thresh = r * (radiusScale || PARAMS.clusterRadiusScale);
        var threshSq = thresh * thresh;
        for (var i = 0; i < allBalls.length; i++) {
            var other = allBalls[i];
            if (!other || other === ball || other === cue) { continue; }
            var dx = other.position.x - ball.position.x;
            var dy = other.position.y - ball.position.y;
            if (dx * dx + dy * dy <= threshSq) {
                return true;
            }
        }
        return false;
    }

    function isBallFrozenOnRail(ball, bounds) {
        if (!ball || !bounds) { return false; }
        var r = ball.radius || 3.53;
        var m = r + PARAMS.railFrozenMargin;
        var x = ball.position.x;
        var y = ball.position.y;
        return x <= bounds.left + m || x >= bounds.right - m ||
            y <= bounds.top + m || y >= bounds.bottom - m;
    }

    function buildDeadClusters(deadOwnBalls, allBalls, cue, ownGroup, oppGroup, pocketTargets) {
        var clusters = [];
        var visited = {};
        for (var d = 0; d < deadOwnBalls.length; d++) {
            var seed = deadOwnBalls[d];
            if (!seed || visited[seed.number]) { continue; }
            var queue = [seed];
            visited[seed.number] = true;
            var members = [];
            var ownBalls = [];
            var oppBalls = [];
            var has8 = false;
            var sumX = 0;
            var sumY = 0;
            var minPkDist = 9999;

            while (queue.length > 0) {
                var cur = queue.shift();
                members.push(cur);
                sumX += cur.position.x;
                sumY += cur.position.y;
                var grp = ballGroup(cur);
                if (grp === 3) { has8 = true; }
                else if (ownGroup && grp === ownGroup) { ownBalls.push(cur); }
                else if (oppGroup && grp === oppGroup) { oppBalls.push(cur); }
                else { ownBalls.push(cur); }

                for (var p = 0; p < pocketTargets.length; p++) {
                    var pdx = pocketTargets[p].mouth.x - cur.position.x;
                    var pdy = pocketTargets[p].mouth.y - cur.position.y;
                    var pd = Math.sqrt(pdx * pdx + pdy * pdy);
                    if (pd < minPkDist) { minPkDist = pd; }
                }

                var thresh = (cur.radius || 3.53) * PARAMS.clusterRadiusScale;
                var threshSq = thresh * thresh;
                for (var i = 0; i < allBalls.length; i++) {
                    var nb = allBalls[i];
                    if (!nb || nb === cue || visited[nb.number]) { continue; }
                    var dx = nb.position.x - cur.position.x;
                    var dy = nb.position.y - cur.position.y;
                    if (dx * dx + dy * dy <= threshSq) {
                        visited[nb.number] = true;
                        queue.push(nb);
                    }
                }
            }

            clusters.push({
                ball: seed,
                id: seed.number,
                balls: members,
                ownBalls: ownBalls,
                oppBalls: oppBalls,
                ownCount: ownBalls.length,
                oppCount: oppBalls.length,
                has8: has8,
                clustered: members.length > 1,
                center: {x: sumX / members.length, y: sumY / members.length},
                nearestPocketDist: minPkDist
            });
        }
        clusters.sort(function (a, b) {
            if (a.clustered !== b.clustered) { return a.clustered ? -1 : 1; }
            if (a.ownCount !== b.ownCount) { return b.ownCount - a.ownCount; }
            return a.nearestPocketDist - b.nearestPocketDist;
        });
        return clusters;
    }

    function analyzeBoardOpenness(info, allBalls, pocketTargets) {
        var cue = info.ctx && info.ctx.cue;
        var table = info.ctx && info.ctx.table;
        var bounds = table && table.m_cTableCollisionBounds ? getBoundsRect(table.m_cTableCollisionBounds) : null;
        var cueR = (cue && cue.radius) || 3.53;
        var ownGroup = (info.phase === 'group') ? info.myGroup : 0;
        var oppGroup = (ownGroup === 1) ? 2 : (ownGroup === 2 ? 1 : 0);
        var initialOpenOwn = 0;
        var initialDeadOwn = 0;
        var initialOpenOpp = 0;
        var initialDeadOpp = 0;
        var initialEightOpen = false;
        var deadOwnBalls = [];
        var deadIds = {};
        var openOwnIds = {};
        var openOppIds = {};
        var clusteredOwnIds = {};
        var balls = allBalls || allInPlayBalls(table, cue);

        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b === cue) { continue; }
            var grp = ballGroup(b);
            if (grp === 3) {
                var eStats = countBallOpenPockets(b, null, balls, pocketTargets, bounds, cueR);
                initialEightOpen = eStats.openCount > 0;
                continue;
            }
            if (ownGroup && grp === ownGroup) {
                var oStats = countBallOpenPockets(b, null, balls, pocketTargets, bounds, cueR);
                if (isBallClustered(b, balls, cue, PARAMS.clusterRadiusScale) || isBallFrozenOnRail(b, bounds)) {
                    clusteredOwnIds[b.number] = true;
                }
                if (oStats.openCount > 0) {
                    initialOpenOwn++;
                    openOwnIds[b.number] = true;
                } else {
                    initialDeadOwn++;
                    deadOwnBalls.push(b);
                    deadIds[b.number] = true;
                }
            } else if (oppGroup && grp === oppGroup) {
                var pStats = countBallOpenPockets(b, null, balls, pocketTargets, bounds, cueR);
                if (pStats.openCount > 0) {
                    initialOpenOpp++;
                    openOppIds[b.number] = true;
                } else {
                    initialDeadOpp++;
                }
            } else if (info.phase === 'open' || info.phase === 'practice') {
                var aStats = countBallOpenPockets(b, null, balls, pocketTargets, bounds, cueR);
                if (aStats.openCount === 0 && isBallClustered(b, balls, cue, PARAMS.clusterRadiusScale)) {
                    initialDeadOwn++;
                    deadOwnBalls.push(b);
                    deadIds[b.number] = true;
                } else if (aStats.openCount > 0) {
                    initialOpenOwn++;
                    openOwnIds[b.number] = true;
                }
            }
        }
        var deadClusters = buildDeadClusters(deadOwnBalls, balls, cue, ownGroup, oppGroup, pocketTargets);
        return {
            ownGroup: ownGroup,
            oppGroup: oppGroup,
            initialOpenOwn: initialOpenOwn,
            initialDeadOwn: initialDeadOwn,
            initialOpenOpp: initialOpenOpp,
            initialDeadOpp: initialDeadOpp,
            initialEightOpen: initialEightOpen,
            deadClusters: deadClusters,
            deadIds: deadIds,
            openOwnIds: openOwnIds,
            openOppIds: openOppIds,
            clusteredOwnIds: clusteredOwnIds
        };
    }

    function computeKBallNetValue(simBalls, cueClone, pocketTargets, bounds, boardMeta, ownPottedCount) {
        if (!boardMeta) {
            return {value: 0, liberatedOwn: 0, newlyDeadOwn: 0, liberatedOpp: 0, newlyClusteredOwn: 0};
        }
        var cueR = (cueClone && cueClone.radius) || 3.53;
        var ownGroup = boardMeta.ownGroup;
        var oppGroup = boardMeta.oppGroup;
        var deadIds = boardMeta.deadIds || {};
        var openOwnIds = boardMeta.openOwnIds || {};
        var openOppIds = boardMeta.openOppIds || {};
        var clusteredOwnIds = boardMeta.clusteredOwnIds || {};

        var liberatedOwn = 0;
        var newlyDeadOwn = 0;
        var liberatedOpp = 0;
        var newlyDeadOpp = 0;
        var newlyClusteredOwn = 0;
        var eightSimBall = null;

        for (var i = 0; i < simBalls.length; i++) {
            var b = simBalls[i];
            if (!b || b === cueClone) { continue; }
            var grp = ballGroup(b);
            if (grp === 3) {
                eightSimBall = b;
                continue;
            }
            if (ownGroup && grp === ownGroup) {
                var oStats = countBallOpenPockets(b, null, simBalls, pocketTargets, bounds, cueR);
                if (deadIds[b.number] && oStats.openCount > 0) {
                    liberatedOwn++;
                } else if (openOwnIds[b.number] && oStats.openCount === 0) {
                    newlyDeadOwn++;
                }
                if (!clusteredOwnIds[b.number] &&
                    (isBallClustered(b, simBalls, cueClone, PARAMS.clusterRadiusScale) || isBallFrozenOnRail(b, bounds))) {
                    newlyClusteredOwn++;
                }
            } else if (oppGroup && grp === oppGroup) {
                var pStats = countBallOpenPockets(b, null, simBalls, pocketTargets, bounds, cueR);
                if (!openOppIds[b.number] && pStats.openCount > 0) {
                    liberatedOpp++;
                } else if (openOppIds[b.number] && pStats.openCount === 0) {
                    newlyDeadOpp++;
                }
            } else if (!ownGroup && deadIds[b.number]) {
                var aStats = countBallOpenPockets(b, null, simBalls, pocketTargets, bounds, cueR);
                if (aStats.openCount > 0) { liberatedOwn++; }
            }
        }

        var oppLibWeight = (boardMeta.initialDeadOwn === 0 && boardMeta.initialDeadOpp > 0) ?
            PARAMS.kLiberatedOppCleanOwn : PARAMS.kLiberatedOppDefault;
        var vk = liberatedOwn * PARAMS.kLiberatedOwn -
            newlyDeadOwn * PARAMS.kNewlyDeadOwn -
            liberatedOpp * oppLibWeight +
            newlyDeadOpp * PARAMS.kNewlyDeadOpp -
            newlyClusteredOwn * PARAMS.kNewlyClusteredOwn;

        if (eightSimBall) {
            var eOpenNow = countBallOpenPockets(eightSimBall, null, simBalls, pocketTargets, bounds, cueR).openCount > 0;
            if (!boardMeta.initialEightOpen && eOpenNow) {
                vk += PARAMS.kEightOpened;
            } else if (boardMeta.initialEightOpen && !eOpenNow) {
                vk -= PARAMS.kEightClosed;
            }
        }

        // Timing bonus: incentivize K-ball breakouts while we still have insurance balls
        if (boardMeta.initialDeadOwn > 0 && boardMeta.initialOpenOwn >= 1 && vk > 0) {
            vk = Math.round(vk * PARAMS.kTimingMultiplier);
        }

        // Trap guard: if we only had 1 open own ball + dead own balls, potting it without freeing any dead ball traps us
        if (ownPottedCount > 0 && boardMeta.initialDeadOwn > 0 &&
            boardMeta.initialOpenOwn === 1 && liberatedOwn === 0) {
            vk -= PARAMS.kTrapPenalty;
        }

        return {
            value: vk,
            liberatedOwn: liberatedOwn,
            newlyDeadOwn: newlyDeadOwn,
            liberatedOpp: liberatedOpp,
            newlyClusteredOwn: newlyClusteredOwn
        };
    }

    function pushUniqueCandidate(list, seen, cand) {
        var key = [
            cand.moveCue ? Math.round(cand.cueX * 10) : 'C',
            cand.moveCue ? Math.round(cand.cueY * 10) : 'C',
            Math.round(cand.angle * 10000),
            Math.round(cand.power),
            Math.round(cand.englishX * 20),
            Math.round(cand.englishY * 20)
        ].join('|');
        if (seen[key]) { return false; }
        seen[key] = true;
        list.push(cand);
        return true;
    }

    function getTargetBalls(info) {
        if (info.phase === 'eight') {
            return info.eightBall ? [info.eightBall] : [];
        }
        if (info.phase === 'group') {
            var list = info.myGroup === 1 ? info.solids : info.stripes;
            if (info.fixedDingBallIndex >= 0) {
                var filtered = [];
                for (var i = 0; i < list.length; i++) {
                    if (list[i].ballIndex === info.fixedDingBallIndex) { filtered.push(list[i]); }
                }
                return filtered;
            }
            return list.slice();
        }
        // 'open' or 'practice'
        var nonEight = info.solids.concat(info.stripes);
        if (nonEight.length > 0) { return nonEight; }
        return info.eightBall ? [info.eightBall] : [];
    }

    function addCandidate(list, seen, cueOrigin, angle, power, ex, ey, maxP, meta) {
        var minP = Math.max(22, maxP * 0.06);
        var solver = bs();
        var clampedEx = solver && typeof solver.clampSpin === 'function' ? solver.clampSpin(ex) : (ex || 0);
        var clampedEy = solver && typeof solver.clampSpin === 'function' ? solver.clampSpin(ey) : (ey || 0);
        return pushUniqueCandidate(list, seen, {
            cueX: cueOrigin.x,
            cueY: cueOrigin.y,
            moveCue: !!cueOrigin.moveCue,
            angle: angle,
            power: clamp(power, minP, maxP),
            englishX: clampedEx,
            englishY: clampedEy,
            intent: (meta && meta.intent) ? meta.intent : 'direct',
            targetBall: (meta && meta.targetBall !== undefined) ? meta.targetBall : -1,
            targetPocket: (meta && meta.targetPocket !== undefined) ? meta.targetPocket : -1,
            comboFirstBall: (meta && meta.comboFirstBall !== undefined) ? meta.comboFirstBall : -1,
            bankSide: (meta && meta.bankSide !== undefined) ? meta.bankSide : -1
        });
    }

    function buildCueOrigins(info, targets, allBalls, pocketTargets) {
        var ctx = info.ctx;
        var cue = ctx.cue;
        var cueR = cue.radius || 3.53;
        var origins = [{x: cue.position.x, y: cue.position.y, moveCue: false}];
        if (!ctx.cueMovable) { return origins; }

        var pairs = [];
        for (var t = 0; t < targets.length; t++) {
            var ball = targets[t];
            for (var p = 0; p < pocketTargets.length; p++) {
                var pk = pocketTargets[p];
                var dx = pk.mouth.x - ball.position.x;
                var dy = pk.mouth.y - ball.position.y;
                var dist = Math.sqrt(dx * dx + dy * dy);
                if (dist < 1) { continue; }
                if (segmentBlocked(ball.position.x, ball.position.y, pk.mouth.x, pk.mouth.y,
                    allBalls, ball, cue, ball.radius || cueR)) { continue; }
                pairs.push({ball: ball, pk: pk, dx: dx / dist, dy: dy / dist, dist: dist});
            }
        }
        pairs.sort(function (a, b) { return a.dist - b.dist; });

        var maxSpots = 8;
        var added = 0;
        for (var i = 0; i < Math.min(pairs.length, 8) && added < maxSpots; i++) {
            var item = pairs[i];
            var sep = cueR + (item.ball.radius || cueR);
            var gx = item.ball.position.x - item.dx * sep;
            var gy = item.ball.position.y - item.dy * sep;
            var baseAng = Math.atan2(-item.dy, -item.dx);
            var setups = [[24, 0], [38, 0], [28, 0.21], [28, -0.21]];
            for (var s = 0; s < setups.length && added < maxSpots; s++) {
                var d = setups[s][0];
                var ang = baseAng + setups[s][1];
                var cx = gx + Math.cos(ang) * d;
                var cy = gy + Math.sin(ang) * d;
                if (isValidCuePlacement(ctx.table, cue, cx, cy, allBalls) &&
                    !segmentBlocked(cx, cy, gx, gy, allBalls, item.ball, cue, cueR)) {
                    origins.push({x: cx, y: cy, moveCue: true});
                    added++;
                }
            }
        }
        return origins;
    }

    function railBouncePoint(ax, ay, bx, by, railSide, railCoord, wallMin, wallMax, midGapX) {
        var t = -1;
        var hx = 0;
        var hy = 0;
        if (railSide === 0 || railSide === 1) {
            var dy = by - ay;
            if (Math.abs(dy) < 1e-4) { return null; }
            t = (railCoord - ay) / dy;
            if (t <= 0.05 || t >= 0.95) { return null; }
            hx = ax + t * (bx - ax);
            hy = railCoord;
            if (hx <= wallMin + 3.5 || hx >= wallMax - 3.5) { return null; }
            if (midGapX !== undefined && Math.abs(hx - midGapX) <= 5.5) { return null; }
            return {x: hx, y: hy};
        }
        var dx = bx - ax;
        if (Math.abs(dx) < 1e-4) { return null; }
        t = (railCoord - ax) / dx;
        if (t <= 0.05 || t >= 0.95) { return null; }
        hx = railCoord;
        hy = ay + t * (by - ay);
        if (hy <= wallMin + 3.5 || hy >= wallMax - 3.5) { return null; }
        return {x: hx, y: hy};
    }

    function buildEightCandidates(info, groupBias, boardMeta) {
        var ctx = info.ctx;
        var table = ctx.table;
        var cue = ctx.cue;
        var cueR = cue.radius || 3.53;
        var maxP = ctx.maxPower;
        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var pocketTargets = getPocketTargets(table, info.lockedPockets);
        var allBalls = allInPlayBalls(table, cue);
        var targets = getTargetBalls(info);
        if (!targets.length || !pocketTargets.length) {
            return {coarse: [], triples: [], trick: []};
        }

        var origins = buildCueOrigins(info, targets, allBalls, pocketTargets);
        var triples = [];

        for (var o = 0; o < origins.length; o++) {
            var orig = origins[o];
            for (var t = 0; t < targets.length; t++) {
                var ball = targets[t];
                var bRad = ball.radius || cueR;
                var sep = cueR + bRad;
                for (var p = 0; p < pocketTargets.length; p++) {
                    var pk = pocketTargets[p];
                    var bx = pk.mouth.x - ball.position.x;
                    var by = pk.mouth.y - ball.position.y;
                    var distBP = Math.sqrt(bx * bx + by * by);
                    if (distBP < 0.5) { continue; }
                    var ux = bx / distBP;
                    var uy = by / distBP;
                    if ((pk.index === 1 || pk.index === 4) && distBP >= 18 &&
                        Math.abs(uy) <= 0.34) {
                        continue;
                    }
                    if (segmentBlocked(ball.position.x, ball.position.y, pk.mouth.x, pk.mouth.y,
                        allBalls, ball, cue, bRad)) {
                        continue;
                    }
                    var gx = ball.position.x - ux * sep;
                    var gy = ball.position.y - uy * sep;
                    var cx = gx - orig.x;
                    var cy = gy - orig.y;
                    var distCG = Math.sqrt(cx * cx + cy * cy);
                    if (distCG < 0.5) { continue; }
                    var vx = cx / distCG;
                    var vy = cy / distCG;
                    var cosCut = vx * ux + vy * uy;
                    if (cosCut <= 0.12) { continue; }
                    if (segmentBlocked(orig.x, orig.y, gx, gy, allBalls, ball, cue, cueR)) {
                        continue;
                    }
                    var bias = groupBias[ballGroup(ball)] || 0;
                    var geomScore = cosCut * PARAMS.geomCosWeight - (distCG + distBP) * PARAMS.geomDistWeight +
                        bias * PARAMS.geomBiasScale +
                        (orig.moveCue ? PARAMS.geomMoveCueBonus : 0);
                    triples.push({
                        origin: orig,
                        ball: ball,
                        pk: pk,
                        gx: gx,
                        gy: gy,
                        ux: ux,
                        uy: uy,
                        vx: vx,
                        vy: vy,
                        distCG: distCG,
                        distBP: distBP,
                        cosCut: cosCut,
                        angle: Math.atan2(cy, cx),
                        geomScore: geomScore
                    });
                }
            }
        }

        // Boost geometric score for insurance balls near dead clusters
        var deadClusters = (boardMeta && boardMeta.deadClusters) || [];
        var hasDead = deadClusters.length > 0;
        if (hasDead) {
            for (var ti = 0; ti < triples.length; ti++) {
                var trItem = triples[ti];
                var minClusterDist = 9999;
                for (var dc0 = 0; dc0 < deadClusters.length; dc0++) {
                    var cdx = deadClusters[dc0].center.x - trItem.gx;
                    var cdy = deadClusters[dc0].center.y - trItem.gy;
                    var cd = Math.sqrt(cdx * cdx + cdy * cdy);
                    if (cd < minClusterDist) { minClusterDist = cd; }
                }
                if (minClusterDist < PARAMS.geomDeadClusterRange) {
                    trItem.geomScore += (PARAMS.geomDeadClusterRange - minClusterDist) * PARAMS.geomDeadClusterWeight;
                }
            }
        }

        triples.sort(function (a, b) { return b.geomScore - a.geomScore; });

        // Stage 1 coarse direct candidates: 1 medium shot per diverse triple (at most 2 pockets per ball)
        var coarse = [];
        var coarseSeen = {};
        var ballCounts = {};
        var COARSE_CAP = info.phase === 'eight' ? 12 : 16;
        for (var i = 0; i < triples.length && coarse.length < COARSE_CAP; i++) {
            var tr = triples[i];
            var bKey = tr.ball.number + ':' + (tr.origin.moveCue ? Math.round(tr.origin.x) : 'C');
            ballCounts[bKey] = (ballCounts[bKey] || 0) + 1;
            if (info.phase !== 'eight' && ballCounts[bKey] > 2) { continue; }
            var pBase = clamp(70 + (tr.distCG + tr.distBP / Math.max(0.28, tr.cosCut)) * 1.45,
                Math.max(24, maxP * 0.08), maxP);
            tr.pBase = pBase;
            var candObj = {
                cueX: tr.origin.x,
                cueY: tr.origin.y,
                moveCue: !!tr.origin.moveCue,
                angle: tr.angle,
                power: pBase,
                englishX: 0,
                englishY: 0,
                intent: 'direct',
                targetBall: tr.ball.number,
                targetPocket: tr.pk.index,
                comboFirstBall: -1,
                bankSide: -1,
                triple: tr
            };
            if (pushUniqueCandidate(coarse, coarseSeen, candObj)) {
                // tracked with tr reference for stage 2 refinement
            }
        }

        var trick = [];
        var trickSeen = {};
        var wallL = bounds.left + cueR;
        var wallR = bounds.right - cueR;
        var wallT = bounds.top + cueR;
        var wallB = bounds.bottom - cueR;
        var midTableX = (bounds.left + bounds.right) * 0.5;
        var primaryOrigin = origins[0];

        // 2a. Verified 1-cushion bank pots (quota 18; both object legs must be unobstructed)
        var strictClean = (STYLE_MODE !== 'aggressive');
        var trickScale = strictClean ? 1.02 : 1.0;
        var comboCosFloor = strictClean ? 0.28 : 0.18;
        var bankCap = 18;
        for (var bt = 0; bt < targets.length && trick.length < bankCap; bt++) {
            var bBall = targets[bt];
            var bRad = bBall.radius || cueR;
            var bSep = cueR + bRad;
            var bWallL = bounds.left + bRad;
            var bWallR = bounds.right - bRad;
            var bWallT = bounds.top + bRad;
            var bWallB = bounds.bottom - bRad;
            for (var bp = 0; bp < pocketTargets.length && trick.length < bankCap; bp++) {
                var bPk = pocketTargets[bp];
                var mirrors = [
                    {x: bPk.mouth.x, y: 2 * bWallT - bPk.mouth.y, side: 0, coord: bWallT},
                    {x: bPk.mouth.x, y: 2 * bWallB - bPk.mouth.y, side: 1, coord: bWallB},
                    {x: 2 * bWallL - bPk.mouth.x, y: bPk.mouth.y, side: 2, coord: bWallL},
                    {x: 2 * bWallR - bPk.mouth.x, y: bPk.mouth.y, side: 3, coord: bWallR}
                ];
                for (var m = 0; m < mirrors.length && trick.length < bankCap; m++) {
                    var mr = mirrors[m];
                    var bouncePt = railBouncePoint(
                        bBall.position.x, bBall.position.y, mr.x, mr.y, mr.side, mr.coord,
                        mr.side <= 1 ? bWallL : bWallT, mr.side <= 1 ? bWallR : bWallB,
                        mr.side <= 1 ? midTableX : undefined
                    );
                    if (!bouncePt) { continue; }
                    if (segmentBlocked(bBall.position.x, bBall.position.y, bouncePt.x, bouncePt.y, allBalls, bBall, cue, bRad * trickScale)) {
                        continue;
                    }
                    if (segmentBlocked(bouncePt.x, bouncePt.y, bPk.mouth.x, bPk.mouth.y, allBalls, bBall, cue, bRad * trickScale)) {
                        continue;
                    }
                    var mx = bouncePt.x - bBall.position.x;
                    var my = bouncePt.y - bBall.position.y;
                    var mDist = Math.sqrt(mx * mx + my * my);
                    if (mDist < 1) { continue; }
                    var bgx = bBall.position.x - (mx / mDist) * bSep;
                    var bgy = bBall.position.y - (my / mDist) * bSep;
                    var bvx = bgx - primaryOrigin.x;
                    var bvy = bgy - primaryOrigin.y;
                    var bvLen = Math.sqrt(bvx * bvx + bvy * bvy);
                    if (bvLen < 1) { continue; }
                    var bCos = (bvx / bvLen) * (mx / mDist) + (bvy / bvLen) * (my / mDist);
                    if (bCos <= 0.16) { continue; }
                    if (segmentBlocked(primaryOrigin.x, primaryOrigin.y, bgx, bgy, allBalls, bBall, cue, cueR * trickScale)) {
                        continue;
                    }
                    var bAng = Math.atan2(bvy, bvx);
                    var bankMeta = {intent: 'bank', targetBall: bBall.number, targetPocket: bPk.index, bankSide: mr.side};
                    addCandidate(trick, trickSeen, primaryOrigin, bAng, maxP * 0.52, 0, 0, maxP, bankMeta);
                    addCandidate(trick, trickSeen, primaryOrigin, bAng, maxP * 0.72, 0, 0, maxP, bankMeta);
                    addCandidate(trick, trickSeen, primaryOrigin, bAng + 0.028, maxP * 0.62, 0, 0, maxP, bankMeta);
                    addCandidate(trick, trickSeen, primaryOrigin, bAng - 0.028, maxP * 0.62, 0, 0, maxP, bankMeta);
                }
            }
        }

        // 2b. 2-ball legal combination & kiss-off pots (quota 16)
        var comboCap = trick.length + 16;
        for (var c2 = 0; c2 < targets.length && trick.length < comboCap; c2++) {
            var b2 = targets[c2];
            var b2R = b2.radius || cueR;
            for (var cp = 0; cp < pocketTargets.length && trick.length < comboCap; cp++) {
                var cPk = pocketTargets[cp];
                var d2x = cPk.mouth.x - b2.position.x;
                var d2y = cPk.mouth.y - b2.position.y;
                var d2 = Math.sqrt(d2x * d2x + d2y * d2y);
                if (d2 < 1 || d2 > 115) { continue; }
                if (segmentBlocked(b2.position.x, b2.position.y, cPk.mouth.x, cPk.mouth.y, allBalls, b2, cue, b2R * trickScale)) {
                    continue;
                }
                for (var c1 = 0; c1 < targets.length && trick.length < comboCap; c1++) {
                    var b1 = targets[c1];
                    if (b1 === b2) { continue; }
                    var g2x = b2.position.x - (d2x / d2) * ((b1.radius || cueR) + b2R);
                    var g2y = b2.position.y - (d2y / d2) * ((b1.radius || cueR) + b2R);
                    var d1x = g2x - b1.position.x;
                    var d1y = g2y - b1.position.y;
                    var d1 = Math.sqrt(d1x * d1x + d1y * d1y);
                    if (d1 < 1) { continue; }
                    if (((d1x / d1) * (d2x / d2) + (d1y / d1) * (d2y / d2)) <= comboCosFloor) { continue; }
                    if (segmentBlocked(b1.position.x, b1.position.y, g2x, g2y, allBalls, b1, b2, (b1.radius || cueR) * trickScale)) {
                        continue;
                    }
                    var g1x = b1.position.x - (d1x / d1) * (cueR + (b1.radius || cueR));
                    var g1y = b1.position.y - (d1y / d1) * (cueR + (b1.radius || cueR));
                    var c1x = g1x - primaryOrigin.x;
                    var c1y = g1y - primaryOrigin.y;
                    var c1Len = Math.sqrt(c1x * c1x + c1y * c1y);
                    if (c1Len < 1) { continue; }
                    if (((c1x / c1Len) * (d1x / d1) + (c1y / c1Len) * (d1y / d1)) <= comboCosFloor) { continue; }
                    if (segmentBlocked(primaryOrigin.x, primaryOrigin.y, g1x, g1y, allBalls, b1, cue, cueR * trickScale)) {
                        continue;
                    }
                    var cAng1 = Math.atan2(c1y, c1x);
                    var comboMeta = {intent: 'combo', targetBall: b2.number, targetPocket: cPk.index, comboFirstBall: b1.number};
                    addCandidate(trick, trickSeen, primaryOrigin, cAng1, maxP * 0.50, 0, 0, maxP, comboMeta);
                    addCandidate(trick, trickSeen, primaryOrigin, cAng1, maxP * 0.68, 0, 0, maxP, comboMeta);
                    addCandidate(trick, trickSeen, primaryOrigin, cAng1 + 0.016, maxP * 0.58, 0, 0, maxP, comboMeta);
                    addCandidate(trick, trickSeen, primaryOrigin, cAng1 - 0.016, maxP * 0.58, 0, 0, maxP, comboMeta);
                }
            }
        }

        // 2c. Verified 1-cushion kick pots (quota 14; both cue legs must be unobstructed)
        var kickCap = trick.length + 14;
        var kickGoals = [];
        for (var kt = 0; kt < targets.length; kt++) {
            var kb = targets[kt];
            var kSep = cueR + (kb.radius || cueR);
            for (var kp = 0; kp < pocketTargets.length; kp++) {
                var kPk = pocketTargets[kp];
                var kdx = kPk.mouth.x - kb.position.x;
                var kdy = kPk.mouth.y - kb.position.y;
                var kDist = Math.sqrt(kdx * kdx + kdy * kdy);
                if (kDist < 1) { continue; }
                if (segmentBlocked(kb.position.x, kb.position.y, kPk.mouth.x, kPk.mouth.y, allBalls, kb, cue, kb.radius || cueR)) {
                    continue;
                }
                kickGoals.push({
                    ball: kb,
                    pocketIndex: kPk.index,
                    gx: kb.position.x - (kdx / kDist) * kSep,
                    gy: kb.position.y - (kdy / kDist) * kSep,
                    dist: kDist
                });
            }
        }
        kickGoals.sort(function (a, b) { return a.dist - b.dist; });
        for (var kg = 0; kg < Math.min(kickGoals.length, 8) && trick.length < kickCap; kg++) {
            var goal = kickGoals[kg];
            var kMirrors = [
                {x: goal.gx, y: 2 * wallT - goal.gy, side: 0, coord: wallT},
                {x: goal.gx, y: 2 * wallB - goal.gy, side: 1, coord: wallB},
                {x: 2 * wallL - goal.gx, y: goal.gy, side: 2, coord: wallL},
                {x: 2 * wallR - goal.gx, y: goal.gy, side: 3, coord: wallR}
            ];
            for (var km = 0; km < kMirrors.length && trick.length < kickCap; km++) {
                var kmr = kMirrors[km];
                var kBounce = railBouncePoint(
                    primaryOrigin.x, primaryOrigin.y, kmr.x, kmr.y, kmr.side, kmr.coord,
                    kmr.side <= 1 ? wallL : wallT, kmr.side <= 1 ? wallR : wallB,
                    kmr.side <= 1 ? midTableX : undefined
                );
                if (!kBounce) { continue; }
                if (segmentBlocked(primaryOrigin.x, primaryOrigin.y, kBounce.x, kBounce.y, allBalls, cue, null, cueR)) {
                    continue;
                }
                if (segmentBlocked(kBounce.x, kBounce.y, goal.gx, goal.gy, allBalls, cue, goal.ball, cueR)) {
                    continue;
                }
                var kAng = Math.atan2(kBounce.y - primaryOrigin.y, kBounce.x - primaryOrigin.x);
                var kickMeta = {intent: 'kick', targetBall: goal.ball.number, targetPocket: goal.pocketIndex};
                addCandidate(trick, trickSeen, primaryOrigin, kAng, maxP * 0.48, 0, 0, maxP, kickMeta);
                addCandidate(trick, trickSeen, primaryOrigin, kAng, maxP * 0.68, 0, 0, maxP, kickMeta);
                addCandidate(trick, trickSeen, primaryOrigin, kAng + 0.022, maxP * 0.58, 0, 0, maxP, kickMeta);
                addCandidate(trick, trickSeen, primaryOrigin, kAng - 0.022, maxP * 0.58, 0, 0, maxP, kickMeta);
            }
        }

        return {coarse: coarse, triples: triples, trick: trick};
    }

    function buildRefinementCandidates(confirmedEntries, rawTriples, info, boardMeta) {
        var ctx = info.ctx;
        var cue = ctx.cue;
        var cueR = (cue && cue.radius) || 3.53;
        var maxP = ctx.maxPower;
        var list = [];
        var seen = {};
        var deadClusters = (boardMeta && boardMeta.deadClusters) || [];
        var hasDead = deadClusters.length > 0;

        // Sort confirmed triples by their coarse score descending
        var sorted = confirmedEntries.slice().sort(function (a, b) { return b.res.score - a.res.score; });

        // If no coarse triple potted cleanly, try angle tweaks & pocket-center aim on top raw triples
        if (sorted.length === 0) {
            var rescueCount = Math.min(rawTriples.length, info.phase === 'eight' ? 6 : 4);
            var tweaks = [0.015, -0.015, 0.030, -0.030];
            for (var r = 0; r < rescueCount && list.length < 22; r++) {
                var rtr = rawTriples[r];
                var rpBase = rtr.pBase || clamp(70 + (rtr.distCG + rtr.distBP / Math.max(0.28, rtr.cosCut)) * 1.45,
                    Math.max(24, maxP * 0.08), maxP);
                var cDx = rtr.pk.center.x - rtr.ball.position.x;
                var cDy = rtr.pk.center.y - rtr.ball.position.y;
                var cDist = Math.max(1, Math.sqrt(cDx * cDx + cDy * cDy));
                var cAng = Math.atan2(
                    (rtr.ball.position.y - (cDy / cDist) * (cueR + (rtr.ball.radius || cueR))) - rtr.origin.y,
                    (rtr.ball.position.x - (cDx / cDist) * (cueR + (rtr.ball.radius || cueR))) - rtr.origin.x
                );
                var rescueMeta = {intent: 'direct', targetBall: rtr.ball.number, targetPocket: rtr.pk.index};
                addCandidate(list, seen, rtr.origin, cAng, rpBase, 0, 0, maxP, rescueMeta);
                for (var tw = 0; tw < tweaks.length && list.length < 22; tw++) {
                    addCandidate(list, seen, rtr.origin, rtr.angle + tweaks[tw], rpBase, 0, 0, maxP, rescueMeta);
                }
            }
            return list;
        }

        // Stage 2a: Compact power x spin refinement on top confirmed potting triples
        // Note: in Egret EnglishControl, englishY < 0 is TOPSPIN (follow), englishY > 0 is BACKSPIN (draw)
        var maxRefineTriples = hasDead ? 4 : 5;
        var REFINE_CAP = hasDead ? 36 : 32;
        for (var i = 0; i < Math.min(sorted.length, maxRefineTriples) && list.length < REFINE_CAP; i++) {
            var tr = sorted[i].triple;
            var pBase = tr.pBase || sorted[i].res.power;
            var refMeta = {intent: 'direct', targetBall: tr.ball.number, targetPocket: tr.pk.index};
            // Soft, medium-low, stun/draw, strong draw, follow, strong follow
            addCandidate(list, seen, tr.origin, tr.angle, pBase * 0.55, 0, 0, maxP, refMeta);
            addCandidate(list, seen, tr.origin, tr.angle, pBase * 0.85, 0, 0.35, maxP, refMeta);
            addCandidate(list, seen, tr.origin, tr.angle, pBase * 1.18, 0, 0.78, maxP, refMeta);
            addCandidate(list, seen, tr.origin, tr.angle, pBase * 1.38, 0, 0.95, maxP, refMeta);
            addCandidate(list, seen, tr.origin, tr.angle, pBase * 1.15, 0, -0.65, maxP, refMeta);
            addCandidate(list, seen, tr.origin, tr.angle, pBase * 1.38, 0, -0.92, maxP, refMeta);
            // Side spin only when cut angle > ~25 deg (cosCut < 0.90) and for top 2 triples
            if (i < 2 && tr.cosCut < 0.90 && list.length < REFINE_CAP) {
                addCandidate(list, seen, tr.origin, tr.angle, pBase * 1.15, -0.60, -0.25, maxP, refMeta);
                addCandidate(list, seen, tr.origin, tr.angle, pBase * 1.15, 0.60, -0.25, maxP, refMeta);
            }
        }

        // Stage 2b: Physics-guided K-ball breakout variants routing cue ball into deadClusters centers
        if (hasDead) {
            var K_CAP = list.length + 14;
            for (var ki = 0; ki < Math.min(sorted.length, 4) && list.length < K_CAP; ki++) {
                var ktr = sorted[ki].triple;
                var kpBase = ktr.pBase || sorted[ki].res.power;
                var kMeta = {intent: 'direct', targetBall: ktr.ball.number, targetPocket: ktr.pk.index};
                var txRaw = ktr.vx - ktr.cosCut * ktr.ux;
                var tyRaw = ktr.vy - ktr.cosCut * ktr.uy;
                var tLen = Math.sqrt(txRaw * txRaw + tyRaw * tyRaw);
                var tx = tLen > 0.05 ? txRaw / tLen : -ktr.uy;
                var ty = tLen > 0.05 ? tyRaw / tLen : ktr.ux;

                // Follow ray and draw ray from ghost ball
                var fxRaw = ktr.ux + 0.45 * tx;
                var fyRaw = ktr.uy + 0.45 * ty;
                var fLen = Math.sqrt(fxRaw * fxRaw + fyRaw * fyRaw) || 1;
                var fx = fxRaw / fLen;
                var fy = fyRaw / fLen;

                var rxRaw = -ktr.ux + 0.45 * tx;
                var ryRaw = -ktr.uy + 0.45 * ty;
                var rLen = Math.sqrt(rxRaw * rxRaw + ryRaw * ryRaw) || 1;
                var rx = rxRaw / rLen;
                var ry = ryRaw / rLen;

                for (var dc = 0; dc < Math.min(deadClusters.length, 2) && list.length < K_CAP; dc++) {
                    var cl = deadClusters[dc];
                    var kx = cl.center.x - ktr.gx;
                    var ky = cl.center.y - ktr.gy;
                    var kDist = Math.sqrt(kx * kx + ky * ky);
                    if (kDist < 2 || kDist > 155) { continue; }
                    var kux = kx / kDist;
                    var kuy = ky / kDist;
                    var dotT = kux * tx + kuy * ty;
                    var dotF = kux * fx + kuy * fy;
                    var dotR = kux * rx + kuy * ry;
                    var reachP = 95 + kDist * 2.35;
                    var kPow = clamp(Math.max(kpBase * 1.15, reachP * 1.25), maxP * 0.55, maxP * PARAMS.kSmashPowerCap);

                    if (dotF >= dotR && dotF >= dotT && dotF > 0.25) {
                        // Follow into cluster (englishY < 0 = topspin)
                        addCandidate(list, seen, ktr.origin, ktr.angle, kPow, 0, -0.95, maxP, kMeta);
                        addCandidate(list, seen, ktr.origin, ktr.angle, kPow * 0.86, 0, -0.60, maxP, kMeta);
                    } else if (dotR >= dotF && dotR >= dotT && dotR > 0.25) {
                        // Draw into cluster (englishY > 0 = backspin)
                        addCandidate(list, seen, ktr.origin, ktr.angle, kPow, 0, 0.95, maxP, kMeta);
                        addCandidate(list, seen, ktr.origin, ktr.angle, kPow * 0.86, 0, 0.65, maxP, kMeta);
                    } else if (dotT > 0.25) {
                        // Tangent / slight-spin line into cluster
                        addCandidate(list, seen, ktr.origin, ktr.angle, kPow * 0.92, 0, 0.15, maxP, kMeta);
                        addCandidate(list, seen, ktr.origin, ktr.angle, kPow * 0.85, 0, -0.20, maxP, kMeta);
                    }
                }
            }
        }

        return list;
    }

    function buildSafetyCandidates(info, boardMeta) {
        var ctx = info.ctx;
        var table = ctx.table;
        var cue = ctx.cue;
        var cueR = cue.radius || 3.53;
        var maxP = ctx.maxPower;
        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var pocketTargets = getPocketTargets(table, info.lockedPockets);
        var allBalls = allInPlayBalls(table, cue);
        var targets = getTargetBalls(info);
        var origin = {x: cue.position.x, y: cue.position.y, moveCue: false};
        var list = [];
        var seen = {};

        var wallL = bounds.left + cueR;
        var wallR = bounds.right - cueR;
        var wallT = bounds.top + cueR;
        var wallB = bounds.bottom - cueR;
        var midTableX = (bounds.left + bounds.right) * 0.5;

        // 1. Soft contain & snooker thin-cuts on directly reachable targets (quota 20)
        var capContain = 20;
        for (var i = 0; i < targets.length && list.length < capContain; i++) {
            var b = targets[i];
            var bRad = b.radius || cueR;
            var sep = cueR + bRad;
            var dx = b.position.x - origin.x;
            var dy = b.position.y - origin.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 0.5) { continue; }
            var ux = dx / dist;
            var uy = dy / dist;
            var px = -uy;
            var py = ux;
            var baseAng = Math.atan2(dy, dx);
            var offsets = [
                {x: b.position.x, y: b.position.y, edge: false},
                {x: b.position.x + px * (0.65 * sep), y: b.position.y + py * (0.65 * sep), edge: true},
                {x: b.position.x - px * (0.65 * sep), y: b.position.y - py * (0.65 * sep), edge: true},
                {x: b.position.x + px * (0.88 * sep), y: b.position.y + py * (0.88 * sep), edge: true},
                {x: b.position.x - px * (0.88 * sep), y: b.position.y - py * (0.88 * sep), edge: true}
            ];
            for (var oi = 0; oi < offsets.length && list.length < capContain; oi++) {
                var off = offsets[oi];
                if (segmentBlocked(origin.x, origin.y, off.x, off.y, allBalls, b, cue, cueR * 0.92)) {
                    continue;
                }
                var ang = off.edge ? Math.atan2(off.y - origin.y, off.x - origin.x) : baseAng;
                var softP = maxP * (off.edge ? 0.28 : 0.22);
                var medP = maxP * (off.edge ? 0.44 : 0.36);
                addCandidate(list, seen, origin, ang, softP, 0, 0, maxP, {intent: 'safety'});
                addCandidate(list, seen, origin, ang, medP, 0, off.edge ? 0.35 : 0.65, maxP, {intent: 'safety'});
            }
        }

        // 2. K-ball + safety hybrid: legally hit own dead-cluster ball to break cluster + reach rail (quota 12)
        var capNudge = list.length + 12;
        var nudgeBalls = [];
        if (boardMeta && boardMeta.deadClusters && boardMeta.deadClusters.length) {
            for (var dc = 0; dc < boardMeta.deadClusters.length; dc++) {
                var dcOwn = boardMeta.deadClusters[dc].ownBalls || [boardMeta.deadClusters[dc].ball];
                for (var doIdx = 0; doIdx < dcOwn.length; doIdx++) {
                    nudgeBalls.push(dcOwn[doIdx]);
                }
            }
        }
        if (!nudgeBalls.length) { nudgeBalls = targets; }
        for (var nb = 0; nb < nudgeBalls.length && list.length < capNudge; nb++) {
            var nBall = nudgeBalls[nb];
            var nRad = nBall.radius || cueR;
            var bestPk = null;
            var bestPkDist = 9999;
            for (var np = 0; np < pocketTargets.length; np++) {
                var pdx = pocketTargets[np].mouth.x - nBall.position.x;
                var pdy = pocketTargets[np].mouth.y - nBall.position.y;
                var pd = Math.sqrt(pdx * pdx + pdy * pdy);
                if (pd < bestPkDist) { bestPkDist = pd; bestPk = pocketTargets[np]; }
            }
            if (!bestPk || bestPkDist < 1) { continue; }
            var pux = (bestPk.mouth.x - nBall.position.x) / bestPkDist;
            var puy = (bestPk.mouth.y - nBall.position.y) / bestPkDist;
            var ngx = nBall.position.x - pux * (cueR + nRad);
            var ngy = nBall.position.y - puy * (cueR + nRad);
            if (!segmentBlocked(origin.x, origin.y, ngx, ngy, allBalls, nBall, cue, cueR * 0.92)) {
                var nAng = Math.atan2(ngy - origin.y, ngx - origin.x);
                addCandidate(list, seen, origin, nAng, maxP * 0.40, 0, 0.35, maxP, {intent: 'safety'});
                addCandidate(list, seen, origin, nAng, maxP * 0.56, 0, 0.55, maxP, {intent: 'safety'});
            } else if (!segmentBlocked(origin.x, origin.y, nBall.position.x, nBall.position.y, allBalls, nBall, cue, cueR * 0.92)) {
                var directAng = Math.atan2(nBall.position.y - origin.y, nBall.position.x - origin.x);
                addCandidate(list, seen, origin, directAng, maxP * 0.45, 0, 0.45, maxP, {intent: 'safety'});
            }
        }

        // 3. Unobstructed 1-cushion precision kicks (quota 14)
        var capKick = list.length + 14;
        var kickStreams = [];
        for (var j = 0; j < targets.length; j++) {
            var tb = targets[j];
            var r = tb.radius || cueR;
            var pts = [
                {x: tb.position.x, y: tb.position.y},
                {x: tb.position.x + 0.55 * r, y: tb.position.y},
                {x: tb.position.x - 0.55 * r, y: tb.position.y},
                {x: tb.position.x, y: tb.position.y + 0.55 * r},
                {x: tb.position.x, y: tb.position.y - 0.55 * r}
            ];
            var stream = [];
            for (var p = 0; p < pts.length; p++) {
                var pt = pts[p];
                var mirrors = [
                    {x: pt.x, y: 2 * wallT - pt.y, side: 0, coord: wallT},
                    {x: pt.x, y: 2 * wallB - pt.y, side: 1, coord: wallB},
                    {x: 2 * wallL - pt.x, y: pt.y, side: 2, coord: wallL},
                    {x: 2 * wallR - pt.x, y: pt.y, side: 3, coord: wallR}
                ];
                for (var m = 0; m < mirrors.length; m++) {
                    var kmr = mirrors[m];
                    var kBounce = railBouncePoint(
                        origin.x, origin.y, kmr.x, kmr.y, kmr.side, kmr.coord,
                        kmr.side <= 1 ? wallL : wallT, kmr.side <= 1 ? wallR : wallB,
                        kmr.side <= 1 ? midTableX : undefined
                    );
                    if (!kBounce) { continue; }
                    if (segmentBlocked(origin.x, origin.y, kBounce.x, kBounce.y, allBalls, cue, null, cueR * 0.94)) {
                        continue;
                    }
                    if (segmentBlocked(kBounce.x, kBounce.y, pt.x, pt.y, allBalls, cue, tb, cueR * 0.94)) {
                        continue;
                    }
                    var kAng = Math.atan2(kBounce.y - origin.y, kBounce.x - origin.x);
                    stream.push([kAng, maxP * 0.42]);
                    stream.push([kAng, maxP * 0.58]);
                }
            }
            kickStreams.push(stream);
        }
        var kRound = 0;
        while (list.length < capKick) {
            var progressed = false;
            for (var ks = 0; ks < kickStreams.length && list.length < capKick; ks++) {
                if (kRound < kickStreams[ks].length) {
                    var entry = kickStreams[ks][kRound];
                    addCandidate(list, seen, origin, entry[0], entry[1], 0, 0, maxP, {intent: 'safety'});
                    progressed = true;
                }
            }
            if (!progressed) { break; }
            kRound++;
        }

        // 4. Multi-cushion escape sweep (full 24 directions across 360 deg, controlled 0.46-0.62 power)
        var capSweep = list.length + 24;
        for (var k = 0; k < 24 && list.length < capSweep; k++) {
            var sweepPower = (k % 2 === 0) ? maxP * 0.46 : maxP * 0.62;
            addCandidate(list, seen, origin, (k * Math.PI) / 12, sweepPower, 0, 0, maxP, {intent: 'safety'});
        }

        return list;
    }

    function buildBreakoutCandidates(info, boardMeta) {
        var ctx = info.ctx;
        var table = ctx.table;
        var cue = ctx.cue;
        var cueR = cue.radius || 3.53;
        var maxP = ctx.maxPower;
        var targets = getTargetBalls(info);
        var allBalls = allInPlayBalls(table, cue);
        var origin = {x: cue.position.x, y: cue.position.y, moveCue: false};
        var list = [];
        var seen = {};

        // 1. Prefer aiming at own balls inside deadClusters first (maximizes chance of legal contact)
        var deadClusters = (boardMeta && boardMeta.deadClusters) || [];
        var anchor = (deadClusters.length && deadClusters[0].ownBalls && deadClusters[0].ownBalls.length) ?
            deadClusters[0].ownBalls[0] : (targets.length ? targets[0] : null);

        if (anchor) {
            var aAng = Math.atan2(anchor.position.y - origin.y, anchor.position.x - origin.x);
            var aDist = Math.max(1, Math.hypot(anchor.position.x - origin.x, anchor.position.y - origin.y));
            var aOff = Math.atan2((anchor.radius || cueR) * 0.80, aDist);
            addCandidate(list, seen, origin, aAng, maxP * 0.48, 0, 0, maxP);
            addCandidate(list, seen, origin, aAng + aOff, maxP * 0.36, 0, 0, maxP);
            addCandidate(list, seen, origin, aAng - aOff, maxP * 0.36, 0, 0, maxP);

            // 2. If completely walled in (forced foul), aim at the surrounding blockers to open the cluster
            var blockers = [];
            for (var i = 0; i < allBalls.length; i++) {
                var ob = allBalls[i];
                if (!ob || ob === cue || ob === anchor || ob.number === 8) { continue; }
                var dx = ob.position.x - anchor.position.x;
                var dy = ob.position.y - anchor.position.y;
                blockers.push({ball: ob, distSq: dx * dx + dy * dy});
            }
            blockers.sort(function (a, b) { return a.distSq - b.distSq; });
            for (var b = 0; b < Math.min(blockers.length, 3); b++) {
                var blk = blockers[b].ball;
                var ang = Math.atan2(blk.position.y - origin.y, blk.position.x - origin.x);
                var d = Math.max(1, Math.hypot(blk.position.x - origin.x, blk.position.y - origin.y));
                var rOff = Math.atan2((blk.radius || cueR) * 0.85, d);
                addCandidate(list, seen, origin, ang, maxP * 0.45, 0, 0, maxP);
                addCandidate(list, seen, origin, ang + rOff, maxP * 0.28, 0, 0, maxP);
                addCandidate(list, seen, origin, ang - rOff, maxP * 0.28, 0, 0, maxP);
            }
        }
        for (var k = 0; k < 16 && list.length < 30; k++) {
            addCandidate(list, seen, origin, (k * Math.PI) / 8, k % 2 === 0 ? maxP * 0.35 : maxP * 0.52, 0, 0, maxP);
        }
        return list;
    }

    function cushionIndexForCollision(col, table) {
        if (!col || !table || !table.m_cTableCollisionBounds) { return -1; }
        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var tol = 2.0;
        var midX = 0;
        var midY = 0;
        if (col.point1 && col.point2) {
            if (Math.abs(col.point1.y - bounds.top) < tol && Math.abs(col.point2.y - bounds.top) < tol) {
                midX = (col.point1.x + col.point2.x) * 0.5;
                return midX < (bounds.left + bounds.right) * 0.5 ? 0 : 1;
            }
            if (Math.abs(col.point1.x - bounds.right) < tol && Math.abs(col.point2.x - bounds.right) < tol) {
                return 2;
            }
            if (Math.abs(col.point1.y - bounds.bottom) < tol && Math.abs(col.point2.y - bounds.bottom) < tol) {
                midX = (col.point1.x + col.point2.x) * 0.5;
                return midX >= (bounds.left + bounds.right) * 0.5 ? 3 : 4;
            }
            if (Math.abs(col.point1.x - bounds.left) < tol && Math.abs(col.point2.x - bounds.left) < tol) {
                return 5;
            }
        }
        var pt = col.point || (col.ball && col.ball.position);
        if (!pt) { return -1; }
        var r = (col.ball && col.ball.radius) || 3.53;
        if (Math.abs(pt.y - (bounds.top + r)) < 2.2) {
            return pt.x < (bounds.left + bounds.right) * 0.5 ? 0 : 1;
        }
        if (Math.abs(pt.x - (bounds.right - r)) < 2.2) { return 2; }
        if (Math.abs(pt.y - (bounds.bottom - r)) < 2.2) {
            return pt.x >= (bounds.left + bounds.right) * 0.5 ? 3 : 4;
        }
        if (Math.abs(pt.x - (bounds.left + r)) < 2.2) { return 5; }
        return -1;
    }

    function collisionOrderInfo(sr) {
        var cols = sr && sr.collisions;
        var balls = (sr && sr.ballCollisions) || [];
        var cushions = (sr && sr.cushionCollisions) || [];
        var firstBallSeq = -1;
        var lastCushionSeq = -1;
        var cushionSeqMap = [];
        if (cols && cols.length) {
            for (var k = 0; k < cols.length; k++) {
                var item = cols[k];
                var cur = item && (item.curCollision || item);
                if (!cur) { continue; }
                var isBallCol = (balls.indexOf(cur) >= 0) || (item.type === 2);
                if (isBallCol && firstBallSeq < 0) {
                    firstBallSeq = k;
                }
                var cIdx = cushions.indexOf(cur);
                if (cIdx >= 0) {
                    lastCushionSeq = k;
                    cushionSeqMap[cIdx] = k;
                }
            }
        }
        return {
            useSeq: firstBallSeq >= 0,
            firstBallSeq: firstBallSeq,
            lastCushionSeq: lastCushionSeq,
            cushionSeqMap: cushionSeqMap
        };
    }

    var WALL_SIDE_MAP = [0, 0, 3, 1, 1, 2];

    function cushionIndexForStraightRail(col, table) {
        if (!col || !col.point1 || !col.point2) { return -1; }
        var dx = col.point2.x - col.point1.x;
        var dy = col.point2.y - col.point1.y;
        if (dx * dx + dy * dy < 625) { return -1; }
        return cushionIndexForCollision(col, table);
    }

    function analyzeShotTrajectory(sr, table) {
        var cols = (sr && sr.collisions) || [];
        var ballRails = {};
        var chainState = {};
        var potDetails = {};
        var firstBallNum = -1;
        var cuePreHitRails = 0;

        for (var k = 0; k < cols.length; k++) {
            var ev = cols[k];
            var cur = ev && (ev.curCollision || ev);
            if (!cur) { continue; }

            if (ev.type === 4 || (cur.pocketIndex !== undefined && cur.ball)) {
                var pBall = cur.ball;
                var pNum = pBall ? pBall.number : -1;
                if (pNum > 0 && !potDetails[pNum]) {
                    var rails = ballRails[pNum] || [];
                    var st = chainState[pNum] || {kisses: 0, inheritedRails: 0, viaCueCarom: false, comboFrom: -1};
                    var lastRailIdx = rails.length ? rails[rails.length - 1] : -1;
                    potDetails[pNum] = {
                        ownRails: rails.length,
                        totalRails: rails.length + st.inheritedRails,
                        lastWallSide: lastRailIdx >= 0 ? WALL_SIDE_MAP[lastRailIdx] : -1,
                        kisses: st.kisses,
                        viaCueCarom: st.viaCueCarom,
                        comboFrom: st.comboFrom,
                        cuePreHitRails: cuePreHitRails
                    };
                }
                continue;
            }

            if (ev.type === 2 || (cur.ballA && cur.ballB)) {
                var bA = cur.ballA;
                var bB = cur.ballB;
                if (!bA || !bB) { continue; }
                var nA = bA.number;
                var nB = bB.number;
                if (nA === 0 || nB === 0) {
                    var objNum = nA === 0 ? nB : nA;
                    if (objNum <= 0) { continue; }
                    if (firstBallNum < 0) {
                        firstBallNum = objNum;
                        cuePreHitRails = ballRails[0] ? ballRails[0].length : 0;
                        chainState[objNum] = {kisses: 0, inheritedRails: 0, viaCueCarom: false, comboFrom: -1};
                    } else if (objNum === firstBallNum) {
                        if (chainState[objNum]) { chainState[objNum].kisses += 1; }
                    } else {
                        if (!chainState[objNum]) {
                            chainState[objNum] = {kisses: 0, inheritedRails: 0, viaCueCarom: true, comboFrom: -1};
                        } else {
                            chainState[objNum].kisses += 1;
                            chainState[objNum].viaCueCarom = true;
                        }
                    }
                } else if (nA > 0 && nB > 0) {
                    var stA = chainState[nA];
                    var stB = chainState[nB];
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
                var rIdx = cushionIndexForStraightRail(cur, table);
                if (rIdx >= 0) {
                    var bNum = cur.ball.number;
                    if (!ballRails[bNum]) { ballRails[bNum] = []; }
                    var arr = ballRails[bNum];
                    if (arr.length === 0 || arr[arr.length - 1] !== rIdx) {
                        arr.push(rIdx);
                    }
                }
            }
        }

        return {
            firstBallNum: firstBallNum,
            cuePreHitRails: cuePreHitRails,
            potDetails: potDetails
        };
    }

    function defaultPotDetail(cuePreHitRails) {
        return {
            ownRails: 0,
            totalRails: 0,
            lastWallSide: -1,
            kisses: 0,
            viaCueCarom: false,
            comboFrom: -1,
            cuePreHitRails: cuePreHitRails || 0
        };
    }

    function hasRequiredEightCushionHit(sr, table, pocketIndex) {
        var req = REQUIRED_CUSHIONS[pocketIndex];
        if (!req || !req.length) { return true; }
        var cols = sr.cushionCollisions || [];
        var order = collisionOrderInfo(sr);
        var firstTime = (sr.ballCollisions && sr.ballCollisions.length) ? sr.ballCollisions[0].time : Infinity;
        for (var i = 0; i < cols.length; i++) {
            var c = cols[i];
            if (!c || !c.ball) { continue; }
            var cueBeforeHit = order.useSeq ?
                (order.cushionSeqMap[i] !== undefined && order.cushionSeqMap[i] < order.firstBallSeq) :
                (c.time <= firstTime);
            var eligible = (c.ball.number === 8) || (c.ball.number === 0 && cueBeforeHit);
            if (!eligible) { continue; }
            var idx = cushionIndexForCollision(c, table);
            if (idx >= 0 && req.indexOf(idx) >= 0) { return true; }
        }
        return false;
    }

    function pickCushionFriendlyPocket(sr, table, lockedPockets) {
        var cols = sr.cushionCollisions || [];
        var order = collisionOrderInfo(sr);
        var firstTime = (sr.ballCollisions && sr.ballCollisions.length) ? sr.ballCollisions[0].time : Infinity;
        var hitCushions = {};
        for (var i = 0; i < cols.length; i++) {
            var c = cols[i];
            if (!c || !c.ball) { continue; }
            var cueBeforeHit = order.useSeq ?
                (order.cushionSeqMap[i] !== undefined && order.cushionSeqMap[i] < order.firstBallSeq) :
                (c.time <= firstTime);
            if ((c.ball.number === 8) || (c.ball.number === 0 && cueBeforeHit)) {
                var idx = cushionIndexForCollision(c, table);
                if (idx >= 0) { hitCushions[idx] = true; }
            }
        }
        for (var pk = 0; pk < REQUIRED_CUSHIONS.length; pk++) {
            if (lockedPockets && lockedPockets[pk]) { continue; }
            var req = REQUIRED_CUSHIONS[pk];
            for (var r = 0; r < req.length; r++) {
                if (hitCushions[req[r]]) { return pk; }
            }
        }
        for (var fb = 0; fb < 6; fb++) {
            if (!lockedPockets || !lockedPockets[fb]) { return fb; }
        }
        return 0;
    }

    function canKickReachAny(cx, cy, cueR, targets, simBalls, cueClone, bounds) {
        if (!bounds || !targets || !targets.length) { return false; }
        var wallL = bounds.left + cueR;
        var wallR = bounds.right - cueR;
        var wallT = bounds.top + cueR;
        var wallB = bounds.bottom - cueR;
        var midTableX = (bounds.left + bounds.right) * 0.5;
        for (var i = 0; i < targets.length; i++) {
            var tb = targets[i];
            var tx = tb.position.x;
            var ty = tb.position.y;
            var mirrors = [
                {x: tx, y: 2 * wallT - ty, side: 0, coord: wallT},
                {x: tx, y: 2 * wallB - ty, side: 1, coord: wallB},
                {x: 2 * wallL - tx, y: ty, side: 2, coord: wallL},
                {x: 2 * wallR - tx, y: ty, side: 3, coord: wallR}
            ];
            for (var m = 0; m < mirrors.length; m++) {
                var mr = mirrors[m];
                var bp = railBouncePoint(
                    cx, cy, mr.x, mr.y, mr.side, mr.coord,
                    mr.side <= 1 ? wallL : wallT, mr.side <= 1 ? wallR : wallB,
                    mr.side <= 1 ? midTableX : undefined
                );
                if (!bp) { continue; }
                if (!segmentBlocked(cx, cy, bp.x, bp.y, simBalls, cueClone, null, cueR * 0.94) &&
                    !segmentBlocked(bp.x, bp.y, tx, ty, simBalls, cueClone, tb, cueR * 0.94)) {
                    return true;
                }
            }
        }
        return false;
    }

    function hasClearPotFromPoint(px, py, cueR, targetBall, skipBall, simBalls, cueClone, pocketTargets) {
        var tbR = targetBall.radius || cueR;
        var sep = cueR + tbR;
        for (var p = 0; p < pocketTargets.length; p++) {
            var pk = pocketTargets[p];
            var bx = pk.mouth.x - targetBall.position.x;
            var by = pk.mouth.y - targetBall.position.y;
            var distBP = Math.sqrt(bx * bx + by * by);
            if (distBP < 0.5) { continue; }
            var ux = bx / distBP;
            var uy = by / distBP;
            if ((pk.index === 1 || pk.index === 4) && distBP >= 18 && Math.abs(uy) <= 0.34) { continue; }
            var gx = targetBall.position.x - ux * sep;
            var gy = targetBall.position.y - uy * sep;
            var dx = gx - px;
            var dy = gy - py;
            var distCG = Math.sqrt(dx * dx + dy * dy);
            if (distCG < 0.5) { continue; }
            var cosCut = (dx / distCG) * ux + (dy / distCG) * uy;
            if (cosCut <= 0.22) { continue; }
            if (!segmentBlocked(targetBall.position.x, targetBall.position.y, pk.mouth.x, pk.mouth.y, simBalls, targetBall, skipBall, tbR * 0.95) &&
                !segmentBlocked(px, py, gx, gy, simBalls, targetBall, skipBall, cueR * 0.95)) {
                return true;
            }
        }
        return false;
    }

    function geometricTwoStepCheck(shotInfo, cueR, followUpBalls, simBalls, cueClone, pocketTargets, bounds) {
        if (!shotInfo || !followUpBalls || !followUpBalls.length) { return false; }
        var gx = shotInfo.gx;
        var gy = shotInfo.gy;
        var ux = shotInfo.ux;
        var uy = shotInfo.uy;
        var vx = shotInfo.vx;
        var vy = shotInfo.vy;
        var cosCut = shotInfo.cosCut;
        var txRaw = vx - cosCut * ux;
        var tyRaw = vy - cosCut * uy;
        var tLen = Math.sqrt(txRaw * txRaw + tyRaw * tyRaw);
        var tx = tLen > 0.05 ? txRaw / tLen : -uy;
        var ty = tLen > 0.05 ? tyRaw / tLen : ux;

        // Three natural cue exit rays: tangent (stun), follow, draw
        var fx = 0.72 * ux + 0.69 * tx;
        var fy = 0.72 * uy + 0.69 * ty;
        var fLen = Math.sqrt(fx * fx + fy * fy) || 1;
        var rx = -0.72 * ux + 0.69 * tx;
        var ry = -0.72 * uy + 0.69 * ty;
        var rLen = Math.sqrt(rx * rx + ry * ry) || 1;
        var rays = [
            [tx, ty],
            [fx / fLen, fy / fLen],
            [rx / rLen, ry / rLen]
        ];
        var dists = [26, 52];
        var minX = bounds ? bounds.left + cueR + 1 : -120;
        var maxX = bounds ? bounds.right - cueR - 1 : 120;
        var minY = bounds ? bounds.top + cueR + 1 : -60;
        var maxY = bounds ? bounds.bottom - cueR - 1 : 60;

        for (var r = 0; r < rays.length; r++) {
            for (var d = 0; d < dists.length; d++) {
                var px = clamp(gx + rays[r][0] * dists[d], minX, maxX);
                var py = clamp(gy + rays[r][1] * dists[d], minY, maxY);
                for (var f = 0; f < followUpBalls.length; f++) {
                    var fb = followUpBalls[f];
                    if (fb === shotInfo.ball) { continue; }
                    if (hasClearPotFromPoint(px, py, cueR, fb, shotInfo.ball, simBalls, cueClone, pocketTargets)) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    function scoreCutAngle(cosCut, needShape) {
        if (!needShape) {
            return PARAMS.cutNoShapeWeight * cosCut;
        }
        // Ideal cut zone: 8°–35° (cosCut 0.82..0.99); dead straight (>0.99) slightly less flexible; >60° (<0.50) drops sharply
        if (cosCut >= 0.99) {
            return PARAMS.cutDeadStraightScore;
        }
        if (cosCut >= 0.82) {
            return PARAMS.cutIdealScore;
        }
        if (cosCut >= 0.50) {
            return PARAMS.cutMidFloor + ((cosCut - 0.50) / 0.32) * (PARAMS.cutIdealScore - PARAMS.cutMidFloor);
        }
        return PARAMS.cutThinFloor + ((cosCut - 0.16) / 0.34) * (PARAMS.cutMidFloor - PARAMS.cutThinFloor);
    }

    function scoreNextPosition(sim, table, cueClone, nextGroup, lockedPockets, boardMeta, options) {
        options = options || {};
        var isOpponent = !!options.isOpponent;
        var ownPottedCount = options.ownPottedCount || 0;
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        var cueR = cueClone.radius || 3.53;
        var bounds = table && table.m_cTableCollisionBounds ? getBoundsRect(table.m_cTableCollisionBounds) : null;
        var simBalls = [];
        var nextTargets = [];
        var eightSimBall = null;
        for (var i = 0; i < sim.m_cBalls.length; i++) {
            var b = sim.m_cBalls[i];
            if (!b || b === cueClone || b.number <= 0 || b.state !== inPlay) { continue; }
            simBalls.push(b);
            var grp = ballGroup(b);
            if (grp === 3) { eightSimBall = b; }
            if (nextGroup === 3) {
                if (grp === 3) { nextTargets.push(b); }
            } else if (nextGroup === 0) {
                if (grp !== 3) { nextTargets.push(b); }
            } else if (grp === nextGroup) {
                nextTargets.push(b);
            }
        }
        if (nextGroup !== 3 && nextTargets.length === 0 && eightSimBall) {
            nextTargets.push(eightSimBall);
        }

        var pocketTargets = getPocketTargets(table, lockedPockets);
        if (nextTargets.length === 0) {
            return {score: PARAMS.posEmptyTargetScore, liberated: 0, clearBallCount: 0, canTouchAny: true, canKickAny: true, kNet: 0};
        }

        var cx = cueClone.position.x;
        var cy = cueClone.position.y;
        var needShape = nextTargets.length > 1 || (nextGroup !== 3 && !!eightSimBall);
        var ballBestList = [];
        var bestLooseScore = -200;
        var canTouchAny = false;
        var minDistToTarget = 9999;

        for (var t = 0; t < nextTargets.length; t++) {
            var tb = nextTargets[t];
            var tbR = tb.radius || cueR;
            var sep = cueR + tbR;
            var tdx = tb.position.x - cx;
            var tdy = tb.position.y - cy;
            var tLen = Math.sqrt(tdx * tdx + tdy * tdy);
            if (tLen < minDistToTarget) { minDistToTarget = tLen; }
            if (!canTouchAny && tLen > 0.5) {
                var px = -tdy / tLen;
                var py = tdx / tLen;
                var edge = 0.85 * sep;
                if (!segmentBlocked(cx, cy, tb.position.x, tb.position.y, simBalls, tb, cueClone, cueR) ||
                    !segmentBlocked(cx, cy, tb.position.x + px * edge, tb.position.y + py * edge, simBalls, tb, cueClone, cueR) ||
                    !segmentBlocked(cx, cy, tb.position.x - px * edge, tb.position.y - py * edge, simBalls, tb, cueClone, cueR)) {
                    canTouchAny = true;
                }
            }
            var ballBest = null;
            for (var p = 0; p < pocketTargets.length; p++) {
                var pk = pocketTargets[p];
                var bx = pk.mouth.x - tb.position.x;
                var by = pk.mouth.y - tb.position.y;
                var distBP = Math.sqrt(bx * bx + by * by);
                if (distBP < 0.5) { continue; }
                var ux = bx / distBP;
                var uy = by / distBP;
                if ((pk.index === 1 || pk.index === 4) && distBP >= 18 && Math.abs(uy) <= 0.34) {
                    continue;
                }
                var gx = tb.position.x - ux * sep;
                var gy = tb.position.y - uy * sep;
                var dx = gx - cx;
                var dy = gy - cy;
                var distCG = Math.sqrt(dx * dx + dy * dy);
                if (distCG < 0.5) { continue; }
                var vx = dx / distCG;
                var vy = dy / distCG;
                var cosCut = vx * ux + vy * uy;
                if (cosCut <= 0.12) { continue; }

                var laneClear = !segmentBlocked(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y,
                    simBalls, tb, cueClone, tbR) &&
                    !segmentBlocked(cx, cy, gx, gy, simBalls, tb, cueClone, cueR);

                if (laneClear && cosCut > 0.16) {
                    var angleBonus = scoreCutAngle(cosCut, needShape);
                    var distPenalty = distCG * PARAMS.posDistCGWeight + distBP * PARAMS.posDistBPWeight +
                        (distCG < 5 ? PARAMS.posTooClosePenalty : 0);
                    var s = PARAMS.posClearBase + angleBonus - distPenalty;
                    if (!ballBest || s > ballBest.score) {
                        ballBest = {
                            score: s,
                            ball: tb,
                            pk: pk,
                            gx: gx,
                            gy: gy,
                            ux: ux,
                            uy: uy,
                            vx: vx,
                            vy: vy,
                            cosCut: cosCut
                        };
                    }
                } else {
                    var ls = PARAMS.posLooseCosWeight * cosCut - distCG * PARAMS.posLooseDistWeight;
                    if (ls > bestLooseScore) { bestLooseScore = ls; }
                }
            }
            if (ballBest) {
                ballBestList.push(ballBest);
            }
        }

        ballBestList.sort(function (a, b) { return b.score - a.score; });

        var posScore;
        var canKickAny = canTouchAny;
        if (ballBestList.length > 0) {
            posScore = ballBestList[0].score;
            if (ballBestList.length > 1) { posScore += Math.max(0, ballBestList[1].score) * PARAMS.posSecondBallWeight; }
            if (ballBestList.length > 2) { posScore += Math.max(0, ballBestList[2].score) * PARAMS.posThirdBallWeight; }

            // Lightweight 2-step geometric lookahead (only for our own next turn)
            if (!isOpponent) {
                var followUps = nextTargets.length > 1 ? nextTargets : (eightSimBall && nextGroup !== 3 ? [eightSimBall] : []);
                if (followUps.length > 0) {
                    var hasTwoStep = geometricTwoStepCheck(ballBestList[0], cueR, followUps, simBalls, cueClone, pocketTargets, bounds);
                    if (!hasTwoStep && ballBestList.length > 1) {
                        hasTwoStep = geometricTwoStepCheck(ballBestList[1], cueR, followUps, simBalls, cueClone, pocketTargets, bounds);
                    }
                    posScore += hasTwoStep ? PARAMS.posTwoStepBonus : -PARAMS.posTwoStepPenalty;
                }

                // Endgame key-ball preservation (remaining own balls <= 3 and 8-ball on table)
                if (nextGroup !== 3 && nextTargets.length >= 2 && nextTargets.length <= 3 && eightSimBall) {
                    var bestIsKey = geometricTwoStepCheck(ballBestList[0], cueR, [eightSimBall], simBalls, cueClone, pocketTargets, bounds);
                    var otherKeyExists = false;
                    for (var kb = 1; kb < ballBestList.length; kb++) {
                        if (geometricTwoStepCheck(ballBestList[kb], cueR, [eightSimBall], simBalls, cueClone, pocketTargets, bounds)) {
                            otherKeyExists = true;
                            break;
                        }
                    }
                    if (!bestIsKey && otherKeyExists) {
                        posScore += PARAMS.posKeyBallBonus;
                    }
                }
            }
        } else if (canTouchAny) {
            posScore = PARAMS.posNoClearCanTouchBase + bestLooseScore;
        } else {
            canKickAny = canKickReachAny(cx, cy, cueR, nextTargets, simBalls, cueClone, bounds);
            posScore = canKickAny ? PARAMS.posSnookerCanKickScore : PARAMS.posSnookerNoKickScore;
        }

        var kInfo = (!isOpponent && boardMeta) ?
            computeKBallNetValue(simBalls, cueClone, pocketTargets, bounds, boardMeta, ownPottedCount) :
            {value: 0, liberatedOwn: 0};
        posScore += kInfo.value;

        // Penalize cue frozen on a rail or dangerously near pocket jaws
        if (bounds) {
            var railMargin = cueR + 1.8;
            if (cx <= bounds.left + railMargin || cx >= bounds.right - railMargin ||
                cy <= bounds.top + railMargin || cy >= bounds.bottom - railMargin) {
                posScore -= PARAMS.posCueRailPenalty;
            }
        }
        var props = table.m_cTableProperties;
        var pockets = (props && props.pockets) || [];
        var jawDist = ((props && props.pocketRadius) || 8) + 5.5;
        for (var pkIdx = 0; pkIdx < pockets.length; pkIdx++) {
            var pdx = cx - pockets[pkIdx].x;
            var pdy = cy - pockets[pkIdx].y;
            if (pdx * pdx + pdy * pdy < jawDist * jawDist) {
                posScore -= PARAMS.posCueJawPenalty;
                break;
            }
        }
        return {
            score: posScore,
            liberated: kInfo.liberatedOwn,
            kNet: kInfo.value,
            clearBallCount: ballBestList.length,
            canTouchAny: canTouchAny,
            canKickAny: canKickAny,
            minDistToTarget: minDistToTarget
        };
    }

    function scoreTacticalSafety(sim, info, boardMeta, cueClone, power) {
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        var table = info.ctx.table;
        var cueR = cueClone.radius || 3.53;
        var bounds = table && table.m_cTableCollisionBounds ? getBoundsRect(table.m_cTableCollisionBounds) : null;
        var pocketTargets = getPocketTargets(table, info.lockedPockets);
        var simBalls = [];
        var ownBalls = [];
        var eightBall = null;
        var oppGroup = (boardMeta && boardMeta.oppGroup) || 0;
        var ownGroup = (info.phase === 'group') ? info.myGroup : 0;

        for (var i = 0; i < sim.m_cBalls.length; i++) {
            var b = sim.m_cBalls[i];
            if (!b || b === cueClone || b.number <= 0 || b.state !== inPlay) { continue; }
            simBalls.push(b);
            var grp = ballGroup(b);
            if (grp === 3) {
                eightBall = b;
            } else if (ownGroup) {
                if (grp === ownGroup) { ownBalls.push(b); }
            } else if (info.phase !== 'eight') {
                ownBalls.push(b);
            }
        }
        if (ownGroup && ownBalls.length === 0 && eightBall) { ownBalls.push(eightBall); }
        if (info.phase === 'eight') { ownBalls = eightBall ? [eightBall] : []; }

        // Unified opponent valuation using scoreNextPosition from opponent's perspective
        var oppNextGroup = oppGroup || 0;
        var oppEval = info.isPractice ?
            {score: 0, clearBallCount: 0, canTouchAny: true, canKickAny: true, minDistToTarget: 50} :
            scoreNextPosition(sim, table, cueClone, oppNextGroup, info.lockedPockets, null, {isOpponent: true});

        var kInfo = computeKBallNetValue(simBalls, cueClone, pocketTargets, bounds, boardMeta, 0);

        var ownNearPocketBonus = 0;
        for (var ow = 0; ow < ownBalls.length; ow++) {
            var myStats = countBallOpenPockets(ownBalls[ow], null, simBalls, pocketTargets, bounds, cueR);
            if (myStats.nearestPocketDist < 32) {
                ownNearPocketBonus += Math.max(0, 32 - myStats.nearestPocketDist) * PARAMS.safetyOwnNearPocketScale;
            }
        }
        ownNearPocketBonus = Math.min(PARAMS.safetyOwnNearPocketCap, ownNearPocketBonus);

        var cx = cueClone.position.x;
        var cy = cueClone.position.y;
        var distBonus = !info.isPractice ? Math.min(oppEval.minDistToTarget || 0, 120) * PARAMS.safetyDistWeight : 0;
        var railBonus = 0;
        if (!info.isPractice && oppEval.clearBallCount === 0 && bounds) {
            var railMargin = cueR + 1.8;
            if (cx <= bounds.left + railMargin || cx >= bounds.right - railMargin ||
                cy <= bounds.top + railMargin || cy >= bounds.bottom - railMargin) {
                railBonus = PARAMS.safetyRailBonus;
            }
        }

        var propsPockets = (table.m_cTableProperties && table.m_cTableProperties.pockets) || [];
        var minDistToPk = 999;
        for (var sp = 0; sp < propsPockets.length; sp++) {
            var pdx = cx - propsPockets[sp].x;
            var pdy = cy - propsPockets[sp].y;
            var pd = Math.sqrt(pdx * pdx + pdy * pdy);
            if (pd < minDistToPk) { minDistToPk = pd; }
        }
        var jawPenalty = minDistToPk < (((table.m_cTableProperties && table.m_cTableProperties.pocketRadius) || 8) + 5.5) ? PARAMS.safetyJawPenalty : 0;

        var score = PARAMS.safetyBaseScore -
            oppEval.score * PARAMS.safetyOppEvalWeight +
            kInfo.value * PARAMS.safetyKNetWeight +
            distBonus +
            railBonus +
            ownNearPocketBonus -
            jawPenalty -
            power * PARAMS.safetyPowerPenalty;

        return {
            score: score,
            oppCanTouchAny: oppEval.canTouchAny,
            oppCanKickAny: oppEval.canKickAny,
            oppOpenPots: oppEval.clearBallCount,
            ownGain: kInfo.liberatedOwn,
            kNet: kInfo.value
        };
    }

    function extractBoardFeaturesFromBalls(balls, table, cueBall, myGroup, oppGroup, lockedPockets, isBallInHand) {
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        var cueR = (cueBall && cueBall.radius) || 3.53;
        var bounds = table && table.m_cTableCollisionBounds ? getBoundsRect(table.m_cTableCollisionBounds) : null;
        var pocketTargets = getPocketTargets(table, lockedPockets);
        var cx = cueBall ? cueBall.position.x : 0;
        var cy = cueBall ? cueBall.position.y : 0;

        var simBalls = [];
        var ownBalls = [];
        var oppBalls = [];
        var eightBall = null;
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b === cueBall || b.number <= 0 || b.state !== inPlay) { continue; }
            simBalls.push(b);
            var grp = ballGroup(b);
            if (grp === 3) {
                eightBall = b;
            } else if (myGroup === 1 || myGroup === 2) {
                if (grp === myGroup) { ownBalls.push(b); }
                else { oppBalls.push(b); }
            } else if (myGroup === 3) {
                oppBalls.push(b);
            } else {
                ownBalls.push(b);
            }
        }

        var isOpen = (myGroup <= 0) ? 1 : 0;
        var isOnEight = (myGroup === 3 || ((myGroup === 1 || myGroup === 2) && ownBalls.length === 0)) ? 1 : 0;
        var oppOnEight = ((oppGroup === 1 || oppGroup === 2) && oppBalls.length === 0) ? 1 : 0;

        var ownTargets = isOnEight ? (eightBall ? [eightBall] : []) : ownBalls;
        var ownOpen = 0;
        var ownDead = 0;
        var ownClustered = 0;
        var ownNearPk = 0;
        var ownClearCount = 0;
        var bestOwnCos = 0;
        var secondOwnCos = 0;
        var bestOwnDist = 350;
        var bestOwnScore = -2600;
        var canTouchOwn = 0;
        var minDistToOwn = 250;
        var bestOwnShot = null;

        for (var t = 0; t < ownTargets.length; t++) {
            var tb = ownTargets[t];
            var tbR = tb.radius || cueR;
            var sep = cueR + tbR;
            var stNoCue = countBallOpenPockets(tb, null, simBalls, pocketTargets, bounds, cueR);
            if (stNoCue.openCount > 0) { ownOpen++; } else { ownDead++; }
            if (isBallClustered(tb, simBalls, cueBall, PARAMS.clusterRadiusScale) || isBallFrozenOnRail(tb, bounds)) {
                ownClustered++;
            }
            if (stNoCue.nearestPocketDist < 40) { ownNearPk++; }

            var tdx = tb.position.x - cx;
            var tdy = tb.position.y - cy;
            var tLen = Math.sqrt(tdx * tdx + tdy * tdy);
            if (tLen < minDistToOwn) { minDistToOwn = tLen; }
            if (!canTouchOwn && tLen > 0.5) {
                var px = -tdy / tLen;
                var py = tdx / tLen;
                var edge = 0.85 * sep;
                if (!segmentBlocked(cx, cy, tb.position.x, tb.position.y, simBalls, tb, cueBall, cueR) ||
                    !segmentBlocked(cx, cy, tb.position.x + px * edge, tb.position.y + py * edge, simBalls, tb, cueBall, cueR) ||
                    !segmentBlocked(cx, cy, tb.position.x - px * edge, tb.position.y - py * edge, simBalls, tb, cueBall, cueR)) {
                    canTouchOwn = 1;
                }
            }

            var tbBestCos = 0;
            var tbBestDist = 350;
            var tbBestScore = -9999;
            var tbBestObj = null;
            for (var p = 0; p < pocketTargets.length; p++) {
                var pk = pocketTargets[p];
                var bx = pk.mouth.x - tb.position.x;
                var by = pk.mouth.y - tb.position.y;
                var distBP = Math.sqrt(bx * bx + by * by);
                if (distBP < 0.5) { continue; }
                var ux = bx / distBP;
                var uy = by / distBP;
                if ((pk.index === 1 || pk.index === 4) && distBP >= 18 && Math.abs(uy) <= 0.34) { continue; }
                var gx = tb.position.x - ux * sep;
                var gy = tb.position.y - uy * sep;
                var dx = gx - cx;
                var dy = gy - cy;
                var distCG = Math.sqrt(dx * dx + dy * dy);
                if (distCG < 0.5) { continue; }
                var vx = dx / distCG;
                var vy = dy / distCG;
                var cosCut = vx * ux + vy * uy;
                if (cosCut <= 0.16) { continue; }
                if (!segmentBlocked(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y, simBalls, tb, cueBall, tbR) &&
                    !segmentBlocked(cx, cy, gx, gy, simBalls, tb, cueBall, cueR)) {
                    var sc = PARAMS.posClearBase + scoreCutAngle(cosCut, ownTargets.length > 1) -
                        (distCG * PARAMS.posDistCGWeight + distBP * PARAMS.posDistBPWeight);
                    if (sc > tbBestScore) {
                        tbBestScore = sc;
                        tbBestCos = cosCut;
                        tbBestDist = distCG + distBP;
                        tbBestObj = {ball: tb, gx: gx, gy: gy, ux: ux, uy: uy, vx: vx, vy: vy, cosCut: cosCut};
                    }
                }
            }
            if (tbBestObj) {
                ownClearCount++;
                if (tbBestCos > bestOwnCos) {
                    secondOwnCos = bestOwnCos;
                    bestOwnCos = tbBestCos;
                } else if (tbBestCos > secondOwnCos) {
                    secondOwnCos = tbBestCos;
                }
                if (tbBestScore > bestOwnScore) {
                    bestOwnScore = tbBestScore;
                    bestOwnDist = tbBestDist;
                    bestOwnShot = tbBestObj;
                }
            }
        }

        var hasTwoStep = 0;
        if (bestOwnShot) {
            var followUps = ownTargets.length > 1 ? ownTargets : (eightBall && !isOnEight ? [eightBall] : []);
            if (followUps.length > 0 && geometricTwoStepCheck(bestOwnShot, cueR, followUps, simBalls, cueBall, pocketTargets, bounds)) {
                hasTwoStep = 1;
            }
        }
        var canKickOwn = canTouchOwn ? 1 : (canKickReachAny(cx, cy, cueR, ownTargets, simBalls, cueBall, bounds) ? 1 : 0);

        var oppOpen = 0;
        var oppDead = 0;
        var oppClustered = 0;
        var oppNearPk = 0;
        for (var oi = 0; oi < oppBalls.length; oi++) {
            var ob = oppBalls[oi];
            var ost = countBallOpenPockets(ob, null, simBalls, pocketTargets, bounds, cueR);
            if (ost.openCount > 0) { oppOpen++; } else { oppDead++; }
            if (isBallClustered(ob, simBalls, cueBall, PARAMS.clusterRadiusScale) || isBallFrozenOnRail(ob, bounds)) {
                oppClustered++;
            }
            if (ost.nearestPocketDist < 40) { oppNearPk++; }
        }

        var eightOpen = 0;
        var eightClear = 0;
        var eightPkDist = 160;
        if (eightBall) {
            var eNoCue = countBallOpenPockets(eightBall, null, simBalls, pocketTargets, bounds, cueR);
            eightOpen = eNoCue.openCount > 0 ? 1 : 0;
            eightPkDist = Math.min(160, eNoCue.nearestPocketDist);
            var eWithCue = countBallOpenPockets(eightBall, cueBall, simBalls, pocketTargets, bounds, cueR);
            eightClear = eWithCue.openCount > 0 ? 1 : 0;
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
        for (var sp = 0; sp < propsPockets.length; sp++) {
            var jdx = cx - propsPockets[sp].x;
            var jdy = cy - propsPockets[sp].y;
            if (jdx * jdx + jdy * jdy < jawDist * jawDist) {
                cueNearJaw = 1;
                break;
            }
        }

        var spreadSum = 0;
        var spreadPairs = 0;
        for (var a = 0; a < ownBalls.length; a++) {
            for (var bIdx = a + 1; bIdx < ownBalls.length; bIdx++) {
                var sdx = ownBalls[a].position.x - ownBalls[bIdx].position.x;
                var sdy = ownBalls[a].position.y - ownBalls[bIdx].position.y;
                spreadSum += Math.sqrt(sdx * sdx + sdy * sdy);
                spreadPairs++;
            }
        }
        var ownSpreadNorm = spreadPairs > 0 ? Math.min(1, (spreadSum / spreadPairs) / 120) : 0;
        var ownCountDenom = Math.max(1, ownTargets.length);
        var oppCountDenom = Math.max(1, oppBalls.length);

        return [
            Math.min(1, ownBalls.length / 7),
            Math.min(1, oppBalls.length / 7),
            clamp((oppBalls.length - ownBalls.length) / 7, -1, 1),
            isOpen,
            isOnEight,
            oppOnEight,
            isBallInHand ? 1 : 0,
            Math.min(1, ownClearCount / 7),
            Math.min(1, ownOpen / 7),
            Math.min(1, ownDead / 7),
            Math.min(1, ownClustered / 7),
            Math.min(1, oppOpen / 7),
            Math.min(1, oppDead / 7),
            Math.min(1, oppClustered / 7),
            eightOpen,
            eightClear,
            bestOwnCos,
            secondOwnCos,
            Math.min(1, bestOwnDist / 350),
            clamp(bestOwnScore / 2600, -1, 1),
            hasTwoStep,
            canTouchOwn,
            canKickOwn,
            Math.min(1, minDistToOwn / 250),
            cueNearRail,
            cueNearJaw,
            Math.min(1, Math.sqrt(cx * cx + cy * cy) / 140),
            ownNearPk / ownCountDenom,
            oppNearPk / oppCountDenom,
            eightPkDist / 160,
            ownSpreadNorm,
            Math.min(1, simBalls.length / 15)
        ];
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

    function simStillRunning(sim) {
        for (var i = 0; i < sim.m_cBalls.length; i++) {
            var b = sim.m_cBalls[i];
            if (b && b.onTable && (b.velocity.x !== 0 || b.velocity.y !== 0 || b.spin.x !== 0 || b.spin.y !== 0)) {
                return true;
            }
        }
        return false;
    }

    function evaluateEightCandidate(sim, info, cand, allowSafety, groupBias, boardMeta) {
        var solver = bs();
        var ctx = info.ctx;
        var table = ctx.table;
        var cueIndex = table.m_cBalls.indexOf(ctx.cue);
        if (cueIndex < 0) { return null; }

        var props = table.m_cTableProperties;
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        sim.resetBalls();
        if (ctx.view && typeof ctx.view.getBallUpdates === 'function') {
            for (var tb = 0; tb < sim.m_cBalls.length; tb++) {
                var sb = sim.m_cBalls[tb];
                if (sb && sb.state === inPlay) {
                    sb.position.init(solver.truncate(sb.position.x), solver.truncate(sb.position.y));
                }
            }
        }
        var cueClone = sim.m_cBalls[cueIndex];
        if (!cueClone) { return null; }

        var angle = solver.truncate(cand.angle);
        var power = solver.truncate(cand.power);
        var clampFn = typeof solver.clampSpin === 'function' ? solver.clampSpin : function (v) { return v || 0; };
        var ex = solver.truncate(clampFn(cand.englishX || 0));
        var ey = solver.truncate(clampFn(cand.englishY || 0));
        var cx = solver.truncate(cand.cueX);
        var cy = solver.truncate(cand.cueY);
        cueClone.position.init(cx, cy);
        root.Table.calculateShot(cueClone, power, angle, ex, ey);

        var sr = sim.m_cShotResults;
        var firstChecked = false;
        var pottedChecked = 0;
        var maxSteps = allowSafety ? 1400 : MAX_SIM_STEPS;
        for (var step = 0; step < maxSteps; step++) {
            var moving = sim.process(DT);
            if (!cueClone.onTable) { return null; }
            if (!firstChecked && sr.ballCollisions && sr.ballCollisions.length) {
                firstChecked = true;
                var fc0 = sr.ballCollisions[0];
                var fb0 = (fc0.ballA && (fc0.ballA.ballIndex === cueIndex || fc0.ballA.number === 0)) ? fc0.ballB : fc0.ballA;
                if (fb0) {
                    var fg0 = ballGroup(fb0);
                    if (info.phase === 'eight') {
                        if (fg0 !== 3) { return null; }
                    } else if (info.phase === 'group') {
                        if (fg0 !== info.myGroup) { return null; }
                        if (info.fixedDingBallIndex >= 0 && fb0.ballIndex !== info.fixedDingBallIndex) { return null; }
                    } else if (fg0 === 3) {
                        return null;
                    }
                }
            }
            if (sr.pocketCollisions && sr.pocketCollisions.length > pottedChecked) {
                for (; pottedChecked < sr.pocketCollisions.length; pottedChecked++) {
                    var pc = sr.pocketCollisions[pottedChecked];
                    var pb = pc && pc.ball;
                    if (!pb) { continue; }
                    if (pb.ballIndex === cueIndex || pb.number === 0) { return null; }
                    if (ballGroup(pb) === 3 && info.phase !== 'eight') { return null; }
                }
            }
            if (!moving || !simStillRunning(sim)) { break; }
        }
        var pockets = sr.pocketCollisions || [];
        var scratch = false;
        var potted = [];
        var eightPotted = null;

        for (var i = 0; i < pockets.length; i++) {
            var col = pockets[i];
            var ball = col && col.ball;
            if (!ball) { continue; }
            if (ball.ballIndex === cueIndex || ball.number === 0) {
                scratch = true;
                break;
            }
            var pkIdx = solver.resolvePocketIndex(table, col, ball);
            var entry = {
                number: ball.number,
                ballIndex: ball.ballIndex,
                group: ballGroup(ball),
                pocketIndex: pkIdx
            };
            potted.push(entry);
            if (entry.group === 3) { eightPotted = entry; }
        }
        if (scratch || !cueClone.onTable) { return null; }

        var firstBall = null;
        if (sr.ballCollisions && sr.ballCollisions.length) {
            var fc = sr.ballCollisions[0];
            firstBall = (fc.ballA && (fc.ballA.ballIndex === cueIndex || fc.ballA.number === 0)) ? fc.ballB : fc.ballA;
        }
        if (!firstBall) { return null; }

        var firstGroup = ballGroup(firstBall);
        if (info.phase === 'eight') {
            if (firstGroup !== 3) { return null; }
        } else if (info.phase === 'group') {
            if (firstGroup !== info.myGroup) { return null; }
            if (info.fixedDingBallIndex >= 0 && firstBall.ballIndex !== info.fixedDingBallIndex) {
                return null;
            }
        } else {
            // 'open' or 'practice': hitting 8-ball first is illegal while non-8 balls exist
            if (firstGroup === 3) { return null; }
        }

        var strictClean = (STYLE_MODE !== 'aggressive');
        if (strictClean && cand.intent === 'safety' && (eightPotted || potted.length > 0)) {
            return null;
        }

        var lockedPockets = info.lockedPockets;
        var traj = (strictClean && (eightPotted || potted.length > 0)) ? analyzeShotTrajectory(sr, table) : null;
        var intent = cand.intent || 'direct';

        if (eightPotted) {
            if (info.phase !== 'eight') { return null; }
            if (lockedPockets && lockedPockets[eightPotted.pocketIndex]) { return null; }
            if (strictClean && cand.targetPocket >= 0 && eightPotted.pocketIndex !== cand.targetPocket) { return null; }
            if (info.needEightCushion && !hasRequiredEightCushionHit(sr, table, eightPotted.pocketIndex)) {
                return null;
            }
            var eightStyle = 'direct';
            var eightScore = 1000000 - power * 0.4;
            if (strictClean) {
                var ep = (traj && traj.potDetails[8]) || defaultPotDetail(traj ? traj.cuePreHitRails : 0);
                if (ep.kisses > 0 || ep.viaCueCarom) { return null; }
                if (ep.cuePreHitRails >= 2 || ep.ownRails >= 2 || (ep.cuePreHitRails + ep.ownRails) >= 2) {
                    return null;
                }
                eightScore = 1000000 + PARAMS.cleanDirectBonus - power * 0.4;
                if (intent === 'direct') {
                    if (!info.needEightCushion && (ep.cuePreHitRails !== 0 || ep.ownRails !== 0)) {
                        return null;
                    }
                    if (ep.ownRails === 1) {
                        eightStyle = 'bank';
                        eightScore = 995000 - power * 0.4;
                    } else if (ep.cuePreHitRails === 1) {
                        eightStyle = 'kick';
                        eightScore = 994000 - power * 0.4;
                    }
                } else if (intent === 'bank') {
                    if (ep.cuePreHitRails !== 0 || ep.ownRails !== 1) { return null; }
                    if (cand.bankSide >= 0 && ep.lastWallSide >= 0 && ep.lastWallSide !== cand.bankSide) { return null; }
                    eightStyle = 'bank';
                    eightScore = 995000 - power * 0.4;
                } else if (intent === 'kick') {
                    if (ep.cuePreHitRails !== 1 || ep.ownRails !== 0) { return null; }
                    eightStyle = 'kick';
                    eightScore = 994000 - power * 0.4;
                } else {
                    return null;
                }
            }
            return {
                ok: true,
                kind: 'eight',
                phase: info.phase,
                isSafety: false,
                shotStyle: eightStyle,
                primaryTargetBall: 8,
                primaryPocketIndex: eightPotted.pocketIndex,
                secondaryPots: 0,
                score: eightScore,
                potted: potted,
                nominatePocketIndex: info.mustCallPocket ? eightPotted.pocketIndex : -1,
                dingBallIndex: info.chooseDingBall ?
                    (eightPotted.ballIndex >= 0 ? eightPotted.ballIndex : firstBall.ballIndex) : -1,
                cueX: cx,
                cueY: cy,
                moveCue: !!cand.moveCue,
                angle: angle,
                power: power,
                powerPct: Math.max(1, Math.min(100, Math.round(power / ctx.maxPower * 100))),
                englishX: ex,
                englishY: ey,
                firstTargetNumber: firstBall.number
            };
        }

        if (potted.length > 0) {
            var ownPotted = [];
            var oppPotted = [];
            var claimedGroup = info.myGroup;
            if (info.phase === 'open') {
                claimedGroup = potted[0].group;
                if (claimedGroup !== 1 && claimedGroup !== 2) { return null; }
            }
            for (var p = 0; p < potted.length; p++) {
                var item = potted[p];
                if (info.phase === 'practice') {
                    if (item.group !== 3) { ownPotted.push(item); }
                    else { return null; }
                } else if (item.group === claimedGroup) {
                    ownPotted.push(item);
                } else {
                    oppPotted.push(item);
                }
            }
            if (ownPotted.length === 0) { return null; }

            var primaryPot = ownPotted[0];
            var styleDelta = 0;
            if (strictClean) {
                if (cand.targetBall > 0) {
                    primaryPot = null;
                    for (var tp = 0; tp < ownPotted.length; tp++) {
                        var candItem = ownPotted[tp];
                        if (candItem.number === cand.targetBall &&
                            (cand.targetPocket < 0 || candItem.pocketIndex === cand.targetPocket)) {
                            primaryPot = candItem;
                            break;
                        }
                    }
                    if (!primaryPot) { return null; }
                }

                var pd = (traj && traj.potDetails[primaryPot.number]) || defaultPotDetail(traj ? traj.cuePreHitRails : 0);
                if (intent === 'direct') {
                    if (pd.cuePreHitRails !== 0 || pd.ownRails !== 0 || pd.kisses !== 0 || pd.viaCueCarom) {
                        return null;
                    }
                    styleDelta = PARAMS.cleanDirectBonus;
                } else if (intent === 'bank') {
                    if (pd.cuePreHitRails !== 0 || pd.ownRails !== 1 || pd.totalRails !== 1 ||
                        pd.kisses !== 0 || pd.viaCueCarom) {
                        return null;
                    }
                    if (cand.bankSide >= 0 && pd.lastWallSide >= 0 && pd.lastWallSide !== cand.bankSide) {
                        return null;
                    }
                    styleDelta = -PARAMS.bankPotPenalty;
                } else if (intent === 'combo') {
                    if (pd.cuePreHitRails !== 0 || pd.totalRails !== 0 || pd.kisses !== 1 || pd.viaCueCarom) {
                        return null;
                    }
                    if (cand.comboFirstBall > 0 && firstBall.number !== cand.comboFirstBall) {
                        return null;
                    }
                    styleDelta = -PARAMS.comboPotPenalty;
                } else if (intent === 'kick') {
                    if (pd.cuePreHitRails !== 1 || pd.totalRails !== 0 || pd.kisses !== 0 || pd.viaCueCarom) {
                        return null;
                    }
                    styleDelta = -PARAMS.kickPotPenalty;
                } else {
                    return null;
                }
            }

            var dingIdx = -1;
            if (info.fixedDingBallIndex >= 0 || info.chooseDingBall) {
                var targetDing = info.fixedDingBallIndex >= 0 ? info.fixedDingBallIndex : firstBall.ballIndex;
                var matchedDing = false;
                for (var d = 0; d < ownPotted.length; d++) {
                    if (ownPotted[d].ballIndex === targetDing) { matchedDing = true; break; }
                }
                if (!matchedDing) { return null; }
                if (info.chooseDingBall) { dingIdx = targetDing; }
            }

            var nomPocket = -1;
            if (info.mustCallPocket) {
                if (primaryPot.pocketIndex >= 0 && (!lockedPockets || !lockedPockets[primaryPot.pocketIndex])) {
                    nomPocket = primaryPot.pocketIndex;
                } else {
                    for (var np = 0; np < ownPotted.length; np++) {
                        var pkCandidate = ownPotted[np].pocketIndex;
                        if (pkCandidate >= 0 && (!lockedPockets || !lockedPockets[pkCandidate])) {
                            nomPocket = pkCandidate;
                            break;
                        }
                    }
                }
                if (nomPocket < 0) { return null; }
            }

            var nextGrp = info.phase === 'practice' ? 0 : claimedGroup;
            var posEval = scoreNextPosition(sim, table, cueClone, nextGrp, lockedPockets, boardMeta, {
                ownPottedCount: ownPotted.length
            });
            var biasScore = info.phase === 'open' ? (groupBias[claimedGroup] || 0) : 0;
            var posComponent = posEval.score;
            if (VALUE_MODEL && !info.isPractice && PARAMS.valueNetWeight !== 0) {
                var nextOppGrp = (nextGrp === 1) ? 2 : (nextGrp === 2 ? 1 : 0);
                var potFeats = extractBoardFeaturesFromBalls(sim.m_cBalls, table, cueClone, nextGrp, nextOppGrp, lockedPockets, false);
                var winProbPot = evalValueModel(potFeats, VALUE_MODEL);
                var nnScorePot = (winProbPot - 0.5) * PARAMS.valueNetWeight;
                var blendP = clamp(PARAMS.valueNetBlend, 0, 1);
                posComponent = posEval.score * (1 - blendP) + nnScorePot;
            }
            var secondaryOwn = Math.max(0, ownPotted.length - 1);
            var ownPotReward = strictClean ?
                (PARAMS.potOwnBallBonus * (1 + secondaryOwn * PARAMS.secondaryPotBonusScale)) :
                (ownPotted.length * PARAMS.potOwnBallBonus);
            var powerPctVal = Math.max(1, Math.min(100, Math.round(power / ctx.maxPower * 100)));
            var excessPowPenalty = (strictClean && powerPctVal > 65 && (!posEval.liberated || posEval.liberated <= 0)) ?
                Math.pow((powerPctVal - 65) / 35, 2) * PARAMS.highPowerPotPenalty : 0;
            var totalScore = PARAMS.potBaseScore + ownPotReward + styleDelta -
                oppPotted.length * PARAMS.potOppBallPenalty +
                biasScore + posComponent - power * PARAMS.potPowerPenalty - excessPowPenalty;

            return {
                ok: true,
                kind: 'eight',
                phase: info.phase,
                isSafety: false,
                shotStyle: intent,
                primaryTargetBall: primaryPot.number,
                primaryPocketIndex: primaryPot.pocketIndex,
                secondaryPots: secondaryOwn,
                score: totalScore,
                posScore: posEval.score,
                clearBallCount: posEval.clearBallCount,
                canTouchAny: posEval.canTouchAny,
                liberatedDead: posEval.liberated,
                kNet: posEval.kNet || 0,
                potted: potted,
                ownPotted: ownPotted,
                claimedGroup: claimedGroup,
                nominatePocketIndex: nomPocket,
                dingBallIndex: dingIdx,
                cueX: cx,
                cueY: cy,
                moveCue: !!cand.moveCue,
                angle: angle,
                power: power,
                powerPct: powerPctVal,
                englishX: ex,
                englishY: ey,
                firstTargetNumber: firstBall.number
            };
        }

        if (!allowSafety) { return null; }

        // Legal non-potting shot requires a cushion collision after the first ball collision
        var cushions = sr.cushionCollisions || [];
        if (cushions.length === 0) { return null; }
        var order = collisionOrderInfo(sr);
        var railAfterHit = order.useSeq ?
            (order.lastCushionSeq > order.firstBallSeq) :
            (cushions[cushions.length - 1].time >= sr.ballCollisions[0].time);
        if (!railAfterHit) { return null; }

        var safetyNom = -1;
        if (info.mustCallPocket) {
            if (info.needEightCushion) {
                safetyNom = pickCushionFriendlyPocket(sr, table, lockedPockets);
            } else {
                for (var spk = 0; spk < 6; spk++) {
                    if (!lockedPockets || !lockedPockets[spk]) { safetyNom = spk; break; }
                }
                if (safetyNom < 0) { safetyNom = 0; }
            }
        }

        var tac = scoreTacticalSafety(sim, info, boardMeta, cueClone, power);
        var safetyScore = tac.score;
        if (VALUE_MODEL && !info.isPractice && PARAMS.valueNetWeight !== 0) {
            var oppGrpS = (boardMeta && boardMeta.oppGroup) || 0;
            var ownGrpS = (info.phase === 'group') ? info.myGroup : 0;
            var safeFeats = extractBoardFeaturesFromBalls(sim.m_cBalls, table, cueClone, oppGrpS, ownGrpS, lockedPockets, false);
            var oppWinProb = evalValueModel(safeFeats, VALUE_MODEL);
            var nnScoreSafe = (0.5 - oppWinProb) * PARAMS.valueNetWeight;
            var blendS = clamp(PARAMS.valueNetBlend, 0, 1);
            safetyScore = tac.score * (1 - blendS) + nnScoreSafe;
        }

        return {
            ok: true,
            kind: 'eight',
            phase: info.phase,
            isSafety: true,
            score: safetyScore,
            oppOpenPots: tac.oppOpenPots,
            oppCanTouchAny: tac.oppCanTouchAny,
            potted: [],
            nominatePocketIndex: safetyNom,
            dingBallIndex: info.chooseDingBall ? firstBall.ballIndex : -1,
            cueX: cx,
            cueY: cy,
            moveCue: !!cand.moveCue,
            angle: angle,
            power: power,
            powerPct: Math.max(1, Math.min(100, Math.round(power / ctx.maxPower * 100))),
            englishX: ex,
            englishY: ey,
            firstTargetNumber: firstBall.number
        };
    }

    function evaluateTacticalBreakout(sim, info, cand, boardMeta) {
        var solver = bs();
        var ctx = info.ctx;
        var table = ctx.table;
        var cueIndex = table.m_cBalls.indexOf(ctx.cue);
        if (cueIndex < 0) { return null; }
        var props = table.m_cTableProperties;
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        sim.resetBalls();
        if (ctx.view && typeof ctx.view.getBallUpdates === 'function') {
            for (var tb = 0; tb < sim.m_cBalls.length; tb++) {
                var sb = sim.m_cBalls[tb];
                if (sb && sb.state === inPlay) {
                    sb.position.init(solver.truncate(sb.position.x), solver.truncate(sb.position.y));
                }
            }
        }
        var cueClone = sim.m_cBalls[cueIndex];
        if (!cueClone) { return null; }

        var angle = solver.truncate(cand.angle);
        var power = solver.truncate(cand.power);
        var clampFn = typeof solver.clampSpin === 'function' ? solver.clampSpin : function (v) { return v || 0; };
        var ex = solver.truncate(clampFn(cand.englishX || 0));
        var ey = solver.truncate(clampFn(cand.englishY || 0));
        var cx = solver.truncate(cand.cueX);
        var cy = solver.truncate(cand.cueY);
        cueClone.position.init(cx, cy);
        root.Table.calculateShot(cueClone, power, angle, ex, ey);

        var sr = sim.m_cShotResults;
        var pottedChecked = 0;
        for (var step = 0; step < 900; step++) {
            var moving = sim.process(DT);
            if (!cueClone.onTable) { return null; }
            if (sr.pocketCollisions && sr.pocketCollisions.length > pottedChecked) {
                for (; pottedChecked < sr.pocketCollisions.length; pottedChecked++) {
                    var pc = sr.pocketCollisions[pottedChecked];
                    var pb = pc && pc.ball;
                    if (pb && (pb.ballIndex === cueIndex || pb.number === 0 || ballGroup(pb) === 3)) {
                        return null;
                    }
                }
            }
            if (!moving || !simStillRunning(sim)) { break; }
        }
        var pockets = sr.pocketCollisions || [];
        var oppPotted = 0;
        var potted = [];
        for (var i = 0; i < pockets.length; i++) {
            var col = pockets[i];
            var ball = col && col.ball;
            if (!ball) { continue; }
            if (ball.ballIndex === cueIndex || ball.number === 0 || ballGroup(ball) === 3) {
                return null;
            }
            oppPotted++;
            potted.push({
                number: ball.number,
                ballIndex: ball.ballIndex,
                group: ballGroup(ball),
                pocketIndex: solver.resolvePocketIndex(table, col, ball)
            });
        }
        if (!cueClone.onTable) { return null; }

        var firstBall = null;
        if (sr.ballCollisions && sr.ballCollisions.length) {
            var fc = sr.ballCollisions[0];
            firstBall = (fc.ballA && (fc.ballA.ballIndex === cueIndex || fc.ballA.number === 0)) ? fc.ballB : fc.ballA;
        }
        var legalFirst = false;
        if (firstBall) {
            var fg = ballGroup(firstBall);
            if (info.phase === 'eight') { legalFirst = fg === 3; }
            else if (info.phase === 'group') {
                legalFirst = fg === info.myGroup &&
                    (info.fixedDingBallIndex < 0 || firstBall.ballIndex === info.fixedDingBallIndex);
            } else { legalFirst = fg !== 3; }
        }
        var cushions = sr.cushionCollisions || [];
        var order = collisionOrderInfo(sr);
        var railAfterHit = cushions.length > 0 && sr.ballCollisions && sr.ballCollisions.length > 0 && (
            order.useSeq ?
                (order.lastCushionSeq > order.firstBallSeq) :
                (cushions[cushions.length - 1].time >= sr.ballCollisions[0].time)
        );
        var targets = getTargetBalls(info);
        var targetMoved = 0;
        for (var t = 0; t < targets.length; t++) {
            var origBall = targets[t];
            var simBall = sim.m_cBalls[origBall.ballIndex];
            if (simBall) {
                var mdx = simBall.position.x - origBall.position.x;
                var mdy = simBall.position.y - origBall.position.y;
                targetMoved += Math.sqrt(mdx * mdx + mdy * mdy);
            }
        }
        var tac = scoreTacticalSafety(sim, info, boardMeta, cueClone, power);
        var legalBonus = (legalFirst && railAfterHit) ? 4500 : (legalFirst ? 1200 : 0);
        var breakoutScore = legalBonus + tac.score * 0.5 + Math.min(targetMoved, 40) * 12 -
            oppPotted * 1600 - power * 0.2;

        var safetyNom = -1;
        if (info.mustCallPocket) {
            var locked = info.lockedPockets;
            for (var spk = 0; spk < 6; spk++) {
                if (!locked || !locked[spk]) { safetyNom = spk; break; }
            }
            if (safetyNom < 0) { safetyNom = 0; }
        }

        return {
            ok: true,
            kind: 'eight',
            phase: info.phase,
            isSafety: false,
            isBreakout: true,
            score: breakoutScore,
            potted: potted,
            nominatePocketIndex: safetyNom,
            dingBallIndex: (info.chooseDingBall && targets.length) ? targets[0].ballIndex : -1,
            cueX: cx,
            cueY: cy,
            moveCue: !!cand.moveCue,
            angle: angle,
            power: power,
            powerPct: Math.max(1, Math.min(100, Math.round(power / ctx.maxPower * 100))),
            englishX: ex,
            englishY: ey,
            firstTargetNumber: firstBall ? firstBall.number : 0
        };
    }

    function solveBreakWithFallbackSync(guide) {
        var solver = bs();
        var res = solver.solveSync(guide);
        if (res && res.ok) { return res; }
        if (res && res.bestSpread && res.bestSpread.ok) { return res.bestSpread; }
        var ctx = solver.detectContext(guide);
        var table = ctx.table;
        var cue = ctx.cue;
        var cueIndex = table && table.m_cBalls ? table.m_cBalls.indexOf(cue) : -1;
        if (cueIndex < 0) { return res; }
        var sim = solver.buildSimulator(table);
        var props = table.m_cTableProperties;
        var angles = [0, 0.04, -0.04, 0.08, -0.08, 0.14];
        var best = null;
        for (var i = 0; i < angles.length; i++) {
            sim.m_cShotResults.clear();
            sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
            sim.setBalls(table.m_cBalls, null, 0, false);
            sim.resetBalls();
            var cueClone = sim.m_cBalls[cueIndex];
            root.Table.calculateShot(cueClone, ctx.maxPower, angles[i], 0, 0);
            for (var step = 0; step < 2400; step++) {
                if (!sim.process(DT)) { break; }
            }
            var sr = sim.m_cShotResults;
            var pockets = sr.pocketCollisions || [];
            var bad = false;
            for (var p = 0; p < pockets.length; p++) {
                var b = pockets[p].ball;
                if (b && (b.number === 0 || b.ballIndex === cueIndex || b.number === 8)) {
                    bad = true;
                    break;
                }
            }
            if (bad || !cueClone.onTable) { continue; }
            var railObj = 0;
            var cols = sr.cushionCollisions || [];
            for (var c = 0; c < cols.length; c++) {
                if (cols[c] && cols[c].ball && cols[c].ball.number !== 0) { railObj++; }
            }
            if (pockets.length > 0 || railObj >= 2) {
                var candScore = pockets.length * 1000 + railObj * 20;
                if (!best || candScore > best.score) {
                    best = {
                        ok: true,
                        kind: 'break',
                        phase: 'break',
                        mode: 'eight',
                        modeLabel: '中八',
                        isBreak: true,
                        potted: [],
                        cueX: cue.position.x,
                        cueY: cue.position.y,
                        moveCue: false,
                        angle: angles[i],
                        power: ctx.maxPower,
                        powerPct: 100,
                        englishX: 0,
                        englishY: 0,
                        score: candScore
                    };
                }
            }
        }
        return best || res;
    }

    function solveMidgamePlan(info) {
        var ctx = info.ctx;
        var table = ctx.table;
        var pocketTargets = getPocketTargets(table, info.lockedPockets);
        var allBalls = allInPlayBalls(table, ctx.cue);
        var groupBias = computeGroupBias(info, allBalls, pocketTargets);
        var boardMeta = analyzeBoardOpenness(info, allBalls, pocketTargets);
        var built = buildEightCandidates(info, groupBias, boardMeta);
        return {
            info: info,
            groupBias: groupBias,
            boardMeta: boardMeta,
            coarse: built.coarse,
            triples: built.triples,
            trick: built.trick
        };
    }

    function createMidgameSearch(info) {
        var solver = bs();
        var plan = solveMidgamePlan(info);
        var sim = solver.buildSimulator(info.ctx.table);
        var boardMeta = plan.boardMeta;
        var hasDead = !!(boardMeta && boardMeta.deadClusters && boardMeta.deadClusters.length > 0);
        var needCushionFirst = !!info.needEightCushion;

        var state = {
            sim: sim,
            plan: plan,
            stage: needCushionFirst ? 'trickFirst' : 'coarse',
            idx: 0,
            coarse: plan.coarse,
            triples: plan.triples,
            trick: plan.trick,
            refine: null,
            safety: null,
            breakout: null,
            confirmed: [],
            bestPot: null,
            bestSafety: null,
            bestBreakout: null,
            checked: 0,
            done: false
        };

        function pickBestOverall() {
            var best = null;
            if (state.bestPot && state.bestSafety) {
                if (info.isPractice) {
                    best = state.bestPot;
                } else {
                    best = state.bestSafety.score > state.bestPot.score ? state.bestSafety : state.bestPot;
                }
            } else {
                best = state.bestPot || state.bestSafety || state.bestBreakout || null;
            }
            return best;
        }

        function shouldRunSafety() {
            if (!state.bestPot) { return true; }
            if (info.isPractice || state.bestPot.score >= 990000) { return false; }
            if ((state.bestPot.posScore !== undefined && state.bestPot.posScore < 0) ||
                state.bestPot.score < PARAMS.safetyTriggerScore) {
                return true;
            }
            if (boardMeta && boardMeta.initialDeadOwn > 0 && boardMeta.initialOpenOwn === 1 &&
                (!state.bestPot.liberatedDead || state.bestPot.liberatedDead === 0)) {
                return true;
            }
            return false;
        }

        function advanceStage() {
            while (!state.done) {
                if (state.stage === 'trickFirst') {
                    if (state.bestPot && state.bestPot.score >= 990000) {
                        state.done = true;
                        return;
                    }
                    state.stage = 'coarse';
                    state.idx = 0;
                    if (state.coarse.length > 0) { return; }
                } else if (state.stage === 'coarse') {
                    if (state.bestPot && state.bestPot.score >= 990000) {
                        state.done = true;
                        return;
                    }
                    state.refine = buildRefinementCandidates(state.confirmed, state.triples, info, boardMeta);
                    state.stage = 'refine';
                    state.idx = 0;
                    if (state.refine.length > 0) { return; }
                } else if (state.stage === 'refine') {
                    if (state.bestPot && state.bestPot.score >= 990000) {
                        state.done = true;
                        return;
                    }
                    if (!needCushionFirst && (!state.bestPot || state.bestPot.score < PARAMS.trickTriggerScore) && state.trick.length > 0) {
                        state.stage = 'trick';
                        state.idx = 0;
                        return;
                    }
                    state.stage = 'safetyCheck';
                } else if (state.stage === 'trick') {
                    if (state.bestPot && state.bestPot.score >= 990000) {
                        state.done = true;
                        return;
                    }
                    state.stage = 'safetyCheck';
                } else if (state.stage === 'safetyCheck') {
                    if (shouldRunSafety()) {
                        state.safety = buildSafetyCandidates(info, boardMeta);
                        // When comparing safety against an existing pot, skip the 24-dir blind escape sweep
                        if (state.bestPot && state.safety.length > 34) {
                            state.safety = state.safety.slice(0, 34);
                        }
                        state.stage = 'safety';
                        state.idx = 0;
                        if (state.safety.length > 0) { return; }
                    }
                    state.stage = 'breakoutCheck';
                } else if (state.stage === 'safety') {
                    state.stage = 'breakoutCheck';
                } else if (state.stage === 'breakoutCheck') {
                    if (!state.bestPot && !state.bestSafety) {
                        state.breakout = buildBreakoutCandidates(info, boardMeta);
                        state.stage = 'breakout';
                        state.idx = 0;
                        if (state.breakout.length > 0) { return; }
                    }
                    state.done = true;
                    return;
                } else if (state.stage === 'breakout') {
                    state.done = true;
                    return;
                } else {
                    state.done = true;
                    return;
                }
            }
        }

        function stepOne() {
            if (state.done) { return false; }
            if (state.stage === 'trickFirst') {
                if (state.idx >= state.trick.length) { advanceStage(); return !state.done; }
                var tCand = state.trick[state.idx++];
                state.checked++;
                var tRes = evaluateEightCandidate(sim, info, tCand, false, plan.groupBias, boardMeta);
                if (tRes && (!state.bestPot || tRes.score > state.bestPot.score)) { state.bestPot = tRes; }
                if (state.bestPot && state.bestPot.score >= 990000) { state.done = true; return false; }
                if (state.idx >= state.trick.length) { advanceStage(); }
                return !state.done;
            }
            if (state.stage === 'coarse') {
                if (state.idx >= state.coarse.length) { advanceStage(); return !state.done; }
                var cCand = state.coarse[state.idx++];
                state.checked++;
                var cRes = evaluateEightCandidate(sim, info, cCand, false, plan.groupBias, boardMeta);
                if (cRes) {
                    if (!state.bestPot || cRes.score > state.bestPot.score) { state.bestPot = cRes; }
                    if (cCand.triple) { state.confirmed.push({triple: cCand.triple, res: cRes}); }
                }
                if (state.bestPot && state.bestPot.score >= 990000) { state.done = true; return false; }
                if (state.idx >= state.coarse.length) { advanceStage(); }
                return !state.done;
            }
            if (state.stage === 'refine') {
                if (state.idx >= state.refine.length) { advanceStage(); return !state.done; }
                var rCand = state.refine[state.idx++];
                state.checked++;
                var rRes = evaluateEightCandidate(sim, info, rCand, false, plan.groupBias, boardMeta);
                if (rRes && (!state.bestPot || rRes.score > state.bestPot.score)) { state.bestPot = rRes; }
                if (state.bestPot && state.bestPot.score >= 990000) { state.done = true; return false; }
                // Relative early-stop: enough candidates evaluated + genuinely strong next position + no unresolved dead cluster
                if (state.bestPot &&
                    (!hasDead || state.bestPot.liberatedDead > 0) &&
                    state.checked >= 30 &&
                    state.bestPot.posScore !== undefined && state.bestPot.posScore >= PARAMS.refineEarlyStopPosScore) {
                    state.idx = state.refine.length;
                }
                if (state.idx >= state.refine.length) { advanceStage(); }
                return !state.done;
            }
            if (state.stage === 'trick') {
                if (state.idx >= state.trick.length) { advanceStage(); return !state.done; }
                var kCand = state.trick[state.idx++];
                state.checked++;
                var kRes = evaluateEightCandidate(sim, info, kCand, false, plan.groupBias, boardMeta);
                if (kRes && (!state.bestPot || kRes.score > state.bestPot.score)) { state.bestPot = kRes; }
                if (state.bestPot && (state.bestPot.score >= 990000 ||
                    (state.idx >= 12 && state.bestPot.score >= 8800))) {
                    state.idx = state.trick.length;
                }
                if (state.idx >= state.trick.length) { advanceStage(); }
                return !state.done;
            }
            if (state.stage === 'safety') {
                if (state.idx >= state.safety.length) { advanceStage(); return !state.done; }
                var sCand = state.safety[state.idx++];
                state.checked++;
                var sRes = evaluateEightCandidate(sim, info, sCand, true, plan.groupBias, boardMeta);
                if (sRes && (!state.bestSafety || sRes.score > state.bestSafety.score)) { state.bestSafety = sRes; }
                if (state.bestSafety && state.idx >= 24 && state.bestSafety.score >= PARAMS.safetyEarlyStopScore) {
                    state.idx = state.safety.length;
                }
                if (state.idx >= state.safety.length) { advanceStage(); }
                return !state.done;
            }
            if (state.stage === 'breakout') {
                if (state.idx >= state.breakout.length) { advanceStage(); return !state.done; }
                var bCand = state.breakout[state.idx++];
                state.checked++;
                var bRes = evaluateTacticalBreakout(sim, info, bCand, boardMeta);
                if (bRes && (!state.bestBreakout || bRes.score > state.bestBreakout.score)) { state.bestBreakout = bRes; }
                if (state.bestBreakout && ((state.idx >= 6 && state.bestBreakout.score >= 4500) ||
                    (state.idx >= 12 && state.bestBreakout.score > 500))) {
                    state.idx = state.breakout.length;
                }
                if (state.idx >= state.breakout.length) { advanceStage(); }
                return !state.done;
            }
            advanceStage();
            return !state.done;
        }

        function totalEstimate() {
            return state.coarse.length +
                (state.refine ? state.refine.length : 24) +
                (state.trick ? state.trick.length : 0) +
                (state.safety ? state.safety.length : 0) +
                (state.breakout ? state.breakout.length : 0);
        }

        function finalize() {
            var best = pickBestOverall();
            if (!best) {
                return buildEmergencyFallbackShot(sim, info, state.checked);
            }
            best.checked = state.checked;
            return best;
        }

        // Handle empty initial stage gracefully
        if ((state.stage === 'trickFirst' && state.trick.length === 0) ||
            (state.stage === 'coarse' && state.coarse.length === 0)) {
            advanceStage();
        }

        return {
            state: state,
            stepOne: stepOne,
            pickBestOverall: pickBestOverall,
            totalEstimate: totalEstimate,
            finalize: finalize
        };
    }

    function firstUnlockedPocket(lockedPockets) {
        for (var pk = 0; pk < 6; pk++) {
            if (!lockedPockets || !lockedPockets[pk]) { return pk; }
        }
        return 0;
    }

    function buildEmergencyFallbackShot(sim, info, checked) {
        var solver = bs();
        var ctx = info.ctx;
        var table = ctx.table;
        var cue = ctx.cue;
        var cueIndex = table && table.m_cBalls ? table.m_cBalls.indexOf(cue) : -1;
        if (!cue || cueIndex < 0) {
            return {ok: false, error: '未找到母球状态', checked: checked};
        }
        var targets = getTargetBalls(info);
        var allBalls = allInPlayBalls(table, cue);
        var aimBalls = targets.length ? targets : allBalls;
        var maxP = ctx.maxPower;
        var props = table.m_cTableProperties;
        var angles = [];
        for (var b = 0; b < Math.min(aimBalls.length, 4); b++) {
            var tb = aimBalls[b];
            if (!tb || tb === cue) { continue; }
            angles.push(Math.atan2(tb.position.y - cue.position.y, tb.position.x - cue.position.x));
        }
        for (var k = 0; k < 16; k++) {
            angles.push((k * Math.PI) / 8);
        }

        var best = null;
        var powers = [clamp(maxP * 0.34, 24, maxP), clamp(maxP * 0.52, 24, maxP)];
        var oppGroup = info.phase === 'group' ? (info.myGroup === 1 ? 2 : 1) : 0;
        for (var ai = 0; ai < angles.length; ai++) {
            for (var pi = 0; pi < powers.length; pi++) {
                var ang = solver.truncate(angles[ai]);
                var pow = solver.truncate(powers[pi]);
                sim.m_cShotResults.clear();
                sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
                sim.setBalls(table.m_cBalls, null, 0, false);
                sim.resetBalls();
                var cueClone = sim.m_cBalls[cueIndex];
                if (!cueClone) { continue; }
                root.Table.calculateShot(cueClone, pow, ang, 0, 0);
                for (var step = 0; step < 500; step++) {
                    var moving = sim.process(DT);
                    if (!moving || !simStillRunning(sim)) { break; }
                }
                var sr = sim.m_cShotResults;
                var pockets = sr.pocketCollisions || [];
                var scratch = !cueClone.onTable;
                var eightPotted = false;
                var oppPotted = 0;
                for (var p = 0; p < pockets.length; p++) {
                    var pb = pockets[p] && pockets[p].ball;
                    if (!pb) { continue; }
                    if (pb.ballIndex === cueIndex || pb.number === 0) { scratch = true; }
                    else if (ballGroup(pb) === 3) { eightPotted = true; }
                    else if (info.phase === 'group' && ballGroup(pb) !== info.myGroup) { oppPotted++; }
                }
                var firstBall = null;
                if (sr.ballCollisions && sr.ballCollisions.length) {
                    var fc = sr.ballCollisions[0];
                    firstBall = (fc.ballA && (fc.ballA.ballIndex === cueIndex || fc.ballA.number === 0)) ? fc.ballB : fc.ballA;
                }
                var legalFirst = false;
                if (firstBall) {
                    var fg = ballGroup(firstBall);
                    if (info.phase === 'eight') { legalFirst = fg === 3; }
                    else if (info.phase === 'group') {
                        legalFirst = fg === info.myGroup &&
                            (info.fixedDingBallIndex < 0 || firstBall.ballIndex === info.fixedDingBallIndex);
                    } else { legalFirst = fg !== 3; }
                }
                var cushions = sr.cushionCollisions || [];
                var order = collisionOrderInfo(sr);
                var railAfterHit = cushions.length > 0 && sr.ballCollisions && sr.ballCollisions.length > 0 && (
                    order.useSeq ?
                        (order.lastCushionSeq > order.firstBallSeq) :
                        (cushions[cushions.length - 1].time >= sr.ballCollisions[0].time)
                );
                var oppPenalty = 0;
                if (!scratch && !info.isPractice) {
                    var oppEval = scoreNextPosition(sim, table, cueClone, oppGroup, info.lockedPockets, null, {isOpponent: true});
                    oppPenalty = oppEval.score * 0.25;
                }
                var isFullyLegal = !scratch && (!eightPotted || info.phase === 'eight') && legalFirst && railAfterHit;
                var score = 0;
                if (isFullyLegal) { score += 50000; }
                if (!scratch) { score += 10000; }
                if (!(eightPotted && info.phase !== 'eight')) { score += 5000; }
                if (legalFirst) { score += 2000; }
                else if (firstBall && ballGroup(firstBall) !== 3) { score += 300; }
                if (railAfterHit) { score += 800; }
                else if (cushions.length > 0) { score += 120; }
                score -= oppPotted * 1200 + oppPenalty + pow * 0.2;

                if (!best || score > best.score) {
                    best = {
                        ok: true,
                        kind: 'eight',
                        phase: info.phase,
                        isSafety: true,
                        isFallback: true,
                        score: score,
                        potted: [],
                        nominatePocketIndex: info.mustCallPocket ? firstUnlockedPocket(info.lockedPockets) : -1,
                        dingBallIndex: info.chooseDingBall ?
                            ((targets.length && targets[0].ballIndex >= 0) ? targets[0].ballIndex :
                                (info.eightBall ? info.eightBall.ballIndex : -1)) : -1,
                        cueX: solver.truncate(cue.position.x),
                        cueY: solver.truncate(cue.position.y),
                        moveCue: false,
                        angle: ang,
                        power: pow,
                        powerPct: Math.max(1, Math.min(100, Math.round(pow / maxP * 100))),
                        englishX: 0,
                        englishY: 0,
                        firstTargetNumber: firstBall ? firstBall.number : (targets.length ? targets[0].number : 0),
                        checked: checked
                    };
                }
                if (isFullyLegal) {
                    return best;
                }
            }
        }
        return best || {ok: false, error: '未找到合法纯物理击球路线', checked: checked};
    }

    function solveTurnSync(guide) {
        var solver = bs();
        var info = inspectTurn(guide);
        if (!info.ready) {
            return {ok: false, error: info.reason || '当前不可击球'};
        }
        if (info.phase === 'lag') {
            return solver.solveTuiQiuLagSync(guide);
        }
        if (info.phase === 'break') {
            return solveBreakWithFallbackSync(guide);
        }

        var search = createMidgameSearch(info);
        while (!search.state.done) {
            search.stepOne();
        }
        return search.finalize();
    }

    function solveMidgameAsync(guide, info, callbacks) {
        var search = createMidgameSearch(info);
        var cancelled = false;
        var timer = null;
        var batchSize = 3;
        var startedAt = typeof Date.now === 'function' ? Date.now() : new Date().getTime();

        function finish(out) {
            if (out && out.ok) {
                var endAt = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
                out.solveMs = Math.max(0, endAt - startedAt);
            }
            if (typeof callbacks.onDone === 'function') { callbacks.onDone(out); }
        }

        function step() {
            if (cancelled) { return; }
            timer = null;
            try {
                if (!isStrictOwnTurn(guide, info.ctx) || (guide.stage !== undefined && !guide.stage)) {
                    finish({ok: false, error: '回合已变更'});
                    return;
                }
                var now = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
                var elapsed = now - startedAt;
                var st = search.state;
                var pastCoarse = st.stage !== 'coarse' && st.stage !== 'trickFirst';
                if (pastCoarse && (elapsed > 4500 || (elapsed > 2800 && st.bestPot && st.bestPot.score >= 8200))) {
                    finish(search.finalize());
                    return;
                }
                var ops = 0;
                while (!st.done && ops < batchSize) {
                    search.stepOne();
                    ops++;
                }
                if (typeof callbacks.onProgress === 'function') {
                    callbacks.onProgress(st.checked, Math.max(st.checked, search.totalEstimate()), search.pickBestOverall());
                }
                if (st.done) {
                    finish(search.finalize());
                    return;
                }
                timer = root.setTimeout(step, 0);
            } catch (err) {
                finish({ok: false, error: String(err)});
            }
        }

        timer = root.setTimeout(step, 0);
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
            if (typeof callbacks.onDone === 'function') { callbacks.onDone(res); }
        }

        function fireAsync() {
            if (cancelled) { return; }
            timer = null;
            try {
                var execFn = typeof solver.executeShotAsync === 'function' ? solver.executeShotAsync : null;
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
        var ctx = check.ctx;
        var rules = ctx.rules;
        var pool = ctx.view && ctx.view.poolCanvas;

        var didDing = false;
        if (rules && rules._isDingBall &&
            (rules._dingBallIndex === undefined || rules._dingBallIndex < 0) &&
            typeof rules.dingBall === 'function') {
            var dingIdx = rec.dingBallIndex;
            if (dingIdx === undefined || dingIdx < 0) {
                var fallbackTargets = getTargetBalls(check);
                if (fallbackTargets.length && fallbackTargets[0].ballIndex >= 0) {
                    dingIdx = fallbackTargets[0].ballIndex;
                } else if (check.eightBall && check.eightBall.ballIndex >= 0) {
                    dingIdx = check.eightBall.ballIndex;
                }
            }
            if (dingIdx >= 0) {
                try {
                    rules.dingBall(dingIdx);
                    didDing = true;
                } catch (ignored) {}
            }
        }

        function afterDing() {
            if (cancelled) { return; }
            timer = null;
            try {
                if (!isStrictOwnTurn(guide, ctx)) {
                    finish({ok: false, error: '回合已变更'});
                    return;
                }
                var needCall = !!(rules && (rules.isNeedNominate || (pool && pool.m_isCallingPockets)));
                var nomIdx = rec.nominatePocketIndex;
                if (needCall && (nomIdx === undefined || nomIdx < 0)) {
                    nomIdx = firstUnlockedPocket(check.lockedPockets);
                }
                var shouldNominate = nomIdx >= 0 && rules && rules.m_nominatePocket &&
                    (needCall || (!rules.m_nominatePocketOnlyBlack || rec.phase === 'eight'));

                if (shouldNominate && typeof rules.nominatePocket === 'function' &&
                    rules.m_nominatePocketIndex !== nomIdx) {
                    try { rules.nominatePocket(nomIdx); } catch (ignored) {}
                    var nomDelay = (solver && typeof solver.scaleDelayByShotSpeed === 'function') ?
                        solver.scaleDelayByShotSpeed(NOMINATE_DELAY_MS, 180) : NOMINATE_DELAY_MS;
                    timer = root.setTimeout(fireAsync, nomDelay);
                } else {
                    fireAsync();
                }
            } catch (err) {
                finish({ok: false, error: String(err), rec: rec});
            }
        }

        if (didDing) {
            var dingDelay = (solver && typeof solver.scaleDelayByShotSpeed === 'function') ?
                solver.scaleDelayByShotSpeed(DING_BALL_DELAY_MS, 120) : DING_BALL_DELAY_MS;
            timer = root.setTimeout(afterDing, dingDelay);
        } else {
            afterDing();
        }

        return {
            cancel: function () {
                cancelled = true;
                if (timer !== null) {
                    root.clearTimeout(timer);
                    timer = null;
                }
                if (shootJob && typeof shootJob.cancel === 'function') {
                    shootJob.cancel();
                    shootJob = null;
                }
            }
        };
    }

    function runTurnAsync(guide, callbacks) {
        callbacks = callbacks || {};
        var solver = bs();
        var info = inspectTurn(guide);
        if (!info.ready) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: info.reason || '当前不可击球'});
            }
            return {cancel: function () {}};
        }

        var cancelled = false;
        var innerJob = null;

        function handleSolved(res) {
            if (cancelled) { return; }
            try {
                if (!res || !res.ok) {
                    if (info.phase === 'break') {
                        if (res && res.bestSpread && res.bestSpread.ok) {
                            res = res.bestSpread;
                        } else {
                            var fallback = solveBreakWithFallbackSync(guide);
                            if (fallback && fallback.ok) {
                                res = fallback;
                            }
                        }
                    }
                }
                if (!res || !res.ok) {
                    if (typeof callbacks.onDone === 'function') {
                        callbacks.onDone(res || {ok: false, error: '算解失败'});
                    }
                    return;
                }
                if (res.kind === 'lag' || res.kind === 'break') {
                    var execFn = typeof solver.executeShotAsync === 'function' ? solver.executeShotAsync : null;
                    if (!execFn) {
                        var fired = solver.executeShot(guide, res);
                        if (typeof callbacks.onDone === 'function') {
                            if (fired && fired.ok) {
                                res.fired = true;
                                callbacks.onDone(res);
                            } else {
                                callbacks.onDone({ok: false, error: (fired && fired.reason) || '出杆失败'});
                            }
                        }
                        return;
                    }
                    innerJob = execFn(guide, res, {
                        onDone: function (fired) {
                            innerJob = null;
                            if (cancelled) { return; }
                            if (typeof callbacks.onDone === 'function') {
                                if (fired && fired.ok) {
                                    res.fired = true;
                                    callbacks.onDone(res);
                                } else {
                                    callbacks.onDone({ok: false, error: (fired && fired.reason) || '出杆失败'});
                                }
                            }
                        }
                    });
                    return;
                }
                innerJob = nominateAndExecute(guide, res, callbacks);
            } catch (err) {
                if (typeof callbacks.onDone === 'function') {
                    callbacks.onDone({ok: false, error: String(err)});
                }
            }
        }

        try {
            if (info.phase === 'lag') {
                innerJob = solver.solveTuiQiuLagAsync(guide, {onDone: handleSolved});
            } else if (info.phase === 'break') {
                innerJob = solver.solveAsync(guide, {onProgress: callbacks.onProgress, onDone: handleSolved});
            } else {
                innerJob = solveMidgameAsync(guide, info, {onProgress: callbacks.onProgress, onDone: handleSolved});
            }
        } catch (err) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: String(err)});
            }
            return {cancel: function () {}};
        }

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
        if (!res.ok) { return res.error || '未找到方案'; }
        var solver = bs();
        var names = solver ? solver.POCKET_NAMES : ['左上', '上中', '右上', '右下', '下中', '左下'];
        if (res.kind === 'lag') {
            return '全自动推球贴左库（力度 ' + res.powerPct + '%，距左库 ' + res.distToLeftRail.toFixed(2) + '）';
        }
        if (res.kind === 'break') {
            return res.potted && res.potted.length ?
                ('全自动' + solver.formatRecommendation(res)) :
                ('全自动合规开球（' + res.powerPct + '%力）');
        }
        if (res.isBreakout) {
            return '全自动战术解围（死球破堆） · ' + res.powerPct + '%力';
        }
        if (res.isSafety) {
            return '全自动解球/防守：首碰 ' + res.firstTargetNumber + ' 号球 · ' + res.powerPct + '%力';
        }
        var pkName = (res.nominatePocketIndex >= 0 && names[res.nominatePocketIndex]) ?
            ('报袋[' + names[res.nominatePocketIndex] + '] · ') : '';
        var nums = [];
        for (var i = 0; i < res.potted.length; i++) { nums.push(res.potted[i].number); }
        var prefix = res.phase === 'eight' ? '全自动黑八' :
            (res.phase === 'open' ? '全自动定花色' : '全自动清台');
        var styleTag = res.shotStyle === 'bank' ? ' [一库翻袋]' :
            (res.shotStyle === 'combo' ? ' [二传]' :
                (res.shotStyle === 'kick' ? ' [一库解进]' : ''));
        return prefix + '：' + pkName + '进 ' + nums.join('/') + ' 号球 · ' + res.powerPct + '%力' + styleTag;
    }

    function clear() {
        // Stateless module; kept for clean symmetry on restore.
    }

    function extractBoardFeatures(guide, overrides) {
        var info = inspectTurn(guide);
        if (!info || !info.ctx || !info.ctx.table || !info.ctx.cue) {
            return null;
        }
        overrides = overrides || {};
        var myGroup = overrides.myGroup !== undefined ? overrides.myGroup : info.myGroup;
        var oppGroup = overrides.oppGroup !== undefined ? overrides.oppGroup :
            (myGroup === 1 ? 2 : (myGroup === 2 ? 1 : 0));
        var isBIH = overrides.isBallInHand !== undefined ? !!overrides.isBallInHand : !!info.ctx.cueMovable;
        return extractBoardFeaturesFromBalls(
            info.ctx.table.m_cBalls || [],
            info.ctx.table,
            info.ctx.cue,
            myGroup,
            oppGroup,
            info.lockedPockets,
            isBIH
        );
    }

    root.__poolGuideEightBallAuto = {
        inspectTurn: inspectTurn,
        turnSignature: turnSignature,
        solveTurnSync: solveTurnSync,
        runTurnAsync: runTurnAsync,
        nominateAndExecute: nominateAndExecute,
        formatAction: formatAction,
        clear: clear,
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
        analyzeShotTrajectory: analyzeShotTrajectory
    };
}(window));
