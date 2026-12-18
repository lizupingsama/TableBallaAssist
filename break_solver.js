/* Real-physics break and bounty 10x-pocket solver. ES5 for Android WebView. */
(function (root) {
    'use strict';

    var POCKET_NAMES = ['左上', '上中', '右上', '右下', '下中', '左下'];
    var MODE_LABELS = {
        wujin: '无尽',
        eight: '中八',
        lucky: '幸运球',
        nine: '九球',
        bounty: '赏金赛',
        snooker: '斯诺克',
        luckshoot: '幸运球',
        other: '通用'
    };
    var DT = 0.01;
    var MAX_STEPS = 1600;
    var MAX_LAG_STEPS = 3000;
    var overlays = [];
    var SHOT_SPEED_FACTORS = {slow: 1.0, medium: 1.2, fast: 1.4};
    var shotSpeedMode = 'slow';

    function normalizeShotSpeed(mode) {
        return (mode === 'medium' || mode === 'fast') ? mode : 'slow';
    }

    function setShotSpeedMode(mode) {
        shotSpeedMode = normalizeShotSpeed(mode);
        return shotSpeedMode;
    }

    function getShotSpeedMode() {
        return shotSpeedMode;
    }

    function getShotSpeedFactor() {
        return SHOT_SPEED_FACTORS[shotSpeedMode] || 1.0;
    }

    function scaleDelayByShotSpeed(ms, minMs) {
        var factor = getShotSpeedFactor();
        if (!(ms > 0) || factor <= 1.0001) { return ms; }
        var floor = minMs !== undefined ? minMs : 16;
        return Math.max(floor, Math.round(ms / factor));
    }

    function truncate(value) {
        if (!isFinite(value)) { return 0; }
        if (root.PoolCanvas && typeof root.PoolCanvas.truncateNumber === 'function') {
            return root.PoolCanvas.truncateNumber(value);
        }
        return Math.floor(value * 1000000) / 1000000;
    }

    function readMaxSpin() {
        var sp = Number(root.PoolMath && root.PoolMath.CUE_PROPERTIES_SPIN);
        if (isFinite(sp) && sp > 0) { return Math.min(1, sp); }
        return 1;
    }

    function clampSpin(val, maxSpin) {
        var lim = (isFinite(maxSpin) && maxSpin > 0) ? Math.min(1, maxSpin) : readMaxSpin();
        return Math.max(-lim, Math.min(lim, Number(val) || 0));
    }

    function available() {
        return !!(root.TableTest && root.Table && typeof root.Table.calculateShot === 'function' &&
            root.PoolMath && typeof root.PoolMath.tableBallFriction === 'function');
    }

    function isClass(object, name) {
        return !!(object && root.egret && typeof root.egret.is === 'function' && root.egret.is(object, name));
    }

    function getView(guide) {
        var cue = guide && guide.visualCue;
        return (guide && guide._gameView) || (cue && cue._gameView) || null;
    }

    function getRules(guide) {
        var view = getView(guide);
        if (!view) { return null; }
        return view.rule || (view.poolCanvas && view.poolCanvas.rules) || null;
    }

    function readPocketMuls(guide) {
        var view = getView(guide);
        var raw = null;
        if (view) {
            if (view.mulView && Array.isArray(view.mulView.pocketsMulArr)) {
                raw = view.mulView.pocketsMulArr;
            } else if (view._pocketMulView && Array.isArray(view._pocketMulView.pocketsMulArr)) {
                raw = view._pocketMulView.pocketsMulArr;
            }
        }
        if ((!raw || !raw.length) && root.GameModel && root.GameModel.instance &&
            Array.isArray(root.GameModel.instance.pocketMuls)) {
            raw = root.GameModel.instance.pocketMuls;
        }
        if (!raw || !raw.length) { return null; }
        var result = [];
        for (var i = 0; i < raw.length; i++) {
            var val = Number(raw[i]);
            result.push(isFinite(val) && val > 0 ? val : 1);
        }
        return result;
    }

    function findBestMultiplierPocket(muls) {
        if (!muls || !muls.length) { return {index: -1, mul: 1}; }
        var bestIdx = -1;
        var bestMul = 1;
        for (var i = 0; i < muls.length; i++) {
            var m = Number(muls[i]);
            if (isFinite(m) && m > bestMul) {
                bestMul = m;
                bestIdx = i;
            }
        }
        if (bestIdx < 0) { return {index: -1, mul: 1}; }
        return {index: bestIdx, mul: bestMul};
    }

    function detectContext(guide) {
        var table = guide && guide.m_cTable;
        var cue = guide && (typeof guide.getCueBall === 'function' ? guide.getCueBall() : table && table.cueBall);
        var view = getView(guide);
        var rules = getRules(guide);
        var gt = root.BaseDef && root.BaseDef.gameType;
        var GT = root.GameType || {};
        var muls = readPocketMuls(guide);
        var mode = 'other';

        if ((GT.LUCK_SHOOT !== undefined && gt === GT.LUCK_SHOOT) ||
            (GT.LUCK_isInfinite !== undefined && gt === GT.LUCK_isInfinite) ||
            isClass(rules, 'LuckBallRules') ||
            (rules && rules.constructor && rules.constructor.name === 'LuckBallRules')) {
            mode = 'luckshoot';
        } else if ((typeof GT.isWUJing === 'function' && GT.isWUJing(gt)) ||
            (GT.BALL_8_WUJIN !== undefined && gt === GT.BALL_8_WUJIN) ||
            isClass(rules, 'RulesWuJin') ||
            (rules && rules.constructor && rules.constructor.name === 'RulesWuJin')) {
            mode = 'wujin';
        } else if ((GT.BALL_8_QIANGFEN !== undefined && gt === GT.BALL_8_QIANGFEN) ||
            isClass(rules, 'RulesQiangFen') || (muls && muls.length === 6)) {
            mode = 'bounty';
        } else if ((typeof GT.is9Ball === 'function' && GT.is9Ball(gt)) ||
            (GT.BALL_9 !== undefined && (gt === GT.BALL_9 || gt === GT.RANK_BALL_9 || gt === GT.BALL_9_PRIVATE)) ||
            isClass(rules, 'Rules9Ball') ||
            (rules && rules.constructor && rules.constructor.name === 'Rules9Ball')) {
            mode = 'nine';
        } else if ((typeof GT.isTSBall === 'function' && GT.isTSBall(gt)) ||
            (GT.BALL_NEW !== undefined && (gt === GT.BALL_NEW || gt === GT.RANK_BALL_TS || gt === GT.BALL_TS_PRIVATE)) ||
            isClass(rules, 'RulesNewPlay')) {
            mode = 'lucky';
        } else if ((typeof GT.isSnk === 'function' && GT.isSnk(gt)) ||
            (GT.SNK !== undefined && (gt === GT.SNK || gt === GT.RANK_BALL_SNK || gt === GT.SNK_PRIVATE ||
                gt === GT.SNK_CLUB || gt === GT.DJS_SNK || gt === GT.SNK_Practice || gt === GT.SNK_XIANShi)) ||
            isClass(rules, 'RulesSnk') || isClass(rules, 'RulesSnkLianXi') || isClass(rules, 'RulesSnkXianShi') ||
            (rules && rules.constructor && /^RulesSnk/.test(rules.constructor.name))) {
            mode = 'snooker';
        } else if ((typeof GT.is8Ball === 'function' && GT.is8Ball(gt)) ||
            (GT.BALL_8 !== undefined && (gt === GT.BALL_8 || gt === GT.RANK_BALL_8 || gt === GT.BALL_8_PRIVATE ||
                gt === GT.BALL_8_CLUB || gt === GT.BALL_8_Practice || gt === GT.BALL_8_AI)) ||
            isClass(rules, 'Rules8Ball')) {
            mode = 'eight';
        }

        var isBreak = false;
        if (rules && typeof rules.isInBreak === 'function') {
            isBreak = !!rules.isInBreak();
        } else if (rules && typeof rules.STATE_BREAK === 'number' && rules.m_nState !== undefined) {
            isBreak = rules.m_nState === rules.STATE_BREAK;
        }

        var maxPower = Number(root.PoolMath && root.PoolMath.CUE_PROPERTIES_MAX_POWER);
        if (!isFinite(maxPower) || maxPower <= 0) { maxPower = 350; }
        var maxSpin = readMaxSpin();

        return {
            mode: mode,
            modeLabel: MODE_LABELS[mode] || '通用',
            isBreak: isBreak,
            table: table,
            cue: cue,
            view: view,
            rules: rules,
            cueMovable: !!(cue && cue.movable === true),
            maxPower: maxPower,
            maxSpin: maxSpin,
            pocketMuls: muls,
            targetPocket: findBestMultiplierPocket(muls)
        };
    }

    function syncClonedBallMasses(sim, srcBalls) {
        if (!sim || !sim.m_cBalls || !srcBalls) { return; }
        for (var i = 0; i < srcBalls.length && i < sim.m_cBalls.length; i++) {
            var src = srcBalls[i];
            if (src && sim.m_cBalls[i] && isFinite(src.mass) && src.mass > 0) {
                sim.m_cBalls[i].mass = src.mass;
            }
        }
    }

    function buildSimulator(table) {
        var sim = new root.TableTest();
        var props = table.m_cTableProperties;
        var bounds = table.m_cTableCollisionBounds;
        var length = (props && props.length) || (bounds.right - bounds.left);
        var width = (props && props.width) || (bounds.bottom - bounds.top);
        sim.init(props.pocketRadius, table.m_cTableShape, props.pockets, length, width, !!table._isLevelGame);
        sim.m_cTableCollisionBounds = bounds;
        sim.rotateBalls = function (dt) {
            var spinning = false;
            for (var i = 0; i < this.m_cBalls.length; i++) {
                var ball = this.m_cBalls[i];
                if (ball.onTable) {
                    spinning = spinning || ball.spin.x !== 0 || ball.spin.y !== 0 || ball.spin.z !== 0;
                    root.PoolMath.tableBallFriction(ball, dt);
                }
            }
            return spinning;
        };
        // Guard private simulator against IEEE-754 near-zero collision stalls inside TableTest.process.
        var origProcess = sim.process;
        var origFind = sim.findFirstCollision;
        var origReset = sim.resetBalls;
        var subSteps = 0;
        var stalledFrames = 0;
        sim.resetBalls = function () {
            stalledFrames = 0;
            return origReset.apply(this, arguments);
        };
        sim.findFirstCollision = function (dt) {
            if (++subSteps > 80) { return null; }
            return origFind.call(this, dt);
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

    function clampCuePosition(table, cue, x, y) {
        var r = cue ? cue.radius : 3.53;
        var wallMargin = r + 1.0;
        var rb = table.respotBounds;
        var isSnkDZone = !!(rb && ((root.BaseDef && root.BaseDef.isSnk) || (rb.height === 0 && rb.width > 0 && rb.x < 0)));
        if (isSnkDZone) {
            var dx = Number(rb.x) || 0;
            var dy = Number(rb.y) || 0;
            var rad = Math.max(0.5, (Number(rb.width) || 23.6) - 0.05);
            function fitDZone(px, py) {
                var cx = px;
                var cy = py;
                if (cx > dx) {
                    cx = dx;
                    if (cy > dy + rad) { cy = dy + rad; }
                    if (cy < dy - rad) { cy = dy - rad; }
                } else {
                    var ox = cx - dx;
                    var oy = cy - dy;
                    var distSq = ox * ox + oy * oy;
                    if (distSq > rad * rad) {
                        var ang = Math.atan2(oy, ox);
                        cx = Math.min(dx, dx + Math.cos(ang) * rad);
                        cy = dy + Math.sin(ang) * rad;
                    }
                }
                return {x: cx, y: cy};
            }
            function dZoneFree(px, py) {
                if (px > dx + 1e-6) { return false; }
                var ox = px - dx;
                var oy = py - dy;
                if (ox * ox + oy * oy > rad * rad + 1e-6) { return false; }
                var balls = table.m_cBalls || [];
                var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
                for (var i = 0; i < balls.length; i++) {
                    var ob = balls[i];
                    if (!ob || ob === cue || ob.state !== inPlay) { continue; }
                    var minD = r + (ob.radius || r) + 0.08;
                    var bx = px - ob.position.x;
                    var by = py - ob.position.y;
                    if (bx * bx + by * by < minD * minD) { return false; }
                }
                return true;
            }
            var pt = fitDZone(x, y);
            if (dZoneFree(pt.x, pt.y)) { return pt; }
            var bestPt = pt;
            var bestDist = Infinity;
            var stepR = Math.max(1.5, rad / 6);
            for (var rx = 0; rx <= rad + 0.01; rx += stepR) {
                var sx = dx - rx;
                var maxH = Math.sqrt(Math.max(0, rad * rad - rx * rx));
                var stepY = Math.max(1.5, maxH / 5);
                for (var sy = dy - maxH; sy <= dy + maxH + 0.01; sy += stepY) {
                    var cand = fitDZone(sx, sy);
                    if (!dZoneFree(cand.x, cand.y)) { continue; }
                    var dSq = (cand.x - pt.x) * (cand.x - pt.x) + (cand.y - pt.y) * (cand.y - pt.y);
                    if (dSq < bestDist) {
                        bestDist = dSq;
                        bestPt = cand;
                    }
                }
            }
            return bestPt;
        }
        var rightMargin = rb ? (r + 0.05) : wallMargin;
        var b = rb || table.m_cTableCollisionBounds;
        if (!b) { return {x: x, y: y}; }
        var left = (b.left !== undefined ? b.left : b.x) + wallMargin;
        var right = (b.right !== undefined ? b.right : (b.x + b.width)) - rightMargin;
        var top = (b.top !== undefined ? b.top : b.y) + wallMargin;
        var bottom = (b.bottom !== undefined ? b.bottom : (b.y + b.height)) - wallMargin;
        if (left > right) { left = right = (left + right) / 2; }
        if (top > bottom) { top = bottom = (top + bottom) / 2; }
        return {
            x: Math.max(left, Math.min(right, x)),
            y: Math.max(top, Math.min(bottom, y))
        };
    }

    function onPlayTable(ball, cue) {
        if (!ball || ball === cue || ball.number <= 0) { return false; }
        if (root.LogicalBall) {
            if (ball.state !== root.LogicalBall.nSTATE_IN_PLAY) { return false; }
            if (ball.classification === root.LogicalBall.BALL_CLASSIFICATION_VIRTUAL) { return false; }
        }
        return true;
    }

    function findRackApex(table, cue) {
        var best = null;
        var balls = table.m_cBalls || [];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!onPlayTable(b, cue)) { continue; }
            if (!best || b.position.x < best.position.x) { best = b; }
        }
        if (best) {
            return {x: best.position.x, y: best.position.y, r: best.radius || 3.53};
        }
        return {x: 63.5, y: 0, r: cue ? cue.radius : 3.53};
    }

    function findBallByNumber(table, cue, num) {
        var balls = table.m_cBalls || [];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (onPlayTable(b, cue) && b.number === num) { return b; }
        }
        return null;
    }

    function pushUniqueCandidate(list, seen, cand) {
        var key = [
            Math.round(cand.cueX * 10),
            Math.round(cand.cueY * 10),
            Math.round(cand.angle * 10000),
            Math.round(cand.power),
            Math.round(cand.englishX * 10),
            Math.round(cand.englishY * 10)
        ].join('|');
        if (seen[key]) { return; }
        seen[key] = true;
        list.push(cand);
    }

    function makeBreakAimCandidate(table, cue, cx, cy, ax, ay, power, ex, ey, moveCue, maxSpin, aimOffsetY) {
        var pos = clampCuePosition(table, cue, cx, cy);
        var tx = truncate(pos.x);
        var ty = truncate(pos.y);
        var angle = truncate(Math.atan2(ay - ty, ax - tx));
        return {
            cueX: tx,
            cueY: ty,
            moveCue: !!moveCue,
            angle: angle,
            power: power,
            englishX: truncate(clampSpin(ex, maxSpin)),
            englishY: truncate(clampSpin(ey, maxSpin)),
            aimOffsetY: isFinite(aimOffsetY) ? aimOffsetY : 0
        };
    }

    function addBreakAim(list, seen, table, cue, cx, cy, ax, ay, power, ex, ey, moveCue, maxSpin, aimOffsetY) {
        pushUniqueCandidate(
            list,
            seen,
            makeBreakAimCandidate(table, cue, cx, cy, ax, ay, power, ex, ey, moveCue, maxSpin, aimOffsetY)
        );
    }

    function buildNineGoldenSeedCandidates(ctx) {
        var list = [];
        var seen = {};
        var table = ctx.table;
        var cue = ctx.cue;
        var maxP = ctx.maxPower;
        var ms = isFinite(ctx.maxSpin) && ctx.maxSpin > 0 ? Math.min(1, ctx.maxSpin) : readMaxSpin();
        var apex = findRackApex(table, cue);
        var one = findBallByNumber(table, cue, 1);
        var nine = findBallByNumber(table, cue, 9);
        var tx = one ? one.position.x : apex.x;
        var ty = one ? one.position.y : apex.y;
        var r = (one && one.radius) || apex.r || 3.53;
        var headX = (table.m_cTableProperties && table.m_cTableProperties.headSpot) ?
            table.m_cTableProperties.headSpot.x : cue.position.x;
        var canMove = ctx.cueMovable;
        var baseX = canMove ? headX : cue.position.x;
        var bounds = table.m_cTableCollisionBounds;
        var halfW = bounds ? (bounds.bottom - bounds.top) / 2 : 61.5;
        var maxY = Math.max(10, halfW - r - 1.2);
        var pFull = maxP;
        var p88 = Math.max(80, Math.min(maxP, Math.round(maxP * 0.88)));
        var p78 = Math.max(80, Math.min(maxP, Math.round(maxP * 0.78)));
        var p650 = maxP > 680 ? 650 : Math.max(80, Math.min(maxP, Math.round(maxP * 0.92)));
        var p900 = maxP > 920 ? 900 : pFull;

        if (canMove) {
            var r54 = Math.min(maxY, 54);
            var r52 = Math.min(maxY, 52);
            var r48 = Math.min(maxY, 48);
            var r44 = Math.min(maxY, 44);
            // Ranked by empirical Golden 9 hit rate across 246x123 and 254x127 tables
            var setups = [
                [baseX, -15, 0.90, pFull, 0, ms], [baseX, 15, -0.90, pFull, 0, ms],
                [baseX, -16, 0.80, pFull, 0, 0],  [baseX, 16, -0.80, pFull, 0, 0],
                [baseX, -r52, 0.55, pFull, 0, 0], [baseX, r52, -0.55, pFull, 0, 0],
                [baseX, -r48, 0.42, pFull, 0, 0], [baseX, r48, -0.42, pFull, 0, 0],
                [baseX, -r54, 1.25, pFull, 0, 0], [baseX, r54, -1.25, pFull, 0, 0],
                [baseX, -r54, 0.28, pFull, 0, 0], [baseX, r54, -0.28, pFull, 0, 0],
                [baseX - 26, -r52, 1.00, pFull, 0, 0], [baseX - 26, r52, -1.00, pFull, 0, 0],
                [baseX - 26, -r52, 0.35, pFull, 0, 0], [baseX - 26, r52, -0.35, pFull, 0, 0],
                [baseX, -r44, 0.95, pFull, 0, -ms], [baseX, r44, -0.95, pFull, 0, -ms],
                [baseX, -30, 0.42, pFull, 0, 0],  [baseX, 30, -0.42, pFull, 0, 0],
                [baseX, -15, 0.42, pFull, 0, 0],  [baseX, 15, -0.42, pFull, 0, 0],
                [baseX, 0, 0, pFull, 0, 0],       [baseX, 0, 0, pFull, 0, -ms],
                [baseX - 46, -r52, 0.35, pFull, 0, 0], [baseX - 46, r52, -0.35, pFull, 0, 0],
                // Power sweet-spot seeds (crucial for 700-1000 power cues)
                [baseX, -r48, 0.42, p650, 0, 0],  [baseX, r48, -0.42, p650, 0, 0],
                [baseX, -15, 0.90, p650, 0, ms],  [baseX, 15, -0.90, p650, 0, ms],
                [baseX, -r52, 0.55, p88, 0, 0],   [baseX, r52, -0.55, p88, 0, 0],
                [baseX, -32, 0.72, p78, 0, 0],    [baseX, 32, -0.72, p78, 0, 0]
            ];
            if (p900 < pFull) {
                setups.push([baseX, -15, 0.90, p900, 0, ms]);
                setups.push([baseX, 15, -0.90, p900, 0, ms]);
                setups.push([baseX, -r48, 0.42, p900, 0, 0]);
                setups.push([baseX, r48, -0.42, p900, 0, 0]);
            }
            for (var s = 0; s < setups.length; s++) {
                var st = setups[s];
                var offY = st[2] * r;
                addBreakAim(list, seen, table, cue, st[0], st[1], tx, ty + offY, st[3], st[4], st[5], true, ms, offY);
            }
            return list;
        }

        // Fixed cue ball (movable === false): test direct aim first, then 1->9 combo & fine offset sweep
        var cyFixed = cue.position.y;
        addBreakAim(list, seen, table, cue, baseX, cyFixed, tx, ty, pFull, 0, 0, false, ms, 0);
        if (one && nine && table.m_cTableProperties && table.m_cTableProperties.pockets) {
            var pks = table.m_cTableProperties.pockets;
            for (var pk = 0; pk < pks.length; pk++) {
                var pdx = pks[pk].x - nine.position.x;
                var pdy = pks[pk].y - nine.position.y;
                var pLen = Math.sqrt(pdx * pdx + pdy * pdy);
                if (pLen < 0.01) { continue; }
                var g9x = nine.position.x - (pdx / pLen) * (2 * r);
                var g9y = nine.position.y - (pdy / pLen) * (2 * r);
                var d1x = g9x - tx;
                var d1y = g9y - ty;
                var d1Len = Math.sqrt(d1x * d1x + d1y * d1y);
                if (d1Len > 0.01 && d1Len < 6 * r) {
                    var ghost1x = tx - (d1x / d1Len) * (2 * r);
                    var ghost1y = ty - (d1y / d1Len) * (2 * r);
                    addBreakAim(list, seen, table, cue, baseX, cyFixed, ghost1x, ghost1y, pFull, 0, 0, false, ms, ghost1y - ty);
                }
            }
        }
        var fixedOffsets = [0.28, -0.28, 0.52, -0.52, 0.80, -0.80, 1.05, -1.05, 1.30, -1.30];
        for (var f = 0; f < fixedOffsets.length; f++) {
            var fOff = fixedOffsets[f] * r;
            addBreakAim(list, seen, table, cue, baseX, cyFixed, tx, ty + fOff, pFull, 0, 0, false, ms, fOff);
        }
        var spinOffsets = [0, 0.45, -0.45, 0.90, -0.90];
        for (var sf = 0; sf < spinOffsets.length; sf++) {
            var sOff = spinOffsets[sf] * r;
            addBreakAim(list, seen, table, cue, baseX, cyFixed, tx, ty + sOff, pFull, 0, ms, false, ms, sOff);
            addBreakAim(list, seen, table, cue, baseX, cyFixed, tx, ty + sOff, p88, 0, 0, false, ms, sOff);
            addBreakAim(list, seen, table, cue, baseX, cyFixed, tx, ty + sOff, pFull, 0, -ms, false, ms, sOff);
        }
        return list;
    }

    function buildBreakCandidates(ctx) {
        var list = [];
        var seen = {};
        var table = ctx.table;
        var cue = ctx.cue;
        var maxP = ctx.maxPower;
        var ms = isFinite(ctx.maxSpin) && ctx.maxSpin > 0 ? Math.min(1, ctx.maxSpin) : readMaxSpin();
        var apex = findRackApex(table, cue);
        var r = apex.r;
        var s3 = Math.sqrt(3);
        var headX = (table.m_cTableProperties && table.m_cTableProperties.headSpot) ?
            table.m_cTableProperties.headSpot.x : cue.position.x;
        var canMove = ctx.cueMovable;
        var baseX = canMove ? headX : cue.position.x;
        var bounds = table.m_cTableCollisionBounds;
        var halfW = bounds ? (bounds.bottom - bounds.top) / 2 : 61.5;
        var leftEdge = bounds ? (bounds.left !== undefined ? bounds.left : bounds.x) : -123;
        var maxY = Math.max(10, halfW - r - 1.2);
        var pFull = maxP;
        var p92 = Math.max(80, Math.min(maxP, Math.round(maxP * 0.92)));
        var p85 = Math.max(80, Math.min(maxP, Math.round(maxP * 0.85)));
        var p75 = Math.max(80, Math.min(maxP, Math.round(maxP * 0.75)));
        var p500 = Math.max(80, Math.min(maxP, 500));

        if (ctx.mode === 'nine') {
            return buildNineGoldenSeedCandidates(ctx);
        }

        if (ctx.mode === 'lucky') {
            var y1 = Math.min(maxY, 52.1);
            var yRail = maxY;
            var luckySetups = canMove ? [
                [-y1, apex.x, apex.y - r, 0, ms, pFull], [y1, apex.x, apex.y + r, 0, ms, pFull],
                [-y1, apex.x + s3 * r, apex.y - 2 * r, 0, ms, p75], [y1, apex.x + s3 * r, apex.y + 2 * r, 0, ms, p75],
                [-yRail, apex.x + s3 * r, apex.y - 2 * r, 0, ms, pFull], [yRail, apex.x + s3 * r, apex.y + 2 * r, 0, ms, pFull],
                [-y1, apex.x + s3 * r, apex.y - r, 0, 0, pFull], [y1, apex.x + s3 * r, apex.y + r, 0, 0, pFull],
                [-y1, apex.x + s3 * r, apex.y + 2 * r, 0, 0, p75], [y1, apex.x + s3 * r, apex.y - 2 * r, 0, 0, p75],
                [0, apex.x + s3 * r, apex.y - 2 * r, 0, 0, p500], [0, apex.x + s3 * r, apex.y + 2 * r, 0, 0, p500],
                [-yRail, apex.x, apex.y, 0, 0, p500], [yRail, apex.x, apex.y, 0, 0, p500],
                [-29, apex.x, apex.y + r, 0, 0, p85], [29, apex.x, apex.y - r, 0, 0, p85],
                [0, apex.x, apex.y, 0, 0, pFull], [0, apex.x, apex.y - r, 0, ms, pFull]
            ] : [
                [cue.position.y, apex.x, apex.y - r, 0, ms, pFull], [cue.position.y, apex.x, apex.y + r, 0, ms, pFull],
                [cue.position.y, apex.x + s3 * r, apex.y - 2 * r, 0, 0, p75], [cue.position.y, apex.x + s3 * r, apex.y + 2 * r, 0, 0, p75],
                [cue.position.y, apex.x, apex.y, 0, 0, pFull], [cue.position.y, apex.x, apex.y, 0, ms, p85]
            ];
            for (var lk = 0; lk < luckySetups.length; lk++) {
                var lc = luckySetups[lk];
                addBreakAim(list, seen, table, cue, baseX, lc[0], lc[1], lc[2], lc[5], lc[3], lc[4], canMove, ms);
            }
            return list;
        }

        if (ctx.mode === 'bounty') {
            var yList = canMove ? [0, -43, 43, -29, 29, -51, 51, -15, 15] : [cue.position.y];
            var targets = [
                [apex.x, apex.y],
                [apex.x, apex.y - r],
                [apex.x, apex.y + r],
                [apex.x + s3 * r, apex.y - r],
                [apex.x + s3 * r, apex.y + r],
                [apex.x + s3 * r, apex.y - 2 * r],
                [apex.x + s3 * r, apex.y + 2 * r]
            ];
            var spins = [[0, 0], [0, ms]];
            var powers = [pFull, p85];
            for (var bi = 0; bi < yList.length; bi++) {
                for (var bt = 0; bt < targets.length; bt++) {
                    for (var bs = 0; bs < spins.length; bs++) {
                        for (var bp = 0; bp < powers.length; bp++) {
                            if (list.length >= 64) { break; }
                            addBreakAim(list, seen, table, cue, baseX, yList[bi],
                                targets[bt][0], targets[bt][1], powers[bp], spins[bs][0], spins[bs][1], canMove, ms);
                        }
                    }
                }
            }
            return list;
        }

        // Default: eight-ball (中八) - Apex-clearing 2nd-ball power smashes & head-ball drives
        var secX = apex.x + s3 * r;
        var y51 = Math.min(maxY, 50.9);
        var y42 = Math.min(maxY, 42);
        var y29 = Math.min(maxY, 29);
        var eightSetups = canMove ? [
            // Tier 1: Apex-clearing 2nd-row ball smashes (explodes rack core: inRackBox 0..2, avgSpread 85..100+)
            [baseX, -maxY, secX, apex.y - 2.10 * r, 0, ms, pFull],
            [baseX, maxY, secX, apex.y + 2.10 * r, 0, ms, pFull],
            [baseX, -y51, secX, apex.y - 1.78 * r, 0, ms, pFull],
            [baseX, y51, secX, apex.y + 1.78 * r, 0, ms, pFull],
            [baseX, -y42, secX, apex.y - 1.95 * r, 0, ms, pFull],
            [baseX, y42, secX, apex.y + 1.95 * r, 0, ms, pFull],
            [baseX, -maxY, secX, apex.y - 1.62 * r, 0, 0, pFull],
            [baseX, maxY, secX, apex.y + 1.62 * r, 0, 0, pFull],
            [baseX, -y29, secX, apex.y - 2.10 * r, 0, 0, pFull],
            [baseX, y29, secX, apex.y + 2.10 * r, 0, 0, pFull],
            [baseX, -y42, secX, apex.y - 1.78 * r, 0, -ms, pFull],
            [baseX, y42, secX, apex.y + 1.78 * r, 0, -ms, pFull],
            [baseX, -maxY, secX, apex.y - 1.95 * r, 0, 0, pFull],
            [baseX, maxY, secX, apex.y + 1.95 * r, 0, 0, pFull],
            // Tier 2: Square & micro-cut head-ball power drives (reliable fallback for low-power cues)
            [baseX, 0, apex.x, apex.y, 0, -ms, pFull],
            [baseX, 0, apex.x, apex.y, 0, 0.35 * ms, pFull],
            [baseX, -8, apex.x, apex.y - 0.10 * r, 0, -0.85 * ms, pFull],
            [baseX, 8, apex.x, apex.y + 0.10 * r, 0, -0.85 * ms, pFull],
            [baseX, -15, apex.x, apex.y - 0.18 * r, 0, 0, pFull],
            [baseX, 15, apex.x, apex.y + 0.18 * r, 0, 0, pFull]
        ] : [
            [cue.position.x, cue.position.y, apex.x, apex.y, 0, -ms, pFull],
            [cue.position.x, cue.position.y, apex.x, apex.y, 0, 0.35 * ms, pFull],
            [cue.position.x, cue.position.y, apex.x, apex.y - 0.12 * r, 0, -ms, pFull],
            [cue.position.x, cue.position.y, apex.x, apex.y + 0.12 * r, 0, -ms, pFull],
            [cue.position.x, cue.position.y, apex.x, apex.y - 0.24 * r, 0, 0, pFull],
            [cue.position.x, cue.position.y, apex.x, apex.y + 0.24 * r, 0, 0, pFull],
            [cue.position.x, cue.position.y, secX, apex.y - 1.95 * r, 0, ms, pFull],
            [cue.position.x, cue.position.y, secX, apex.y + 1.95 * r, 0, ms, pFull],
            [cue.position.x, cue.position.y, secX, apex.y - 1.75 * r, 0, 0, pFull],
            [cue.position.x, cue.position.y, secX, apex.y + 1.75 * r, 0, 0, pFull],
            [cue.position.x, cue.position.y, apex.x, apex.y, 0, 0, p92],
            [cue.position.x, cue.position.y, apex.x, apex.y, 0, ms, pFull]
        ];
        for (var e = 0; e < eightSetups.length; e++) {
            var es = eightSetups[e];
            addBreakAim(list, seen, table, cue, es[0], es[1], es[2], es[3], es[6], es[4], es[5], canMove, ms);
        }
        return list;
    }

    function buildMidgameBountyCandidates(ctx) {
        var list = [];
        var seen = {};
        var table = ctx.table;
        var cue = ctx.cue;
        var props = table.m_cTableProperties;
        var bounds = table.m_cTableCollisionBounds;
        if (!props || !props.pockets || !bounds) { return list; }
        var pkIdx = ctx.targetPocket.index;
        if (pkIdx < 0 || pkIdx >= props.pockets.length) { return list; }
        var pocket = props.pockets[pkIdx];
        var aimTarget = pocket;
        if (props.pocketAimPoints && props.pocketAimPoints[pkIdx]) {
            aimTarget = props.pocketAimPoints[pkIdx];
        } else {
            var pRad = props.pocketRadius || 8;
            var dRad = Math.SQRT1_2 * pRad;
            if (pkIdx === 0) { aimTarget = {x: pocket.x + dRad, y: pocket.y + dRad}; }
            else if (pkIdx === 1) { aimTarget = {x: pocket.x, y: pocket.y + pRad}; }
            else if (pkIdx === 2) { aimTarget = {x: pocket.x - dRad, y: pocket.y + dRad}; }
            else if (pkIdx === 3) { aimTarget = {x: pocket.x - dRad, y: pocket.y - dRad}; }
            else if (pkIdx === 4) { aimTarget = {x: pocket.x, y: pocket.y - pRad}; }
            else if (pkIdx === 5) { aimTarget = {x: pocket.x + dRad, y: pocket.y - dRad}; }
        }
        var balls = [];
        var all = table.m_cBalls || [];
        for (var i = 0; i < all.length; i++) {
            if (onPlayTable(all[i], cue)) { balls.push(all[i]); }
        }
        balls.sort(function (a, b) { return b.number - a.number; });

        var cueX = cue.position.x;
        var cueY = cue.position.y;
        var cueR = cue.radius || 3.53;
        var maxP = ctx.maxPower;
        var pHigh = maxP;
        var pMid = Math.max(80, Math.min(maxP, Math.round(maxP * 0.72)));
        var pSoft = Math.max(60, Math.min(maxP, Math.round(maxP * 0.5)));

        // Mirror pockets for 1-bank shots into the 10x pocket.
        var wallL = bounds.left + cueR;
        var wallR = bounds.right - cueR;
        var wallT = bounds.top + cueR;
        var wallB = bounds.bottom - cueR;
        var mirrors = [
            {x: pocket.x, y: 2 * wallT - pocket.y},
            {x: pocket.x, y: 2 * wallB - pocket.y},
            {x: 2 * wallL - pocket.x, y: pocket.y},
            {x: 2 * wallR - pocket.x, y: pocket.y}
        ];

        function addGhost(ball, targetPt, power, ex, ey, angleDelta) {
            if (list.length >= 72) { return; }
            var dx = targetPt.x - ball.position.x;
            var dy = targetPt.y - ball.position.y;
            var dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 0.001) { return; }
            var sep = cueR + (ball.radius || cueR);
            var gx = ball.position.x - (dx / dist) * sep;
            var gy = ball.position.y - (dy / dist) * sep;
            var ang = Math.atan2(gy - cueY, gx - cueX) + (angleDelta || 0);
            pushUniqueCandidate(list, seen, {
                cueX: cueX,
                cueY: cueY,
                moveCue: false,
                angle: ang,
                power: power,
                englishX: ex,
                englishY: ey
            });
        }

        // Priority 1: direct cut shots toward pocket mouth aim point + micro angle tweaks
        for (var b = 0; b < balls.length && list.length < 52; b++) {
            var ball = balls[b];
            addGhost(ball, aimTarget, pMid, 0, 0, 0);
            addGhost(ball, aimTarget, pHigh, 0, 0, 0);
            addGhost(ball, aimTarget, pMid, 0, 0.7, 0);
            addGhost(ball, aimTarget, pSoft, 0, 0, 0);
            addGhost(ball, pocket, pMid, 0, 0, 0);
            addGhost(ball, aimTarget, pMid, 0, 0, 0.025);
            addGhost(ball, aimTarget, pMid, 0, 0, -0.025);
        }
        // Priority 2: 1-bank mirror shots into the 10x pocket
        for (var b2 = 0; b2 < balls.length && list.length < 72; b2++) {
            for (var m = 0; m < mirrors.length && list.length < 72; m++) {
                addGhost(balls[b2], mirrors[m], pHigh, 0, 0, 0);
            }
        }
        return list;
    }

    function resolvePocketIndex(table, collision, ball) {
        var pockets = table.m_cTableProperties && table.m_cTableProperties.pockets;
        if (pockets && pockets.length && ball && ball.position) {
            var best = -1;
            var bestDist = Infinity;
            for (var i = 0; i < pockets.length; i++) {
                var dx = pockets[i].x - ball.position.x;
                var dy = pockets[i].y - ball.position.y;
                var d = dx * dx + dy * dy;
                if (d < bestDist) { bestDist = d; best = i; }
            }
            if (best >= 0) { return best; }
        }
        if (collision && typeof collision.pocketIndex === 'number' && collision.pocketIndex >= 0) {
            return collision.pocketIndex;
        }
        if (ball && typeof ball.enterPocketIndex === 'number' && ball.enterPocketIndex >= 0) {
            return ball.enterPocketIndex;
        }
        return -1;
    }

    function simStillMoving(sim) {
        var balls = sim.m_cBalls || [];
        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (b && b.onTable && (b.velocity.x !== 0 || b.velocity.y !== 0 || b.spin.x !== 0 || b.spin.y !== 0)) {
                return true;
            }
        }
        return false;
    }

    function measureBreakSpread(sim, table, cueClone, cueIndex, apex) {
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        var r = (apex && apex.r) || (cueClone && cueClone.radius) || 3.53;
        var ax = apex ? apex.x : 63.5;
        var ay = apex ? apex.y : 0;
        var balls = sim.m_cBalls || [];
        var inPlayList = [];
        var onTableCount = 0;
        var inRackBox = 0;
        var crossedMid = 0;
        var distSum = 0;

        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || i === cueIndex || b.ballIndex === cueIndex || b.number <= 0 || b.state !== inPlay) { continue; }
            inPlayList.push(b);
            onTableCount++;
            if (b.position.x > ax - 6 && b.position.x < ax + 38 && Math.abs(b.position.y - ay) < 19) {
                inRackBox++;
            }
            if (b.position.x < 15) {
                crossedMid++;
            }
            var dx = b.position.x - (ax + 12);
            var dy = b.position.y - ay;
            distSum += Math.sqrt(dx * dx + dy * dy);
        }

        var unclustered = 0;
        var clustThreshSq = (2.6 * r) * (2.6 * r);
        for (var a = 0; a < inPlayList.length; a++) {
            var ba = inPlayList[a];
            var isolated = true;
            for (var c = 0; c < inPlayList.length; c++) {
                if (a === c) { continue; }
                var bc = inPlayList[c];
                var ddx = ba.position.x - bc.position.x;
                var ddy = ba.position.y - bc.position.y;
                if (ddx * ddx + ddy * ddy < clustThreshSq) {
                    isolated = false;
                    break;
                }
            }
            if (isolated) { unclustered++; }
        }

        var railContacts = 0;
        var cCols = (sim.m_cShotResults && sim.m_cShotResults.cushionCollisions) || [];
        for (var k = 0; k < cCols.length; k++) {
            var col = cCols[k];
            if (col && col.ball && col.ball.number > 0 && col.ball.ballIndex !== cueIndex) {
                railContacts++;
            }
        }

        var cueDistCenter = cueClone ? Math.sqrt(cueClone.position.x * cueClone.position.x + cueClone.position.y * cueClone.position.y) : 99;
        var cueCenterBonus = cueDistCenter < 42 ? Math.round((42 - cueDistCenter) * 3.5) : 0;
        var scattered = Math.max(0, 15 - inRackBox);
        var avgSpread = onTableCount > 0 ? (distSum / onTableCount) : 75;
        var clumpPenalty = inRackBox >= 8 ? 1200 : (inRackBox >= 6 ? 750 : (inRackBox >= 4 ? 250 : 0));
        var spreadScore = scattered * 34 + unclustered * 38 + Math.min(85, avgSpread) * 3.2 +
            crossedMid * 24 + Math.min(10, railContacts) * 14 + cueCenterBonus - clumpPenalty;

        return {
            spreadScore: spreadScore,
            inRackBox: inRackBox,
            unclustered: unclustered,
            avgSpread: avgSpread,
            railContacts: railContacts
        };
    }

    function evaluateCandidate(sim, table, cueIndex, ctx, cand) {
        var props = table.m_cTableProperties;
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        syncClonedBallMasses(sim, table.m_cBalls);
        sim.resetBalls();
        if (ctx.view && typeof ctx.view.getBallUpdates === 'function') {
            for (var tb = 0; tb < sim.m_cBalls.length; tb++) {
                var sb = sim.m_cBalls[tb];
                if (sb && sb.state === inPlay) {
                    sb.position.init(truncate(sb.position.x), truncate(sb.position.y));
                }
            }
        }
        var cueClone = sim.m_cBalls[cueIndex];
        if (!cueClone) { return null; }
        var angle = truncate(cand.angle);
        var power = truncate(cand.power);
        var ex = truncate(clampSpin(cand.englishX, ctx.maxSpin));
        var ey = truncate(clampSpin(cand.englishY, ctx.maxSpin));
        var cx = truncate(cand.cueX);
        var cy = truncate(cand.cueY);
        cueClone.position.init(cx, cy);
        root.Table.calculateShot(cueClone, power, angle, ex, ey);

        for (var step = 0; step < MAX_STEPS; step++) {
            var active = sim.process(DT);
            if (!active || !simStillMoving(sim)) { break; }
        }

        var sr = sim.m_cShotResults;
        var pockets = sr.pocketCollisions || [];
        var potted = [];
        var scratch = !cueClone.onTable;
        for (var i = 0; i < pockets.length; i++) {
            var col = pockets[i];
            var ball = col.ball;
            if (!ball) { continue; }
            if (ball.ballIndex === cueIndex || ball.number === 0) {
                scratch = true;
                break;
            }
            potted.push({
                number: ball.number,
                ballIndex: ball.ballIndex,
                pocketIndex: resolvePocketIndex(table, col, ball)
            });
        }
        if (scratch) { return null; }

        var spread = ctx.isBreak ? measureBreakSpread(sim, table, cueClone, cueIndex, findRackApex(table, ctx.cue)) : null;

        if (!potted.length) {
            var firstDry = null;
            if (sr.ballCollisions && sr.ballCollisions.length) {
                var fcd = sr.ballCollisions[0];
                firstDry = (fcd.ballA && (fcd.ballA.ballIndex === cueIndex || fcd.ballA.number === 0)) ? fcd.ballB : fcd.ballA;
            }
            var dryLegalNine = ctx.mode === 'nine' && firstDry && firstDry.number === 1 && spread && spread.railContacts >= 4;
            var dryLegalEight = (ctx.mode === 'eight' || ctx.mode === 'lucky') &&
                sr.ballCollisions && sr.ballCollisions.length > 0 && spread && spread.railContacts >= 1;
            if (ctx.isBreak && (dryLegalEight || dryLegalNine)) {
                var dryScore = (spread.railContacts >= 4 ? 2000 : spread.railContacts * 350) + spread.spreadScore;
                return {
                    ok: true,
                    kind: 'break',
                    isDryBreak: true,
                    dryScore: dryScore,
                    score: dryScore,
                    potted: [],
                    goldenNine: false,
                    cueX: cx,
                    cueY: cy,
                    moveCue: cand.moveCue,
                    angle: angle,
                    power: power,
                    powerPct: Math.max(1, Math.min(100, Math.round(power / ctx.maxPower * 100))),
                    englishX: ex,
                    englishY: ey,
                    mode: ctx.mode,
                    modeLabel: ctx.modeLabel,
                    isBreak: true,
                    spreadScore: spread.spreadScore,
                    inRackBox: spread.inRackBox,
                    avgSpread: spread.avgSpread,
                    railContacts: spread.railContacts,
                    targetPocket: ctx.targetPocket
                };
            }
            return null;
        }

        var first = null;
        if (sr.ballCollisions && sr.ballCollisions.length) {
            var fc = sr.ballCollisions[0];
            first = (fc.ballA && (fc.ballA.ballIndex === cueIndex || fc.ballA.number === 0)) ? fc.ballB : fc.ballA;
        } else if (root.BallPropertiesCue) {
            first = sr.firstCollision;
        }
        var goldenNine = false;
        var hitTargetPocket = false;
        var bountyScore = 0;
        var score = 0;

        if (ctx.mode === 'nine') {
            if (!first || first.number !== 1) { return null; }
            for (var n = 0; n < potted.length; n++) {
                if (potted[n].number === 9) { goldenNine = true; }
            }
            score = (goldenNine ? 100000 : 0) + potted.length * 100;
        } else if (ctx.mode === 'eight') {
            var hasEight = false;
            var nonEight = 0;
            for (var e = 0; e < potted.length; e++) {
                if (potted[e].number === 8) { hasEight = true; }
                else { nonEight++; }
            }
            if (nonEight === 0) { return null; }
            score = ctx.isBreak ?
                (2500 + (nonEight - 1) * 450 - (hasEight ? 1600 : 0) + (spread ? spread.spreadScore : 0)) :
                (nonEight * 100 - (hasEight ? 500 : 0));
        } else if (ctx.mode === 'lucky') {
            var hasSeven = false;
            var solids = 0;
            for (var l = 0; l < potted.length; l++) {
                if (potted[l].ballIndex === 8 || potted[l].number === 7) { hasSeven = true; }
                else { solids++; }
            }
            if (solids === 0) { return null; }
            score = ctx.isBreak ?
                (2500 + (solids - 1) * 450 - (hasSeven ? 1600 : 0) + (spread ? spread.spreadScore : 0)) :
                (solids * 100 - (hasSeven ? 500 : 0));
        } else if (ctx.mode === 'bounty') {
            var muls = ctx.pocketMuls || [1, 1, 1, 1, 1, 1];
            var targetIdx = ctx.targetPocket ? ctx.targetPocket.index : -1;
            for (var b = 0; b < potted.length; b++) {
                var pk = potted[b].pocketIndex;
                var mul = (pk >= 0 && pk < muls.length) ? muls[pk] : 1;
                bountyScore += mul * potted[b].number;
                if (targetIdx >= 0 && pk === targetIdx) { hitTargetPocket = true; }
            }
            score = (hitTargetPocket ? 10000 : 0) + bountyScore * 10 + potted.length;
        } else {
            score = potted.length * 100;
        }

        return {
            ok: true,
            kind: 'break',
            score: score,
            potted: potted,
            goldenNine: goldenNine,
            hitTargetPocket: hitTargetPocket,
            bountyScore: bountyScore,
            spreadScore: spread ? spread.spreadScore : 0,
            inRackBox: spread ? spread.inRackBox : 0,
            avgSpread: spread ? spread.avgSpread : 0,
            railContacts: spread ? spread.railContacts : 0,
            cueX: cx,
            cueY: cy,
            moveCue: cand.moveCue,
            angle: angle,
            power: power,
            powerPct: Math.max(1, Math.min(100, Math.round(power / ctx.maxPower * 100))),
            englishX: ex,
            englishY: ey,
            mode: ctx.mode,
            modeLabel: ctx.modeLabel,
            isBreak: ctx.isBreak,
            targetPocket: ctx.targetPocket
        };
    }

    function isIdealHit(ctx, best, checked) {
        if (!best) { return false; }
        if (ctx.mode === 'nine') { return !!best.goldenNine; }
        if (ctx.mode === 'bounty') {
            return checked >= 6 && best.hitTargetPocket && best.bountyScore >= 80;
        }
        if (ctx.mode === 'eight') {
            if (checked >= 4 && best.potted.length >= 2 && best.inRackBox <= 3) { return true; }
            if (checked >= 6 && best.potted.length >= 1 && best.inRackBox <= 2 && best.avgSpread >= 65) { return true; }
            if (checked >= 8 && best.potted.length >= 1 && best.inRackBox <= 4) { return true; }
            return checked >= 12 && best.potted.length >= 1 && best.inRackBox <= 6;
        }
        if (ctx.mode === 'lucky') {
            return checked >= 6 && best.potted.length >= 2 && best.score >= 2500;
        }
        return checked >= 6 && best.potted.length >= 2 && best.score >= 200;
    }

    function prepareSolve(guide) {
        if (!available()) {
            return {error: '物理仿真接口暂不可用'};
        }
        var ctx = detectContext(guide);
        var table = ctx.table;
        var cue = ctx.cue;
        if (!table || !cue || !table.m_cTableShape || !table.m_cTableCollisionBounds || !table.m_cTableProperties) {
            return {error: '请先进入球桌后再计算'};
        }
        var cueIndex = table.m_cBalls ? table.m_cBalls.indexOf(cue) : -1;
        if (cueIndex < 0) {
            return {error: '未找到母球状态'};
        }
        if (!ctx.isBreak && ctx.mode !== 'bounty') {
            return {error: '当前非开球回合（中八/九球/幸运球仅开球计算；赏金赛全程可算10倍袋）'};
        }
        var candidates = ctx.isBreak ? buildBreakCandidates(ctx) : buildMidgameBountyCandidates(ctx);
        if (!candidates.length) {
            return {error: ctx.mode === 'bounty' && !ctx.isBreak ? '未检测到有效的倍袋或可打目标球' : '未生成有效候选击球'};
        }
        return {ctx: ctx, table: table, cueIndex: cueIndex, candidates: candidates};
    }

    function findBallIndexByNumber(table, num) {
        var balls = (table && table.m_cBalls) || [];
        for (var i = 0; i < balls.length; i++) {
            if (balls[i] && balls[i].number === num) { return i; }
        }
        return -1;
    }

    function fastScreenNineCandidate(sim, table, cueIndex, nineIndex, ctx, cand) {
        var props = table.m_cTableProperties;
        var pockets = (props && props.pockets) || [];
        var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, table.m_cTableShape, pockets);
        sim.setBalls(table.m_cBalls, null, 0, false);
        syncClonedBallMasses(sim, table.m_cBalls);
        sim.resetBalls();
        if (ctx.view && typeof ctx.view.getBallUpdates === 'function') {
            for (var tb = 0; tb < sim.m_cBalls.length; tb++) {
                var sb = sim.m_cBalls[tb];
                if (sb && sb.state === inPlay) {
                    sb.position.init(truncate(sb.position.x), truncate(sb.position.y));
                }
            }
        }
        var cueClone = sim.m_cBalls[cueIndex];
        var nineClone = nineIndex >= 0 ? sim.m_cBalls[nineIndex] : null;
        if (!cueClone || !nineClone) {
            return {ok1: false, g9Candidate: false, anyPotted: false, minD: Infinity, minPk: -1};
        }
        var angle = truncate(cand.angle);
        var power = truncate(cand.power);
        var ex = truncate(clampSpin(cand.englishX, ctx.maxSpin));
        var ey = truncate(clampSpin(cand.englishY, ctx.maxSpin));
        var cx = truncate(cand.cueX);
        var cy = truncate(cand.cueY);
        cueClone.position.init(cx, cy);
        root.Table.calculateShot(cueClone, power, angle, ex, ey);

        var maxSteps = power < 550 ? 440 : 350;
        var hit1 = false;
        var nineDropped = false;
        var minD2 = Infinity;
        var minPk = -1;

        for (var step = 0; step < maxSteps; step++) {
            var active = sim.process(DT);
            var sr = sim.m_cShotResults;
            if (!hit1 && sr.ballCollisions && sr.ballCollisions.length) {
                var fc = sr.ballCollisions[0];
                var first = (fc.ballA && (fc.ballA.ballIndex === cueIndex || fc.ballA.number === 0)) ? fc.ballB : fc.ballA;
                if (!first || first.number !== 1) {
                    return {ok1: false, g9Candidate: false, anyPotted: false, minD: Infinity, minPk: -1};
                }
                hit1 = true;
            }
            if (!cueClone.onTable) {
                return {ok1: false, g9Candidate: false, anyPotted: false, minD: Infinity, minPk: -1};
            }
            if (nineClone.onTable) {
                for (var p = 0; p < pockets.length; p++) {
                    var dx = nineClone.position.x - pockets[p].x;
                    var dy = nineClone.position.y - pockets[p].y;
                    var d2 = dx * dx + dy * dy;
                    if (d2 < minD2) {
                        minD2 = d2;
                        minPk = p;
                    }
                }
                if (step > 100 && nineClone.velocity.x === 0 && nineClone.velocity.y === 0) {
                    break;
                }
            } else {
                nineDropped = true;
                break;
            }
            if (!active || !simStillMoving(sim)) { break; }
        }

        var srEnd = sim.m_cShotResults;
        var pCols = srEnd.pocketCollisions || [];
        var scratch = !cueClone.onTable;
        var anyObjPot = false;
        var nineInPockets = nineDropped;
        for (var k = 0; k < pCols.length; k++) {
            var pb = pCols[k] && pCols[k].ball;
            if (!pb) { continue; }
            if (pb.ballIndex === cueIndex || pb.number === 0) {
                scratch = true;
                break;
            }
            anyObjPot = true;
            if (pb.number === 9) { nineInPockets = true; }
        }
        if (scratch || !hit1) {
            return {ok1: false, g9Candidate: false, anyPotted: false, minD: Infinity, minPk: -1};
        }
        return {
            ok1: true,
            g9Candidate: nineInPockets,
            anyPotted: anyObjPot,
            minD: isFinite(minD2) ? Math.sqrt(minD2) : Infinity,
            minPk: minPk
        };
    }

    function createNineGoldenSolver(prep, options) {
        options = options || {};
        var ctx = prep.ctx;
        var table = prep.table;
        var cue = ctx.cue;
        var cueIndex = prep.cueIndex;
        var nineIndex = findBallIndexByNumber(table, 9);
        var one = findBallByNumber(table, cue, 1);
        var apex = findRackApex(table, cue);
        var tx = one ? one.position.x : apex.x;
        var ty = one ? one.position.y : apex.y;
        var r = (one && one.radius) || apex.r || 3.53;
        var maxP = ctx.maxPower;
        var ms = isFinite(ctx.maxSpin) && ctx.maxSpin > 0 ? Math.min(1, ctx.maxSpin) : readMaxSpin();
        var canMove = ctx.cueMovable;
        var sim = buildSimulator(table);

        var maxChecks = options.maxChecks || 150;
        var maxBasins = options.maxBasins || 5;
        var seeds = prep.candidates || buildNineGoldenSeedCandidates(ctx);

        var seen = {};
        var checked = 0;
        var seedIdx = 0;
        var phase = nineIndex >= 0 ? 'seeds' : 'fallback';
        var nearList = [];
        var potCandidates = [];
        var basins = [];
        var basinIdx = -1;
        var curBest = null;
        var subStage = 0;
        var subIdx = 0;
        var goldenResult = null;
        var bestFallback = null;
        var bestDry = null;
        var fallbackQueue = null;
        var fallbackIdx = 0;
        var done = false;

        var AIM1 = [-0.22, -0.12, -0.05, 0.05, 0.12, 0.22];
        var CY_SHIFTS = canMove ? [-6, -3, 3, 6] : [];
        var PWR_MULS = [0.94, 0.87, 0.80, 1.07];
        var SPINS = [[0, -ms], [0, 0], [0, ms], [-0.6 * ms, 0], [0.6 * ms, 0]];
        var AIM2 = [-0.045, -0.02, 0.02, 0.045];
        var CX_SHIFTS = canMove ? [-12, -6, 6] : [];

        function candKey(c) {
            return [
                Math.round(c.cueX * 2),
                Math.round(c.cueY * 2),
                Math.round(c.angle * 5000),
                Math.round(c.power),
                Math.round(c.englishX * 10),
                Math.round(c.englishY * 10)
            ].join('|');
        }

        function evalOne(cand, updateCurBest) {
            if (!cand || checked >= maxChecks) { return false; }
            var key = candKey(cand);
            if (seen[key]) { return false; }
            seen[key] = true;
            checked++;
            var sc = fastScreenNineCandidate(sim, table, cueIndex, nineIndex, ctx, cand);
            if (sc.g9Candidate) {
                var full = evaluateCandidate(sim, table, cueIndex, ctx, cand);
                if (full && full.goldenNine) {
                    goldenResult = full;
                    done = true;
                    return true;
                }
                if (full && full.isDryBreak) {
                    if (!bestDry || full.dryScore > bestDry.dryScore) { bestDry = full; }
                } else if (full && (!bestFallback || full.score > bestFallback.score)) {
                    bestFallback = full;
                }
                return true;
            }
            if (sc.ok1) {
                var rec = {cand: cand, minD: sc.minD, minPk: sc.minPk};
                if (phase === 'seeds' && sc.minD < 65) {
                    nearList.push(rec);
                }
                if (sc.anyPotted && potCandidates.length < 16) {
                    potCandidates.push(cand);
                }
                if (updateCurBest && curBest && sc.minD < curBest.minD) {
                    curBest = rec;
                }
            }
            return true;
        }

        function prepareBasins() {
            nearList.sort(function (a, b) { return a.minD - b.minD; });
            basins = [];
            for (var i = 0; i < nearList.length && basins.length < maxBasins; i++) {
                var item = nearList[i];
                var dup = false;
                for (var j = 0; j < basins.length; j++) {
                    var b = basins[j];
                    if (Math.abs(b.cand.cueY - item.cand.cueY) < 8 &&
                        Math.abs((b.cand.aimOffsetY || 0) - (item.cand.aimOffsetY || 0)) < 0.25 * r &&
                        b.minPk === item.minPk) {
                        dup = true;
                        break;
                    }
                }
                if (!dup) { basins.push(item); }
            }
            basinIdx = 0;
            curBest = basins.length ? basins[0] : null;
            subStage = 0;
            subIdx = 0;
            phase = curBest ? 'refine' : 'fallback';
        }

        function nextRefineCandidate() {
            while (curBest) {
                var base = curBest.cand;
                var baseAimY = isFinite(base.aimOffsetY) ? base.aimOffsetY : 0;
                if (subStage === 0) {
                    if (subIdx < AIM1.length) {
                        var off1 = baseAimY + AIM1[subIdx++] * r;
                        return makeBreakAimCandidate(table, cue, base.cueX, base.cueY, tx, ty + off1,
                            base.power, base.englishX, base.englishY, canMove, ms, off1);
                    }
                    subStage = 1;
                    subIdx = 0;
                }
                if (subStage === 1) {
                    if (subIdx < CY_SHIFTS.length) {
                        var ny = base.cueY + CY_SHIFTS[subIdx++];
                        return makeBreakAimCandidate(table, cue, base.cueX, ny, tx, ty + baseAimY,
                            base.power, base.englishX, base.englishY, canMove, ms, baseAimY);
                    }
                    subStage = 2;
                    subIdx = 0;
                }
                if (subStage === 2) {
                    if (subIdx < PWR_MULS.length) {
                        var mul = PWR_MULS[subIdx++];
                        var np = Math.max(80, Math.min(maxP, Math.round(base.power * mul)));
                        if (Math.abs(np - base.power) < 4) { continue; }
                        return makeBreakAimCandidate(table, cue, base.cueX, base.cueY, tx, ty + baseAimY,
                            np, base.englishX, base.englishY, canMove, ms, baseAimY);
                    }
                    subStage = 3;
                    subIdx = 0;
                }
                if (subStage === 3) {
                    if (subIdx < SPINS.length) {
                        var sp = SPINS[subIdx++];
                        if (Math.abs(sp[0] - base.englishX) < 0.05 && Math.abs(sp[1] - base.englishY) < 0.05) {
                            continue;
                        }
                        return makeBreakAimCandidate(table, cue, base.cueX, base.cueY, tx, ty + baseAimY,
                            base.power, sp[0], sp[1], canMove, ms, baseAimY);
                    }
                    subStage = 4;
                    subIdx = 0;
                }
                if (subStage === 4) {
                    if (subIdx < AIM2.length) {
                        var off2 = baseAimY + AIM2[subIdx++] * r;
                        return makeBreakAimCandidate(table, cue, base.cueX, base.cueY, tx, ty + off2,
                            base.power, base.englishX, base.englishY, canMove, ms, off2);
                    }
                    subStage = 5;
                    subIdx = 0;
                }
                if (subStage === 5) {
                    if (curBest.minD < 22 && subIdx < CX_SHIFTS.length) {
                        var nx = base.cueX + CX_SHIFTS[subIdx++];
                        return makeBreakAimCandidate(table, cue, nx, base.cueY, tx, ty + baseAimY,
                            base.power, base.englishX, base.englishY, canMove, ms, baseAimY);
                    }
                    basinIdx++;
                    curBest = basinIdx < basins.length ? basins[basinIdx] : null;
                    subStage = 0;
                    subIdx = 0;
                }
            }
            phase = 'fallback';
            return null;
        }

        function ensureFallbackQueue() {
            if (fallbackQueue !== null) { return; }
            fallbackQueue = [];
            var i;
            for (i = 0; i < potCandidates.length && fallbackQueue.length < 4; i++) {
                fallbackQueue.push(potCandidates[i]);
            }
            for (i = 0; i < nearList.length && fallbackQueue.length < 6; i++) {
                fallbackQueue.push(nearList[i].cand);
            }
            if (!fallbackQueue.length) {
                for (i = 0; i < seeds.length && fallbackQueue.length < 6; i++) {
                    fallbackQueue.push(seeds[i]);
                }
            }
        }

        function runFallback() {
            ensureFallbackQueue();
            while (fallbackIdx < fallbackQueue.length) {
                var c = fallbackQueue[fallbackIdx++];
                var full = evaluateCandidate(sim, table, cueIndex, ctx, c);
                if (full && full.goldenNine) {
                    goldenResult = full;
                    done = true;
                    return;
                }
                if (full && full.isDryBreak) {
                    if (!bestDry || full.dryScore > bestDry.dryScore) { bestDry = full; }
                } else if (full && (!bestFallback || full.score > bestFallback.score)) {
                    bestFallback = full;
                }
            }
            done = true;
        }

        function stepBatch(batchLimit, forceFallback) {
            if (done) { return true; }
            if (forceFallback) {
                phase = 'fallback';
            }
            var ran = 0;
            while (!done && ran < batchLimit) {
                if (phase === 'seeds') {
                    if (seedIdx >= seeds.length || checked >= maxChecks) {
                        if (checked >= maxChecks) {
                            phase = 'fallback';
                        } else {
                            prepareBasins();
                        }
                        continue;
                    }
                    if (evalOne(seeds[seedIdx++], false)) { ran++; }
                } else if (phase === 'refine') {
                    if (checked >= maxChecks) {
                        phase = 'fallback';
                        continue;
                    }
                    var cand = nextRefineCandidate();
                    if (!cand) { continue; }
                    if (evalOne(cand, true)) { ran++; }
                } else {
                    runFallback();
                    break;
                }
            }
            return done;
        }

        function buildResult() {
            var totalEst = Math.max(checked, Math.min(maxChecks, seeds.length + maxBasins * 20));
            if (goldenResult) {
                goldenResult.checked = checked;
                goldenResult.total = totalEst;
                return goldenResult;
            }
            if (bestFallback) {
                bestFallback.checked = checked;
                bestFallback.total = totalEst;
                return bestFallback;
            }
            if (bestDry) {
                bestDry.checked = checked;
                bestDry.total = totalEst;
            }
            return {
                ok: false,
                error: '当前球形未找到零洗袋必下球',
                checked: checked,
                total: totalEst,
                ctx: ctx,
                bestSpread: bestDry
            };
        }

        return {
            stepBatch: stepBatch,
            buildResult: buildResult,
            isDone: function () { return done; },
            getChecked: function () { return checked; },
            getEstimatedTotal: function () {
                return Math.max(checked, Math.min(maxChecks, seeds.length + maxBasins * 20));
            },
            getBest: function () { return goldenResult || bestFallback || bestDry; }
        };
    }

    function prepareNineGoldenSolve(guide) {
        var prep = prepareSolve(guide);
        if (prep.error) { return prep; }
        if (prep.ctx.mode !== 'nine' || !prep.ctx.isBreak) {
            return {error: '当前非九球开球回合'};
        }
        if (!findBallByNumber(prep.table, prep.ctx.cue, 1) || !findBallByNumber(prep.table, prep.ctx.cue, 9)) {
            return {error: '未检测到1号或9号球'};
        }
        return prep;
    }

    function solveNineGoldenBreakSync(guide, options) {
        var prep = prepareNineGoldenSolve(guide);
        if (prep.error) { return {ok: false, error: prep.error, checked: 0, total: 0}; }
        var runner = createNineGoldenSolver(prep, options || {maxChecks: 150, maxBasins: 5});
        while (!runner.isDone()) {
            runner.stepBatch(16, false);
        }
        return runner.buildResult();
    }

    function solveNineGoldenBreakAsync(guide, callbacks, options) {
        callbacks = callbacks || {};
        var prep = prepareNineGoldenSolve(guide);
        if (prep.error) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: prep.error, checked: 0, total: 0});
            }
            return {cancel: function () {}};
        }
        options = options || {maxChecks: 150, maxBasins: 5};
        var runner = createNineGoldenSolver(prep, options);
        var cancelled = false;
        var timer = null;
        var batchSize = 2;
        var startedAt = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
        var turnClock = readTurnClock(prep.ctx.view);
        var maxSolveMs = options.maxSolveMs || 6500;
        if (turnClock !== null) {
            maxSolveMs = Math.max(1800, Math.min(maxSolveMs, turnClock.remainMs - 7000));
        }

        function finish(finalResult) {
            var endAt = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
            var elapsedSolve = Math.max(0, endAt - startedAt);
            if (finalResult && finalResult.ok) {
                finalResult.solveMs = elapsedSolve;
            }
            if (finalResult && finalResult.bestSpread && finalResult.bestSpread.ok) {
                finalResult.bestSpread.solveMs = elapsedSolve;
            }
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone(finalResult);
            }
        }

        function step() {
            if (cancelled) { return; }
            timer = null;
            try {
                var now = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
                var timeUp = (now - startedAt) >= maxSolveMs;
                var finished = runner.stepBatch(batchSize, timeUp);
                if (typeof callbacks.onProgress === 'function') {
                    callbacks.onProgress(runner.getChecked(), runner.getEstimatedTotal(), runner.getBest());
                }
                if (finished) {
                    finish(runner.buildResult());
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

    function solveSync(guide) {
        var prep = prepareSolve(guide);
        if (prep.error) { return {ok: false, error: prep.error, checked: 0, total: 0}; }
        if (prep.ctx.mode === 'nine' && prep.ctx.isBreak &&
            findBallByNumber(prep.table, prep.ctx.cue, 1) &&
            findBallByNumber(prep.table, prep.ctx.cue, 9)) {
            var nineRunner = createNineGoldenSolver(prep, {maxChecks: 100, maxBasins: 3});
            while (!nineRunner.isDone()) {
                nineRunner.stepBatch(16, false);
            }
            return nineRunner.buildResult();
        }
        var sim = buildSimulator(prep.table);
        var best = null;
        var bestDry = null;
        var checked = 0;
        for (var i = 0; i < prep.candidates.length; i++) {
            checked++;
            var res = evaluateCandidate(sim, prep.table, prep.cueIndex, prep.ctx, prep.candidates[i]);
            if (res && res.isDryBreak) {
                if (!bestDry || res.dryScore > bestDry.dryScore) { bestDry = res; }
                continue;
            }
            if (res && (!best || res.score > best.score)) {
                best = res;
            }
            if (isIdealHit(prep.ctx, best, checked)) { break; }
        }
        if (!best) {
            if (bestDry) {
                bestDry.checked = checked;
                bestDry.total = prep.candidates.length;
            }
            return {
                ok: false,
                error: '当前球形未找到零洗袋必下球',
                checked: checked,
                total: prep.candidates.length,
                ctx: prep.ctx,
                bestSpread: bestDry
            };
        }
        best.checked = checked;
        best.total = prep.candidates.length;
        return best;
    }

    function solveAsync(guide, callbacks) {
        callbacks = callbacks || {};
        var prep = prepareSolve(guide);
        if (prep.error) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: prep.error, checked: 0, total: 0});
            }
            return {cancel: function () {}};
        }
        if (prep.ctx.mode === 'nine' && prep.ctx.isBreak &&
            findBallByNumber(prep.table, prep.ctx.cue, 1) &&
            findBallByNumber(prep.table, prep.ctx.cue, 9)) {
            return solveNineGoldenBreakAsync(guide, callbacks, {maxChecks: 100, maxBasins: 3, maxSolveMs: 5000});
        }
        var sim = buildSimulator(prep.table);
        var index = 0;
        var best = null;
        var bestDry = null;
        var cancelled = false;
        var timer = null;
        var batchSize = 4;
        var startedAt = typeof Date.now === 'function' ? Date.now() : new Date().getTime();

        function finish(finalResult) {
            var endAt = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
            var elapsedSolve = Math.max(0, endAt - startedAt);
            if (finalResult && finalResult.ok) {
                finalResult.solveMs = elapsedSolve;
            }
            if (finalResult && finalResult.bestSpread && finalResult.bestSpread.ok) {
                finalResult.bestSpread.solveMs = elapsedSolve;
            }
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone(finalResult);
            }
        }

        function step() {
            if (cancelled) { return; }
            timer = null;
            try {
                var limit = Math.min(prep.candidates.length, index + batchSize);
                while (index < limit) {
                    var res = evaluateCandidate(sim, prep.table, prep.cueIndex, prep.ctx, prep.candidates[index]);
                    index++;
                    if (res && res.isDryBreak) {
                        if (!bestDry || res.dryScore > bestDry.dryScore) { bestDry = res; }
                        continue;
                    }
                    if (res && (!best || res.score > best.score)) {
                        best = res;
                    }
                    if (isIdealHit(prep.ctx, best, index)) {
                        index = prep.candidates.length;
                        break;
                    }
                }
                if (typeof callbacks.onProgress === 'function') {
                    callbacks.onProgress(index, prep.candidates.length, best);
                }
                if (index >= prep.candidates.length) {
                    if (!best) {
                        if (bestDry) {
                            bestDry.checked = index;
                            bestDry.total = prep.candidates.length;
                        }
                        finish({
                            ok: false,
                            error: '当前球形未找到零洗袋必下球',
                            checked: index,
                            total: prep.candidates.length,
                            ctx: prep.ctx,
                            bestSpread: bestDry
                        });
                    } else {
                        best.checked = index;
                        best.total = prep.candidates.length;
                        finish(best);
                    }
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

    function isOwnTurn(guide) {
        if (!guide || guide._isGuanZhan) { return false; }
        var cue = guide.visualCue;
        var view = getView(guide);
        var pool = view && view.poolCanvas;
        if (cue && pool && ((pool.otherPlayerCue && pool.otherPlayerCue === cue) ||
            (pool.visualCue && pool.visualCue !== cue))) {
            return false;
        }
        if (view) {
            if (view._isGuanZhan || view.isGuanZhan || view.isPlayback || view._isPlayback || view._playback) {
                return false;
            }
            if (typeof view.isMainPlayerOperation === 'function' && !view.isMainPlayerOperation()) {
                return false;
            }
        }
        return true;
    }

    function isTuiQiuActive(guide, rules, table) {
        return !!((rules && rules.isTuiQiu) || (table && table._isTuiQiu));
    }

    function isPowerControlEnabled(view) {
        if (!view || !view._powerView) { return true; }
        var pv = view._powerView;
        if (pv._powerShowView) { return pv._powerShowView._isEnabled !== false; }
        return pv.isEnabled !== false;
    }

    function isTableStateBlocked() {
        return !!(root.GameModel && root.GameModel.instance && root.GameModel.instance.tableState === 10);
    }

    function isTableBusy(guide, table, cue) {
        var view = getView(guide);
        var rules = getRules(guide);
        var tuiQiu = isTuiQiuActive(guide, rules, table);
        if (!tuiQiu && table && table.animator && table.animator.animating) { return true; }
        if (cue && typeof cue.isMoving === 'function' && cue.isMoving()) { return true; }
        if (!isPowerControlEnabled(view)) { return true; }
        return false;
    }

    function isReadyForAutoBreak(guide) {
        if (!available() || !isOwnTurn(guide) || isTableStateBlocked()) { return false; }
        var ctx = detectContext(guide);
        if (!ctx.table || !ctx.cue || !ctx.table.m_cTableShape || !ctx.table.m_cTableProperties) { return false; }
        if (isTuiQiuActive(guide, ctx.rules, ctx.table)) { return false; }
        if (isTableBusy(guide, ctx.table, ctx.cue)) { return false; }
        if (ctx.view && ctx.view._curChairId > 0 && ctx.view.myChairId > 0 &&
            ctx.view._curChairId !== ctx.view.myChairId) {
            return false;
        }
        if (!ctx.isBreak) { return false; }
        if (ctx.rules && ctx.rules.isNeedNominate) { return false; }
        if (ctx.rules && typeof ctx.rules.takeShotAllowed === 'function' && !ctx.rules.takeShotAllowed()) {
            return false;
        }
        return ctx.mode === 'eight' || ctx.mode === 'lucky' || ctx.mode === 'nine' || ctx.mode === 'bounty';
    }

    function isReadyForAutoNineBreak9(guide) {
        if (!isReadyForAutoBreak(guide)) { return false; }
        var ctx = detectContext(guide);
        if (ctx.mode !== 'nine') { return false; }
        var view = ctx.view;
        if (view && view._isAddGame === false) { return false; }
        if (view && Array.isArray(view._chairUsers) && view._chairUsers.length > 0) {
            var chair = Number(view._curChairId);
            var userId = root.MainUser && root.MainUser.instance ? root.MainUser.instance.id : null;
            if (isFinite(chair) && chair > 0 && view._chairUsers[chair] &&
                userId !== undefined && userId !== null &&
                String(view._chairUsers[chair].id) !== String(userId)) {
                return false;
            }
        }
        if (ctx.rules && ctx.rules.playerInTurn && isClass(ctx.rules.playerInTurn, 'RemotePoolPlayer')) {
            return false;
        }
        return !!(findBallByNumber(ctx.table, ctx.cue, 1) && findBallByNumber(ctx.table, ctx.cue, 9));
    }

    function isReadyForAutoLag(guide) {
        if (!available() || !isOwnTurn(guide) || isTableStateBlocked()) { return false; }
        var ctx = detectContext(guide);
        if (!ctx.table || !ctx.cue || !ctx.table.m_cTableShape || !ctx.table.m_cTableProperties) { return false; }
        if (!isTuiQiuActive(guide, ctx.rules, ctx.table)) { return false; }
        if (isTableBusy(guide, ctx.table, ctx.cue)) { return false; }
        if (ctx.view && ctx.view._isHasShoot === true) { return false; }
        return true;
    }

    function breakSignature(guide) {
        var ctx = detectContext(guide);
        var table = ctx.table;
        var cue = ctx.cue;
        var apex = table && cue ? findRackApex(table, cue) : {x: 0, y: 0};
        var balls = (table && table.m_cBalls) || [];
        var second = balls[2] ? (Math.round(balls[2].position.x * 10) + ',' + Math.round(balls[2].position.y * 10)) : '';
        var muls = ctx.pocketMuls ? ctx.pocketMuls.join(',') : '';
        return [
            ctx.mode,
            balls.length,
            cue ? (Math.round(cue.position.x * 10) + ',' + Math.round(cue.position.y * 10)) : '',
            Math.round(apex.x * 10) + ',' + Math.round(apex.y * 10),
            second,
            muls
        ].join('|');
    }

    function lagSignature(guide) {
        var ctx = detectContext(guide);
        var cue = ctx.cue;
        var view = ctx.view;
        return [
            'lag',
            cue ? (Math.round(cue.position.x * 10) + ',' + Math.round(cue.position.y * 10)) : '',
            view && view._tuiQiuStartTime ? view._tuiQiuStartTime : 0
        ].join('|');
    }

    function evaluateLagPower(sim, table, cue, power) {
        var props = table.m_cTableProperties;
        var bounds = table.m_cTableCollisionBounds;
        var p = truncate(power);
        sim.m_cShotResults.clear();
        sim.setTableData(props.pocketRadius, table.m_cTableShape, props.pockets);
        sim.setBalls([cue], null, 0, false);
        syncClonedBallMasses(sim, [cue]);
        sim.resetBalls();
        var ball = sim.m_cBalls[0];
        root.Table.calculateShot(ball, p, 0, 0, 0);
        for (var step = 0; step < MAX_LAG_STEPS; step++) {
            if (!sim.process(DT)) { break; }
        }
        var sr = sim.m_cShotResults;
        var scratched = !!(sr.pocketCollisions && sr.pocketCollisions.length);
        var cushions = 0;
        var colList = sr.cushionCollisions || [];
        for (var i = 0; i < colList.length; i++) {
            if (colList[i] && colList[i].ball === ball) { cushions++; }
        }
        var finalX = ball.position.x;
        var leftBound = bounds ? (bounds.left !== undefined ? bounds.left : bounds.x) : -123;
        var distToLeftRail = finalX - (leftBound + (ball.radius || 3.53));
        var score = (!scratched && cushions >= 2) ? Math.floor(100 * (127 - finalX)) : -1;
        return {
            ok: !scratched && cushions >= 2,
            power: p,
            cushions: cushions,
            scratched: scratched,
            finalX: finalX,
            distToLeftRail: distToLeftRail,
            score: score
        };
    }

    function pickBestLagCandidate(samples, maxPower, cue) {
        var bestTwo = null;
        var bestAny = null;
        for (var i = 0; i < samples.length; i++) {
            var s = samples[i];
            if (!s || !s.ok) { continue; }
            if (s.cushions === 2) {
                if (!bestTwo || s.finalX < bestTwo.finalX) { bestTwo = s; }
            }
            if (!bestAny || s.finalX < bestAny.finalX) { bestAny = s; }
        }
        var chosen = bestTwo || bestAny;
        if (!chosen) { return null; }
        return {
            ok: true,
            kind: 'lag',
            mode: 'lag',
            modeLabel: '推球',
            isBreak: false,
            cueX: cue.position.x,
            cueY: cue.position.y,
            moveCue: false,
            angle: 0,
            power: chosen.power,
            powerPct: Math.max(1, Math.min(100, Math.round(chosen.power / maxPower * 100))),
            englishX: 0,
            englishY: 0,
            cushions: chosen.cushions,
            finalX: chosen.finalX,
            distToLeftRail: chosen.distToLeftRail,
            score: chosen.score
        };
    }

    function lagNeighborhoodOffsets(hi, lo, maxP) {
        var deltas = [-0.12, -0.05, -0.02, 0, 0.03, 0.08, 0.15, 0.28, 0.5, 0.85, 1.3];
        var out = [];
        for (var i = 0; i < deltas.length; i++) {
            var p = Math.max(lo, Math.min(maxP, hi + deltas[i]));
            out.push(p);
        }
        return out;
    }

    function prepareLag(guide) {
        if (!available()) { return {error: '物理仿真接口暂不可用'}; }
        var ctx = detectContext(guide);
        if (!ctx.table || !ctx.cue || !ctx.table.m_cTableShape || !ctx.table.m_cTableProperties) {
            return {error: '请先进入推球局面'};
        }
        var lo = Math.min(80, ctx.maxPower * 0.25);
        var hi = Math.min(ctx.maxPower, 650);
        if (hi <= lo) { hi = ctx.maxPower; lo = Math.max(10, hi * 0.2); }
        return {ctx: ctx, lo: lo, hi: hi};
    }

    function solveTuiQiuLagSync(guide) {
        var prep = prepareLag(guide);
        if (prep.error) { return {ok: false, error: prep.error}; }
        var ctx = prep.ctx;
        var sim = buildSimulator(ctx.table);
        var lo = prep.lo;
        var hi = prep.hi;
        var samples = [];
        for (var iter = 0; iter < 15; iter++) {
            var mid = (lo + hi) / 2;
            var res = evaluateLagPower(sim, ctx.table, ctx.cue, mid);
            samples.push(res);
            if (res.ok) { hi = mid; }
            else { lo = mid; }
        }
        var extra = lagNeighborhoodOffsets(hi, prep.lo, ctx.maxPower);
        for (var j = 0; j < extra.length; j++) {
            samples.push(evaluateLagPower(sim, ctx.table, ctx.cue, extra[j]));
        }
        var best = pickBestLagCandidate(samples, ctx.maxPower, ctx.cue);
        return best || {ok: false, error: '当前球杆力度不足以二库贴左库'};
    }

    function solveTuiQiuLagAsync(guide, callbacks) {
        callbacks = callbacks || {};
        var prep = prepareLag(guide);
        if (prep.error) {
            if (typeof callbacks.onDone === 'function') {
                callbacks.onDone({ok: false, error: prep.error});
            }
            return {cancel: function () {}};
        }
        var ctx = prep.ctx;
        var sim = buildSimulator(ctx.table);
        var lo = prep.lo;
        var hi = prep.hi;
        var iter = 0;
        var maxIter = 15;
        var extra = null;
        var extraIdx = 0;
        var samples = [];
        var cancelled = false;
        var timer = null;

        function step() {
            if (cancelled) { return; }
            timer = null;
            try {
                var ops = 0;
                while (iter < maxIter && ops < 3) {
                    var mid = (lo + hi) / 2;
                    var res = evaluateLagPower(sim, ctx.table, ctx.cue, mid);
                    samples.push(res);
                    if (res.ok) { hi = mid; }
                    else { lo = mid; }
                    iter++;
                    ops++;
                }
                if (iter >= maxIter && !extra) {
                    extra = lagNeighborhoodOffsets(hi, prep.lo, ctx.maxPower);
                }
                while (extra && extraIdx < extra.length && ops < 3) {
                    samples.push(evaluateLagPower(sim, ctx.table, ctx.cue, extra[extraIdx++]));
                    ops++;
                }
                if (extra && extraIdx >= extra.length) {
                    var best = pickBestLagCandidate(samples, ctx.maxPower, ctx.cue);
                    if (typeof callbacks.onDone === 'function') {
                        callbacks.onDone(best || {ok: false, error: '当前球杆力度不足以二库贴左库'});
                    }
                    return;
                }
                timer = root.setTimeout(step, 0);
            } catch (err) {
                if (typeof callbacks.onDone === 'function') {
                    callbacks.onDone({ok: false, error: String(err)});
                }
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

    function executeShot(guide, rec) {
        if (!guide || !rec || !rec.ok) {
            return {ok: false, reason: '没有可执行的击球方案'};
        }
        var ctxPre = detectContext(guide);
        if (!isOwnTurn(guide) || (ctxPre.mode !== 'luckshoot' && isTableStateBlocked())) {
            return {ok: false, reason: '非本人回合，已阻止击球'};
        }
        var table = guide.m_cTable;
        var cue = typeof guide.getCueBall === 'function' ? guide.getCueBall() : table && table.cueBall;
        var view = getView(guide);
        var rules = getRules(guide);
        var tuiQiu = isTuiQiuActive(guide, rules, table);
        if (tuiQiu && view && view._isHasShoot === true) {
            return {ok: false, reason: '推球已出杆'};
        }
        var physBusy = (!tuiQiu && !!(table && table.animator && table.animator.animating)) ||
            !!(cue && typeof cue.isMoving === 'function' && cue.isMoving()) ||
            !!(rules && rules.isNeedNominate === true);
        if (!physBusy && !tuiQiu && rules && typeof rules.takeShotAllowed === 'function' && !rules.takeShotAllowed()) {
            physBusy = true;
        }
        if (!physBusy && !isPowerControlEnabled(view)) {
            if (!(rules && typeof rules.takeShotAllowed === 'function' && rules.takeShotAllowed()) && !tuiQiu) {
                physBusy = true;
            }
        }
        if (physBusy) {
            return {ok: false, reason: '球桌正在运动或暂不可击球'};
        }
        var visualCue = guide.visualCue;
        if (!visualCue) {
            return {ok: false, reason: '未找到球杆实例'};
        }
        if (rec.moveCue && cue && cue.movable === true) {
            var pos = clampCuePosition(table, cue, rec.cueX, rec.cueY);
            var tx = truncate(pos.x);
            var ty = truncate(pos.y);
            if (typeof table.respotBall === 'function' && root.Table) {
                table.respotBall(cue, tx, ty, root.Table.nRESPOT_RULE_FIND_BEST_FIT || 0);
            } else if (typeof cue.spot === 'function') {
                cue.spot(tx, ty);
            } else if (cue.position) {
                cue.position.init(tx, ty);
            }
            if (typeof cue.updateVisualBall === 'function') {
                cue.updateVisualBall();
            }
            if (typeof visualCue.moveToCueBall === 'function') {
                visualCue.moveToCueBall();
            }
            if (view && view.m_cAimEventQueue && !view.m_cAimEventQueue.lock &&
                typeof view.m_cAimEventQueue.push === 'function' &&
                typeof root.BallDraggedAimEvent === 'function' && root.egret) {
                try {
                    view.m_cAimEventQueue.push(new root.BallDraggedAimEvent(
                        cue.number, cue.position.x, cue.position.y, root.egret.getTimer(), cue.ballIndex
                    ));
                } catch (ignored) {}
            }
        }
        var pool = view && view.poolCanvas;
        var control = (pool && pool.englishControl) || (view && view._crossView);
        var ctxInfo = detectContext(guide);
        var ex = truncate(clampSpin(rec.englishX || 0, ctxInfo.maxSpin));
        var ey = truncate(clampSpin(rec.englishY || 0, ctxInfo.maxSpin));
        if (control) {
            try {
                control.englishX = ex;
                control.englishY = ey;
            } catch (ignored) {}
        }
        if (view && view._crossView && view._crossView !== control) {
            try {
                view._crossView.englishX = ex;
                view._crossView.englishY = ey;
            } catch (ignored) {}
        }
        if ((ex !== 0 || ey !== 0) && view && view.m_cAimEventQueue && !view.m_cAimEventQueue.lock &&
            typeof view.m_cAimEventQueue.push === 'function' &&
            typeof root.EnglishChangedAimEvent === 'function' && root.egret) {
            try {
                view.m_cAimEventQueue.push(new root.EnglishChangedAimEvent(ex, ey, root.egret.getTimer()));
            } catch (ignored) {}
        }
        var maxPower = ctxInfo.maxPower;
        var angle = truncate(rec.angle);
        var power = truncate(Math.max(18, Math.min(maxPower, rec.power)));
        visualCue.logicalRotation = angle;
        guide.aimAngle = angle;
        if (typeof visualCue.setPower === 'function') {
            visualCue.setPower(power);
        } else {
            visualCue.power = power;
        }
        clearRecommendation(guide);
        if (view && typeof view._targetPower === 'number' && view._targetPower > 0) {
            view._targetPower = 0;
        }
        if (typeof visualCue.shootBall === 'function') {
            visualCue.shootBall();
        } else if (typeof visualCue.shoot === 'function') {
            visualCue.shoot();
        } else if (view && typeof view.cueShoot === 'function') {
            view.cueShoot();
        } else {
            return {ok: false, reason: '未找到出杆触发方法'};
        }
        return {ok: true, fired: true};
    }

    function shortestAngleDelta(from, to) {
        var diff = to - from;
        while (diff > Math.PI) { diff -= 2 * Math.PI; }
        while (diff < -Math.PI) { diff += 2 * Math.PI; }
        return diff;
    }

    function normalizeAngle(a) {
        while (a > Math.PI) { a -= 2 * Math.PI; }
        while (a <= -Math.PI) { a += 2 * Math.PI; }
        return a;
    }

    function randRange(min, max) {
        return min + Math.random() * (max - min);
    }

    function findFirstTargetBallOnRay(table, cue, originX, originY, targetAngle) {
        var balls = table && table.m_cBalls;
        if (!balls || !balls.length) { return null; }
        var inPlay = (root.LogicalBall && root.LogicalBall.nSTATE_IN_PLAY !== undefined) ?
            root.LogicalBall.nSTATE_IN_PLAY : 1;
        var cueR = (cue && cue.radius) ? Number(cue.radius) : 3.52758375;
        var ux = Math.cos(targetAngle);
        var uy = Math.sin(targetAngle);
        var bestBall = null;
        var bestDist = Infinity;

        for (var i = 0; i < balls.length; i++) {
            var b = balls[i];
            if (!b || b === cue || b.number === 0 || (cue && b.ballIndex === cue.ballIndex)) {
                continue;
            }
            if (b.state !== undefined && b.state !== inPlay) { continue; }
            if (!b.position) { continue; }
            var dx = Number(b.position.x) - originX;
            var dy = Number(b.position.y) - originY;
            var proj = dx * ux + dy * uy;
            if (proj <= 0.1) { continue; }
            var perp2 = dx * dx + dy * dy - proj * proj;
            var bR = b.radius ? Number(b.radius) : cueR;
            var hitR = cueR + bR + 0.35;
            if (perp2 <= hitR * hitR) {
                var tHit = proj - Math.sqrt(Math.max(0, hitR * hitR - perp2));
                if (tHit >= -hitR && tHit < bestDist) {
                    bestDist = tHit;
                    bestBall = b;
                }
            }
        }
        return bestBall;
    }

    function computeRoughAimAngle(startAngle, targetAngle, originX, originY, table, cue) {
        var deltaStart = shortestAngleDelta(startAngle, targetAngle);
        var TAP_THRESHOLD = 0.14;
        if (Math.abs(deltaStart) < TAP_THRESHOLD) {
            return null;
        }
        var hitBall = findFirstTargetBallOnRay(table, cue, originX, originY, targetAngle);
        var roughOffset;
        if (hitBall) {
            var ballAngle = Math.atan2(Number(hitBall.position.y) - originY, Number(hitBall.position.x) - originX);
            var offsetFromTarget = shortestAngleDelta(targetAngle, ballAngle);
            roughOffset = offsetFromTarget + randRange(-0.045, 0.045);
            if (Math.abs(roughOffset) < 0.032) {
                var dir = Math.abs(offsetFromTarget) > 1e-4 ?
                    (offsetFromTarget >= 0 ? 1 : -1) :
                    (deltaStart >= 0 ? -1 : 1);
                roughOffset = dir * randRange(0.035, 0.075);
            }
            if (Math.abs(roughOffset) > 0.36) {
                roughOffset = (roughOffset >= 0 ? 1 : -1) * randRange(0.24, 0.36);
            }
        } else {
            var kickDir = Math.random() < 0.65 ?
                (deltaStart >= 0 ? -1 : 1) :
                (deltaStart >= 0 ? 1 : -1);
            roughOffset = kickDir * randRange(0.045, 0.115);
        }

        var roughAngle = truncate(normalizeAngle(targetAngle + roughOffset));
        var remaining = Math.abs(shortestAngleDelta(roughAngle, targetAngle));
        if (remaining >= Math.abs(deltaStart) * 0.72) {
            var sign = roughOffset >= 0 ? 1 : -1;
            var shrunk = Math.min(Math.abs(deltaStart) * 0.45, randRange(0.04, 0.09));
            roughAngle = truncate(normalizeAngle(targetAngle + sign * shrunk));
        }
        return roughAngle;
    }

    function buildFineTunePlan(fromAngle, targetAngle, fast) {
        var fineDelta = shortestAngleDelta(fromAngle, targetAngle);
        if (Math.abs(fineDelta) < 1e-4) {
            return [{angle: targetAngle, delayMs: fast ? 28 : 48}];
        }
        var plan = [];
        var doOvershoot = !fast && Math.abs(fineDelta) >= 0.035 && Math.random() < 0.48;
        if (doOvershoot) {
            var overMag = Math.min(0.024, Math.max(0.008, Math.abs(fineDelta) * randRange(0.10, 0.20)));
            var overAng = truncate(normalizeAngle(targetAngle + (fineDelta >= 0 ? 1 : -1) * overMag));
            var approachDelta = shortestAngleDelta(fromAngle, overAng);
            var approachSteps = Math.max(5, Math.min(9, Math.round(5 + Math.abs(fineDelta) * 14)));
            for (var i = 1; i <= approachSteps; i++) {
                var t = i / approachSteps;
                var eased = 1 - Math.pow(1 - t, 2.2);
                var ang = i >= approachSteps ?
                    overAng :
                    truncate(normalizeAngle(fromAngle + approachDelta * eased));
                plan.push({
                    angle: ang,
                    delayMs: Math.round(randRange(54, 88) + t * 20)
                });
            }
            if (approachSteps >= 6 && Math.random() < 0.55) {
                var midIdx = Math.floor(approachSteps / 2);
                plan[midIdx].delayMs += Math.round(randRange(150, 270));
            }
            var corrDelta = shortestAngleDelta(overAng, targetAngle);
            var corrSteps = Math.random() < 0.5 ? 2 : 3;
            for (var c = 1; c <= corrSteps; c++) {
                var ct = c / corrSteps;
                var cAng = c >= corrSteps ?
                    targetAngle :
                    truncate(normalizeAngle(overAng + corrDelta * ct));
                plan.push({
                    angle: cAng,
                    delayMs: c === 1 ? Math.round(randRange(140, 240)) : Math.round(randRange(62, 96))
                });
            }
            return plan;
        }

        var steps = fast ?
            Math.max(4, Math.min(6, Math.round(4 + Math.abs(fineDelta) * 8))) :
            Math.max(7, Math.min(11, Math.round(7 + Math.abs(fineDelta) * 14)));
        for (var j = 1; j <= steps; j++) {
            var jt = j / steps;
            var jEased = 1 - Math.pow(1 - jt, 2.4);
            var jAng = j >= steps ?
                targetAngle :
                truncate(normalizeAngle(fromAngle + fineDelta * jEased));
            plan.push({
                angle: jAng,
                delayMs: fast ?
                    Math.round(randRange(28, 42) + jt * 10) :
                    Math.round(randRange(54, 88) + jt * 24)
            });
        }
        if (!fast && steps >= 6 && Math.random() < 0.55) {
            var dMid = Math.floor(steps / 2);
            plan[dMid].delayMs += Math.round(randRange(150, 270));
        }
        return plan;
    }

    function buildPowerPullPlan(finalPower, maxPower, fast, isTuiQiu) {
        var plan = [];
        var powerRatio = maxPower > 0 ? (finalPower / maxPower) : 0.5;
        if (fast) {
            var fSteps = Math.max(6, Math.min(8, Math.round(6 + powerRatio * 2)));
            for (var i = 1; i <= fSteps; i++) {
                var t = i / fSteps;
                var eased = 1 - Math.pow(1 - t, 1.85);
                var p = i >= fSteps ? finalPower : truncate(Math.max(18, finalPower * (0.10 + 0.90 * eased)));
                plan.push({
                    power: p,
                    delayMs: Math.round(randRange(38, 56) + t * 14)
                });
            }
            return plan;
        }

        var canAdjust = !isTuiQiu && finalPower >= 45 && powerRatio < 0.88;
        var roll = Math.random();
        if (canAdjust && roll < 0.35) {
            var overPower = truncate(Math.min(maxPower, finalPower * randRange(1.06, 1.14)));
            if (overPower > finalPower + 4) {
                var upSteps = Math.round(randRange(10, 13));
                for (var u = 1; u <= upSteps; u++) {
                    var ut = u / upSteps;
                    var uEased = 1 - Math.pow(1 - ut, 1.8);
                    var upP = u >= upSteps ? overPower : truncate(Math.max(18, overPower * (0.08 + 0.92 * uEased)));
                    plan.push({
                        power: upP,
                        delayMs: Math.round(randRange(62, 96) + ut * 22)
                    });
                }
                var backSteps = Math.random() < 0.5 ? 3 : 4;
                for (var b = 1; b <= backSteps; b++) {
                    var bt = b / backSteps;
                    var bp = b >= backSteps ?
                        finalPower :
                        truncate(Math.max(18, overPower + (finalPower - overPower) * bt));
                    plan.push({
                        power: bp,
                        delayMs: b === 1 ? Math.round(randRange(180, 300)) : Math.round(randRange(75, 115))
                    });
                }
                return plan;
            }
        }

        if (roll < 0.75) {
            var bSteps = Math.round(randRange(12, 16));
            var pauseAt = Math.max(5, Math.min(bSteps - 3, Math.round(bSteps * randRange(0.55, 0.75))));
            for (var k = 1; k <= bSteps; k++) {
                var kt = k / bSteps;
                var kEased = 1 - Math.pow(1 - kt, 1.9);
                var kp = k >= bSteps ? finalPower : truncate(Math.max(18, finalPower * (0.08 + 0.92 * kEased)));
                var kd = Math.round(randRange(64, 102) + kt * 26) +
                    (k === pauseAt + 1 ? Math.round(randRange(160, 290)) : 0);
                plan.push({power: kp, delayMs: kd});
            }
            return plan;
        }

        var cSteps = Math.round(randRange(12, 15));
        for (var m = 1; m <= cSteps; m++) {
            var mt = m / cSteps;
            var mEased = 1 - Math.pow(1 - mt, 2.05);
            var mp = m >= cSteps ? finalPower : truncate(Math.max(18, finalPower * (0.08 + 0.92 * mEased)));
            plan.push({
                power: mp,
                delayMs: Math.round(randRange(68, 108) + mt * 34)
            });
        }
        return plan;
    }

    function pushAimEvent(view, ev) {
        if (view && view.m_cAimEventQueue && !view.m_cAimEventQueue.lock &&
            typeof view.m_cAimEventQueue.push === 'function') {
            try { view.m_cAimEventQueue.push(ev); } catch (ignored) {}
        }
    }

    function readTurnClock(view) {
        if (!view) { return null; }
        var turnId = (view.constructor && typeof view.constructor.TIMER_ID_TURN === 'number') ?
            view.constructor.TIMER_ID_TURN : 1;
        var t = null;
        if (typeof view.getTimer === 'function') {
            try { t = view.getTimer(turnId); } catch (ignored) {}
        }
        if (!t && view._timerDic) {
            t = view._timerDic[turnId];
        }
        if (!t) { return null; }
        var total = Number(t.totalTime);
        var remain = Number(t.remainTime);
        if (!isFinite(total) || total <= 0 || !isFinite(remain)) { return null; }
        var run = Number(t.runTime);
        return {
            totalMs: total,
            remainMs: Math.max(0, remain),
            runMs: isFinite(run) ? Math.max(0, run) : Math.max(0, total - Math.max(0, remain))
        };
    }

    function executeShotAsync(guide, rec, callbacks) {
        callbacks = callbacks || {};
        var cancelled = false;
        var timer = null;

        function done(res) {
            if (typeof callbacks.onDone === 'function') { callbacks.onDone(res); }
        }
        function schedule(ms, fn) {
            if (cancelled) { return; }
            timer = root.setTimeout(function () {
                timer = null;
                if (cancelled) { return; }
                try { fn(); }
                catch (err) { done({ok: false, reason: String(err)}); }
            }, ms);
        }

        if (!guide || !rec || !rec.ok) {
            done({ok: false, reason: '没有可执行的击球方案'});
            return {cancel: function () {}};
        }
        var ctxAsyncPre = detectContext(guide);
        if (!isOwnTurn(guide) || (ctxAsyncPre.mode !== 'luckshoot' && isTableStateBlocked())) {
            done({ok: false, reason: '非本人回合，已阻止击球'});
            return {cancel: function () {}};
        }
        var table = guide.m_cTable;
        var cue = typeof guide.getCueBall === 'function' ? guide.getCueBall() : table && table.cueBall;
        var view = getView(guide);
        var rules = getRules(guide);
        var visualCue = guide.visualCue;
        if (!visualCue) {
            done({ok: false, reason: '未找到球杆实例'});
            return {cancel: function () {}};
        }
        if (view && view._rotationCueTween && typeof view._rotationCueTween.setPaused === 'function') {
            try { view._rotationCueTween.setPaused(true); } catch (ignored) {}
        }

        var ctxInfoAsync = detectContext(guide);
        var maxPower = ctxInfoAsync.maxPower;
        var targetAngle = truncate(rec.angle);
        var finalPower = truncate(Math.max(18, Math.min(maxPower, rec.power)));
        var pool = view && view.poolCanvas;
        var control = (pool && pool.englishControl) || (view && view._crossView);
        var ex = truncate(clampSpin(rec.englishX || 0, ctxInfoAsync.maxSpin));
        var ey = truncate(clampSpin(rec.englishY || 0, ctxInfoAsync.maxSpin));

        function applyCuePos(px, py, sendEvent) {
            if (!cue) { return; }
            var pos = clampCuePosition(table, cue, px, py);
            var tx = truncate(pos.x);
            var ty = truncate(pos.y);
            if (typeof table.respotBall === 'function' && root.Table) {
                table.respotBall(cue, tx, ty, root.Table.nRESPOT_RULE_FIND_BEST_FIT || 0);
            } else if (typeof cue.spot === 'function') {
                cue.spot(tx, ty);
            } else if (cue.position) {
                cue.position.init(tx, ty);
            }
            if (typeof cue.updateVisualBall === 'function') { cue.updateVisualBall(); }
            if (typeof visualCue.moveToCueBall === 'function') { visualCue.moveToCueBall(); }
            if (sendEvent && typeof root.BallDraggedAimEvent === 'function' && root.egret) {
                pushAimEvent(view, new root.BallDraggedAimEvent(
                    cue.number, cue.position.x, cue.position.y, root.egret.getTimer(), cue.ballIndex
                ));
            }
        }

        function setVisualPower(p) {
            if (typeof visualCue.setPower === 'function') {
                visualCue.setPower(p);
            } else {
                visualCue.power = p;
            }
            if (view && view._powerView && typeof view._powerView.changePower === 'function') {
                try { view._powerView.changePower(p); } catch (ignored) {}
            }
        }

        var turnClock = readTurnClock(view);
        var fast;
        var paceScale;
        if (turnClock !== null) {
            var execBudgetMs = Math.max(1000, turnClock.remainMs - 2000);
            paceScale = execBudgetMs >= 5600 ? 1 : Math.max(0.38, Math.min(1, execBudgetMs / 5600));
            fast = paceScale < 0.52;
        } else {
            fast = !!(rec && rec.fastClock);
            paceScale = 1;
        }
        var speedFactor = getShotSpeedFactor();
        var speedTimeScale = 1 / speedFactor;
        function scaleMs(ms, minMs) {
            var combined = paceScale * speedTimeScale;
            if (combined >= 0.999) { return ms; }
            var baseMin = minMs !== undefined ? minMs : 24;
            var effMin = speedFactor > 1.0001 ? Math.max(12, Math.round(baseMin * speedTimeScale)) : baseMin;
            return Math.max(effMin, Math.round(ms * combined));
        }
        function scaleFastMs(ms, minMs) {
            if (speedFactor <= 1.0001) { return ms; }
            var floor = minMs !== undefined ? minMs : 16;
            return Math.max(floor, Math.round(ms * speedTimeScale));
        }
        var fireDelayMs = fast ?
            scaleFastMs(Math.round(randRange(110, 160)), 60) :
            scaleMs(Math.round(randRange(280, 480)), 110);
        var moveStepMs = fast ?
            scaleFastMs(32, 16) :
            scaleMs(Math.round(randRange(52, 72)), 28);
        var movePostMs = fast ?
            scaleFastMs(Math.round(randRange(100, 150)), 50) :
            scaleMs(Math.round(randRange(280, 440)), 100);
        var baseInitMs = fast ?
            scaleFastMs(Math.round(randRange(140, 210)), 70) :
            scaleMs(Math.round(randRange(400, 720)), 140);
        var extraThinkMs = 0;
        if (!fast && !isTuiQiuActive(guide, rules, table) &&
            rec && typeof rec.solveMs === 'number' && isFinite(rec.solveMs) && rec.solveMs >= 0) {
            var targetObserveMs = Math.round(randRange(1400, 2400) * speedTimeScale);
            extraThinkMs = Math.max(0, targetObserveMs - rec.solveMs);
            if (turnClock !== null) {
                extraThinkMs = Math.min(extraThinkMs, Math.max(0, turnClock.remainMs - 7000));
            }
            if (paceScale < 0.999) {
                extraThinkMs = Math.max(0, Math.round(extraThinkMs * paceScale));
            }
        }
        var initDelayMs = baseInitMs + extraThinkMs;

        function startPullBack(initialDelayMs, isTuiQiu) {
            var plan = buildPowerPullPlan(finalPower, maxPower, fast, isTuiQiu);
            var idx = 0;
            function nextPull() {
                if (!isOwnTurn(guide)) {
                    done({ok: false, reason: '非本人回合，已阻止击球'});
                    return;
                }
                var step = plan[idx++];
                setVisualPower(step.power);
                if (idx < plan.length) {
                    schedule(scaleMs(plan[idx].delayMs, 28), nextPull);
                } else {
                    schedule(fireDelayMs, function () {
                        if (!isOwnTurn(guide)) {
                            done({ok: false, reason: '非本人回合，已阻止击球'});
                            return;
                        }
                        done(executeShot(guide, rec));
                    });
                }
            }
            schedule(initialDelayMs, nextPull);
        }

        function applyAimAngle(ang, emitEvent) {
            visualCue.logicalRotation = ang;
            guide.aimAngle = ang;
            if (typeof guide.updateGuide === 'function') {
                try { guide.updateGuide(); } catch (ignored) {}
            }
            if (emitEvent && typeof root.CueRotatedAimEvent === 'function' && root.egret) {
                pushAimEvent(view, new root.CueRotatedAimEvent(ang, root.egret.getTimer()));
            }
        }

        function finishAimAndPullBack(emitEnglishEvent, isTuiQiu) {
            function applySpinAndGuide() {
                if (control) {
                    try {
                        control.englishX = ex;
                        control.englishY = ey;
                    } catch (ignored) {}
                }
                if (view && view._crossView && view._crossView !== control) {
                    try {
                        view._crossView.englishX = ex;
                        view._crossView.englishY = ey;
                    } catch (ignored) {}
                }
                if (emitEnglishEvent && (ex !== 0 || ey !== 0) &&
                    typeof root.EnglishChangedAimEvent === 'function' && root.egret) {
                    pushAimEvent(view, new root.EnglishChangedAimEvent(ex, ey, root.egret.getTimer()));
                }
                if (typeof guide.updateGuide === 'function') {
                    try { guide.updateGuide(); } catch (ignored) {}
                }
                renderRecommendation(guide, rec);
            }

            if (!isTuiQiu && (ex !== 0 || ey !== 0)) {
                var spinDelayMs = fast ?
                    scaleFastMs(Math.round(randRange(100, 150)), 50) :
                    scaleMs(Math.round(randRange(300, 500)), 100);
                schedule(spinDelayMs, function () {
                    if (!isOwnTurn(guide)) {
                        done({ok: false, reason: '非本人回合，已阻止击球'});
                        return;
                    }
                    applySpinAndGuide();
                    startPullBack(
                        fast ? scaleFastMs(Math.round(randRange(140, 210)), 70) : scaleMs(Math.round(randRange(420, 700)), 140),
                        isTuiQiu
                    );
                });
            } else {
                applySpinAndGuide();
                var prePullMs = isTuiQiu ?
                    (fast ? scaleFastMs(Math.round(randRange(140, 200)), 70) : scaleMs(Math.round(randRange(340, 520)), 140)) :
                    (fast ? scaleFastMs(Math.round(randRange(160, 240)), 80) : scaleMs(Math.round(randRange(520, 860)), 160));
                startPullBack(prePullMs, isTuiQiu);
            }
        }

        function runFineTune(fromAngle, isTuiQiu) {
            var plan = buildFineTunePlan(fromAngle, targetAngle, fast);
            var idx = 0;
            var elapsedSinceEvent = 0;

            function nextFine() {
                if (!isOwnTurn(guide)) {
                    done({ok: false, reason: '非本人回合，已阻止击球'});
                    return;
                }
                var step = plan[idx++];
                var stepWait = scaleMs(step.delayMs, 24);
                elapsedSinceEvent += stepWait;
                var isLast = idx >= plan.length;
                var shouldEmit = isLast || elapsedSinceEvent >= 115;
                if (shouldEmit) { elapsedSinceEvent = 0; }
                applyAimAngle(step.angle, shouldEmit);
                if (!isLast) {
                    schedule(scaleMs(plan[idx].delayMs, 24), nextFine);
                } else {
                    finishAimAndPullBack(true, isTuiQiu);
                }
            }

            schedule(scaleMs(plan[0].delayMs, 24), nextFine);
        }

        function startAimSweep() {
            var tuiQiu = isTuiQiuActive(guide, rules, table);
            var startAngle = Number(visualCue.logicalRotation);
            if (!isFinite(startAngle)) { startAngle = Number(guide.aimAngle) || 0; }
            var delta = shortestAngleDelta(startAngle, targetAngle);
            if (tuiQiu || Math.abs(delta) < 1e-4) {
                visualCue.logicalRotation = targetAngle;
                guide.aimAngle = targetAngle;
                finishAimAndPullBack(false, tuiQiu);
                return;
            }
            var originX = (cue && cue.position) ? Number(cue.position.x) : Number(rec.cueX || 0);
            var originY = (cue && cue.position) ? Number(cue.position.y) : Number(rec.cueY || 0);
            var roughAngle = computeRoughAimAngle(startAngle, targetAngle, originX, originY, table, cue);
            if (roughAngle !== null) {
                applyAimAngle(roughAngle, true);
                var tapPauseMs = fast ?
                    scaleFastMs(Math.round(randRange(110, 165)), 55) :
                    scaleMs(Math.round(randRange(340, 560)), 110);
                schedule(tapPauseMs, function () {
                    if (!isOwnTurn(guide)) {
                        done({ok: false, reason: '非本人回合，已阻止击球'});
                        return;
                    }
                    if (typeof root.CueRotatedAimEvent === 'function' && root.egret) {
                        pushAimEvent(view, new root.CueRotatedAimEvent(roughAngle, root.egret.getTimer()));
                    }
                    runFineTune(roughAngle, tuiQiu);
                });
            } else {
                var preFinePauseMs = fast ?
                    scaleFastMs(Math.round(randRange(90, 140)), 45) :
                    scaleMs(Math.round(randRange(280, 480)), 90);
                schedule(preFinePauseMs, function () {
                    if (!isOwnTurn(guide)) {
                        done({ok: false, reason: '非本人回合，已阻止击球'});
                        return;
                    }
                    runFineTune(startAngle, tuiQiu);
                });
            }
        }

        function startMoveCue() {
            if (!(rec.moveCue && cue && cue.movable === true)) {
                startAimSweep();
                return;
            }
            var origX = cue.position ? Number(cue.position.x) : 0;
            var origY = cue.position ? Number(cue.position.y) : 0;
            var pos = clampCuePosition(table, cue, rec.cueX, rec.cueY);
            var steps = 5;
            var idx = 0;
            function nextMove() {
                if (!isOwnTurn(guide)) {
                    done({ok: false, reason: '非本人回合，已阻止击球'});
                    return;
                }
                idx++;
                var t = idx / steps;
                var nx = origX + (pos.x - origX) * t;
                var ny = origY + (pos.y - origY) * t;
                applyCuePos(nx, ny, idx >= steps);
                if (idx < steps) {
                    schedule(moveStepMs, nextMove);
                } else {
                    schedule(movePostMs, startAimSweep);
                }
            }
            schedule(moveStepMs, nextMove);
        }

        if (rules && rules.isNeedNominate === true) {
            done({ok: false, reason: '等待报袋后再出杆'});
            return {cancel: function () {}};
        }

        schedule(initDelayMs, startMoveCue);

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

    function applyRecommendation(guide, rec) {
        if (!guide || !rec || !rec.ok) {
            return {ok: false, reason: '没有可对准的方案'};
        }
        if (!isOwnTurn(guide)) {
            return {ok: false, reason: '非本人操作回合，已阻止修改'};
        }
        var table = guide.m_cTable;
        var cue = typeof guide.getCueBall === 'function' ? guide.getCueBall() : table && table.cueBall;
        if (rec.moveCue && cue && cue.movable === true) {
            var pos = clampCuePosition(table, cue, rec.cueX, rec.cueY);
            if (typeof table.respotBall === 'function' && root.Table) {
                table.respotBall(cue, pos.x, pos.y, root.Table.nRESPOT_RULE_FIND_BEST_FIT || 0);
            } else if (typeof cue.spot === 'function') {
                cue.spot(pos.x, pos.y);
            } else if (cue.position) {
                cue.position.init(pos.x, pos.y);
            }
            if (typeof cue.updateVisualBall === 'function') {
                cue.updateVisualBall();
            }
        }
        var view = getView(guide);
        var pool = view && view.poolCanvas;
        var control = (pool && pool.englishControl) || (view && view._crossView);
        if (control) {
            try {
                control.englishX = rec.englishX;
                control.englishY = rec.englishY;
            } catch (ignored) {}
        }
        if (view && view._crossView && view._crossView !== control) {
            try {
                view._crossView.englishX = rec.englishX;
                view._crossView.englishY = rec.englishY;
            } catch (ignored) {}
        }
        if (guide.visualCue) {
            guide.visualCue.logicalRotation = rec.angle;
        }
        guide.aimAngle = rec.angle;
        if (typeof guide.updateGuide === 'function') {
            guide.updateGuide();
        }
        renderRecommendation(guide, rec);
        return {ok: true};
    }

    function overlayRecord(guide, create) {
        for (var i = 0; i < overlays.length; i++) {
            if (overlays[i].guide === guide) { return overlays[i]; }
        }
        if (!create || !root.egret || typeof root.egret.Shape !== 'function') { return null; }
        var shape = new root.egret.Shape();
        var record = {guide: guide, shape: shape};
        overlays.push(record);
        return record;
    }

    function clearRecommendation(guide) {
        if (!guide) {
            for (var i = overlays.length - 1; i >= 0; i--) {
                clearRecommendation(overlays[i].guide);
            }
            return;
        }
        for (var j = 0; j < overlays.length; j++) {
            if (overlays[j].guide === guide) {
                var shape = overlays[j].shape;
                if (shape && shape.graphics) { shape.graphics.clear(); }
                if (shape && shape.parent && typeof shape.parent.removeChild === 'function') {
                    shape.parent.removeChild(shape);
                }
                overlays.splice(j, 1);
                return;
            }
        }
    }

    function renderRecommendation(guide, rec) {
        if (!guide || !rec || !rec.ok || !guide.m_cUnitConverter || typeof guide.addChild !== 'function') {
            return false;
        }
        var record = overlayRecord(guide, true);
        if (!record) { return false; }
        var shape = record.shape;
        var g = shape.graphics;
        var units = guide.m_cUnitConverter;
        var table = guide.m_cTable;
        var cue = typeof guide.getCueBall === 'function' ? guide.getCueBall() : table && table.cueBall;
        var ballR = units.getVisualSize((cue && cue.radius) || 3.53);
        var cx = units.getVisualXPosition(rec.cueX);
        var cy = units.getVisualYPosition(rec.cueY);
        var tx = units.getVisualXPosition(rec.cueX + Math.cos(rec.angle) * 160);
        var ty = units.getVisualYPosition(rec.cueY + Math.sin(rec.angle) * 160);

        g.clear();
        // Highlight suggested cue-ball spot and aim vector
        g.lineStyle(3, 0xff55dd, 0.95);
        g.drawCircle(cx, cy, ballR + 2);
        g.moveTo(cx, cy);
        g.lineTo(tx, ty);

        // Highlight target pockets on the table
        var pockets = table && table.m_cTableProperties && table.m_cTableProperties.pockets;
        var pkR = units.getVisualSize((table && table.m_cTableProperties && table.m_cTableProperties.pocketRadius) || 8);
        if (pockets && rec.potted && rec.potted.length) {
            var seenPk = {};
            for (var i = 0; i < rec.potted.length; i++) {
                var pk = rec.potted[i].pocketIndex;
                if (pk < 0 || pk >= pockets.length || seenPk[pk]) { continue; }
                seenPk[pk] = true;
                var px = units.getVisualXPosition(pockets[pk].x);
                var py = units.getVisualYPosition(pockets[pk].y);
                var isSpecial = rec.goldenNine || (rec.targetPocket && rec.targetPocket.index === pk);
                g.lineStyle(3, isSpecial ? 0xffd43b : 0xff55dd, 0.98);
                g.drawCircle(px, py, pkR + 3);
                g.drawCircle(px, py, pkR + 7);
            }
        }
        shape.visible = true;
        if (shape.parent !== guide) { guide.addChild(shape); }
        return true;
    }

    function formatRecommendation(rec) {
        if (!rec) { return ''; }
        if (!rec.ok) { return rec.error || '未找到必下方案'; }
        var spinText = rec.englishY > 0.25 ? '低杆' : (rec.englishY < -0.25 ? '高杆' : '中杆');
        var pottedList = rec.potted || [];
        if (rec.isBreak && pottedList.length === 0) {
            return (rec.modeLabel || '') + '开球：强力炸散球堆 · ' + spinText + ' ' + rec.powerPct + '%力';
        }
        var pocketMap = {};
        var pkParts = [];
        for (var i = 0; i < pottedList.length; i++) {
            var p = pottedList[i];
            var pkName = POCKET_NAMES[p.pocketIndex] || ('袋' + p.pocketIndex);
            if (!pocketMap[pkName]) {
                pocketMap[pkName] = true;
                pkParts.push(pkName);
            }
        }
        var tags = [];
        if (rec.goldenNine) { tags.push('黄金9直胜'); }
        if (rec.hitTargetPocket && rec.targetPocket && rec.targetPocket.mul > 1) {
            tags.push(rec.targetPocket.mul + '倍袋+' + rec.bountyScore + '分');
        } else if (rec.mode === 'bounty' && rec.bountyScore > 0) {
            tags.push('预计+' + rec.bountyScore + '分');
        }
        return (rec.modeLabel || '') + (rec.isBreak ? '开球' : '10倍袋') +
            '：必进' + pottedList.length + '球(' + pkParts.join('/') + ')' +
            (tags.length ? ' · ' + tags.join(' ') : '') +
            ' · ' + spinText + ' ' + rec.powerPct + '%力';
    }

    root.__poolGuideBreakSolver = {
        POCKET_NAMES: POCKET_NAMES,
        available: available,
        detectContext: detectContext,
        isReadyForAutoBreak: isReadyForAutoBreak,
        isReadyForAutoNineBreak9: isReadyForAutoNineBreak9,
        isReadyForAutoLag: isReadyForAutoLag,
        breakSignature: breakSignature,
        lagSignature: lagSignature,
        solveSync: solveSync,
        solveAsync: solveAsync,
        solveNineGoldenBreakSync: solveNineGoldenBreakSync,
        solveNineGoldenBreakAsync: solveNineGoldenBreakAsync,
        solveTuiQiuLagSync: solveTuiQiuLagSync,
        solveTuiQiuLagAsync: solveTuiQiuLagAsync,
        executeShot: executeShot,
        executeShotAsync: executeShotAsync,
        setShotSpeedMode: setShotSpeedMode,
        getShotSpeedMode: getShotSpeedMode,
        getShotSpeedFactor: getShotSpeedFactor,
        scaleDelayByShotSpeed: scaleDelayByShotSpeed,
        isPowerControlEnabled: isPowerControlEnabled,
        readMaxSpin: readMaxSpin,
        clampSpin: clampSpin,
        applyRecommendation: applyRecommendation,
        renderRecommendation: renderRecommendation,
        clearRecommendation: clearRecommendation,
        formatRecommendation: formatRecommendation,
        buildSimulator: buildSimulator,
        syncClonedBallMasses: syncClonedBallMasses,
        clampCuePosition: clampCuePosition,
        onPlayTable: onPlayTable,
        isOwnTurn: isOwnTurn,
        isTableBusy: isTableBusy,
        resolvePocketIndex: resolvePocketIndex,
        truncate: truncate
    };
}(window));
