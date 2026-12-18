/* Pure-physics full-auto Single-Player Endless (WuJin) solver & UI flow. Strict ES5 for Android WebView. */
(function (root) {
    'use strict';

    var DT = 0.01;
    var MAX_SIM_STEPS = 2000;
    var NOMINATE_DELAY_MS = 450;

    var ITEM_SCORES = {
        yzd: 28000,
        jgs: 4800,
        ybp: 3600,
        mzx: 1200,
        jfb: 500,
        jjb: 500
    };

    function bs() {
        return root.__poolGuideBreakSolver || null;
    }

    function nowMs() {
        return typeof Date.now === 'function' ? Date.now() : new Date().getTime();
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

    function clamp(val, lo, hi) {
        return Math.max(lo, Math.min(hi, val));
    }

    function isGlassBall(ball) {
        return !!(ball && (ball.classification === 11 || ball.number === 26));
    }

    function isIronBall(ball) {
        return !!(ball && (ball.classification === 12 || ball.number === 25 || ball.number === 27));
    }

    function isBlockBall(ball) {
        return !!(ball && (ball.classification === 2 || ball.number === 28));
    }

    function isTargetBall(ball) {
        return !!(ball && ball.classification === 1 && !isGlassBall(ball) && !isIronBall(ball) && !isBlockBall(ball));
    }

    function isWuJinContext(ctx) {
        if (!ctx) { return false; }
        if (ctx.mode === 'wujin') { return true; }
        if (isRuleClass(ctx.rules, 'RulesWuJin')) { return true; }
        if (isViewClass(ctx.view, 'WuJinGameView')) { return true; }
        return false;
    }

    function hasOpenWuJinModal() {
        var mm = root.ModuleManager;
        var wm = mm && mm.wuJinModule;
        if (!wm) { return false; }
        return !!(wm._daoJuSelect || wm._daoJuGet || wm._reviTimeView || wm._winView);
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

    function readLockedPockets(rules, view) {
        var locked = [false, false, false, false, false, false];
        for (var i = 0; i < 6; i++) {
            var isLock = false;
            if (rules) {
                if (typeof rules.getPocketIsLock === 'function') {
                    try { isLock = !!rules.getPocketIsLock(i); } catch (ignored) {}
                }
                if (!isLock && Array.isArray(rules.lockPocketsArr) && Number(rules.lockPocketsArr[i]) > 0) {
                    isLock = true;
                }
            }
            if (!isLock && view && Array.isArray(view.serverLockArr) && Number(view.serverLockArr[i]) > 0) {
                isLock = true;
            }
            locked[i] = isLock;
        }
        return locked;
    }

    function firstUnlockedPocket(lockedPockets) {
        for (var i = 0; i < 6; i++) {
            if (!lockedPockets || !lockedPockets[i]) { return i; }
        }
        return 0;
    }

    function pocketItemBonus(pocketItems, pk) {
        if (!pocketItems || !pocketItems[pk] || !pocketItems[pk].length) { return 0; }
        var items = pocketItems[pk];
        var total = 0;
        for (var i = 0; i < items.length; i++) {
            var code = items[i];
            if (ITEM_SCORES[code]) {
                total += ITEM_SCORES[code];
            }
        }
        return total;
    }

    function pocketHasCode(pocketItems, pk, code) {
        if (!pocketItems || !pocketItems[pk]) { return false; }
        for (var i = 0; i < pocketItems[pk].length; i++) {
            if (pocketItems[pk][i] === code) { return true; }
        }
        return false;
    }

    function readDuoboInfo(table, targets) {
        var bp = table && table.ballProperties;
        var isDuobo = !!(bp && typeof bp.isDuoboGame === 'function' && bp.isDuoboGame());
        var allowedByNum = {};
        if (isDuobo && typeof bp.getmbmb === 'function') {
            for (var i = 0; i < targets.length; i++) {
                var b = targets[i];
                try {
                    var list = bp.getmbmb(b.number);
                    if (Array.isArray(list) && list.length > 0) {
                        allowedByNum[b.number] = list.slice();
                    }
                } catch (ignored) {}
            }
        }
        return {isDuobo: isDuobo, allowedPocketsByBall: allowedByNum};
    }

    function isPocketAllowedForBall(info, ballNum, pk) {
        if (info.lockedPockets && info.lockedPockets[pk]) { return false; }
        if (info.isDuobo && info.allowedPocketsByBall) {
            var allowed = info.allowedPocketsByBall[ballNum];
            if (Array.isArray(allowed) && allowed.length > 0) {
                return allowed.indexOf(pk) >= 0;
            }
        }
        return true;
    }

    function inspectTurn(guide) {
        var solver = bs();
        if (!solver || !solver.available() || !guide) {
            return {ready: false, reason: 'physics-unavailable'};
        }
        var ctx = solver.detectContext(guide);
        if (!isWuJinContext(ctx) || !ctx.table || !ctx.cue ||
            !ctx.table.m_cTableShape || !ctx.table.m_cTableCollisionBounds || !ctx.table.m_cTableProperties) {
            return {ready: false, reason: 'not-wujin'};
        }
        if (!solver.isOwnTurn(guide)) {
            return {ready: false, reason: 'not-own-turn'};
        }
        if (root.GameModel && root.GameModel.instance && root.GameModel.instance.tableState === 10) {
            return {ready: false, reason: 'table-state-blocked'};
        }
        var view = ctx.view;
        var rules = ctx.rules;
        if (view) {
            if (view.isDispose) { return {ready: false, reason: 'view-disposed'}; }
            if (view.isStart === false) { return {ready: false, reason: 'not-started'}; }
            if (view._zhaDanEffect) { return {ready: false, reason: 'bomb-animating'}; }
        }
        if (hasOpenWuJinModal()) {
            return {ready: false, reason: 'modal-open'};
        }
        if (rules) {
            if (rules.isIngame === false) { return {ready: false, reason: 'not-ingame'}; }
            if (rules.isTakeShot === true) { return {ready: false, reason: 'shot-in-progress'}; }
            if (typeof rules.getCurGanCount === 'function' && rules.totalGanCount > 0 && rules.getCurGanCount() <= 0) {
                return {ready: false, reason: 'no-shots-left'};
            }
        }
        if (isPhysicallyMoving(ctx)) {
            return {ready: false, reason: 'balls-moving'};
        }

        var pool = view && view.poolCanvas;
        var needNominate = !!(pool && pool.m_isCallingPockets) ||
            !!(rules && rules.m_nominatePocket && (rules.m_nominatePocketIndex === undefined || rules.m_nominatePocketIndex < 0));
        var mustCallPocket = !!(needNominate || (rules && rules.m_nominatePocket));

        if (!needNominate) {
            if (!solver.isPowerControlEnabled(view)) {
                return {ready: false, reason: 'power-disabled'};
            }
            if (guide.visualCue && readVisible(guide.visualCue) === false) {
                return {ready: false, reason: 'cue-hidden'};
            }
            if (rules && typeof rules.takeShotAllowed === 'function' && !rules.takeShotAllowed()) {
                return {ready: false, reason: 'shot-not-allowed'};
            }
        }

        var balls = ctx.table.m_cBalls || [];
        var targets = [];
        var glassBalls = [];
        var blockBalls = [];
        var ironBalls = [];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!solver.onPlayTable(b, ctx.cue)) { continue; }
            if (isGlassBall(b)) { glassBalls.push(b); }
            else if (isIronBall(b)) { ironBalls.push(b); }
            else if (isBlockBall(b)) { blockBalls.push(b); }
            else if (isTargetBall(b)) { targets.push(b); }
        }
        if (targets.length === 0) {
            return {ready: false, reason: 'no-targets'};
        }

        var lockedPockets = readLockedPockets(rules, view);
        var pocketItems = (rules && Array.isArray(rules.pocketsDataArr)) ? rules.pocketsDataArr : [];
        var pocketMuls = (rules && Array.isArray(rules.pocketsScoreArr)) ? rules.pocketsScoreArr : [];
        var duobo = readDuoboInfo(ctx.table, targets);
        var ganLeft = (rules && typeof rules.getCurGanCount === 'function') ? rules.getCurGanCount() : 0;

        return {
            ready: true,
            phase: 'wujin',
            ctx: ctx,
            guide: guide,
            targets: targets,
            glassBalls: glassBalls,
            blockBalls: blockBalls,
            ironBalls: ironBalls,
            lockedPockets: lockedPockets,
            pocketItems: pocketItems,
            pocketMuls: pocketMuls,
            isDuobo: duobo.isDuobo,
            allowedPocketsByBall: duobo.allowedPocketsByBall,
            needNominate: needNominate,
            mustCallPocket: mustCallPocket,
            ganLeft: ganLeft,
            cueRadius: (ctx.cue && ctx.cue.radius) || 2.65
        };
    }

    function turnSignature(guide, info) {
        if (!info) { info = inspectTurn(guide); }
        if (!info || !info.ready) { return ''; }
        var ctx = info.ctx;
        var rules = ctx.rules;
        var balls = (ctx.table && ctx.table.m_cBalls) || [];
        var parts = [
            'wujin',
            ctx.cueMovable ? 1 : 0,
            info.needNominate ? 1 : 0,
            rules ? (rules.m_nominatePocketIndex !== undefined ? rules.m_nominatePocketIndex : -1) : -1,
            rules ? (rules.cueShootGanCount || 0) : 0,
            rules ? (rules.m_nConsecutiveTurns || 0) : 0,
            info.ganLeft,
            info.lockedPockets.join(','),
            JSON.stringify(info.pocketItems || []),
            JSON.stringify(info.pocketMuls || [])
        ];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b) { continue; }
            parts.push(b.number + ':' + b.classification + ':' + b.state + ':' +
                Math.round(b.position.x * 10) + ',' + Math.round(b.position.y * 10));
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
        var inset = Math.min(3.0, pRad * 0.35);
        var mouths = [
            {x: bounds.left + inset, y: bounds.top + inset},
            {x: (bounds.left + bounds.right) / 2, y: bounds.top + 0.5},
            {x: bounds.right - inset, y: bounds.top + inset},
            {x: bounds.right - inset, y: bounds.bottom - inset},
            {x: (bounds.left + bounds.right) / 2, y: bounds.bottom - 0.5},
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

    function allInPlayBalls(table, cue) {
        var solver = bs();
        var list = [];
        var balls = table.m_cBalls || [];
        for (var i = 0; i < balls.length; i++) {
            if (solver.onPlayTable(balls[i], cue)) { list.push(balls[i]); }
        }
        return list;
    }

    function segmentBlocked(ax, ay, bx, by, balls, skipA, skipB, moverRadius) {
        var vx = bx - ax;
        var vy = by - ay;
        var lenSq = vx * vx + vy * vy;
        if (lenSq < 1e-6) { return false; }
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b === skipA || b === skipB) { continue; }
            var r = (b.radius || 2.65) + moverRadius - 0.15;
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

    function segmentHitsGlass(ax, ay, bx, by, glassBalls, moverRadius) {
        if (!glassBalls || !glassBalls.length) { return false; }
        var vx = bx - ax;
        var vy = by - ay;
        var lenSq = vx * vx + vy * vy;
        if (lenSq < 1e-6) { return false; }
        for (var i = 0; i < glassBalls.length; i++) {
            var g = glassBalls[i];
            if (!g) { continue; }
            var r = (g.radius || 2.65) + moverRadius + 0.35;
            var wx = g.position.x - ax;
            var wy = g.position.y - ay;
            var t = clamp((wx * vx + wy * vy) / lenSq, 0, 1);
            var px = ax + t * vx - g.position.x;
            var py = ay + t * vy - g.position.y;
            if (px * px + py * py < r * r) { return true; }
        }
        return false;
    }

    function isValidCuePlacement(table, cue, x, y, allInPlay) {
        var cueR = (cue && cue.radius) || 2.65;
        var margin = cueR + 0.55;
        var rect = getBoundsRect(table.respotBounds || table.m_cTableCollisionBounds);
        if (x < rect.left + margin || x > rect.right - margin ||
            y < rect.top + margin || y > rect.bottom - margin) {
            return false;
        }
        for (var i = 0; i < allInPlay.length; i++) {
            var b = allInPlay[i];
            if (!b || b === cue) { continue; }
            var sep = cueR + (b.radius || cueR) + 0.4;
            var dx = x - b.position.x;
            var dy = y - b.position.y;
            if (dx * dx + dy * dy < sep * sep) { return false; }
        }
        return true;
    }

    function simStillRunning(sim) {
        var balls = sim.m_cBalls || [];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || !b.onTable) { continue; }
            if (b.velocity && (Math.abs(b.velocity.x) > 0.01 || Math.abs(b.velocity.y) > 0.01)) {
                return true;
            }
            if (b.spin && (Math.abs(b.spin.x) > 0.01 || Math.abs(b.spin.y) > 0.01)) {
                return true;
            }
        }
        return false;
    }

    function isPointInsideTable(x, y, bounds, r) {
        var m = r + 0.3;
        return x >= bounds.left + m && x <= bounds.right - m &&
            y >= bounds.top + m && y <= bounds.bottom - m;
    }

    function scoreNextWuJinPosition(sim, table, cueClone, info, pottedMap) {
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        var simBalls = sim.m_cBalls || [];
        var remainingTargets = [];
        var activeAll = [];
        var glassClones = [];
        for (var i = 0; i < simBalls.length; i++) {
            var b = simBalls[i];
            if (!b || b.state !== inPlay) { continue; }
            activeAll.push(b);
            if (b === cueClone || b.number === 0) { continue; }
            if (isGlassBall(b)) { glassClones.push(b); }
            else if (isTargetBall(b) && !(pottedMap && pottedMap[b.ballIndex])) {
                remainingTargets.push(b);
            }
        }
        if (remainingTargets.length === 0) {
            return {score: 12000, clearCount: 1, bestCutCos: 1};
        }

        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var cueR = (cueClone && cueClone.radius) || info.cueRadius || 2.65;
        var pocketTargets = getPocketTargets(table, info.lockedPockets);
        var bestShotScore = -3500;
        var clearShots = 0;
        var bestCos = 0;
        var sumTargetScores = 0;

        for (var t = 0; t < remainingTargets.length; t++) {
            var tb = remainingTargets[t];
            var tbR = tb.radius || cueR;
            var bestForTarget = -2500;

            for (var p = 0; p < pocketTargets.length; p++) {
                var pk = pocketTargets[p];
                if (!isPocketAllowedForBall(info, tb.number, pk.index)) { continue; }
                var dx = pk.mouth.x - tb.position.x;
                var dy = pk.mouth.y - tb.position.y;
                var distBP = Math.sqrt(dx * dx + dy * dy);
                if (distBP < 0.5) { continue; }
                var ux = dx / distBP;
                var uy = dy / distBP;
                if ((pk.index === 1 || pk.index === 4) && distBP >= 18 && Math.abs(uy) <= 0.34) { continue; }
                if (segmentBlocked(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y, activeAll, tb, cueClone, tbR * 0.96)) {
                    continue;
                }
                var gx = tb.position.x - ux * (cueR + tbR);
                var gy = tb.position.y - uy * (cueR + tbR);
                if (!isPointInsideTable(gx, gy, bounds, cueR * 0.75)) { continue; }
                var cgx = gx - cueClone.position.x;
                var cgy = gy - cueClone.position.y;
                var distCG = Math.sqrt(cgx * cgx + cgy * cgy);
                if (distCG < 0.5) { continue; }
                var cosCut = (cgx / distCG) * ux + (cgy / distCG) * uy;
                if (cosCut < 0.18) { continue; }
                if (segmentBlocked(cueClone.position.x, cueClone.position.y, gx, gy, activeAll, cueClone, tb, cueR * 0.96)) {
                    continue;
                }
                if (segmentHitsGlass(cueClone.position.x, cueClone.position.y, gx, gy, glassClones, cueR)) {
                    continue;
                }
                clearShots++;
                if (cosCut > bestCos) { bestCos = cosCut; }
                var itemBonus = Math.min(2000, pocketItemBonus(info.pocketItems, pk.index) * 0.12);
                var shotVal = 1600 + cosCut * 520 - distCG * 1.1 - distBP * 0.9 + itemBonus;
                if (distCG < cueR * 2.8) { shotVal -= 140; }
                if (shotVal > bestForTarget) { bestForTarget = shotVal; }
            }
            if (bestForTarget > bestShotScore) { bestShotScore = bestForTarget; }
            sumTargetScores += Math.max(0, bestForTarget * 0.2);
        }

        var railPenalty = 0;
        var margin = cueR + 1.2;
        if (cueClone.position.x <= bounds.left + margin || cueClone.position.x >= bounds.right - margin ||
            cueClone.position.y <= bounds.top + margin || cueClone.position.y >= bounds.bottom - margin) {
            railPenalty += 220;
        }
        return {
            score: bestShotScore + sumTargetScores + clearShots * 180 - railPenalty,
            clearCount: clearShots,
            bestCutCos: bestCos
        };
    }

    function evaluateWuJinCandidate(sim, table, cueIndex, info, cand) {
        var solver = bs();
        var props = table.m_cTableProperties;
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        if (typeof solver.syncClonedBallMasses === 'function') {
            solver.syncClonedBallMasses(sim, table.m_cBalls);
        }
        sim.resetBalls();

        var cueClone = sim.m_cBalls[cueIndex];
        if (!cueClone) { return null; }

        var cx = cand.moveCue ? solver.truncate(cand.cueX) : cueClone.position.x;
        var cy = cand.moveCue ? solver.truncate(cand.cueY) : cueClone.position.y;
        var angle = solver.truncate(cand.angle);
        var power = solver.truncate(cand.power);
        var ex = solver.truncate(solver.clampSpin(cand.englishX || 0, info.ctx.maxSpin));
        var ey = solver.truncate(solver.clampSpin(cand.englishY || 0, info.ctx.maxSpin));

        if (cand.moveCue) {
            cueClone.position.init(cx, cy);
        }
        root.Table.calculateShot(cueClone, power, angle, ex, ey);

        for (var step = 0; step < MAX_SIM_STEPS; step++) {
            var active = sim.process(DT);
            if (!active || !simStillRunning(sim)) { break; }
        }

        var sr = sim.m_cShotResults;
        if (!cueClone.onTable) { return null; }

        var bCols = sr.ballCollisions || [];
        if (!bCols.length) { return null; }
        for (var c = 0; c < bCols.length; c++) {
            var col = bCols[c];
            if (!col) { continue; }
            if (isGlassBall(col.ballA) || isGlassBall(col.ballB)) {
                return null;
            }
        }

        var pockets = sr.pocketCollisions || [];
        var pottedTargets = [];
        var pottedMap = {};
        for (var p = 0; p < pockets.length; p++) {
            var pc = pockets[p];
            var pb = pc && pc.ball;
            if (!pb) { continue; }
            if (pb.ballIndex === cueIndex || pb.number === 0) {
                return null;
            }
            var pkIdx = solver.resolvePocketIndex(table, pc, pb);
            if (info.lockedPockets && info.lockedPockets[pkIdx]) {
                return null;
            }
            if (isBlockBall(pb) || isGlassBall(pb)) {
                return null;
            }
            if (isTargetBall(pb)) {
                if (!isPocketAllowedForBall(info, pb.number, pkIdx)) {
                    return null;
                }
                pottedTargets.push({
                    number: pb.number,
                    ballIndex: pb.ballIndex,
                    pocketIndex: pkIdx
                });
                pottedMap[pb.ballIndex] = true;
            } else {
                return null;
            }
        }

        if (pottedTargets.length > 0) {
            var clearsByCount = pottedTargets.length >= info.targets.length;
            var clearsByBomb = false;
            var bestNominate = pottedTargets[0].pocketIndex;
            var bestNomScore = -1;
            var itemScoreTotal = 0;
            var mulBonusTotal = 0;

            for (var pt = 0; pt < pottedTargets.length; pt++) {
                var item = pottedTargets[pt];
                var pk = item.pocketIndex;
                var pkItemScore = pocketItemBonus(info.pocketItems, pk);
                var pkMul = (info.pocketMuls && info.pocketMuls[pk] > 1) ? Number(info.pocketMuls[pk]) : 0;
                if (pocketHasCode(info.pocketItems, pk, 'yzd')) {
                    clearsByBomb = true;
                }
                itemScoreTotal += pkItemScore;
                if (pkMul > 1) {
                    mulBonusTotal += pkMul * 120;
                }
                var nomVal = pkItemScore + pkMul * 100;
                if (nomVal > bestNomScore) {
                    bestNomScore = nomVal;
                    bestNominate = pk;
                }
            }

            var stageClear = clearsByCount || clearsByBomb;
            var nextEval = stageClear ?
                {score: 12000, clearCount: 1, bestCutCos: 1} :
                scoreNextWuJinPosition(sim, table, cueClone, info, pottedMap);

            var typePenalty = 0;
            if (cand.shotType === 'bank') { typePenalty = 550; }
            else if (cand.shotType === 'combo') { typePenalty = 450; }
            else if (cand.shotType === 'kick') { typePenalty = 850; }
            else if (cand.shotType === 'rescue') { typePenalty = 1100; }

            var score = 8000 +
                pottedTargets.length * 1400 +
                (stageClear ? 15000 : 0) +
                itemScoreTotal +
                mulBonusTotal +
                nextEval.score -
                typePenalty -
                power * 0.25;

            return {
                ok: true,
                kind: 'wujin',
                phase: 'wujin',
                score: score,
                stageClear: stageClear,
                clearsByBomb: clearsByBomb,
                potted: pottedTargets,
                nominatePocketIndex: info.mustCallPocket ? bestNominate : -1,
                cueX: cx,
                cueY: cy,
                moveCue: !!cand.moveCue,
                angle: angle,
                power: power,
                powerPct: Math.max(1, Math.min(100, Math.round(power / info.ctx.maxPower * 100))),
                englishX: ex,
                englishY: ey,
                shotType: cand.shotType || 'direct',
                nextClearCount: nextEval.clearCount
            };
        }

        if (!cand.allowBreakout) {
            return null;
        }

        // Legal non-potting breakout requires cushion contact after first ball collision
        var cushions = sr.cushionCollisions || [];
        if (!cushions.length) { return null; }
        var firstBallTime = bCols[0].time;
        var lastCushTime = cushions[cushions.length - 1].time;
        if (isFinite(firstBallTime) && isFinite(lastCushTime) && lastCushTime < firstBallTime) {
            return null;
        }

        var postBreak = scoreNextWuJinPosition(sim, table, cueClone, info, null);
        var targetMoved = 0;
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        for (var i = 0; i < info.targets.length; i++) {
            var orig = info.targets[i];
            var clone = sim.m_cBalls[orig.ballIndex];
            if (!clone || clone.state !== inPlay) { continue; }
            var dx = clone.position.x - orig.position.x;
            var dy = clone.position.y - orig.position.y;
            targetMoved += Math.min(35, Math.sqrt(dx * dx + dy * dy));
        }
        var breakoutScore = 1500 + postBreak.score + postBreak.clearCount * 420 + targetMoved * 6 - power * 0.15;

        return {
            ok: true,
            kind: 'wujin',
            phase: 'wujin',
            isBreakout: true,
            score: breakoutScore,
            stageClear: false,
            potted: [],
            nominatePocketIndex: info.mustCallPocket ? firstUnlockedPocket(info.lockedPockets) : -1,
            cueX: cx,
            cueY: cy,
            moveCue: !!cand.moveCue,
            angle: angle,
            power: power,
            powerPct: Math.max(1, Math.min(100, Math.round(power / info.ctx.maxPower * 100))),
            englishX: ex,
            englishY: ey,
            shotType: cand.shotType || 'rescue',
            nextClearCount: postBreak.clearCount
        };
    }

    function pushUniqueCand(list, seen, cand) {
        var key = [
            Math.round(cand.cueX * 10),
            Math.round(cand.cueY * 10),
            Math.round(cand.angle * 10000),
            Math.round(cand.power),
            Math.round((cand.englishX || 0) * 10),
            Math.round((cand.englishY || 0) * 10),
            cand.allowBreakout ? 1 : 0
        ].join('|');
        if (seen[key]) { return; }
        seen[key] = true;
        list.push(cand);
    }

    function generateCuePlacements(table, cue, target, pocket, allBalls, cueR) {
        var out = [{x: cue.position.x, y: cue.position.y, moveCue: false}];
        if (!cue.movable) { return out; }
        var tbR = target.radius || cueR;
        var dx = pocket.mouth.x - target.position.x;
        var dy = pocket.mouth.y - target.position.y;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.5) { return out; }
        var ux = dx / d;
        var uy = dy / d;
        var gx = target.position.x - ux * (cueR + tbR);
        var gy = target.position.y - uy * (cueR + tbR);
        var dists = [18, 34, 54];
        var sideAngles = [0, 0.32, -0.32];
        var baseAng = Math.atan2(-uy, -ux);
        for (var i = 0; i < dists.length; i++) {
            for (var s = 0; s < sideAngles.length; s++) {
                var ang = baseAng + sideAngles[s];
                var px = gx + Math.cos(ang) * dists[i];
                var py = gy + Math.sin(ang) * dists[i];
                if (isValidCuePlacement(table, cue, px, py, allBalls)) {
                    out.push({x: px, y: py, moveCue: true});
                }
            }
        }
        return out;
    }

    function buildDirectCandidates(info) {
        var table = info.ctx.table;
        var cue = info.ctx.cue;
        var maxP = info.ctx.maxPower;
        var cueR = info.cueRadius;
        var allBalls = allInPlayBalls(table, cue);
        var pocketTargets = getPocketTargets(table, info.lockedPockets);
        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var plans = [];

        for (var t = 0; t < info.targets.length; t++) {
            var tb = info.targets[t];
            var tbR = tb.radius || cueR;
            for (var p = 0; p < pocketTargets.length; p++) {
                var pk = pocketTargets[p];
                if (!isPocketAllowedForBall(info, tb.number, pk.index)) { continue; }
                var dx = pk.mouth.x - tb.position.x;
                var dy = pk.mouth.y - tb.position.y;
                var distBP = Math.sqrt(dx * dx + dy * dy);
                if (distBP < 0.5) { continue; }
                var ux = dx / distBP;
                var uy = dy / distBP;
                if ((pk.index === 1 || pk.index === 4) && distBP >= 18 && Math.abs(uy) <= 0.34) { continue; }
                if (segmentBlocked(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y, allBalls, tb, cue, tbR * 0.95)) {
                    continue;
                }
                if (segmentHitsGlass(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y, info.glassBalls, tbR)) {
                    continue;
                }
                var gx = tb.position.x - ux * (cueR + tbR);
                var gy = tb.position.y - uy * (cueR + tbR);
                if (!isPointInsideTable(gx, gy, bounds, cueR * 0.7)) { continue; }

                var placements = generateCuePlacements(table, cue, tb, pk, allBalls, cueR);
                for (var pl = 0; pl < placements.length; pl++) {
                    var spot = placements[pl];
                    var cgx = gx - spot.x;
                    var cgy = gy - spot.y;
                    var distCG = Math.sqrt(cgx * cgx + cgy * cgy);
                    if (distCG < 0.5) { continue; }
                    var cosCut = (cgx / distCG) * ux + (cgy / distCG) * uy;
                    if (cosCut < 0.14) { continue; }
                    if (segmentBlocked(spot.x, spot.y, gx, gy, allBalls, cue, tb, cueR * 0.94)) { continue; }
                    if (segmentHitsGlass(spot.x, spot.y, gx, gy, info.glassBalls, cueR)) { continue; }

                    var itemPriority = pocketItemBonus(info.pocketItems, pk.index);
                    var rank = itemPriority + cosCut * 400 - distCG - distBP;
                    plans.push({
                        spot: spot,
                        ang: Math.atan2(cgy, cgx),
                        distTotal: distCG + distBP,
                        cosCut: cosCut,
                        rank: rank
                    });
                }
            }
        }

        plans.sort(function (a, b) { return b.rank - a.rank; });
        var list = [];
        var seen = {};
        var angleOffsets = [0, -0.006, 0.006];
        var cap = Math.min(plans.length, 14);
        for (var i = 0; i < cap; i++) {
            var item = plans[i];
            var baseP = clamp(95 + item.distTotal * 0.92 + (1 - item.cosCut) * 85, 75, maxP);
            var powers = [baseP, clamp(baseP * 0.78, 65, maxP)];
            for (var ao = 0; ao < angleOffsets.length; ao++) {
                var pwLimit = ao === 0 ? powers.length : 1;
                for (var pw = 0; pw < pwLimit; pw++) {
                    pushUniqueCand(list, seen, {
                        cueX: item.spot.x,
                        cueY: item.spot.y,
                        moveCue: item.spot.moveCue,
                        angle: item.ang + angleOffsets[ao],
                        power: powers[pw],
                        englishX: 0,
                        englishY: 0,
                        shotType: 'direct'
                    });
                }
            }
        }
        return list;
    }

    function mirrorAcrossRail(x, y, railIdx, bounds, r) {
        if (railIdx === 0) { return {x: x, y: 2 * (bounds.top + r) - y}; }
        if (railIdx === 1) { return {x: x, y: 2 * (bounds.bottom - r) - y}; }
        if (railIdx === 2) { return {x: 2 * (bounds.left + r) - x, y: y}; }
        return {x: 2 * (bounds.right - r) - x, y: y};
    }

    function intersectRailLine(ax, ay, bx, by, railIdx, bounds, r) {
        var t = -1;
        if (railIdx === 0 && Math.abs(by - ay) > 1e-6) {
            t = ((bounds.top + r) - ay) / (by - ay);
        } else if (railIdx === 1 && Math.abs(by - ay) > 1e-6) {
            t = ((bounds.bottom - r) - ay) / (by - ay);
        } else if (railIdx === 2 && Math.abs(bx - ax) > 1e-6) {
            t = ((bounds.left + r) - ax) / (bx - ax);
        } else if (railIdx === 3 && Math.abs(bx - ax) > 1e-6) {
            t = ((bounds.right - r) - ax) / (bx - ax);
        }
        if (t <= 0.02 || t >= 0.98) { return null; }
        var hx = ax + t * (bx - ax);
        var hy = ay + t * (by - ay);
        if (hx < bounds.left || hx > bounds.right || hy < bounds.top || hy > bounds.bottom) {
            return null;
        }
        return {x: hx, y: hy};
    }

    function buildTrickCandidates(info) {
        var table = info.ctx.table;
        var cue = info.ctx.cue;
        var maxP = info.ctx.maxPower;
        var cueR = info.cueRadius;
        var allBalls = allInPlayBalls(table, cue);
        var pocketTargets = getPocketTargets(table, info.lockedPockets);
        var bounds = getBoundsRect(table.m_cTableCollisionBounds);
        var list = [];
        var seen = {};
        var pMid = clamp(maxP * 0.72, 130, maxP);
        var pStrong = clamp(maxP * 0.92, 170, maxP);

        // 1. 1-cushion Kick shots (great for jumping around Big Iron / Glass / Block walls)
        for (var t = 0; t < info.targets.length; t++) {
            var tb = info.targets[t];
            var tbR = tb.radius || cueR;
            for (var p = 0; p < pocketTargets.length; p++) {
                var pk = pocketTargets[p];
                if (!isPocketAllowedForBall(info, tb.number, pk.index)) { continue; }
                var dx = pk.mouth.x - tb.position.x;
                var dy = pk.mouth.y - tb.position.y;
                var distBP = Math.sqrt(dx * dx + dy * dy);
                if (distBP < 0.5) { continue; }
                var ux = dx / distBP;
                var uy = dy / distBP;
                if (segmentBlocked(tb.position.x, tb.position.y, pk.mouth.x, pk.mouth.y, allBalls, tb, cue, tbR * 0.94)) {
                    continue;
                }
                var gx = tb.position.x - ux * (cueR + tbR);
                var gy = tb.position.y - uy * (cueR + tbR);
                if (!isPointInsideTable(gx, gy, bounds, cueR * 0.7)) { continue; }

                for (var rIdx = 0; rIdx < 4; rIdx++) {
                    var mir = mirrorAcrossRail(gx, gy, rIdx, bounds, cueR);
                    var hit = intersectRailLine(cue.position.x, cue.position.y, mir.x, mir.y, rIdx, bounds, cueR);
                    if (!hit) { continue; }
                    if (segmentBlocked(cue.position.x, cue.position.y, hit.x, hit.y, allBalls, cue, tb, cueR * 0.9) ||
                        segmentBlocked(hit.x, hit.y, gx, gy, allBalls, cue, tb, cueR * 0.9) ||
                        segmentHitsGlass(cue.position.x, cue.position.y, hit.x, hit.y, info.glassBalls, cueR) ||
                        segmentHitsGlass(hit.x, hit.y, gx, gy, info.glassBalls, cueR)) {
                        continue;
                    }
                    var kickAng = Math.atan2(hit.y - cue.position.y, hit.x - cue.position.x);
                    var offs = [0, -0.018, 0.018, -0.036, 0.036];
                    for (var o = 0; o < offs.length; o++) {
                        pushUniqueCand(list, seen, {
                            cueX: cue.position.x,
                            cueY: cue.position.y,
                            moveCue: false,
                            angle: kickAng + offs[o],
                            power: o === 0 ? pStrong : pMid,
                            englishX: 0,
                            englishY: 0,
                            shotType: 'kick'
                        });
                    }
                }
            }
        }

        // 2. 1-cushion Bank shots
        for (var t2 = 0; t2 < info.targets.length; t2++) {
            var tb2 = info.targets[t2];
            var tb2R = tb2.radius || cueR;
            for (var p2 = 0; p2 < pocketTargets.length; p2++) {
                var pk2 = pocketTargets[p2];
                if (!isPocketAllowedForBall(info, tb2.number, pk2.index)) { continue; }
                for (var r2 = 0; r2 < 4; r2++) {
                    var mirPk = mirrorAcrossRail(pk2.mouth.x, pk2.mouth.y, r2, bounds, tb2R);
                    var hit2 = intersectRailLine(tb2.position.x, tb2.position.y, mirPk.x, mirPk.y, r2, bounds, tb2R);
                    if (!hit2) { continue; }
                    if (segmentBlocked(tb2.position.x, tb2.position.y, hit2.x, hit2.y, allBalls, tb2, cue, tb2R * 0.92) ||
                        segmentBlocked(hit2.x, hit2.y, pk2.mouth.x, pk2.mouth.y, allBalls, tb2, cue, tb2R * 0.92)) {
                        continue;
                    }
                    var bdx = hit2.x - tb2.position.x;
                    var bdy = hit2.y - tb2.position.y;
                    var bd = Math.sqrt(bdx * bdx + bdy * bdy);
                    if (bd < 1) { continue; }
                    var bux = bdx / bd;
                    var buy = bdy / bd;
                    var bgx = tb2.position.x - bux * (cueR + tb2R);
                    var bgy = tb2.position.y - buy * (cueR + tb2R);
                    var bcx = bgx - cue.position.x;
                    var bcy = bgy - cue.position.y;
                    var bcd = Math.sqrt(bcx * bcx + bcy * bcy);
                    if (bcd < 1) { continue; }
                    if ((bcx / bcd) * bux + (bcy / bcd) * buy < 0.25) { continue; }
                    if (segmentBlocked(cue.position.x, cue.position.y, bgx, bgy, allBalls, cue, tb2, cueR * 0.92) ||
                        segmentHitsGlass(cue.position.x, cue.position.y, bgx, bgy, info.glassBalls, cueR)) {
                        continue;
                    }
                    var bankAng = Math.atan2(bcy, bcx);
                    var bOffs = [0, -0.014, 0.014];
                    for (var bo = 0; bo < bOffs.length; bo++) {
                        pushUniqueCand(list, seen, {
                            cueX: cue.position.x,
                            cueY: cue.position.y,
                            moveCue: false,
                            angle: bankAng + bOffs[bo],
                            power: pMid,
                            englishX: 0,
                            englishY: 0,
                            shotType: 'bank'
                        });
                    }
                }
            }
        }

        // 3. 2-ball Combo shots (non-Glass in-play ball -> Target -> Pocket)
        for (var i = 0; i < allBalls.length; i++) {
            var b1 = allBalls[i];
            if (!b1 || b1 === cue || isGlassBall(b1)) { continue; }
            var b1R = b1.radius || cueR;
            for (var j = 0; j < info.targets.length; j++) {
                var b2 = info.targets[j];
                if (!b2 || b2 === b1) { continue; }
                var b2R = b2.radius || cueR;
                for (var p3 = 0; p3 < pocketTargets.length; p3++) {
                    var pk3 = pocketTargets[p3];
                    if (!isPocketAllowedForBall(info, b2.number, pk3.index)) { continue; }
                    var d2x = pk3.mouth.x - b2.position.x;
                    var d2y = pk3.mouth.y - b2.position.y;
                    var d2 = Math.sqrt(d2x * d2x + d2y * d2y);
                    if (d2 < 0.5) { continue; }
                    var u2x = d2x / d2;
                    var u2y = d2y / d2;
                    if (segmentBlocked(b2.position.x, b2.position.y, pk3.mouth.x, pk3.mouth.y, allBalls, b2, b1, b2R * 0.94)) {
                        continue;
                    }
                    var g2x = b2.position.x - u2x * (b1R + b2R);
                    var g2y = b2.position.y - u2y * (b1R + b2R);
                    var d1x = g2x - b1.position.x;
                    var d1y = g2y - b1.position.y;
                    var d1 = Math.sqrt(d1x * d1x + d1y * d1y);
                    if (d1 < 0.5 || d1 > 90) { continue; }
                    var u1x = d1x / d1;
                    var u1y = d1y / d1;
                    if (u1x * u2x + u1y * u2y < 0.35) { continue; }
                    if (segmentBlocked(b1.position.x, b1.position.y, g2x, g2y, allBalls, b1, b2, b1R * 0.94)) {
                        continue;
                    }
                    var g1x = b1.position.x - u1x * (cueR + b1R);
                    var g1y = b1.position.y - u1y * (cueR + b1R);
                    var c1x = g1x - cue.position.x;
                    var c1y = g1y - cue.position.y;
                    var cd1 = Math.sqrt(c1x * c1x + c1y * c1y);
                    if (cd1 < 0.5) { continue; }
                    if ((c1x / cd1) * u1x + (c1y / cd1) * u1y < 0.3) { continue; }
                    if (segmentBlocked(cue.position.x, cue.position.y, g1x, g1y, allBalls, cue, b1, cueR * 0.94) ||
                        segmentHitsGlass(cue.position.x, cue.position.y, g1x, g1y, info.glassBalls, cueR)) {
                        continue;
                    }
                    pushUniqueCand(list, seen, {
                        cueX: cue.position.x,
                        cueY: cue.position.y,
                        moveCue: false,
                        angle: Math.atan2(c1y, c1x),
                        power: clamp(maxP * 0.78, 120, maxP),
                        englishX: 0,
                        englishY: 0,
                        shotType: 'combo'
                    });
                }
            }
        }

        return list;
    }

    function buildRefineCandidates(info, baseRes) {
        if (!baseRes || !baseRes.potted || !baseRes.potted.length) { return []; }
        var maxP = info.ctx.maxPower;
        var ms = info.ctx.maxSpin || 1;
        var list = [];
        var seen = {};
        var angOffsets = [0];
        var powScales = [0.82, 1.0, 1.22];
        var spins = [
            [0, 0],
            [0, -0.55 * ms],
            [0, 0.55 * ms]
        ];
        for (var a = 0; a < angOffsets.length; a++) {
            for (var p = 0; p < powScales.length; p++) {
                for (var s = 0; s < spins.length; s++) {
                    pushUniqueCand(list, seen, {
                        cueX: baseRes.cueX,
                        cueY: baseRes.cueY,
                        moveCue: baseRes.moveCue,
                        angle: baseRes.angle + angOffsets[a],
                        power: clamp(baseRes.power * powScales[p], 60, maxP),
                        englishX: spins[s][0],
                        englishY: spins[s][1],
                        shotType: baseRes.shotType || 'direct'
                    });
                }
            }
        }
        return list;
    }

    function buildRescueCandidates(info) {
        var cue = info.ctx.cue;
        var maxP = info.ctx.maxPower;
        var list = [];
        var seen = {};
        var pBreak = clamp(maxP * 0.85, 130, maxP);
        var pSoft = clamp(maxP * 0.55, 85, maxP);

        for (var i = 0; i < info.targets.length; i++) {
            var tb = info.targets[i];
            var dx = tb.position.x - cue.position.x;
            var dy = tb.position.y - cue.position.y;
            var ang = Math.atan2(dy, dx);
            if (!segmentHitsGlass(cue.position.x, cue.position.y, tb.position.x, tb.position.y, info.glassBalls, info.cueRadius)) {
                pushUniqueCand(list, seen, {
                    cueX: cue.position.x, cueY: cue.position.y, moveCue: false,
                    angle: ang, power: pBreak, englishX: 0, englishY: 0,
                    allowBreakout: true, shotType: 'rescue'
                });
                pushUniqueCand(list, seen, {
                    cueX: cue.position.x, cueY: cue.position.y, moveCue: false,
                    angle: ang + 0.14, power: pSoft, englishX: 0, englishY: 0,
                    allowBreakout: true, shotType: 'rescue'
                });
                pushUniqueCand(list, seen, {
                    cueX: cue.position.x, cueY: cue.position.y, moveCue: false,
                    angle: ang - 0.14, power: pSoft, englishX: 0, englishY: 0,
                    allowBreakout: true, shotType: 'rescue'
                });
            }
        }

        var steps = 72;
        for (var k = 0; k < steps; k++) {
            var sweepAng = -Math.PI + (2 * Math.PI * k / steps);
            pushUniqueCand(list, seen, {
                cueX: cue.position.x, cueY: cue.position.y, moveCue: false,
                angle: sweepAng, power: pBreak, englishX: 0, englishY: 0,
                allowBreakout: true, shotType: 'rescue'
            });
            pushUniqueCand(list, seen, {
                cueX: cue.position.x, cueY: cue.position.y, moveCue: false,
                angle: sweepAng, power: pSoft, englishX: 0, englishY: 0,
                allowBreakout: true, shotType: 'rescue'
            });
        }
        return list;
    }

    function createWuJinSearch(info) {
        var solver = bs();
        var table = info.ctx.table;
        var cueIndex = table.m_cBalls.indexOf(info.ctx.cue);
        var sim = solver.buildSimulator(table);
        var direct = buildDirectCandidates(info);
        var trick = buildTrickCandidates(info);
        var st = {
            stage: direct.length ? 'direct' : (trick.length ? 'trick' : 'rescue'),
            idx: 0,
            checked: 0,
            bestPot: null,
            bestBreakout: null,
            refine: null,
            rescue: (direct.length === 0 && trick.length === 0) ? buildRescueCandidates(info) : null,
            done: false
        };

        function accept(res) {
            if (!res || !res.ok) { return; }
            if (res.potted && res.potted.length > 0) {
                if (!st.bestPot || res.score > st.bestPot.score) {
                    st.bestPot = res;
                }
            } else if (res.isBreakout) {
                if (!st.bestBreakout || res.score > st.bestBreakout.score) {
                    st.bestBreakout = res;
                }
            }
        }

        function totalEstimate() {
            return Math.max(st.checked + 1, direct.length + trick.length +
                (st.refine ? st.refine.length : 12) + (st.rescue ? st.rescue.length : 0));
        }

        function pickBestOverall() {
            return st.bestPot || st.bestBreakout;
        }

        function stepOne() {
            if (st.done) { return; }
            if (cueIndex < 0) {
                st.done = true;
                return;
            }
            if (st.stage === 'direct') {
                if (st.idx < direct.length) {
                    st.checked++;
                    accept(evaluateWuJinCandidate(sim, table, cueIndex, info, direct[st.idx++]));
                    if (st.bestPot && st.bestPot.stageClear && st.idx >= Math.min(direct.length, 4)) {
                        st.done = true;
                    } else if (st.bestPot && st.bestPot.score >= 11500 && st.idx >= Math.min(direct.length, 10)) {
                        st.refine = buildRefineCandidates(info, st.bestPot);
                        st.stage = 'refine';
                        st.idx = 0;
                    }
                    return;
                }
                if (st.bestPot && st.bestPot.score >= 10500) {
                    st.refine = buildRefineCandidates(info, st.bestPot);
                    st.stage = 'refine';
                    st.idx = 0;
                    return;
                }
                st.stage = trick.length ? 'trick' : (st.bestPot ? 'refine' : 'rescue');
                st.idx = 0;
                if (st.stage === 'refine') { st.refine = buildRefineCandidates(info, st.bestPot); }
                if (st.stage === 'rescue') { st.rescue = buildRescueCandidates(info); }
                return;
            }
            if (st.stage === 'trick') {
                if (st.idx < trick.length) {
                    st.checked++;
                    accept(evaluateWuJinCandidate(sim, table, cueIndex, info, trick[st.idx++]));
                    if (st.bestPot && st.bestPot.stageClear) {
                        st.done = true;
                    }
                    return;
                }
                if (st.bestPot) {
                    st.refine = buildRefineCandidates(info, st.bestPot);
                    st.stage = 'refine';
                    st.idx = 0;
                } else {
                    st.rescue = buildRescueCandidates(info);
                    st.stage = 'rescue';
                    st.idx = 0;
                }
                return;
            }
            if (st.stage === 'refine') {
                if (st.refine && st.idx < st.refine.length) {
                    st.checked++;
                    accept(evaluateWuJinCandidate(sim, table, cueIndex, info, st.refine[st.idx++]));
                    return;
                }
                st.done = true;
                return;
            }
            if (st.stage === 'rescue') {
                if (st.rescue && st.idx < st.rescue.length) {
                    st.checked++;
                    accept(evaluateWuJinCandidate(sim, table, cueIndex, info, st.rescue[st.idx++]));
                    if (st.bestPot && st.bestPot.stageClear) {
                        st.done = true;
                    }
                    return;
                }
                st.done = true;
            }
        }

        function finalize() {
            var best = pickBestOverall();
            if (best) {
                best.checked = st.checked;
                return best;
            }
            return {ok: false, error: '当前无尽球形未找到合法击球路线', checked: st.checked};
        }

        return {
            state: st,
            stepOne: stepOne,
            totalEstimate: totalEstimate,
            pickBestOverall: pickBestOverall,
            finalize: finalize
        };
    }

    function solveTurnSync(guide) {
        var info = inspectTurn(guide);
        if (!info.ready) {
            return {ok: false, error: info.reason || '当前不可击球'};
        }
        var search = createWuJinSearch(info);
        while (!search.state.done) {
            search.stepOne();
        }
        return search.finalize();
    }

    function solveAsync(guide, info, callbacks) {
        var search = createWuJinSearch(info);
        var cancelled = false;
        var timer = null;
        var batchSize = 4;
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
                    finish({ok: false, error: '无尽回合状态已变更'});
                    return;
                }
                var elapsed = nowMs() - startedAt;
                var st = search.state;
                if (elapsed > 4500 && st.bestPot) {
                    finish(search.finalize());
                    return;
                }
                var ops = 0;
                while (!st.done && ops < batchSize) {
                    search.stepOne();
                    ops++;
                }
                if (typeof callbacks.onProgress === 'function') {
                    callbacks.onProgress(st.checked, search.totalEstimate(), search.pickBestOverall());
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
                var checkNow = inspectTurn(guide);
                if (!checkNow.ready) {
                    finish({ok: false, error: checkNow.reason || '无尽回合已变更', rec: rec});
                    return;
                }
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
            finish({ok: false, error: check.reason || '无尽回合已变更'});
            return {cancel: function () {}};
        }
        var rules = check.ctx.rules;
        var pool = check.ctx.view && check.ctx.view.poolCanvas;
        var needCall = check.needNominate || !!(pool && pool.m_isCallingPockets) || !!(rules && rules.m_nominatePocket);
        var nomIdx = rec.nominatePocketIndex;
        if (needCall && (nomIdx === undefined || nomIdx < 0)) {
            nomIdx = firstUnlockedPocket(check.lockedPockets);
        }
        if (needCall && rules && typeof rules.nominatePocket === 'function' && rules.m_nominatePocketIndex !== nomIdx) {
            try { rules.nominatePocket(nomIdx); } catch (ignored) {}
            var nomDelay = (solver && typeof solver.scaleDelayByShotSpeed === 'function') ?
                solver.scaleDelayByShotSpeed(NOMINATE_DELAY_MS, 180) : NOMINATE_DELAY_MS;
            timer = root.setTimeout(fireAsync, nomDelay);
        } else {
            fireAsync();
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
        var info = inspectTurn(guide);
        if (!info.ready) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: info.reason || '当前不可击球'});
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
                        callbacks.onDone(res || {ok: false, error: '无尽算解失败'});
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
                    innerJob = null;
                }
            }
        };
    }

    function formatAction(res) {
        if (!res) { return ''; }
        if (!res.ok) { return res.error || '未找到方案'; }
        var solver = bs();
        var names = solver ? solver.POCKET_NAMES : ['左上', '上中', '右上', '右下', '下中', '左下'];
        if (res.isBreakout) {
            return '无尽解围：合规撞散球堆 · ' + res.powerPct + '%力';
        }
        var nums = [];
        for (var i = 0; i < (res.potted || []).length; i++) {
            nums.push(res.potted[i].number);
        }
        var pkName = (res.nominatePocketIndex >= 0 && names[res.nominatePocketIndex]) ?
            ('报袋[' + names[res.nominatePocketIndex] + '] · ') : '';
        var tag = res.clearsByBomb ? ' [炸弹清屏]' :
            (res.stageClear ? ' [本关清台]' :
                (res.shotType === 'bank' ? ' [翻袋]' :
                    (res.shotType === 'combo' ? ' [传球]' :
                        (res.shotType === 'kick' ? ' [解球]' : ''))));
        return '无尽：' + pkName + '进 ' + nums.join('/') + ' 号球 · ' + res.powerPct + '%力' + tag;
    }

    function scoreBuffItem(item, view) {
        if (!item) { return -9999; }
        var t = Number(item.type);
        var p = Number(item.parameter) || 0;
        var curPower = view && typeof view._curCuePower === 'number' ? view._curCuePower : 0;
        var powerCapped = curPower / 1.4 >= 980;
        var curLine = view && typeof view._curCueTipLine === 'number' ? view._curCueTipLine : 0;
        var lineCapped = curLine >= 2900;

        if (t === 3) { return 10000 + p * 500 + (item.isdouble ? 50 : 0); }
        if (t === 6) { return (powerCapped ? 50 : 6000) + p * 40; }
        if (t === 2) { return (powerCapped ? 50 : 5200) + p * 8; }
        if (t === 1) { return (lineCapped ? 30 : 3400) + p * 25; }
        if (t === 5) { return (lineCapped ? 30 : 2800) + p * 12; }
        if (t === 9) { return 1600; }
        if (t === 4) { return 900 + p; }
        return 200 + p;
    }

    function chooseBestBuff(list, view) {
        if (!Array.isArray(list) || !list.length) { return null; }
        var best = null;
        var bestScore = -1e9;
        for (var i = 0; i < list.length; i++) {
            var item = list[i];
            if (!item) { continue; }
            var sc = scoreBuffItem(item, view);
            if (!best || sc > bestScore) {
                bestScore = sc;
                best = item;
            }
        }
        return best;
    }

    var uiState = {
        stepKey: '',
        stepSeenAt: 0,
        cooldownUntil: 0,
        sawRun: false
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
        uiState.sawRun = false;
    }

    function clickBuffRenderer(selView, best) {
        if (selView && selView.list && typeof selView.list.numChildren === 'number') {
            for (var i = 0; i < selView.list.numChildren; i++) {
                var child = selView.list.getChildAt(i);
                if (child && child._data && child._data.id === best.id &&
                    typeof child.onbtnClick === 'function' && child.selectBtn) {
                    child.onbtnClick(child.selectBtn);
                    return true;
                }
            }
        }
        return false;
    }

    function stepUiFlow(options) {
        options = options || {};
        var autoWuJin = !!options.autoWuJin;
        var autoLoop = !!options.autoWuJinLoop;
        if (!autoWuJin && !autoLoop) {
            resetUiState();
            return null;
        }
        var mm = root.ModuleManager;
        if (!mm) { return null; }
        var wm = mm.wuJinModule;
        var now = nowMs();
        if (now < uiState.cooldownUntil) { return null; }

        if (wm && wm._wuJinGameView) {
            uiState.sawRun = true;
        }

        // 1. Buff selection modal inside a run (active when autoWuJin or autoLoop)
        if (wm && wm._daoJuSelect) {
            var selView = wm._daoJuSelect;
            if (noteUiStep('wujin-buff-select', now) >= 650) {
                var arr = selView._daoJuArr || (selView.list && selView.list.dataProvider && selView.list.dataProvider.source) || [];
                var best = chooseBestBuff(arr, wm._wuJinGameView);
                if (best) {
                    uiState.cooldownUntil = now + 900;
                    if (!clickBuffRenderer(selView, best)) {
                        if (root.MessageHelper && typeof root.MessageHelper.sendUserDaoJu === 'function') {
                            try { root.MessageHelper.sendUserDaoJu(best.id); } catch (ignored) {}
                        }
                        if (typeof wm.updateActiveBuff === 'function') {
                            try { wm.updateActiveBuff(best.id); } catch (ignored) {}
                        }
                        if (typeof wm.openDaoJuGet === 'function') {
                            try {
                                wm.openDaoJuGet([{
                                    id: best.id, img: best.img, name: best.name, type: best.type,
                                    parameter: best.parameter, isdouble: best.isdouble, des: best.des, count: 1
                                }]);
                            } catch (ignored) {}
                        }
                    }
                    return {action: 'buff-picked', buffId: best.id, buffType: best.type, message: '单人无尽：已自动选择增益'};
                }
            }
            return null;
        }

        // 2. Buff acquired confirmation modal
        if (wm && wm._daoJuGet) {
            var getView = wm._daoJuGet;
            if (noteUiStep('wujin-buff-get', now) >= 500) {
                uiState.cooldownUntil = now + 700;
                if (typeof getView.onBtnClick === 'function' && getView.sureBtn) {
                    try { getView.onBtnClick(getView.sureBtn); } catch (ignored) {}
                } else if (typeof getView.close === 'function') {
                    try { getView.close(); } catch (ignored) {}
                }
                return {action: 'buff-confirmed', message: '单人无尽：已确认增益，继续出杆...'};
            }
            return null;
        }

        if (!autoLoop) {
            return null;
        }

        // 3. Revive modal: skip spending coins/ads so WuJinGameResultView opens cleanly
        if (wm && wm._reviTimeView) {
            var reviView = wm._reviTimeView;
            if (noteUiStep('wujin-revive-skip', now) >= 700) {
                uiState.cooldownUntil = now + 1800;
                if (typeof reviView.close === 'function') {
                    try { reviView.close(); } catch (ignored) {}
                }
                return {action: 'revive-skipped', message: '单人无尽：已跳过复活，进入结算...'};
            }
            return null;
        }

        // 4. Post-run result modal
        if (wm && wm._winView) {
            var winView = wm._winView;
            var user = root.MainUser && root.MainUser.instance;
            var power = user && typeof user.power === 'number' ? Number(user.power) : 0;
            if (power < 20) {
                noteUiStep('wujin-low-power', now);
                return {action: 'paused-low-power', message: '单人无尽：体力不足 20，已暂停自动下一轮'};
            }
            if (noteUiStep('wujin-win-next', now) >= 900) {
                uiState.cooldownUntil = now + 2600;
                if (typeof winView.onBtnClick === 'function' && winView.nextBtn) {
                    try { winView.onBtnClick(winView.nextBtn); } catch (ignored) {}
                } else {
                    if (root.MessageHelper && typeof root.MessageHelper.sendWuJingEnter === 'function') {
                        try { root.MessageHelper.sendWuJingEnter(); } catch (ignored) {}
                    }
                    if (typeof winView.close === 'function') {
                        try { winView.close(); } catch (ignored) {}
                    }
                }
                return {action: 'next-run', message: '单人无尽：已结算，自动开始下一轮...'};
            }
            return null;
        }

        // 5. Close level-up modal if it popped after run
        if (mm.indexModule && root.IndexModule && root.IndexModule.LevelUP &&
            typeof mm.indexModule.closeWindow === 'function') {
            try { mm.indexModule.closeWindow(root.IndexModule.LevelUP); } catch (ignored) {}
        }

        // 6. Single-player menu view (DanJiSelectView) -> re-enter WuJin if stamina >= 20
        var danjiView = mm.danjiModule && mm.danjiModule.mainView;
        if (danjiView && (!wm || !wm._wuJinGameView)) {
            var u2 = root.MainUser && root.MainUser.instance;
            var p2 = u2 && typeof u2.power === 'number' ? Number(u2.power) : 0;
            if (p2 < 20) {
                noteUiStep('wujin-menu-low-power', now);
                return {action: 'paused-low-power', message: '单人无尽：体力不足 20，已暂停自动开局'};
            }
            if (noteUiStep('wujin-danji-enter', now) >= 900) {
                uiState.cooldownUntil = now + 3000;
                if (root.MessageHelper && typeof root.MessageHelper.sendWuJingEnter === 'function') {
                    try { root.MessageHelper.sendWuJingEnter(); } catch (ignored) {}
                }
                return {action: 'menu-enter', message: '单人无尽：已自动开始新一轮挑战...'};
            }
            return null;
        }

        uiState.stepKey = '';
        return null;
    }

    function clear() {
        resetUiState();
    }

    root.__poolGuideWuJinAuto = {
        inspectTurn: inspectTurn,
        turnSignature: turnSignature,
        solveTurnSync: solveTurnSync,
        runTurnAsync: runTurnAsync,
        nominateAndExecute: nominateAndExecute,
        formatAction: formatAction,
        chooseBestBuff: chooseBestBuff,
        stepUiFlow: stepUiFlow,
        evaluateWuJinCandidate: evaluateWuJinCandidate,
        clear: clear
    };
}(window));
