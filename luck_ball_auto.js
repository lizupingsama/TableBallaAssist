/* Pure-physics full-auto Lucky Ball (LuckBallGameView) solver. Strict ES5 for Android WebView. */
(function (root) {
    'use strict';

    var DT = 0.01;
    var MAX_SIM_STEPS = 2400;
    var MIN_POWER = 18;
    var DEFAULT_RINGS = [0, 161.5, 119.5, 78, 36];

    function bs() {
        return root.__poolGuideBreakSolver || null;
    }

    function nowMs() {
        return typeof Date.now === 'function' ? Date.now() : new Date().getTime();
    }

    function clamp(val, lo, hi) {
        return Math.max(lo, Math.min(hi, val));
    }

    function hypot2(dx, dy) {
        return Math.sqrt(dx * dx + dy * dy);
    }

    function normalizeAngle(a) {
        while (a > Math.PI) { a -= 2 * Math.PI; }
        while (a <= -Math.PI) { a += 2 * Math.PI; }
        return a;
    }

    function isRuleClass(object, name) {
        if (!object) { return false; }
        if (root.egret && typeof root.egret.is === 'function' && root.egret.is(object, name)) {
            return true;
        }
        return !!(object.constructor && object.constructor.name === name);
    }

    function isViewClass(object, name) {
        if (!object) { return false; }
        if (root.egret && typeof root.egret.is === 'function' && root.egret.is(object, name)) {
            return true;
        }
        if (typeof root[name] === 'function' && object instanceof root[name]) {
            return true;
        }
        return !!(object.constructor && object.constructor.name === name);
    }

    function readVisible(node) {
        if (!node) { return false; }
        try { return node.visible; }
        catch (ignored) { return node.$visible; }
    }

    function isLuckBallContext(ctx) {
        if (!ctx) { return false; }
        if (ctx.mode === 'luckshoot') { return true; }
        if (isRuleClass(ctx.rules, 'LuckBallRules')) { return true; }
        if (isViewClass(ctx.view, 'LuckBallGameView')) { return true; }
        var gt = root.BaseDef && root.BaseDef.gameType;
        var GT = root.GameType || {};
        if (gt !== undefined && ((GT.LUCK_SHOOT !== undefined && gt === GT.LUCK_SHOOT) ||
            (GT.LUCK_isInfinite !== undefined && gt === GT.LUCK_isInfinite))) {
            return true;
        }
        return false;
    }

    function isBotShotMode(maxPower) {
        return !!(root.BaseDef && root.GameType && root.GameType.LUCK_SHOOT !== undefined &&
            root.BaseDef.gameType === root.GameType.LUCK_SHOOT &&
            root.Table && typeof root.Table.calculateBotShot === 'function' &&
            isFinite(maxPower) && maxPower > 0);
    }

    function powerToSpeed(power, maxPower, useBotShot) {
        var p = clamp(power, 0, maxPower);
        if (!useBotShot || !(maxPower > 0)) { return p; }
        var ratio = clamp(p / maxPower, 0, 1);
        return (1 - Math.sqrt(Math.max(0, 1 - ratio))) * maxPower;
    }

    function speedToPower(speed, maxPower, useBotShot) {
        if (!(maxPower > 0)) { return MIN_POWER; }
        var s = clamp(speed, 0, maxPower);
        if (!useBotShot) {
            return clamp(s, MIN_POWER, maxPower);
        }
        var r = clamp(s / maxPower, 0, 1);
        var p = maxPower * (2 * r - r * r);
        return clamp(p, MIN_POWER, maxPower);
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

    function readHitZone(view) {
        if (!view) { return null; }
        var hz = view._luckBallHitZone || view.luckBallHitZone;
        var uc = view.poolCanvas && view.poolCanvas.unitConverter;
        if (!hz || !uc || typeof uc.getLogicalXPosition !== 'function' ||
            typeof uc.getLogicalYPosition !== 'function' ||
            typeof uc.getVisualXPosition !== 'function' ||
            typeof uc.getVisualYPosition !== 'function') {
            return null;
        }
        var hx = Number(hz.x);
        var hy = Number(hz.y);
        if (!isFinite(hx) || !isFinite(hy)) { return null; }
        var tx = Number(uc.getLogicalXPosition(hx));
        var ty = Number(uc.getLogicalYPosition(hy));
        if (!isFinite(tx) || !isFinite(ty)) { return null; }

        var rings = [0, DEFAULT_RINGS[1], DEFAULT_RINGS[2], DEFAULT_RINGS[3], DEFAULT_RINGS[4]];
        if (Array.isArray(hz.rArr) && hz.rArr.length >= 5) {
            for (var i = 1; i <= 4; i++) {
                var rv = Number(hz.rArr[i]);
                if (isFinite(rv) && rv > 0) { rings[i] = rv; }
            }
        }
        var r4Logical = Math.abs(Number(uc.getLogicalXPosition(hx + rings[4])) - tx);
        if (!isFinite(r4Logical) || r4Logical <= 0) { r4Logical = 8.5; }
        var pxPerLogical = r4Logical > 0 ? (rings[4] / r4Logical) : 4;

        return {
            viewNode: hz,
            unitConverter: uc,
            visualX: hx,
            visualY: hy,
            logicalX: tx,
            logicalY: ty,
            rArr: rings,
            r4Visual: rings[4],
            r4Logical: r4Logical,
            pxPerLogical: pxPerLogical,
            ballVisualRadius: Number(view._radius) || 14
        };
    }

    function checkRingHit(hitZone, vx, vy) {
        var dx = vx - hitZone.visualX;
        var dy = vy - hitZone.visualY;
        var dist = hypot2(dx, dy);
        if (hitZone.viewNode && typeof hitZone.viewNode.checkHit === 'function') {
            try {
                var r = Number(hitZone.viewNode.checkHit(vx, vy, hitZone.ballVisualRadius));
                if (isFinite(r)) {
                    return {ring: r, distVisual: dist};
                }
            } catch (ignored) {}
        }
        for (var idx = hitZone.rArr.length - 1; idx >= 1; idx--) {
            if (hitZone.rArr[idx] >= dist) {
                return {ring: idx, distVisual: dist};
            }
        }
        return {ring: -1, distVisual: dist};
    }

    function inspectTurn(guide) {
        var solver = bs();
        if (!solver || !solver.available() || !guide) {
            return {ready: false, reason: 'physics-unavailable'};
        }
        var ctx = solver.detectContext(guide);
        if (!isLuckBallContext(ctx) || !ctx.table || !ctx.cue ||
            !ctx.table.m_cTableShape || !ctx.table.m_cTableCollisionBounds || !ctx.table.m_cTableProperties) {
            return {ready: false, reason: 'not-luckball'};
        }
        if (!solver.isOwnTurn(guide)) {
            return {ready: false, reason: 'not-own-turn'};
        }
        var view = ctx.view;
        var rules = ctx.rules;
        if (!view) {
            return {ready: false, reason: 'no-view'};
        }
        if (view.isDispose) { return {ready: false, reason: 'view-disposed'}; }
        if (view.isStart === false) { return {ready: false, reason: 'not-started'}; }
        if (view.isLoadTable === true) { return {ready: false, reason: 'loading-table'}; }
        if (view._awardPanel || view._getAwardView || view._alert || view.gameEndView) {
            return {ready: false, reason: 'modal-open'};
        }
        if (root.ModuleManager && root.ModuleManager.indexModule && root.ModuleManager.indexModule._getAwardPanel) {
            return {ready: false, reason: 'award-modal-open'};
        }
        if (view.playGroup && readVisible(view.playGroup) === true) {
            return {ready: false, reason: 'play-group-open'};
        }
        if (view.missGroup && readVisible(view.missGroup) === true) {
            return {ready: false, reason: 'miss-group-open'};
        }
        if (rules && rules.isIngame === false) {
            return {ready: false, reason: 'not-ingame'};
        }
        if (isPhysicallyMoving(ctx)) {
            return {ready: false, reason: 'balls-moving'};
        }
        if (!solver.isPowerControlEnabled(view)) {
            return {ready: false, reason: 'power-disabled'};
        }
        if (guide.visualCue && readVisible(guide.visualCue) === false) {
            return {ready: false, reason: 'cue-hidden'};
        }
        if (rules && typeof rules.takeShotAllowed === 'function' && !rules.takeShotAllowed()) {
            return {ready: false, reason: 'shot-not-allowed'};
        }

        var hitZone = readHitZone(view);
        if (!hitZone) {
            return {ready: false, reason: 'no-hitzone'};
        }

        var balls = ctx.table.m_cBalls || [];
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        var cueIndex = balls.indexOf(ctx.cue);
        if (cueIndex < 0 || ctx.cue.state !== inPlay) {
            return {ready: false, reason: 'cue-not-in-play'};
        }
        var targetIndex = 1;
        var targetBall = balls[1] || null;
        if (!targetBall || targetBall === ctx.cue || targetBall.state !== inPlay) {
            targetBall = null;
            targetIndex = -1;
            for (var i = 0; i < balls.length; i++) {
                var b = balls[i];
                if (b && b !== ctx.cue && b.state === inPlay && (b.number === 8 || b.classification === 3)) {
                    targetBall = b;
                    targetIndex = i;
                    break;
                }
            }
        }
        if (!targetBall || targetIndex < 0) {
            return {ready: false, reason: 'no-target-ball'};
        }

        var obstacleBall = null;
        var obstacleIndex = -1;
        for (var j = 0; j < balls.length; j++) {
            var ob = balls[j];
            if (ob && ob !== ctx.cue && ob !== targetBall && ob.state === inPlay) {
                obstacleBall = ob;
                obstacleIndex = j;
                break;
            }
        }

        var maxPower = ctx.maxPower;
        var maxSpin = ctx.maxSpin;
        var useBotShot = isBotShotMode(maxPower);

        return {
            ready: true,
            phase: 'luckshoot',
            ctx: ctx,
            guide: guide,
            hitZone: hitZone,
            cueIndex: cueIndex,
            targetIndex: targetIndex,
            targetBall: targetBall,
            obstacleBall: obstacleBall,
            obstacleIndex: obstacleIndex,
            maxPower: maxPower,
            maxSpin: maxSpin,
            useBotShot: useBotShot,
            curGameType: view._curGameType !== undefined ? view._curGameType : 0
        };
    }

    function turnSignature(guide, info) {
        if (!info) { info = inspectTurn(guide); }
        if (!info || !info.ready) { return ''; }
        var ctx = info.ctx;
        var hz = info.hitZone;
        var balls = (ctx.table && ctx.table.m_cBalls) || [];
        var parts = [
            'luckshoot',
            info.curGameType,
            info.useBotShot ? 1 : 0,
            Math.round(hz.visualX * 10) + ',' + Math.round(hz.visualY * 10),
            Math.round(hz.r4Visual * 10)
        ];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b) { continue; }
            parts.push(i + ':' + b.number + ':' + b.state + ':' +
                Math.round(b.position.x * 10) + ',' + Math.round(b.position.y * 10));
        }
        return parts.join('|');
    }

    function evaluateLuckShot(sim, info, angle, power, englishX, englishY, shotType) {
        var solver = bs();
        var table = info.ctx.table;
        var props = table.m_cTableProperties;
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;

        var truncAngle = solver.truncate(normalizeAngle(angle));
        var truncPower = solver.truncate(clamp(power, MIN_POWER, info.maxPower));
        var truncEx = solver.truncate(solver.clampSpin(englishX || 0, info.maxSpin));
        var truncEy = solver.truncate(solver.clampSpin(englishY || 0, info.maxSpin));

        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        solver.syncClonedBallMasses(sim, table.m_cBalls);
        sim.resetBalls();

        var simCue = sim.m_cBalls[info.cueIndex];
        var simTarget = sim.m_cBalls[info.targetIndex];
        if (!simCue || !simTarget) { return null; }

        var startTx = simTarget.position.x;
        var startTy = simTarget.position.y;

        if (info.useBotShot) {
            root.Table.calculateBotShot(simCue, truncPower, truncAngle, truncEx, truncEy);
        } else {
            root.Table.calculateShot(simCue, truncPower, truncAngle, truncEx, truncEy);
        }

        for (var step = 0; step < MAX_SIM_STEPS; step++) {
            if (!sim.process(DT)) { break; }
        }

        if (simTarget.state !== inPlay) {
            return null;
        }

        var endTx = simTarget.position.x;
        var endTy = simTarget.position.y;
        if (!isFinite(endTx) || !isFinite(endTy)) { return null; }

        var movedDist = hypot2(endTx - startTx, endTy - startTy);
        if (movedDist < 0.5) {
            return null;
        }

        var hz = info.hitZone;
        var vx = Number(hz.unitConverter.getVisualXPosition(endTx));
        var vy = Number(hz.unitConverter.getVisualYPosition(endTy));
        if (!isFinite(vx) || !isFinite(vy)) { return null; }

        var check = checkRingHit(hz, vx, vy);
        var ring = check.ring;
        var distVisual = check.distVisual;
        var distLogical = hypot2(endTx - hz.logicalX, endTy - hz.logicalY);
        var cueScratched = simCue.state !== inPlay;

        var ringBonus = ring > 0 ? (ring * 100000) : 0;
        var centerMargin = ring === 4 ? Math.max(0, hz.r4Visual - distVisual) * 180 : 0;
        var typePenalty = shotType === 'direct' ? 0 :
            (shotType === 'kick1' ? 12 : (shotType === 'combo' ? 20 : (shotType === 'bank1' ? 24 : 36)));
        var scratchPenalty = cueScratched ? 15 : 0;
        var spinPenalty = (Math.abs(truncEx) + Math.abs(truncEy)) * 8;
        var score = ringBonus + centerMargin - distVisual * 400 - typePenalty - scratchPenalty - spinPenalty;

        return {
            ok: true,
            kind: 'luckshoot',
            mode: 'luckshoot',
            modeLabel: '幸运球',
            shotType: shotType || 'direct',
            cueX: info.ctx.cue.position.x,
            cueY: info.ctx.cue.position.y,
            moveCue: false,
            angle: truncAngle,
            power: truncPower,
            powerPct: Math.max(1, Math.min(100, Math.round(truncPower / info.maxPower * 100))),
            effSpeed: powerToSpeed(truncPower, info.maxPower, info.useBotShot),
            englishX: truncEx,
            englishY: truncEy,
            hitRing: ring,
            distVisual: distVisual,
            distLogical: distLogical,
            targetEndX: endTx,
            targetEndY: endTy,
            cueScratched: cueScratched,
            fastClock: true,
            score: score
        };
    }

    function rayBlockedByObstacle(ax, ay, bx, by, obs, clearance) {
        if (!obs) { return false; }
        var dx = bx - ax;
        var dy = by - ay;
        var len2 = dx * dx + dy * dy;
        if (len2 < 1e-6) { return false; }
        var ox = obs.position.x - ax;
        var oy = obs.position.y - ay;
        var t = (ox * dx + oy * dy) / len2;
        if (t <= 0.02 || t >= 0.98) { return false; }
        var px = ax + t * dx;
        var py = ay + t * dy;
        var d = hypot2(obs.position.x - px, obs.position.y - py);
        return d < clearance;
    }

    function estimateDirectSpeed(cue, target, hitZone, cutCos, maxPower) {
        var d1 = hypot2(target.position.x - cue.position.x, target.position.y - cue.position.y);
        var d2 = hypot2(hitZone.logicalX - target.position.x, hitZone.logicalY - target.position.y);
        var vObj = Math.sqrt(Math.max(10, 56 * d2));
        var cosC = Math.max(0.22, cutCos);
        var vCueAtHit = vObj / (cosC * 0.92);
        var vCueInit = Math.sqrt(vCueAtHit * vCueAtHit + 56 * d1);
        return clamp(vCueInit, maxPower * 0.05, maxPower * 0.98);
    }

    function mirrorPointAcrossRail(px, py, rail, bounds, margin) {
        if (rail === 'top') {
            var yTop = bounds.top + margin;
            return {x: px, y: 2 * yTop - py};
        }
        if (rail === 'bottom') {
            var yBot = bounds.bottom - margin;
            return {x: px, y: 2 * yBot - py};
        }
        if (rail === 'left') {
            var xLeft = bounds.left + margin;
            return {x: 2 * xLeft - px, y: py};
        }
        var xRight = bounds.right - margin;
        return {x: 2 * xRight - px, y: py};
    }

    function railBouncePoint(ax, ay, mx, my, rail, bounds, margin) {
        var dx = mx - ax;
        var dy = my - ay;
        var t = -1;
        if (rail === 'top' && Math.abs(dy) > 1e-6) {
            t = ((bounds.top + margin) - ay) / dy;
        } else if (rail === 'bottom' && Math.abs(dy) > 1e-6) {
            t = ((bounds.bottom - margin) - ay) / dy;
        } else if (rail === 'left' && Math.abs(dx) > 1e-6) {
            t = ((bounds.left + margin) - ax) / dx;
        } else if (rail === 'right' && Math.abs(dx) > 1e-6) {
            t = ((bounds.right - margin) - ax) / dx;
        }
        if (t <= 0.02 || t >= 0.98) { return null; }
        var rx = ax + t * dx;
        var ry = ay + t * dy;
        if (rx < bounds.left || rx > bounds.right || ry < bounds.top || ry > bounds.bottom) {
            return null;
        }
        return {x: rx, y: ry};
    }

    function buildSpeedList(centerSpeed, maxPower, ratios) {
        var list = [];
        if (isFinite(centerSpeed) && centerSpeed > 0) {
            list.push(clamp(centerSpeed, maxPower * 0.04, maxPower));
            list.push(clamp(centerSpeed * 0.84, maxPower * 0.04, maxPower));
            list.push(clamp(centerSpeed * 1.18, maxPower * 0.04, maxPower));
        }
        for (var i = 0; i < ratios.length; i++) {
            list.push(clamp(maxPower * ratios[i], maxPower * 0.04, maxPower));
        }
        return list;
    }

    function buildCandidateStages(info) {
        var cue = info.ctx.cue;
        var b8 = info.targetBall;
        var obs = info.obstacleBall;
        var hz = info.hitZone;
        var bounds = info.ctx.table.m_cTableCollisionBounds;
        var maxP = info.maxPower;
        var ms = info.maxSpin;
        var cueR = cue.radius || 3.53;
        var b8R = b8.radius || 3.53;
        var contactD = cueR + b8R;

        var dxT = hz.logicalX - b8.position.x;
        var dyT = hz.logicalY - b8.position.y;
        var distT = hypot2(dxT, dyT);
        var uxT = distT > 1e-6 ? dxT / distT : 1;
        var uyT = distT > 1e-6 ? dyT / distT : 0;

        var gx = b8.position.x - uxT * contactD;
        var gy = b8.position.y - uyT * contactD;
        var dxG = gx - cue.position.x;
        var dyG = gy - cue.position.y;
        var distG = hypot2(dxG, dyG);
        var baseAngle = Math.atan2(dyG, dxG);
        var cutCos = distG > 1e-6 ? ((dxG * uxT + dyG * uyT) / distG) : 1;

        var obsClearance = cueR + (obs ? (obs.radius || cueR) : cueR) + 0.15;
        var cueToGhostBlocked = !!(obs && rayBlockedByObstacle(cue.position.x, cue.position.y, gx, gy, obs, obsClearance));
        var eightToTargetBlocked = !!(obs && rayBlockedByObstacle(b8.position.x, b8.position.y, hz.logicalX, hz.logicalY, obs, obsClearance));
        var directBlocked = cueToGhostBlocked || eightToTargetBlocked;

        var stage1 = [];
        var stage2 = [];
        var stage3 = [];
        var stage4 = [];
        var seen = {};

        function pushCand(bucket, ang, speed, ex, ey, type) {
            var pwr = speedToPower(speed, maxP, info.useBotShot);
            var na = normalizeAngle(ang);
            var key = type + '|' + Math.round(na * 1000) + '|' + Math.round(pwr * 2) + '|' +
                Math.round((ex || 0) * 10) + '|' + Math.round((ey || 0) * 10);
            if (seen[key]) { return; }
            seen[key] = true;
            bucket.push({
                angle: na,
                power: pwr,
                englishX: ex || 0,
                englishY: ey || 0,
                shotType: type
            });
        }

        var estSpd = estimateDirectSpeed(cue, b8, hz, Math.max(0.15, cutCos), maxP);

        // Stage 1A: Unobstructed direct shot (put analytical bullseye estimate first!)
        if (cutCos > 0.04) {
            var directBucket = directBlocked ? stage2 : stage1;
            var fastSpeeds = buildSpeedList(estSpd, maxP, [0.18, 0.34, 0.54, 0.78]);
            var primaryOffsets = [0, -0.01, 0.01, -0.025, 0.025];
            for (var ai = 0; ai < primaryOffsets.length; ai++) {
                for (var si = 0; si < fastSpeeds.length; si++) {
                    pushCand(directBucket, baseAngle + primaryOffsets[ai], fastSpeeds[si], 0, 0, 'direct');
                }
            }
            var wideOffsets = [-0.05, 0.05, -0.09, 0.09];
            var wideSpeeds = buildSpeedList(estSpd, maxP, [0.24, 0.50, 0.80]);
            for (var wa = 0; wa < wideOffsets.length; wa++) {
                for (var ws = 0; ws < wideSpeeds.length; ws++) {
                    pushCand(stage3, baseAngle + wideOffsets[wa], wideSpeeds[ws], 0, 0, 'direct');
                }
            }
        }

        // Obstacle combo / carom (try right away when obstacle sits directly on cue->8 line!)
        if (obs) {
            var obsR = obs.radius || cueR;
            var dxOB = gx - obs.position.x;
            var dyOB = gy - obs.position.y;
            var distOB = hypot2(dxOB, dyOB);
            var comboAngles = [];
            if (distOB > 1e-6) {
                var ogx = obs.position.x - (dxOB / distOB) * (cueR + obsR);
                var ogy = obs.position.y - (dyOB / distOB) * (cueR + obsR);
                comboAngles.push(Math.atan2(ogy - cue.position.y, ogx - cue.position.x));
            }
            var toObsAng = Math.atan2(obs.position.y - cue.position.y, obs.position.x - cue.position.x);
            var obsOffsets = [0, -0.03, 0.03, -0.07, 0.07];
            for (var oo = 0; oo < obsOffsets.length; oo++) {
                comboAngles.push(toObsAng + obsOffsets[oo]);
            }
            var comboEst = clamp(estSpd * 1.25, maxP * 0.15, maxP * 0.98);
            var comboSpeeds = [comboEst, clamp(comboEst * 1.35, maxP * 0.20, maxP), clamp(comboEst * 0.78, maxP * 0.12, maxP)];
            var comboBucket = cueToGhostBlocked ? stage1 : stage3;
            for (var ca = 0; ca < comboAngles.length; ca++) {
                for (var cs = 0; cs < comboSpeeds.length; cs++) {
                    pushCand(comboBucket, comboAngles[ca], comboSpeeds[cs], 0, 0, 'combo');
                }
            }
        }

        // 1-cushion kick around obstacle (geometrically filtered & path-length speed estimated!)
        var rails = ['top', 'bottom', 'left', 'right'];
        var kickInfos = [];
        for (var r = 0; r < rails.length; r++) {
            var mGhost = mirrorPointAcrossRail(gx, gy, rails[r], bounds, cueR);
            var bp = railBouncePoint(cue.position.x, cue.position.y, mGhost.x, mGhost.y, rails[r], bounds, cueR);
            if (!bp) { continue; }
            var seg2x = gx - bp.x;
            var seg2y = gy - bp.y;
            var seg2d = hypot2(seg2x, seg2y);
            if (seg2d < 1e-6) { continue; }
            var kickCut = (seg2x * uxT + seg2y * uyT) / seg2d;
            if (kickCut <= 0.06) { continue; }
            var seg1Blocked = obs && rayBlockedByObstacle(cue.position.x, cue.position.y, bp.x, bp.y, obs, obsClearance);
            var seg2Blocked = obs && rayBlockedByObstacle(bp.x, bp.y, gx, gy, obs, obsClearance);
            var seg1d = hypot2(bp.x - cue.position.x, bp.y - cue.position.y);
            var kickDist = seg1d + seg2d;
            var vObjK = Math.sqrt(Math.max(10, 56 * distT));
            var vHitK = vObjK / (Math.max(0.22, kickCut) * 0.90);
            var estKick = clamp(Math.sqrt(vHitK * vHitK + 56 * kickDist) * 1.18, maxP * 0.15, maxP * 0.98);
            kickInfos.push({
                rail: rails[r],
                angle: Math.atan2(mGhost.y - cue.position.y, mGhost.x - cue.position.x),
                estSpeed: estKick,
                blocked: !!(seg1Blocked || seg2Blocked),
                priority: (seg1Blocked || seg2Blocked ? 1000 : 0) + kickDist / Math.max(0.2, kickCut)
            });
        }
        kickInfos.sort(function (a, b) { return a.priority - b.priority; });
        var kickOffsets = [0, -0.02, 0.02, -0.045, 0.045];
        for (var ki = 0; ki < kickInfos.length; ki++) {
            var k = kickInfos[ki];
            var kBucket = (!k.blocked && directBlocked) ? stage1 : stage2;
            var kSpeeds = [k.estSpeed, clamp(k.estSpeed * 1.25, maxP * 0.2, maxP), clamp(k.estSpeed * 0.80, maxP * 0.15, maxP)];
            for (var ko = 0; ko < kickOffsets.length; ko++) {
                for (var ks = 0; ks < kSpeeds.length; ks++) {
                    pushCand(kBucket, k.angle + kickOffsets[ko], kSpeeds[ks], 0, 0, 'kick1');
                }
            }
            if (ms > 0.05) {
                pushCand(stage3, k.angle, k.estSpeed, -ms * 0.4, 0, 'kick1');
                pushCand(stage3, k.angle, k.estSpeed, ms * 0.4, 0, 'kick1');
            }
        }

        // 1-cushion bank of 8-ball (8-ball rebounds off rail into hit zone)
        var bankOffsets = [0, -0.018, 0.018];
        for (var br = 0; br < rails.length; br++) {
            var mTarget = mirrorPointAcrossRail(hz.logicalX, hz.logicalY, rails[br], bounds, b8R);
            var bdx = mTarget.x - b8.position.x;
            var bdy = mTarget.y - b8.position.y;
            var bd = hypot2(bdx, bdy);
            if (bd < 1e-6) { continue; }
            var bgx = b8.position.x - (bdx / bd) * contactD;
            var bgy = b8.position.y - (bdy / bd) * contactD;
            var cdx = bgx - cue.position.x;
            var cdy = bgy - cue.position.y;
            var cd = hypot2(cdx, cdy);
            var bankCut = cd > 1e-6 ? ((cdx * bdx + cdy * bdy) / (cd * bd)) : 0;
            if (bankCut <= 0.06) { continue; }
            var bankAng = Math.atan2(cdy, cdx);
            var vObjB = Math.sqrt(Math.max(10, 56 * bd)) * 1.18;
            var vHitB = vObjB / (Math.max(0.22, bankCut) * 0.90);
            var estBank = clamp(Math.sqrt(vHitB * vHitB + 56 * cd), maxP * 0.18, maxP * 0.98);
            var bankSpeeds = [estBank, clamp(estBank * 1.25, maxP * 0.2, maxP), clamp(estBank * 0.80, maxP * 0.15, maxP)];
            var bankBucket = eightToTargetBlocked ? stage1 : stage3;
            for (var bo = 0; bo < bankOffsets.length; bo++) {
                for (var bsi = 0; bsi < bankSpeeds.length; bsi++) {
                    pushCand(bankBucket, bankAng + bankOffsets[bo], bankSpeeds[bsi], 0, 0, 'bank1');
                }
            }
        }

        // Stage 4: 2-cushion kick + broad angle sweep fallback (only reached if stages 1-3 fail)
        var railPairs = [
            ['top', 'bottom'], ['bottom', 'top'],
            ['top', 'left'], ['top', 'right'],
            ['bottom', 'left'], ['bottom', 'right']
        ];
        var kick2Speeds = [0.55, 0.78, 0.96];
        for (var rp = 0; rp < railPairs.length; rp++) {
            var m1 = mirrorPointAcrossRail(gx, gy, railPairs[rp][1], bounds, cueR);
            var m2 = mirrorPointAcrossRail(m1.x, m1.y, railPairs[rp][0], bounds, cueR);
            var k2Ang = Math.atan2(m2.y - cue.position.y, m2.x - cue.position.x);
            for (var k2s = 0; k2s < kick2Speeds.length; k2s++) {
                pushCand(stage4, k2Ang, maxP * kick2Speeds[k2s], 0, 0, 'kick2');
                pushCand(stage4, k2Ang - 0.02, maxP * kick2Speeds[k2s], 0, 0, 'kick2');
                pushCand(stage4, k2Ang + 0.02, maxP * kick2Speeds[k2s], 0, 0, 'kick2');
            }
        }

        var directCenterAng = Math.atan2(b8.position.y - cue.position.y, b8.position.x - cue.position.x);
        var sweepSpeeds = [0.25, 0.50, 0.78];
        for (var deg = -21; deg <= 21; deg += 3) {
            var sAng = directCenterAng + deg * Math.PI / 180;
            for (var sw = 0; sw < sweepSpeeds.length; sw++) {
                pushCand(stage4, sAng, maxP * sweepSpeeds[sw], 0, 0, 'sweep');
            }
        }

        return [stage1, stage2, stage3, stage4];
    }

    function isBetterResult(a, b) {
        if (!a) { return false; }
        if (!b) { return true; }
        if (a.hitRing !== b.hitRing) { return a.hitRing > b.hitRing; }
        if (Math.abs(a.distVisual - b.distVisual) > 0.25) {
            return a.distVisual < b.distVisual;
        }
        return a.score > b.score;
    }

    function insertTopSeed(seeds, res, maxSeeds) {
        if (!res) { return; }
        for (var i = 0; i < seeds.length; i++) {
            var s = seeds[i];
            if (s.shotType === res.shotType && Math.abs(normalizeAngle(s.angle - res.angle)) < 0.08) {
                if (isBetterResult(res, s)) {
                    seeds[i] = res;
                    seeds.sort(function (x, y) { return isBetterResult(x, y) ? -1 : 1; });
                }
                return;
            }
        }
        seeds.push(res);
        seeds.sort(function (x, y) { return isBetterResult(x, y) ? -1 : 1; });
        if (seeds.length > maxSeeds) { seeds.length = maxSeeds; }
    }

    function refineSeed(sim, info, seed) {
        if (!seed) { return null; }
        var best = seed;
        var maxP = info.maxPower;
        var minSpeed = powerToSpeed(MIN_POWER, maxP, info.useBotShot);
        var targetPx = Math.max(2.5, info.hitZone.r4Visual * 0.10);
        var evals = 0;

        // Quick 1D radial speed scaling jump for direct/kick/combo shots
        var b8 = info.targetBall;
        var hz = info.hitZone;
        var tx = hz.logicalX - b8.position.x;
        var ty = hz.logicalY - b8.position.y;
        var wantDist = hypot2(tx, ty);
        if (wantDist > 5 && best.distVisual > targetPx) {
            var ux = tx / wantDist;
            var uy = ty / wantDist;
            for (var jump = 0; jump < 2; jump++) {
                var gotProj = (best.targetEndX - b8.position.x) * ux + (best.targetEndY - b8.position.y) * uy;
                if (gotProj > 5 && Math.abs(gotProj - wantDist) > 1.0) {
                    var ratio = clamp(Math.sqrt(wantDist / gotProj), 0.55, 1.65);
                    var nextSpd = clamp(best.effSpeed * ratio, minSpeed, maxP);
                    var jc = evaluateLuckShot(sim, info, best.angle, speedToPower(nextSpd, maxP, info.useBotShot), best.englishX, best.englishY, best.shotType);
                    evals++;
                    if (jc && isBetterResult(jc, best)) {
                        best = jc;
                        if (best.hitRing === 4 && best.distVisual <= targetPx) {
                            return {best: best, evals: evals};
                        }
                    } else {
                        break;
                    }
                } else {
                    break;
                }
            }
        }

        // Greedy 4-direction coordinate pattern search (with immediate accept!)
        var dA = best.hitRing >= 3 ? 0.008 : 0.018;
        var dS = best.hitRing >= 3 ? Math.max(maxP * 0.025, best.effSpeed * 0.07) : Math.max(maxP * 0.06, best.effSpeed * 0.14);
        var dirs = [
            [0, 1], [0, -1], [1, 0], [-1, 0]
        ];
        var lastDir = 0;

        for (var round = 0; round < 10; round++) {
            if (best.hitRing === 4 && best.distVisual <= targetPx) { break; }
            var improved = false;
            var curA = best.angle;
            var curS = best.effSpeed;
            for (var k = 0; k < 4; k++) {
                var idx = (lastDir + k) % 4;
                var na = curA + dirs[idx][0] * dA;
                var ns = clamp(curS + dirs[idx][1] * dS, minSpeed, maxP);
                var np = speedToPower(ns, maxP, info.useBotShot);
                var cand = evaluateLuckShot(sim, info, na, np, best.englishX, best.englishY, best.shotType);
                evals++;
                if (cand && isBetterResult(cand, best)) {
                    best = cand;
                    lastDir = idx;
                    improved = true;
                    break;
                }
            }
            if (!improved) {
                dA *= 0.45;
                dS *= 0.45;
                if (dA < 0.0002 && dS < maxP * 0.0008) { break; }
            }
        }

        // Optional micro spin tweak only if still outside comfortable Ring 4 center
        if ((best.hitRing < 4 || best.distVisual > info.hitZone.r4Visual * 0.45) && info.maxSpin > 0.05) {
            var spinStep = Math.min(0.25, info.maxSpin * 0.5);
            var spinDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            for (var sd = 0; sd < spinDirs.length; sd++) {
                var nex = clamp(best.englishX + spinDirs[sd][0] * spinStep, -info.maxSpin, info.maxSpin);
                var ney = clamp(best.englishY + spinDirs[sd][1] * spinStep, -info.maxSpin, info.maxSpin);
                var sc = evaluateLuckShot(sim, info, best.angle, best.power, nex, ney, best.shotType);
                evals++;
                if (sc && isBetterResult(sc, best)) {
                    best = sc;
                    break;
                }
            }
        }

        return {best: best, evals: evals};
    }

    function createLuckBallSearch(info) {
        var solver = bs();
        var sim = solver.buildSimulator(info.ctx.table);
        var stages = buildCandidateStages(info);
        var totalRaw = 0;
        for (var i = 0; i < stages.length; i++) { totalRaw += stages[i].length; }

        var state = {
            stageIdx: 0,
            candIdx: 0,
            refineQueue: null,
            refineIdx: 0,
            checked: 0,
            best: null,
            topSeeds: [],
            done: false
        };

        function isDeadCenterRing4(res) {
            return !!(res && res.hitRing === 4 && res.distVisual <= Math.max(3.5, info.hitZone.r4Visual * 0.12));
        }

        function stepOne() {
            if (state.done) { return; }

            if (state.refineQueue) {
                if (state.refineIdx < state.refineQueue.length) {
                    var seed = state.refineQueue[state.refineIdx++];
                    var rOut = refineSeed(sim, info, seed);
                    if (rOut) {
                        state.checked += rOut.evals;
                        if (isBetterResult(rOut.best, state.best)) {
                            state.best = rOut.best;
                        }
                    }
                    if (isDeadCenterRing4(state.best)) {
                        state.done = true;
                        return;
                    }
                    return;
                }
                state.refineQueue = null;
                state.refineIdx = 0;
                if (state.best && state.best.hitRing === 4 && state.best.distVisual <= info.hitZone.r4Visual * 0.55) {
                    state.done = true;
                    return;
                }
                state.stageIdx++;
                state.candIdx = 0;
                if (state.stageIdx >= stages.length) {
                    state.done = true;
                }
                return;
            }

            while (state.stageIdx < stages.length && state.candIdx >= stages[state.stageIdx].length) {
                if (state.topSeeds.length > 0) {
                    state.refineQueue = state.topSeeds.slice(0, 2);
                    state.refineIdx = 0;
                    return;
                }
                state.stageIdx++;
                state.candIdx = 0;
            }
            if (state.stageIdx >= stages.length) {
                state.done = true;
                return;
            }

            var cand = stages[state.stageIdx][state.candIdx++];
            state.checked++;
            var res = evaluateLuckShot(sim, info, cand.angle, cand.power, cand.englishX, cand.englishY, cand.shotType);
            if (res) {
                if (isBetterResult(res, state.best)) {
                    state.best = res;
                }
                insertTopSeed(state.topSeeds, res, 3);
                // Immediately refine any candidate that already landed in Ring 2..4!
                if (res.hitRing >= 2 && (state.stageIdx <= 1 || res.hitRing >= 3)) {
                    var fastRef = refineSeed(sim, info, res);
                    if (fastRef) {
                        state.checked += fastRef.evals;
                        if (isBetterResult(fastRef.best, state.best)) {
                            state.best = fastRef.best;
                        }
                        if (isDeadCenterRing4(state.best)) {
                            state.done = true;
                            return;
                        }
                    }
                }
            }

            if (state.candIdx >= stages[state.stageIdx].length) {
                if (state.topSeeds.length > 0) {
                    state.refineQueue = state.topSeeds.slice(0, 2);
                    state.refineIdx = 0;
                } else {
                    state.stageIdx++;
                    state.candIdx = 0;
                    if (state.stageIdx >= stages.length) {
                        state.done = true;
                    }
                }
            }
        }

        function finalize() {
            if (!state.best) {
                return {ok: false, error: '当前幸运球局面未找到有效击球路线', checked: state.checked};
            }
            state.best.checked = state.checked;
            return state.best;
        }

        return {
            state: state,
            stepOne: stepOne,
            finalize: finalize,
            totalEstimate: function () { return Math.max(state.checked, totalRaw); }
        };
    }

    function solveTurnSync(guide, preInfo) {
        var info = preInfo || inspectTurn(guide);
        if (!info || !info.ready) {
            return {ok: false, error: (info && info.reason) || '当前不在可出杆的幸运球局面'};
        }
        var search = createLuckBallSearch(info);
        while (!search.state.done) {
            search.stepOne();
        }
        return search.finalize();
    }

    function solveAsync(guide, info, callbacks) {
        callbacks = callbacks || {};
        var search = createLuckBallSearch(info);
        var cancelled = false;
        var timer = null;
        var batchSize = 5;
        var startedAt = nowMs();

        function finish(out) {
            if (out && out.ok) {
                out.solveMs = Math.max(0, nowMs() - startedAt);
            }
            if (typeof callbacks.onDone === 'function') { callbacks.onDone(out); }
        }

        function step() {
            if (cancelled) { return; }
            timer = null;
            try {
                var check = inspectTurn(guide);
                if (!check.ready || (guide.stage !== undefined && !guide.stage)) {
                    finish({ok: false, error: '幸运球回合状态已变更'});
                    return;
                }
                var elapsed = nowMs() - startedAt;
                var st = search.state;
                if ((elapsed > 3500 && st.best && st.best.hitRing === 4) ||
                    (elapsed > 6500 && st.best)) {
                    finish(search.finalize());
                    return;
                }
                var ops = 0;
                while (!st.done && ops < batchSize) {
                    search.stepOne();
                    ops++;
                }
                if (typeof callbacks.onProgress === 'function') {
                    callbacks.onProgress(st.checked, search.totalEstimate(), st.best);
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

    function runTurnAsync(guide, callbacks) {
        callbacks = callbacks || {};
        var solver = bs();
        var info = inspectTurn(guide);
        if (!info.ready) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: info.reason || '当前不可出杆'});
            }
            return {cancel: function () {}};
        }
        var cancelled = false;
        var innerJob = null;

        innerJob = solveAsync(guide, info, {
            onProgress: callbacks.onProgress,
            onDone: function (res) {
                innerJob = null;
                if (cancelled) { return; }
                if (!res || !res.ok) {
                    if (typeof callbacks.onDone === 'function') {
                        callbacks.onDone(res || {ok: false, error: '幸运球算解失败'});
                    }
                    return;
                }
                var checkNow = inspectTurn(guide);
                if (!checkNow.ready) {
                    if (typeof callbacks.onDone === 'function') {
                        callbacks.onDone({ok: false, error: checkNow.reason || '幸运球状态已变更', rec: res});
                    }
                    return;
                }
                var execFn = solver && typeof solver.executeShotAsync === 'function' ? solver.executeShotAsync : null;
                if (!execFn) {
                    var fired = solver.executeShot(guide, res);
                    if (fired && fired.ok) {
                        res.fired = true;
                        if (typeof callbacks.onDone === 'function') { callbacks.onDone(res); }
                    } else {
                        if (typeof callbacks.onDone === 'function') {
                            callbacks.onDone({ok: false, error: (fired && fired.reason) || '幸运球出杆失败', rec: res});
                        }
                    }
                    return;
                }
                innerJob = execFn(guide, res, {
                    onDone: function (fired) {
                        innerJob = null;
                        if (cancelled) { return; }
                        if (fired && fired.ok) {
                            res.fired = true;
                            if (typeof callbacks.onDone === 'function') { callbacks.onDone(res); }
                        } else {
                            if (typeof callbacks.onDone === 'function') {
                                callbacks.onDone({ok: false, error: (fired && fired.reason) || '幸运球出杆失败', rec: res});
                            }
                        }
                    }
                });
            }
        });

        return {
            cancel: function () {
                cancelled = true;
                if (innerJob && typeof innerJob.cancel === 'function') {
                    innerJob.cancel();
                    innerJob = null;
                }
            }
        };
    }

    function formatAction(res) {
        if (!res) { return ''; }
        if (!res.ok) { return res.error || '未找到方案'; }
        var ringText = res.hitRing === 4 ? '最高环(4环)' :
            (res.hitRing > 0 ? (res.hitRing + '环') : '未入环');
        var typeText = res.shotType === 'kick1' ? ' [一库解球]' :
            (res.shotType === 'kick2' ? ' [两库解球]' :
                (res.shotType === 'bank1' ? ' [翻库]' :
                    (res.shotType === 'combo' ? ' [传球]' : '')));
        var errPx = isFinite(res.distVisual) ? res.distVisual.toFixed(1) : '?';
        return '幸运球：命中' + ringText + '（距靶心 ' + errPx + 'px）· ' + res.powerPct + '%力' + typeText;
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

    function resetUiState() {
        uiState.stepKey = '';
        uiState.stepSeenAt = 0;
        uiState.cooldownUntil = 0;
    }

    function readLuckBallView(options) {
        var mm = root.ModuleManager;
        if (mm && mm.luckBallModule && mm.luckBallModule._luckBallGameView) {
            return mm.luckBallModule._luckBallGameView;
        }
        if (options && options.view) {
            return options.view;
        }
        var guide = options && options.guide;
        if (guide) {
            var v = guide._gameView || (guide.visualCue && guide.visualCue._gameView);
            if (v && (isViewClass(v, 'LuckBallGameView') || isRuleClass(v.rule, 'LuckBallRules'))) {
                return v;
            }
        }
        return null;
    }

    function readLuckBallResources(view, panel) {
        var curType = view && view._curGameType !== undefined ? Number(view._curGameType) : 0;
        if (curType === 3) {
            var user = root.MainUser && root.MainUser.instance;
            var activeNum = user && isFinite(Number(user.ActiveLuackBallNum)) ?
                Math.max(0, Number(user.ActiveLuackBallNum)) : 0;
            if (activeNum > 0) {
                return {
                    enough: true,
                    total: activeNum,
                    source: 'active',
                    useDaoJu: false
                };
            }
            return {
                enough: false,
                total: 0,
                source: 'none',
                useDaoJu: false,
                reason: 'no-active-count'
            };
        }

        if (panel && panel.buyCountGroup && readVisible(panel.buyCountGroup) === true) {
            return {
                enough: false,
                total: 0,
                source: 'none',
                useDaoJu: false,
                reason: 'buy-group-visible'
            };
        }

        var idxModel = root.IndexModel && root.IndexModel.instance;
        var bagModel = root.BagModel && root.BagModel.instance;
        if (idxModel) {
            var freeLuck = isFinite(Number(idxModel.freeLuck)) ? Math.max(0, Number(idxModel.freeLuck)) : 0;
            var luck = isFinite(Number(idxModel.luck)) ? Math.max(0, Number(idxModel.luck)) : 0;
            var freeItemId = idxModel.luckFreeID;
            var paidItemId = idxModel.luckFuFeiID;
            var freeItemCount = (bagModel && typeof bagModel.getGoodsNum === 'function' && freeItemId) ?
                Math.max(0, Number(bagModel.getGoodsNum(freeItemId)) || 0) : 0;
            var paidItemCount = (bagModel && typeof bagModel.getGoodsNum === 'function' && paidItemId) ?
                Math.max(0, Number(bagModel.getGoodsNum(paidItemId)) || 0) : 0;
            var total = freeLuck + freeItemCount + paidItemCount + luck;

            if (freeLuck > 0) {
                return {
                    enough: true,
                    total: total,
                    freeLuck: freeLuck,
                    freeItemCount: freeItemCount,
                    paidItemCount: paidItemCount,
                    luck: luck,
                    source: 'freeLuck',
                    useDaoJu: false
                };
            }
            if (freeItemCount > 0) {
                return {
                    enough: true,
                    total: total,
                    freeLuck: freeLuck,
                    freeItemCount: freeItemCount,
                    paidItemCount: paidItemCount,
                    luck: luck,
                    source: 'freeItem',
                    useDaoJu: true
                };
            }
            if (paidItemCount > 0) {
                return {
                    enough: true,
                    total: total,
                    freeLuck: freeLuck,
                    freeItemCount: freeItemCount,
                    paidItemCount: paidItemCount,
                    luck: luck,
                    source: 'paidItem',
                    useDaoJu: true
                };
            }
            if (luck > 0) {
                return {
                    enough: true,
                    total: total,
                    freeLuck: freeLuck,
                    freeItemCount: freeItemCount,
                    paidItemCount: paidItemCount,
                    luck: luck,
                    source: 'luck',
                    useDaoJu: false
                };
            }
            return {
                enough: false,
                total: 0,
                freeLuck: 0,
                freeItemCount: 0,
                paidItemCount: 0,
                luck: 0,
                source: 'none',
                useDaoJu: false,
                reason: 'insufficient-items'
            };
        }

        if (panel && panel.useDaoJuGroup && readVisible(panel.useDaoJuGroup) === true) {
            return {enough: true, total: 1, source: 'ui-item', useDaoJu: true};
        }
        if (panel && panel.playBtn && readVisible(panel.playBtn) === true) {
            return {enough: true, total: 1, source: 'ui-play', useDaoJu: false};
        }
        return {
            enough: false,
            total: 0,
            source: 'none',
            useDaoJu: false,
            reason: 'insufficient-items'
        };
    }

    function closeGlobalAwardPanel(awardPanel) {
        if (!awardPanel) { return false; }
        if (typeof awardPanel.onBtnClick === 'function') {
            var btn = null;
            if (awardPanel.closebtn && readVisible(awardPanel.closebtn) !== false) { btn = awardPanel.closebtn; }
            else if (awardPanel.getbtn && readVisible(awardPanel.getbtn) !== false) { btn = awardPanel.getbtn; }
            else if (awardPanel.sureBtn && readVisible(awardPanel.sureBtn) !== false) { btn = awardPanel.sureBtn; }
            else if (awardPanel.closeBtn && readVisible(awardPanel.closeBtn) !== false) { btn = awardPanel.closeBtn; }
            else if (awardPanel.bt_confirm && readVisible(awardPanel.bt_confirm) !== false) { btn = awardPanel.bt_confirm; }
            else if (awardPanel.closeImg && readVisible(awardPanel.closeImg) !== false) { btn = awardPanel.closeImg; }
            if (btn) {
                try { awardPanel.onBtnClick(btn); return true; } catch (ignored) {}
            }
        }
        if (typeof awardPanel.dispatchEventUserGold === 'function') {
            try { awardPanel.dispatchEventUserGold(); } catch (ignored) {}
        }
        if (typeof awardPanel.close === 'function') {
            try { awardPanel.close(); return true; } catch (ignored) {}
        }
        return false;
    }

    function triggerStartButton(owner, view, res, isAwardPanel) {
        var started = false;
        if (owner && typeof owner.onBtnClick === 'function') {
            if (owner.useDaoJuGroup && readVisible(owner.useDaoJuGroup) === true && owner.useDaoJuBtn) {
                try { owner.onBtnClick(owner.useDaoJuBtn); started = true; } catch (ignored) {}
            } else if (owner.playBtn && readVisible(owner.playBtn) !== false) {
                try { owner.onBtnClick(owner.playBtn); started = true; } catch (ignored) {}
            } else if (res.useDaoJu && owner.useDaoJuBtn) {
                try { owner.onBtnClick(owner.useDaoJuBtn); started = true; } catch (ignored) {}
            } else if (owner.playBtn) {
                try { owner.onBtnClick(owner.playBtn); started = true; } catch (ignored) {}
            }
        }
        if (!started) {
            if (!isAwardPanel && view && typeof view.hidePlayGroup === 'function') {
                try { view.hidePlayGroup(); } catch (ignored) {}
            }
            if (view && typeof view.changeTurn === 'function') {
                try { view.changeTurn(); } catch (ignored) {}
            }
            if (isAwardPanel && owner && typeof owner.close === 'function') {
                try { owner.close(); } catch (ignored) {}
            }
        }
    }

    function stepUiFlow(options) {
        options = options || {};
        if (!options.autoLuckBall) {
            resetUiState();
            return null;
        }
        var mm = root.ModuleManager;
        var view = readLuckBallView(options);
        if (!view || view.isDispose || view.isStart === false) {
            resetUiState();
            return null;
        }
        if (view.isLoadTable === true) {
            return null;
        }
        var now = nowMs();
        if (now < uiState.cooldownUntil) { return null; }

        // 1. Global item-received modal (GetAwardPanelView) opened after winning a ring
        var globalAward = mm && mm.indexModule && mm.indexModule._getAwardPanel;
        if (globalAward) {
            if (noteUiStep('luck-global-award', now) >= 650) {
                uiState.cooldownUntil = now + 700;
                closeGlobalAwardPanel(globalAward);
                return {action: 'award-confirmed', message: '幸运球：已确认奖励，准备下一局...'};
            }
            return null;
        }

        // 2. LuckBall dedicated reward modal (LuckBallGetAwardView) if shown
        if (view._getAwardView) {
            if (noteUiStep('luck-get-award', now) >= 550) {
                uiState.cooldownUntil = now + 900;
                var gav = view._getAwardView;
                if (typeof gav.onBtnClick === 'function' && gav.sureBtn) {
                    try { gav.onBtnClick(gav.sureBtn); } catch (ignored) {}
                } else if (typeof gav.close === 'function') {
                    try { gav.close(); } catch (ignored) {}
                }
                return {action: 'luck-award-confirmed', message: '幸运球：已确认奖励，准备下一局...'};
            }
            return null;
        }

        // 3. Miss overlay (view.missGroup) or no-hit alert (view._alert)
        if (view.missGroup && readVisible(view.missGroup) === true) {
            var missRes = readLuckBallResources(view, view);
            if (!missRes.enough) {
                noteUiStep('luck-miss-no-item', now);
                return {
                    action: 'paused-no-item',
                    message: Number(view._curGameType) === 3 ?
                        '幸运球：活动免费次数已用完，已暂停自动下一局' :
                        '幸运球：道具与次数不足，已暂停自动下一局'
                };
            }
            if (noteUiStep('luck-miss-next', now) >= 650) {
                uiState.cooldownUntil = now + 1400;
                if (typeof view.onBtnClick === 'function' && view.missBtn) {
                    try { view.onBtnClick(view.missBtn); } catch (ignored) {}
                } else {
                    if (typeof view.hideMissGroup === 'function') {
                        try { view.hideMissGroup(); } catch (ignored) {}
                    }
                    if (typeof view.newGame === 'function') {
                        try { view.newGame(); } catch (ignored) {}
                    }
                }
                return {
                    action: 'miss-new-game',
                    remaining: missRes.total,
                    message: '幸运球：道具/次数充足（剩余 ' + missRes.total + '），正在开启下一局...'
                };
            }
            return null;
        }

        if (view._alert) {
            var alertRes = readLuckBallResources(view, view);
            if (!alertRes.enough) {
                noteUiStep('luck-alert-no-item', now);
                return {action: 'paused-no-item', message: '幸运球：道具与次数不足，已暂停自动下一局'};
            }
            if (noteUiStep('luck-alert-next', now) >= 650) {
                uiState.cooldownUntil = now + 1400;
                if (typeof view.rmeoveNoHitView === 'function') {
                    try { view.rmeoveNoHitView(); } catch (ignored) {}
                }
                if (typeof view.newGame === 'function') {
                    try { view.newGame(); } catch (ignored) {}
                }
                return {
                    action: 'alert-new-game',
                    remaining: alertRes.total,
                    message: '幸运球：道具/次数充足（剩余 ' + alertRes.total + '），正在开启下一局...'
                };
            }
            return null;
        }

        // 4. LuckBallAwardPanel (opened by newGame() in standard Lucky Ball)
        if (view._awardPanel) {
            var panel = view._awardPanel;
            var panelRes = readLuckBallResources(view, panel);
            if (!panelRes.enough) {
                noteUiStep('luck-panel-no-item', now);
                return {action: 'paused-no-item', message: '幸运球：道具与次数不足，已暂停自动下一局'};
            }
            if (noteUiStep('luck-panel-start', now) >= 650) {
                uiState.cooldownUntil = now + 1500;
                triggerStartButton(panel, view, panelRes, true);
                return {
                    action: 'next-round',
                    remaining: panelRes.total,
                    source: panelRes.source,
                    message: '幸运球：道具/次数充足（剩余 ' + panelRes.total + '），已自动开始下一局'
                };
            }
            return null;
        }

        // 5. playGroup bar (when award panel was dismissed or in activity mode _curGameType === 3)
        if (view.playGroup && readVisible(view.playGroup) === true) {
            var playRes = readLuckBallResources(view, view);
            if (!playRes.enough) {
                noteUiStep('luck-play-no-item', now);
                return {
                    action: 'paused-no-item',
                    message: Number(view._curGameType) === 3 ?
                        '幸运球：活动免费次数已用完，已暂停自动下一局' :
                        '幸运球：道具与次数不足，已暂停自动下一局'
                };
            }
            if (noteUiStep('luck-play-start', now) >= 650) {
                uiState.cooldownUntil = now + 1500;
                triggerStartButton(view, view, playRes, false);
                return {
                    action: 'next-round',
                    remaining: playRes.total,
                    source: playRes.source,
                    message: '幸运球：道具/次数充足（剩余 ' + playRes.total + '），已自动开始下一局'
                };
            }
            return null;
        }

        uiState.stepKey = '';
        return null;
    }

    function clear() {
        resetUiState();
    }

    root.__poolGuideLuckBallAuto = {
        inspectTurn: inspectTurn,
        turnSignature: turnSignature,
        solveTurnSync: solveTurnSync,
        solveAsync: solveAsync,
        runTurnAsync: runTurnAsync,
        evaluateLuckShot: evaluateLuckShot,
        powerToSpeed: powerToSpeed,
        speedToPower: speedToPower,
        readLuckBallResources: readLuckBallResources,
        stepUiFlow: stepUiFlow,
        formatAction: formatAction,
        clear: clear
    };
}(window));
