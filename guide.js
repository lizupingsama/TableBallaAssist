/* Executed inside the game's WebView. ES5 syntax for older Android WebViews. */
(function (root) {
    'use strict';
    var KEY = '__poolGuideExtender';
    var previous = root[KEY];
    var request = root.__poolGuideRequest || {action: 'status'};
    var constructors = [root.VisualGuide, root.VisualGuideJiaoCheng];

    function discoverGuides() {
        var stage = root.egret && root.egret.MainContext &&
            root.egret.MainContext.instance && root.egret.MainContext.instance.stage;
        var stack = stage ? [stage] : [];
        var result = [];
        var visited = 0;
        while (stack.length && visited++ < 20000) {
            var item = stack.pop();
            if (!item) { continue; }
            for (var c = 0; c < constructors.length; c++) {
                if (constructors[c] && item instanceof constructors[c]) {
                    result.push(item);
                    break;
                }
            }
            var children = item.$children || item._children;
            if (children && typeof children.length === 'number') {
                for (var i = 0; i < children.length; i++) { stack.push(children[i]); }
            }
        }
        return result;
    }

    function redraw() {
        var guides = discoverGuides();
        var errors = [];
        for (var i = 0; i < guides.length; i++) {
            try { guides[i].updateGuide(); } catch (error) { errors.push(String(error)); }
        }
        return {guides: guides.length, errors: errors};
    }

    function status(state) {
        return {
            ok: true,
            installed: !!state,
            settings: state ? state.settings : null,
            methods: state ? state.records.length : 0,
            lengthCalls: state ? state.lengthCalls : 0,
            lastLength: state ? state.lastLength : null,
            lastPrediction: state ? state.lastPrediction : null,
            bankError: state ? state.bankError : null,
            physicsError: state ? state.physicsError : null,
            firstHitPocketReady: !!(state && state.pocketHooks),
            pocketHits: state ? state.pocketHits : 0,
            lastPocket: state ? state.lastPocket : null,
            pocketError: state ? state.pocketError : null,
            blockedPopups: state ? state.blockedPopups : 0,
            guides: discoverGuides().length,
            title: root.document ? root.document.title : ''
        };
    }

    var BLOCKED_AD_POPUP_CLASSES = [
        'TipsManagerView',
        'FirstRechargeView',
        'NewGamerView',
        'PrivilegeView',
        'CueSaleScrollerView',
        'AdRealizationView',
        'CueMakeView',
        'CashGiftView',
        'znqMainView',
        'meiritehuiView',
        'returnRewardView',
        'Main618View',
        'monthCardView',
        'noviceRechargeOneView',
        'noviceRechargeView',
        'HuiZhangMainView',
        'RankEndView',
        'CommEventView'
    ];
    function isBlockedAdPopup(item) {
        if (!item || typeof item !== 'object') { return false; }
        if (typeof item.wdClassName === 'string' &&
            BLOCKED_AD_POPUP_CLASSES.indexOf(item.wdClassName) >= 0) {
            return true;
        }
        var tipsMod = root.ModuleManager && root.ModuleManager.tipsManagerModule;
        if (tipsMod && item.module === tipsMod) {
            return true;
        }
        return false;
    }
    function purgeQueuedAdPopups(targetState) {
        var pwm = root.PopupWindowManager;
        if (!pwm) { return; }
        var queue = pwm._popDataArr;
        if (queue && typeof queue.length === 'number' && typeof queue.splice === 'function') {
            for (var i = queue.length - 1; i >= 0; i--) {
                if (isBlockedAdPopup(queue[i])) {
                    queue.splice(i, 1);
                    if (targetState) { targetState.blockedPopups = (targetState.blockedPopups || 0) + 1; }
                }
            }
        }
        var cur = pwm._curOpenData;
        if (cur && isBlockedAdPopup(cur)) {
            if (cur.module && typeof cur.module.removeEventListener === 'function' &&
                root.egret && root.egret.Event && root.egret.Event.COMPLETE) {
                try { cur.module.removeEventListener(root.egret.Event.COMPLETE, pwm.onWindowOpenComplete, pwm); } catch (ignored) {}
            }
            if (cur.module && typeof cur.module.closeWindow === 'function' && cur.wdType !== undefined) {
                try { cur.module.closeWindow(cur.wdType); } catch (ignored) {}
            }
            var win = root.UIManager && root.UIManager.instance &&
                typeof root.UIManager.instance.getWindowByClassName === 'function' && cur.wdClassName ?
                root.UIManager.instance.getWindowByClassName(cur.wdClassName) : null;
            if (win && typeof win.close === 'function') {
                try { win.close(); } catch (ignored) {}
            }
            if (pwm._curOpenData === cur) {
                pwm._curOpenData = null;
                if (typeof pwm.delayPlayNext === 'function') {
                    try { pwm.delayPlayNext(); } catch (ignored) {}
                }
            }
            if (targetState) { targetState.blockedPopups = (targetState.blockedPopups || 0) + 1; }
        }
    }

    if (typeof root.VisualGuide !== 'function') {
        return {ok: false, reason: 'game-not-ready', title: root.document ? root.document.title : ''};
    }
    if (typeof root.VisualGuide.calculateGuideLength !== 'function' ||
        typeof root.VisualGuide.prototype.drawGuideLessSharpAngle !== 'function') {
        return {ok: false, reason: 'unsupported-guide-api'};
    }
    if (request.action === 'status') { return status(previous); }
    if (request.action === 'restore') {
        if (previous) {
            if (root.__poolGuideRemote) {
                root.__poolGuideRemote.disposeAll();
                delete root.__poolGuideRemote;
                delete root.__poolGuideRemoteConfig;
            }
            if (root.__poolGuideBreakSolver && typeof root.__poolGuideBreakSolver.clearRecommendation === 'function') {
                root.__poolGuideBreakSolver.clearRecommendation();
            }
            if (root.__poolGuideEightBallAuto && typeof root.__poolGuideEightBallAuto.clear === 'function') {
                root.__poolGuideEightBallAuto.clear();
            }
            if (root.__poolGuideWuJinAuto && typeof root.__poolGuideWuJinAuto.clear === 'function') {
                root.__poolGuideWuJinAuto.clear();
            }
            if (previous.controls) { previous.controls.dispose(); }
            var overlays = (previous.overlays || []).slice();
            for (var o = 0; o < overlays.length; o++) {
                if (overlays[o].dispose) { overlays[o].dispose(); continue; }
                overlays[o].shape.graphics.clear();
                if (overlays[o].shape.parent) { overlays[o].shape.parent.removeChild(overlays[o].shape); }
                if (overlays[o].topShape) {
                    overlays[o].topShape.graphics.clear();
                    if (overlays[o].topShape.parent) { overlays[o].topShape.parent.removeChild(overlays[o].topShape); }
                }
            }
            for (var r = previous.records.length - 1; r >= 0; r--) {
                var record = previous.records[r];
                // Do not overwrite a subsequent hook owned by another tool.
                if (record.owner[record.name] === record.replacement) {
                    record.owner[record.name] = record.original;
                }
            }
            var descriptors = previous.descriptors || [];
            for (var d = descriptors.length - 1; d >= 0; d--) {
                var descriptor = descriptors[d];
                var currentDesc = Object.getOwnPropertyDescriptor(descriptor.owner, descriptor.name);
                if (currentDesc && currentDesc.set === descriptor.setter) {
                    Object.defineProperty(descriptor.owner, descriptor.name, descriptor.original);
                }
            }
            delete root[KEY];
        }
        var restored = status(null);
        restored.redraw = redraw();
        return restored;
    }
    if (request.action !== 'apply') { throw new Error('Unknown action'); }
    var input = request.settings || {};
    var mode = input.mode || 'fixed';
    var length = Number(input.length === undefined ? 220 : input.length);
    var factor = Number(input.factor === undefined ? 6 : input.factor);
    var bankCount = Number(input.bankCount === undefined ? 3 : input.bankCount);
    if ((mode !== 'fixed' && mode !== 'multiply') || !isFinite(length) ||
        length < 10 || length > 1500 || !isFinite(factor) || factor < 1 || factor > 30 ||
        !isFinite(bankCount) || Math.floor(bankCount) !== bankCount || bankCount < 1 || bankCount > 6) {
        throw new Error('Invalid guide length settings');
    }
    var settings = {mode: mode, length: length, factor: factor,
        showSplit: input.showSplit === true, bankPrediction: input.bankPrediction === true, bankCount: bankCount,
        originalGuide: input.originalGuide === true,
        firstHitPocket: input.firstHitPocket === true,
        snookerAllReds: input.snookerAllReds === true,
        eightBallAllButBlack: input.eightBallAllButBlack === true,
        autoBreak: input.autoBreak === true,
        autoNineBreak9: input.autoNineBreak9 === true,
        autoLagLeftRail: input.autoLagLeftRail === true,
        autoEightBall: input.autoEightBall === true,
        autoEightStyle: input.autoEightStyle === 'aggressive' ? 'aggressive' : 'steady',
        autoShotSpeed: (input.autoShotSpeed === 'medium' || input.autoShotSpeed === 'fast') ? input.autoShotSpeed : 'slow',
        autoRankMatch: input.autoRankMatch === true,
        autoWuJin: input.autoWuJin === true,
        autoWuJinLoop: input.autoWuJinLoop === true,
        autoSnooker: input.autoSnooker === true,
        autoLuckBall: input.autoLuckBall === true};
    if (root.__poolGuideBreakSolver && typeof root.__poolGuideBreakSolver.setShotSpeedMode === 'function') {
        root.__poolGuideBreakSolver.setShotSpeedMode(settings.autoShotSpeed);
    }
    if (root.__poolGuideEightBallAuto && typeof root.__poolGuideEightBallAuto.setStyleMode === 'function') {
        root.__poolGuideEightBallAuto.setStyleMode(settings.autoEightStyle);
    }
    if (root.__poolGuideSnookerAuto && typeof root.__poolGuideSnookerAuto.setStyleMode === 'function') {
        root.__poolGuideSnookerAuto.setStyleMode(settings.autoEightStyle);
    }
    if (hasPocketOption(settings) && !pocketApiAvailable()) {
        return {ok: false, reason: 'unsupported-first-hit-pocket-api'};
    }
    if (settings.snookerAllReds && (!root.BallPropertiesSnk ||
        root.BallPropertiesSnk.BALL_CLASSIFICATION_REDBALL === undefined)) {
        return {ok: false, reason: 'unsupported-snooker-red-api'};
    }
    if (previous) {
        previous.settings = settings;
        if (hasPocketOption(settings)) { installPocketHooks(previous); }
        if (!settings.bankPrediction || settings.originalGuide) {
            previous.lastPrediction = null;
            previous.bankError = null;
            for (var po = 0; po < previous.overlays.length; po++) {
                hideOverlayEntry(previous.overlays[po]);
            }
        }
        if (root.__poolGuidePhysics) {
            var existingGuides = discoverGuides();
            for (var pg = 0; pg < existingGuides.length; pg++) { root.__poolGuidePhysics.invalidate(existingGuides[pg]); }
        }
        purgeQueuedAdPopups(previous);
        var updated = status(previous);
        updated.redraw = redraw();
        return updated;
    }

    var state = {settings: settings, records: [], descriptors: [], overlays: [], bankPool: [], active: 0,
        drawStamp: 0, updateCount: 0, lengthCalls: 0, lastLength: null, lastPrediction: null, bankError: null,
        physicsError: null, pocketHooks: false, pocketHits: 0, lastPocket: null, pocketError: null, blockedPopups: 0};
    var EPSILON = 0.000001;

    function hasPocketOption(options) {
        return options.firstHitPocket || options.snookerAllReds || options.eightBallAllButBlack;
    }
    function modeMatches(names) {
        var types = root.GameType;
        var active = root.BaseDef && root.BaseDef.gameType;
        if (!types || active === undefined) { return false; }
        for (var i = 0; i < names.length; i++) {
            if (types[names[i]] !== undefined && types[names[i]] === active) { return true; }
        }
        return false;
    }
    function pocketMode() {
        if (modeMatches(['SNK', 'SNK_PRIVATE', 'SNK_CLUB', 'RANK_BALL_SNK',
            'SNK_Practice', 'SNK_XIANShi', 'DJS_SNK'])) { return 'snooker'; }
        if (modeMatches(['BALL_8', 'BALL_8_PRIVATE', 'BALL_8_CLUB', 'RANK_BALL_8',
            'BALL_8_Practice', 'BALL_8_AI', 'BALL_8_10WIN', 'BALL_8_WINTER', 'DJS_8BALL'])) { return 'eight'; }
        return 'other';
    }
    function isSnookerRed(ball) {
        var properties = root.BallPropertiesSnk;
        return !!(properties && properties.BALL_CLASSIFICATION_REDBALL !== undefined &&
            ball.number === 1 && ball.classification === properties.BALL_CLASSIFICATION_REDBALL);
    }
    function selectPocketCandidates(table, target, options, mode) {
        var balls = table && (table.m_cBalls || table.balls);
        var cue = table && table.cueBall;
        if (!balls || typeof balls.filter !== 'function' || table._isTuiQiu || !target ||
            balls.indexOf(target) < 0 || target === cue || target.number <= 0 ||
            !root.LogicalBall || target.state !== root.LogicalBall.nSTATE_IN_PLAY ||
            target.classification === root.LogicalBall.BALL_CLASSIFICATION_VIRTUAL) { return []; }
        function available(ball) {
            return ball !== cue && ball.state === root.LogicalBall.nSTATE_IN_PLAY &&
                ball.classification !== root.LogicalBall.BALL_CLASSIFICATION_VIRTUAL;
        }
        if (mode === 'eight' && options.eightBallAllButBlack) {
            var numbered = balls.filter(function (ball) {
                return available(ball) && ball.number >= 1 && ball.number <= 15 && ball.number !== 8;
            });
            if (numbered.length) { return numbered; }
        }
        if (mode === 'snooker' && options.snookerAllReds) {
            var reds = balls.filter(function (ball) {
                return available(ball) && isSnookerRed(ball);
            });
            if (reds.length) { return isSnookerRed(target) ? reds : []; }
        }
        return options.firstHitPocket ? [target] : [];
    }

    function pocketApiAvailable() {
        var table = root.Table && root.Table.prototype;
        var ball = root.LogicalBall;
        return !!(table && typeof table.takeShot === 'function' &&
            typeof table.handleCollision === 'function' && ball &&
            ball.nSTATE_IN_PLAY !== undefined && ball.nSTATE_IN_POCKET !== undefined &&
            ball.nSTATE_POCKETED !== undefined && ball.nSTATE_OFF_TABLE !== undefined &&
            typeof root.BallPocketCollision === 'function' && typeof root.TableBallEvent === 'function' &&
            root.TableBallEvent.BALL_ENTERED_POCKET && root.TableBallEvent.BALL_POCKETED &&
            root.egret && typeof root.egret.getTimer === 'function');
    }
    function installPocketHooks(current) {
        if (current.pocketHooks) { return; }
        current.pocketHits = 0;
        current.lastPocket = null;
        current.pocketError = null;
        var shotKey = '__poolGuideFirstHitPocketShot';
        var owner = {};
        var proto = root.Table.prototype;
        function hook(name, factory) {
            var original = proto[name];
            var replacement = factory(original);
            current.records.push({owner: proto, name: name, original: original, replacement: replacement});
            proto[name] = replacement;
        }
        function pocketTarget(table, target) {
            var properties = table.m_cTableProperties;
            var pockets = properties && properties.pockets;
            var results = table.m_cShotResults;
            var runner = table.m_cBallRunner;
            var useRunner = table.isBallRunnerAni && root.BaseDef && root.GameType &&
                root.BaseDef.gameType !== root.GameType.LEVEL_MODE;
            if (!pockets || !target.position || !target.velocity ||
                typeof target.stopMoving !== 'function' || !results ||
                typeof results.ballPocketed !== 'function' || typeof table.dispatchEvent !== 'function' ||
                (useRunner && (!runner || typeof runner.addBall !== 'function'))) {
                throw new Error('First-hit pocket table API unavailable');
            }
            var nearest = -1;
            var distance = Infinity;
            for (var i = 0; i < pockets.length; i++) {
                var pocket = pockets[i];
                if (!pocket) { continue; }
                var dx = pocket.x - target.position.x;
                var dy = pocket.y - target.position.y;
                var squared = dx * dx + dy * dy;
                if (isFinite(squared) && squared < distance) { nearest = i; distance = squared; }
            }
            if (nearest < 0) { throw new Error('No valid pocket available'); }
            var force = Math.sqrt(target.velocity.x * target.velocity.x + target.velocity.y * target.velocity.y);
            var collision = new root.BallPocketCollision(target, nearest, 0, isFinite(force) ? force : 0);
            var entered = new root.TableBallEvent(root.TableBallEvent.BALL_ENTERED_POCKET, target, nearest);
            var pocketed = new root.TableBallEvent(root.TableBallEvent.BALL_POCKETED, target);
            // Match the real table's result/event/runner sequence. Rule analysis remains original.
            target.enterPocketIndex = nearest;
            target.inPocketTime = root.egret.getTimer();
            target.state = root.LogicalBall.nSTATE_IN_POCKET;
            results.ballPocketed(collision);
            table.dispatchEvent(entered);
            target.stopMoving();
            if (useRunner) {
                target.state = root.LogicalBall.nSTATE_POCKETED;
                runner.addBall(target);
            } else {
                target.state = root.LogicalBall.nSTATE_OFF_TABLE;
            }
            target.modified = true;
            table.dispatchEvent(pocketed);
            current.pocketHits++;
            current.lastPocket = {ball: target.number, pocket: nearest};
        }
        hook('takeShot', function (original) {
            return function () {
                var own = this.shotPlayerLocalIndex === 0 && !this._isTuiQiu;
                this[shotKey] = {owner: owner, used: false, sweepUsed: false, mode: pocketMode(),
                    options: {firstHitPocket: own && current.settings.firstHitPocket,
                        snookerAllReds: own && current.settings.snookerAllReds,
                        eightBallAllButBlack: own && current.settings.eightBallAllButBlack}};
                try { return original.apply(this, arguments); }
                catch (error) { delete this[shotKey]; throw error; }
            };
        });
        hook('handleCollision', function (original) {
            return function (collision) {
                var shot = Object.prototype.hasOwnProperty.call(this, shotKey) ? this[shotKey] : null;
                var target = null;
                var firstContact = false;
                if (shot && shot.owner === owner && collisionIs(collision, 'BallBallCollision')) {
                    var cue = this.cueBall;
                    if (collision.ballA === cue) { target = collision.ballB; }
                    else if (collision.ballB === cue) { target = collision.ballA; }
                    if (target && this.m_cBalls && this.m_cBalls.indexOf(target) >= 0 && target.number > 0 &&
                        target.classification !== root.LogicalBall.BALL_CLASSIFICATION_VIRTUAL) {
                        firstContact = !shot.used;
                        shot.used = true;
                    } else { target = null; }
                }
                // Record the actual first contact before adding the pocket result.
                var result = original.apply(this, arguments);
                if (!target || this.shotPlayerLocalIndex !== 0 || this._isTuiQiu ||
                    target.state !== root.LogicalBall.nSTATE_IN_PLAY) { return result; }
                var candidates = [];
                var options = shot.options;
                var live = current.settings;
                var selection = {firstHitPocket: firstContact && options.firstHitPocket && live.firstHitPocket,
                    snookerAllReds: options.snookerAllReds && live.snookerAllReds,
                    eightBallAllButBlack: options.eightBallAllButBlack && live.eightBallAllButBlack};
                // A sweep takes priority while eligible balls remain. Once cleared, only the
                // armed first contact may fall back to single-ball entry on a later shot.
                if (shot.mode === 'eight' && options.eightBallAllButBlack) {
                    if (!shot.sweepUsed && live.eightBallAllButBlack) {
                        candidates = selectPocketCandidates(this, target, selection, shot.mode);
                        if (candidates.length) { shot.sweepUsed = true; }
                    }
                } else if (shot.mode === 'snooker' && options.snookerAllReds) {
                    if (!shot.sweepUsed && live.snookerAllReds) {
                        candidates = selectPocketCandidates(this, target, selection, shot.mode);
                        if (candidates.length) { shot.sweepUsed = true; }
                    }
                } else if (firstContact && options.firstHitPocket && live.firstHitPocket) {
                    candidates = selectPocketCandidates(this, target, selection, shot.mode);
                }
                var errors = [];
                for (var i = 0; i < candidates.length; i++) {
                    var ball = candidates[i];
                    if (ball.state !== root.LogicalBall.nSTATE_IN_PLAY ||
                        ball.classification === root.LogicalBall.BALL_CLASSIFICATION_VIRTUAL) { continue; }
                    try { pocketTarget(this, ball); }
                    catch (error) { errors.push(String(error)); }
                }
                if (candidates.length) { current.pocketError = errors.length ? errors.join('; ') : null; }
                return result;
            };
        });
        current.pocketHooks = true;
    }

    function resolveTopHost(guide) {
        var view = guide._gameView || (guide.parent && guide.parent.parent && guide.parent.parent._gameView);
        var cueParent = guide.visualCue && guide.visualCue.parent;
        var topSprite = root.StageReferance && root.StageReferance.instance && root.StageReferance.instance.topSprite;
        var stage = guide.stage || (root.egret && root.egret.MainContext &&
            root.egret.MainContext.instance && root.egret.MainContext.instance.stage);
        var candidates = [view, cueParent, topSprite, stage, guide.parent];
        for (var i = 0; i < candidates.length; i++) {
            var candidate = candidates[i];
            if (candidate && candidate !== guide && typeof candidate.addChild === 'function') {
                return candidate;
            }
        }
        return null;
    }
    function ensureOnTop(topShape, host) {
        if (!host) { return; }
        if (topShape.parent !== host) {
            if (topShape.parent && typeof topShape.parent.removeChild === 'function') {
                topShape.parent.removeChild(topShape);
            }
            host.addChild(topShape);
            return;
        }
        if (typeof host.getChildIndex === 'function' && typeof host.setChildIndex === 'function' &&
            typeof host.numChildren === 'number') {
            if (host.getChildIndex(topShape) < host.numChildren - 1) {
                host.setChildIndex(topShape, host.numChildren - 1);
            }
            return;
        }
        if (Array.isArray(host.children) && host.children.length > 1 &&
            host.children[host.children.length - 1] !== topShape && typeof host.removeChild === 'function') {
            host.removeChild(topShape);
            host.addChild(topShape);
        }
    }
    function mapToHost(guide, host, x, y) {
        if (!host || host === guide || typeof guide.localToGlobal !== 'function' ||
            typeof host.globalToLocal !== 'function') {
            return {x: x, y: y};
        }
        var pt = root.egret && typeof root.egret.Point === 'function' ? new root.egret.Point() : {x: 0, y: 0};
        var globalPt = guide.localToGlobal(x, y, pt) || pt;
        var localPt = host.globalToLocal(globalPt.x, globalPt.y, pt) || pt;
        return {x: localPt.x, y: localPt.y};
    }
    function readVisible(node) {
        try { return node.visible; }
        catch (ignored) { return node.$visible; }
    }
    function readAlpha(node) {
        try { return node.alpha; }
        catch (ignored) { return node.$alpha; }
    }
    function isOpponentCueGuide(guide) {
        var cue = guide && guide.visualCue;
        var view = guide && (guide._gameView || (cue && cue._gameView));
        var pool = view && view.poolCanvas;
        return !!(cue && pool && ((pool.otherPlayerCue && pool.otherPlayerCue === cue) ||
            (pool.visualCue && pool.visualCue !== cue)));
    }
    function isOwnTuiQiuCue(cue) {
        var view = cue && cue._gameView;
        var pool = view && view.poolCanvas;
        var rules = view && (view.rule || (pool && pool.rules));
        var table = (rules && rules.table) || (cue && cue.m_cTable);
        var guide = cue && (cue.m_cVisualGuide || cue.visualGuide);
        if (!cue || !view || !pool) { return false; }
        if (!(rules && rules.isTuiQiu) && !(table && table._isTuiQiu)) { return false; }
        if (pool.visualCue !== cue || (pool.otherPlayerCue && pool.otherPlayerCue === cue)) { return false; }
        if (view._isAddGame === false || view._isGuanZhan || view.isGuanZhan ||
            view.isPlayback || view._isPlayback || view._playback) { return false; }
        var name = view.__class__ || (view.constructor && view.constructor.name) || '';
        if (/Preview|Playback|Replay|Record|GuanZhan/i.test(name)) { return false; }
        if (guide && guide._isGuanZhan) { return false; }
        return !(view._chairUsers && view._chairUsers.length > 0 && !(view.myChairId > 0));
    }
    function syncTuiQiuGuide(guide) {
        var cue = guide && guide.visualCue;
        if (!cue || !isOwnTuiQiuCue(cue)) { return false; }
        if (readVisible(cue) !== false && readVisible(guide) === false) {
            guide.visible = true;
        }
        if (readVisible(guide) !== false && readAlpha(guide) <= 0.01) {
            var cueAlpha = readAlpha(cue);
            if (typeof cueAlpha !== 'number' || cueAlpha > 0.01) {
                guide.alpha = typeof cueAlpha === 'number' ? cueAlpha : 1;
            }
        }
        var targetAngle = (cue.isLockAngle && isFinite(cue.lockAngle)) ? cue.lockAngle :
            (!isFinite(cue.logicalRotation) ? 0 : null);
        if (targetAngle !== null && cue.logicalRotation !== targetAngle) {
            var before = state.updateCount;
            cue.logicalRotation = targetAngle;
            guide.aimAngle = targetAngle;
            if (state.updateCount !== before) { return true; }
        } else if (!isFinite(guide.m_nAimAngle) && isFinite(cue.logicalRotation)) {
            guide.aimAngle = cue.logicalRotation;
        }
        return false;
    }
    function isGuideDisplayed(guide, topShape) {
        if (!guide || guide._isGuanZhan || isOpponentCueGuide(guide)) { return false; }
        if (guide.visualCue && readVisible(guide.visualCue) === false) { return false; }
        if (guide.stage !== undefined && !guide.stage && topShape && topShape.parent && topShape.parent !== guide) {
            return false;
        }
        var node = guide;
        while (node) {
            var alpha = readAlpha(node);
            if (readVisible(node) === false || (typeof alpha === 'number' && alpha <= 0.01)) {
                return false;
            }
            node = node.parent;
        }
        return true;
    }
    function overlayEntry(guide, create) {
        for (var i = 0; i < state.overlays.length; i++) {
            if (state.overlays[i].guide === guide) { return state.overlays[i]; }
        }
        if (!create) { return null; }
        var shape = new root.egret.Shape();
        shape.touchEnabled = false;
        var topShape = new root.egret.Shape();
        topShape.touchEnabled = false;
        topShape.visible = false;
        var removedEvent = root.egret.Event && root.egret.Event.REMOVED_FROM_STAGE;
        var enterFrameEvent = root.egret.Event && root.egret.Event.ENTER_FRAME;
        var entry = {guide: guide, shape: shape, topShape: topShape, hasEndpoints: false, endpoints: null,
            ballRadius: 0, lineWidth: 2, baseMapping: null};
        entry.sync = function () { syncTopShape(entry); };
        entry.dispose = function () {
            if (removedEvent && typeof guide.removeEventListener === 'function') {
                guide.removeEventListener(removedEvent, entry.dispose, guide);
            }
            if (enterFrameEvent && typeof topShape.removeEventListener === 'function') {
                topShape.removeEventListener(enterFrameEvent, entry.sync, topShape);
            }
            shape.graphics.clear();
            if (shape.parent) { shape.parent.removeChild(shape); }
            topShape.graphics.clear();
            topShape.visible = false;
            if (topShape.parent) { topShape.parent.removeChild(topShape); }
            if (root.__poolGuidePhysics) { root.__poolGuidePhysics.dispose(guide); }
            if (root.__poolGuideRemote) { root.__poolGuideRemote.dispose(guide); }
            state.overlays = state.overlays.filter(function (item) { return item !== entry; });
        };
        state.overlays.push(entry);
        if (removedEvent && typeof guide.addEventListener === 'function') {
            guide.addEventListener(removedEvent, entry.dispose, guide);
        }
        if (enterFrameEvent && typeof topShape.addEventListener === 'function') {
            topShape.addEventListener(enterFrameEvent, entry.sync, topShape);
        }
        return entry;
    }
    function overlayFor(guide, create) {
        var entry = overlayEntry(guide, create);
        return entry ? entry.shape : null;
    }
    function hideOverlayEntry(entry) {
        if (!entry) { return; }
        entry.shape.graphics.clear();
        entry.shape.visible = false;
        if (entry.topShape) {
            entry.topShape.graphics.clear();
            entry.topShape.visible = false;
            entry.topShape.__poolGuideMapping = null;
        }
        entry.hasEndpoints = false;
        entry.endpoints = null;
    }
    function virtualBall(source) {
        var ball = state.bankPool.length ? state.bankPool.pop() :
            new root.LogicalBall(source.number, source.radius, root.LogicalBall.BALL_CLASSIFICATION_VIRTUAL);
        ball.init(source.number, source.radius, root.LogicalBall.BALL_CLASSIFICATION_VIRTUAL);
        ball.position.x = source.position.x;
        ball.position.y = source.position.y;
        ball.velocity.x = 0;
        ball.velocity.y = 0;
        ball.spin.x = ball.spin.y = ball.spin.z = 0;
        ball.ballIndex = -1;
        ball.state = root.LogicalBall.nSTATE_IN_PLAY;
        ball.isOutTable = false;
        return ball;
    }
    function collisionIs(hit, name) {
        return !!hit && root.egret.is(hit, name);
    }
    function badFirstContact(guide, target) {
        var invalid;
        if (guide._setTargetBallNum !== undefined && guide._setTargetBallNum !== -1) {
            invalid = guide._setTargetBallNum !== target.number;
        } else if (guide.m_nLegalContactClassArr && guide.m_nLegalContactClassArr.length) {
            invalid = guide.m_nLegalContactClassArr.indexOf(target.classification) < 0;
        } else {
            invalid = target.classification !== guide.m_nLegalContactClass;
        }
        if (guide.m_bBadContactEnabled && invalid &&
            (!guide._gameView || guide._gameView.isMainPlayerOperation())) { return true; }
        var types = root.GameType;
        var gameType = root.BaseDef && root.BaseDef.gameType;
        return !!(types && !guide.m_bBadContactEnabled && target.number === 8 &&
            (gameType === types.BALL_8 || gameType === types.RANK_BALL_8 || gameType === types.BALL_8_PRIVATE));
    }
    function pocketTime(ball, properties, limit) {
        var pockets = properties.pockets || [];
        var radius = properties.pocketRadius;
        if (!(radius > 0) || !isFinite(radius)) { return null; }
        var vx = ball.velocity.x, vy = ball.velocity.y;
        var a = vx * vx + vy * vy;
        var nearest = null;
        for (var i = 0; i < pockets.length; i++) {
            var dx = ball.position.x - pockets[i].x, dy = ball.position.y - pockets[i].y;
            var c = dx * dx + dy * dy - radius * radius;
            var b = 2 * (dx * vx + dy * vy);
            var discriminant = b * b - 4 * a * c;
            if (c <= 0) { return 0; }
            if (discriminant < 0 || b >= 0) { continue; }
            var time = (-b - Math.sqrt(discriminant)) / (2 * a);
            if (time >= 0 && time <= limit && (nearest === null || time < nearest)) { nearest = time; }
        }
        return nearest;
    }
    function traceBankPath(ball, scene, banks, budget, segments) {
        // Queries run on a shadow table. No live ball state or velocity is changed.
        for (var step = 0; step <= state.settings.bankCount; step++) {
            var speed = Math.sqrt(ball.velocity.x * ball.velocity.x + ball.velocity.y * ball.velocity.y);
            if (!isFinite(speed) || speed <= EPSILON || budget <= EPSILON) { break; }
            var limit = budget / speed;
            var hit = scene.findFirstCollisionBall(ball, limit);
            var time = hit ? hit.time : limit;
            if (!isFinite(time) || time < 0 || time > limit + EPSILON) { break; }
            var pocket = pocketTime(ball, scene.m_cTableProperties, time);
            if (pocket !== null) { time = pocket; hit = null; }
            var startX = ball.position.x, startY = ball.position.y;
            ball.position.x += ball.velocity.x * time;
            ball.position.y += ball.velocity.y * time;
            if (!isFinite(ball.position.x) || !isFinite(ball.position.y)) { throw new Error('Invalid bank coordinates'); }
            if (time * speed > EPSILON) {
                segments.push([startX, startY, ball.position.x, ball.position.y]);
            }
            budget -= time * speed;
            if (pocket !== null) { return {banks: banks, budget: budget, pocket: true}; }
            if (!hit || time * speed <= EPSILON) { break; }
            if (collisionIs(hit, 'BallBallCollision')) { return {banks: banks, budget: budget, hit: hit}; }
            // Pocket jaws / point collisions end the preview; only actual cushion faces reflect.
            if (!collisionIs(hit, 'BallLineCollision') || banks >= state.settings.bankCount) { break; }
            root.PoolMath.ballLineCollision(ball, hit.theta);
            banks++;
        }
        return {banks: banks, budget: budget};
    }
    function bankPlan(guide, angle, split) {
        var table = guide.m_cTable;
        var cue = typeof guide.getCueBall === 'function' ? guide.getCueBall() : table && table.cueBall;
        if (!table || !cue) { return null; }
        if (root.__poolGuideRemote) {
            return root.__poolGuideRemote.predict(guide, angle, state.settings, badFirstContact, split);
        }
        if (root.__poolGuidePhysics) {
            try {
                var simulated = root.__poolGuidePhysics.predict(guide, angle, state.settings, badFirstContact, split);
                if (simulated) { state.physicsError = null; return simulated; }
            } catch (error) { state.physicsError = String(error); }
        }
        if (!root.LogicalBall || !root.PoolMath || typeof root.PoolMath.ballLineCollision !== 'function' ||
            typeof root.PoolMath.ballBallCollision !== 'function' || !table.m_cBalls ||
            !table.m_cTableProperties || typeof guide.addChild !== 'function' || !root.egret.Shape) {
            throw new Error('Bank prediction API unavailable');
        }
        var scene = Object.create(table);
        scene.m_cBalls = table.m_cBalls.filter(function (ball) { return ball !== cue; });
        var bounds = table.m_cTableCollisionBounds;
        var diagonal = bounds ? Math.sqrt(Math.pow(bounds.right - bounds.left, 2) +
            Math.pow(bounds.bottom - bounds.top, 2)) : 1500;
        var budget = (isFinite(diagonal) && diagonal > 0 ? diagonal : 1500) * (state.settings.bankCount + 2);
        var plan = {cue: [], target: [], cueBanks: 0, targetBanks: 0, pocketStops: 0, contact: null, foul: false, model: 'direction-only'};
        var moving = virtualBall(cue);
        var target = null;
        try {
            moving.velocity.x = Math.cos(angle);
            moving.velocity.y = Math.sin(angle);
            var first = traceBankPath(moving, scene, 0, budget, plan.cue);
            plan.cueBanks = first.banks;
            plan.pocketStops += first.pocket ? 1 : 0;
            if (!first.hit || !first.hit.ballB) { return plan; }
            var struck = first.hit.ballB;
            plan.contact = {x: moving.position.x, y: moving.position.y, radius: cue.radius, ball: struck};
            plan.foul = badFirstContact(guide, struck);
            if (plan.foul || !split) { return plan; }
            target = virtualBall(struck);
            root.PoolMath.ballBallCollision(moving, target);
            scene.m_cBalls = scene.m_cBalls.filter(function (ball) { return ball !== struck; });
            var cueResult = traceBankPath(moving, scene, first.banks, first.budget, plan.cue);
            var targetResult = traceBankPath(target, scene, 0, budget, plan.target);
            plan.cueBanks = cueResult.banks;
            plan.targetBanks = targetResult.banks;
            plan.pocketStops += (cueResult.pocket ? 1 : 0) + (targetResult.pocket ? 1 : 0);
            return plan;
        } finally {
            state.bankPool.push(moving);
            if (target) { state.bankPool.push(target); }
        }
    }
    function collectEndpoints(plan) {
        var endpoints = [];
        if (plan.target && plan.target.length > 0) {
            var tLast = plan.target[plan.target.length - 1];
            endpoints.push({kind: 'target', x: tLast[2], y: tLast[3], color: 0xffd479, foul: false});
        }
        if (plan.cue && plan.cue.length > 0) {
            var cLast = plan.cue[plan.cue.length - 1];
            endpoints.push({kind: 'cue', x: cLast[2], y: cLast[3], color: plan.foul ? 0xff4d4d : 0x79fff0, foul: !!plan.foul});
        } else if (plan.contact) {
            endpoints.push({kind: 'cue', x: plan.contact.x, y: plan.contact.y, color: plan.foul ? 0xff4d4d : 0x79fff0, foul: !!plan.foul});
        }
        return endpoints;
    }
    function drawEndpointMarker(graphics, x, y, ballVisualRadius, lineWidth, color, isFoul) {
        var stroke = Math.max(2, lineWidth * 0.9);
        var ringR = Math.max(5, Math.min(9, ballVisualRadius * 0.45));
        var inner = ringR * 0.78;
        var outer = ringR + Math.max(3.5, stroke * 1.4);
        var dotR = Math.max(1.8, Math.min(3, ringR * 0.34));
        function drawTicks(g) {
            if (isFoul) {
                var d0 = inner * 0.75;
                var d1 = outer * 0.75;
                g.moveTo(x - d1, y - d1); g.lineTo(x - d0, y - d0);
                g.moveTo(x + d0, y - d0); g.lineTo(x + d1, y - d1);
                g.moveTo(x - d1, y + d1); g.lineTo(x - d0, y + d0);
                g.moveTo(x + d0, y + d0); g.lineTo(x + d1, y + d1);
                return;
            }
            g.moveTo(x - outer, y); g.lineTo(x - inner, y);
            g.moveTo(x + inner, y); g.lineTo(x + outer, y);
            g.moveTo(x, y - outer); g.lineTo(x, y - inner);
            g.moveTo(x, y + inner); g.lineTo(x, y + outer);
        }
        graphics.lineStyle(stroke + 2.5, 0x06141a, 0.9);
        graphics.drawCircle(x, y, ringR);
        drawTicks(graphics);
        graphics.lineStyle(stroke, color, 0.98);
        graphics.drawCircle(x, y, ringR);
        drawTicks(graphics);
        if (typeof graphics.beginFill === 'function' && typeof graphics.endFill === 'function') {
            graphics.lineStyle(1.2, 0x06141a, 0.95);
            graphics.beginFill(0xffffff, 1);
            graphics.drawCircle(x, y, dotR);
            graphics.endFill();
        } else {
            graphics.lineStyle(stroke, 0xffffff, 1);
            graphics.drawCircle(x, y, dotR);
        }
        return ringR;
    }
    function renderTopEndpoints(entry, host, topMapping, p0, p1) {
        var guide = entry.guide;
        var topShape = entry.topShape;
        var units = guide.m_cUnitConverter;
        var graphics = topShape.graphics;
        graphics.clear();
        var hostScale = Math.sqrt((p1.x - p0.x) * (p1.x - p0.x) + (p1.y - p0.y) * (p1.y - p0.y)) || 1;
        var ballVisualRadius = units.getVisualSize(entry.ballRadius) * hostScale;
        var scaledLineWidth = entry.lineWidth * hostScale;
        var mapped = [];
        for (var i = 0; i < entry.endpoints.length; i++) {
            var ep = entry.endpoints[i];
            var vx = units.getVisualXPosition(ep.x);
            var vy = units.getVisualYPosition(ep.y);
            var pos = mapToHost(guide, host, vx, vy);
            var ringR = drawEndpointMarker(graphics, pos.x, pos.y, ballVisualRadius, scaledLineWidth, ep.color, ep.foul);
            mapped.push({hx: pos.x, hy: pos.y, ringR: ringR});
        }
        if (mapped.length === 2) {
            var dx = mapped[1].hx - mapped[0].hx;
            var dy = mapped[1].hy - mapped[0].hy;
            if (dx * dx + dy * dy < 9) {
                var outerR = mapped[1].ringR + 2.8;
                var stroke = Math.max(2, scaledLineWidth * 0.9);
                graphics.lineStyle(stroke + 2.5, 0x06141a, 0.9);
                graphics.drawCircle(mapped[1].hx, mapped[1].hy, outerR);
                graphics.lineStyle(stroke, 0xffd479, 0.98);
                graphics.drawCircle(mapped[1].hx, mapped[1].hy, outerR);
            }
        }
        topShape.__poolGuideMapping = topMapping;
    }
    function syncTopShape(entry) {
        if (!entry || !entry.topShape) { return; }
        if (!entry.hasEndpoints || !isGuideDisplayed(entry.guide, entry.topShape)) {
            entry.topShape.visible = false;
            return;
        }
        var host = resolveTopHost(entry.guide);
        ensureOnTop(entry.topShape, host);
        var p0 = mapToHost(entry.guide, host, 0, 0);
        var p1 = mapToHost(entry.guide, host, 1, 0);
        var topMapping = [entry.baseMapping || '', host ? 1 : 0, p0.x, p0.y, p1.x, p1.y].join('|');
        if (entry.topShape.__poolGuideMapping !== topMapping) {
            renderTopEndpoints(entry, host, topMapping, p0, p1);
        }
        entry.topShape.visible = true;
    }
    function drawBankPlan(guide, plan, alpha) {
        state.drawStamp++;
        var entry = overlayEntry(guide, true);
        var shape = entry.shape;
        var topShape = entry.topShape;
        var graphics = shape.graphics;
        var units = guide.m_cUnitConverter;
        var width = guide.lineSize || 2;
        var mapping = [units.getVisualXPosition(0), units.getVisualXPosition(1),
            units.getVisualYPosition(0), units.getVisualYPosition(1), width, alpha].join('|');
        graphics.clear();
        function draw(segments, color) {
            graphics.lineStyle(width, color, alpha);
            for (var i = 0; i < segments.length; i++) {
                var line = segments[i];
                graphics.moveTo(units.getVisualXPosition(line[0]), units.getVisualYPosition(line[1]));
                graphics.lineTo(units.getVisualXPosition(line[2]), units.getVisualYPosition(line[3]));
            }
        }
        draw(plan.cue, 0x79fff0);
        draw(plan.target, 0xffd479);
        if (plan.contact) {
            var x = units.getVisualXPosition(plan.contact.x), y = units.getVisualYPosition(plan.contact.y);
            graphics.lineStyle(width, plan.foul ? 0xff0000 : 0x79fff0, alpha);
            graphics.drawCircle(x, y, units.getVisualSize(plan.contact.radius));
            if (plan.foul) {
                graphics.moveTo(x - 5, y - 5);
                graphics.lineTo(x + 5, y + 5);
            } else {
                guide._hitBall = plan.contact.ball;
                if (guide.visualCue) { guide.visualCue.setRotationRate(.2); }
            }
        }
        shape.visible = true;
        if (shape.parent !== guide) { guide.addChild(shape); }
        var host = resolveTopHost(guide);
        var p0 = mapToHost(guide, host, 0, 0);
        var p1 = mapToHost(guide, host, 1, 0);
        var topMapping = [mapping, host ? 1 : 0, p0.x, p0.y, p1.x, p1.y].join('|');
        entry.endpoints = collectEndpoints(plan);
        entry.hasEndpoints = entry.endpoints.length > 0;
        var cueBall = typeof guide.getCueBall === 'function' ? guide.getCueBall() : guide.m_cTable && guide.m_cTable.cueBall;
        entry.ballRadius = cueBall && isFinite(cueBall.radius) ? cueBall.radius : 1;
        entry.lineWidth = width;
        entry.baseMapping = mapping;
        if (entry.hasEndpoints) {
            renderTopEndpoints(entry, host, topMapping, p0, p1);
        } else {
            topShape.graphics.clear();
            topShape.__poolGuideMapping = topMapping;
        }
        ensureOnTop(topShape, host);
        topShape.visible = entry.hasEndpoints && isGuideDisplayed(guide, topShape);
        // Keep only scalar/coordinate diagnostics; never retain a live ball in status.
        plan.contact = plan.contact ? {x: plan.contact.x, y: plan.contact.y, radius: plan.contact.radius} : null;
        state.lastPrediction = plan;
    }
    function replace(owner, name, factory) {
        if (!owner || typeof owner[name] !== 'function') { return; }
        var original = owner[name];
        var replacement = factory(original);
        state.records.push({owner: owner, name: name, original: original, replacement: replacement});
        owner[name] = replacement;
    }
    function lengthFactory(original) {
        return function (speed) {
            var oldLength = original.apply(this, arguments);
            // A stopped ball has no direction. Scaling its zero vector can produce NaN.
            if (!state.active || !isFinite(speed) || speed <= 0.000001 || !isFinite(oldLength)) {
                return oldLength;
            }
            var config = state.settings;
            var next = config.mode === 'fixed' ? Math.max(oldLength, config.length) :
                Math.min(1500, Math.max(0, oldLength) * config.factor);
            state.lengthCalls++;
            state.lastLength = {original: oldLength, extended: next};
            return next;
        };
    }
    function drawFactory(original) {
        return function () {
            var entry = overlayEntry(this, false);
            hideOverlayEntry(entry);
            if (this._isGuanZhan || isOpponentCueGuide(this) || state.settings.originalGuide) {
                return original.apply(this, arguments);
            }
            var hadFlag = Object.prototype.hasOwnProperty.call(this, '_isOpenFuZhu');
            var savedFlag = this._isOpenFuZhu;
            state.active++;
            if (state.settings.showSplit) { this._isOpenFuZhu = true; }
            try {
                if (state.settings.bankPrediction) {
                    try {
                        var plan = bankPlan(this, arguments[0], this._isOpenFuZhu);
                        if (plan) {
                            drawBankPlan(this, plan, isFinite(arguments[1]) ? arguments[1] : .5);
                            state.bankError = null;
                            return;
                        }
                    } catch (error) {
                        state.bankError = String(error);
                        hideOverlayEntry(overlayEntry(this, false));
                    }
                }
                return original.apply(this, arguments);
            } finally {
                state.active--;
                if (hadFlag) { this._isOpenFuZhu = savedFlag; }
                else { delete this._isOpenFuZhu; }
            }
        };
    }
    function updateGuideFactory(original) {
        return function () {
            state.updateCount++;
            if (!state.settings.originalGuide && syncTuiQiuGuide(this)) { return; }
            var before = state.drawStamp;
            try { return original.apply(this, arguments); }
            finally {
                var entry = overlayEntry(this, false);
                if (entry) {
                    if (state.drawStamp === before) { hideOverlayEntry(entry); }
                    else { syncTopShape(entry); }
                }
            }
        };
    }
    for (var n = 0; n < constructors.length; n++) {
        var ctor = constructors[n];
        if (typeof ctor !== 'function') { continue; }
        replace(ctor, 'calculateGuideLength', lengthFactory);
        replace(ctor, 'calculateGuideLength2', lengthFactory);
        replace(ctor.prototype, 'drawGuideLessSharpAngle', drawFactory);
        replace(ctor.prototype, 'drawGuideLessSharpAngle2', drawFactory);
        replace(ctor.prototype, 'updateGuide', updateGuideFactory);
    }
    if (typeof root.VisualCue === 'function' && root.VisualCue.prototype) {
        var cueProto = root.VisualCue.prototype;
        var visibleDesc = Object.getOwnPropertyDescriptor(cueProto, 'visible');
        if (visibleDesc && visibleDesc.configurable !== false && typeof visibleDesc.set === 'function') {
            var wrappedVisibleSet = function (visible) {
                visibleDesc.set.call(this, visible);
                if (!state.settings.originalGuide && visible && this.m_cVisualGuide && isOwnTuiQiuCue(this)) {
                    this.m_cVisualGuide.visible = true;
                }
            };
            Object.defineProperty(cueProto, 'visible', {
                get: visibleDesc.get,
                set: wrappedVisibleSet,
                enumerable: !!visibleDesc.enumerable,
                configurable: true
            });
            state.descriptors.push({
                owner: cueProto,
                name: 'visible',
                original: visibleDesc,
                setter: wrappedVisibleSet
            });
        }
    }
    if (hasPocketOption(settings)) { installPocketHooks(state); }
    if (typeof root.IndexView === 'function' && root.IndexView.prototype) {
        replace(root.IndexView.prototype, 'openAdWindow', function () {
            return function () {
                if (root.FirstRechargeModelNew && root.FirstRechargeModelNew.instance) {
                    this._model = root.FirstRechargeModelNew.instance;
                }
                if (root.GuideManager && root.GuideManager.instance &&
                    typeof root.GuideManager.instance.enterScene === 'function') {
                    root.GuideManager.instance.enterScene();
                }
                this.isOpen = true;
                state.blockedPopups = (state.blockedPopups || 0) + 1;
                return typeof root.Promise === 'function' ? root.Promise.resolve() : undefined;
            };
        });
        replace(root.IndexView.prototype, 'updataRankGiftSate', function () {
            return function () {
                if (root.LoginModel && root.LoginModel.instance && root.LoginModel.instance.getRankBuyId) {
                    state.blockedPopups = (state.blockedPopups || 0) + 1;
                }
            };
        });
    }
    if (root.PopupWindowManager && typeof root.PopupWindowManager.push === 'function') {
        replace(root.PopupWindowManager, 'push', function (original) {
            return function (item) {
                if (isBlockedAdPopup(item)) {
                    state.blockedPopups = (state.blockedPopups || 0) + 1;
                    return;
                }
                return original.apply(this, arguments);
            };
        });
    }
    purgeQueuedAdPopups(state);
    // Pure selection for the separate physics preview. Callers remove only matching clones.
    // Returned ball objects belong to the supplied table; no positions, states, or results are changed here.
    state.previewPocketCandidates = function (table, firstTarget) {
        return selectPocketCandidates(table, firstTarget, state.settings, pocketMode());
    };
    state.configurePocket = function (name, enabled) {
        if (['firstHitPocket', 'snookerAllReds', 'eightBallAllButBlack'].indexOf(name) < 0 || typeof enabled !== 'boolean') {
            throw new Error('Unknown pocket switch');
        }
        if (enabled && !pocketApiAvailable()) { throw new Error('当前游戏版本不支持入袋开关'); }
        if (enabled && name === 'snookerAllReds' && (!root.BallPropertiesSnk ||
            root.BallPropertiesSnk.BALL_CLASSIFICATION_REDBALL === undefined)) {
            throw new Error('当前游戏版本缺少斯诺克红球接口');
        }
        if (enabled) { installPocketHooks(state); }
        state.settings[name] = enabled;
        if (root.__poolGuidePhysics) {
            var guides = discoverGuides();
            for (var i = 0; i < guides.length; i++) { root.__poolGuidePhysics.invalidate(guides[i]); }
        }
        var result = status(state);
        result.redraw = redraw();
        return result;
    };
    state.configureAuto = function (name, enabled) {
        if (name === 'autoShotSpeed') {
            if (enabled !== 'slow' && enabled !== 'medium' && enabled !== 'fast') {
                throw new Error('Unknown auto shot speed');
            }
            state.settings.autoShotSpeed = enabled;
            if (root.__poolGuideBreakSolver && typeof root.__poolGuideBreakSolver.setShotSpeedMode === 'function') {
                root.__poolGuideBreakSolver.setShotSpeedMode(enabled);
            }
            return status(state);
        }
        if (name === 'autoEightStyle') {
            if (enabled !== 'steady' && enabled !== 'aggressive') {
                throw new Error('Unknown eight-ball style');
            }
            state.settings.autoEightStyle = enabled;
            if (root.__poolGuideEightBallAuto && typeof root.__poolGuideEightBallAuto.setStyleMode === 'function') {
                root.__poolGuideEightBallAuto.setStyleMode(enabled);
            }
            if (root.__poolGuideSnookerAuto && typeof root.__poolGuideSnookerAuto.setStyleMode === 'function') {
                root.__poolGuideSnookerAuto.setStyleMode(enabled);
            }
            return status(state);
        }
        if (['autoBreak', 'autoNineBreak9', 'autoLagLeftRail', 'autoEightBall', 'autoRankMatch', 'autoWuJin', 'autoWuJinLoop', 'autoSnooker', 'autoLuckBall'].indexOf(name) < 0 || typeof enabled !== 'boolean') {
            throw new Error('Unknown auto physics switch');
        }
        state.settings[name] = enabled;
        return status(state);
    };
    state.findGuides = discoverGuides;
    state.configureOriginalGuide = function (enabled) {
        if (typeof enabled !== 'boolean') {
            throw new Error('原版辅助线开关需为布尔值');
        }
        state.settings.originalGuide = enabled;
        if (enabled) {
            state.lastPrediction = null;
            state.bankError = null;
            for (var o = 0; o < state.overlays.length; o++) {
                hideOverlayEntry(state.overlays[o]);
            }
        }
        if (root.__poolGuidePhysics) {
            var guides = discoverGuides();
            for (var i = 0; i < guides.length; i++) { root.__poolGuidePhysics.invalidate(guides[i]); }
        }
        var result = status(state);
        result.redraw = redraw();
        return result;
    };
    state.configureBanks = function (enabled, count) {
        if (!isFinite(count) || Math.floor(count) !== count || count < 1 || count > 6) {
            throw new Error('反弹次数需为 1–6 的整数');
        }
        state.settings.bankPrediction = enabled === true;
        state.settings.bankCount = count;
        state.lastPrediction = null;
        state.bankError = null;
        if (!state.settings.bankPrediction) {
            for (var o = 0; o < state.overlays.length; o++) {
                hideOverlayEntry(state.overlays[o]);
            }
        }
        if (root.__poolGuidePhysics) {
            var guides = discoverGuides();
            for (var i = 0; i < guides.length; i++) { root.__poolGuidePhysics.invalidate(guides[i]); }
        }
        var result = status(state);
        result.redraw = redraw();
        return result;
    };
    root[KEY] = state;
    var applied = status(state);
    applied.redraw = redraw();
    return applied;
}(window));
