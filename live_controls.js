/* Small in-game controls. No Android overlay permission or game restart is needed. */
(function (root) {
    'use strict';
    var ID = 'poolguide-live-controls';
    var SHOW_ID = 'poolguide-controls-show';
    var COUNT_KEY = 'poolguide-bank-count-v1';
    var ORIGINAL_GUIDE_KEY = 'poolguide-original-guide-v1';
    var STYLE_KEY = 'poolguide-eight-style-v1';
    var SPEED_KEY = 'poolguide-shot-speed-v1';
    var HIDDEN_KEY = 'poolguide-controls-hidden-v1';
    var DRILL_BANK_KEY = 'poolguide-failed-runout-drills-v1';
    var MAX_SAVED_DRILLS = 200;
    function mount(state) {
        var doc = root.document;
        if (!state || !doc || typeof doc.getElementById !== 'function' || !doc.body) { return; }
        if (state.controls) { state.controls.dispose(); }
        var existing = doc.getElementById(ID);
        if (existing && existing.parentNode) { existing.parentNode.removeChild(existing); }
        var oldShow = doc.getElementById(SHOW_ID);
        if (oldShow && oldShow.parentNode) { oldShow.parentNode.removeChild(oldShow); }
        var panel = doc.createElement('div');
        panel.id = ID;
        panel.style.cssText = 'position:fixed;right:8px;bottom:30px;z-index:2147483647;pointer-events:auto;color:#e7f6f3;background:rgba(11,27,34,.92);border:1px solid #68e8c9;border-radius:8px;padding:6px;font:13px sans-serif;max-width:calc(100vw - 24px);max-height:calc(100vh - 40px);overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;box-sizing:border-box;';
        var row = doc.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:6px;';
        var toggle = doc.createElement('button');
        toggle.type = 'button';
        toggle.setAttribute('aria-label', '反弹预测开关');
        toggle.style.cssText = 'font:inherit;color:#0b1b22;background:#68e8c9;border:0;border-radius:5px;padding:8px 10px;min-height:36px;';
        function stepButton(text, label) {
            var button = doc.createElement('button');
            button.type = 'button';
            button.textContent = text;
            button.setAttribute('aria-label', label);
            button.style.cssText = 'font:inherit;color:#e7f6f3;background:#152d36;border:1px solid #9ab7bb;border-radius:5px;min-width:30px;min-height:36px;padding:5px;';
            return button;
        }
        var minus = stepButton('−', '减少反弹次数');
        var plus = stepButton('＋', '增加反弹次数');
        var hide = stepButton('隐藏', '隐藏辅助面板，功能继续生效');
        hide.id = 'poolguide-controls-hide';
        hide.setAttribute('aria-controls', ID);
        var show = stepButton('辅助', '展开辅助面板');
        show.id = SHOW_ID;
        show.setAttribute('aria-controls', ID);
        show.style.cssText = 'display:none;position:fixed;right:0;bottom:30px;z-index:2147483647;pointer-events:auto;color:#d5fff4;background:rgba(11,27,34,.65);border:1px solid #68e8c9;border-right:0;border-radius:18px 0 0 18px;font:12px sans-serif;min-width:36px;min-height:36px;padding:7px 5px;';
        var hidden = false;
        var count = doc.createElement('span');
        count.setAttribute('aria-label', '预测反弹次数');
        count.style.cssText = 'min-width:36px;text-align:center;';
        var hint = doc.createElement('div');
        hint.style.cssText = 'font-size:10px;color:#b3cdc9;margin-top:4px;max-width:240px;';
        var originalGuideBtn = doc.createElement('button');
        originalGuideBtn.type = 'button';
        originalGuideBtn.id = 'poolguide-toggle-originalGuide';
        originalGuideBtn.setAttribute('aria-label', '原版辅助线开关');
        originalGuideBtn.style.cssText = 'display:block;width:100%;text-align:left;font:inherit;color:#0b1b22;background:#9ab7bb;border:0;border-radius:5px;margin:6px 0 2px 0;padding:7px 8px;min-height:36px;touch-action:pan-y;';
        row.appendChild(toggle);
        row.appendChild(minus);
        row.appendChild(count);
        row.appendChild(plus);
        row.appendChild(hide);
        panel.appendChild(row);
        panel.appendChild(hint);
        panel.appendChild(originalGuideBtn);
        var pocketButtons = [];
        var autoButtons = [];
        var eightStyleButtons = [];
        var shotSpeedButtons = [];
        var pocketHint = null;
        var autoHint = null;
        var activeAutoJob = null;
        var activeAutoKind = null;
        var activeAutoGuide = null;
        var activeAutoStartedAt = 0;
        var lastAutoGuide = null;
        var handledBreakSig = null;
        var handledNineBreak9Sig = null;
        var handledLagSig = null;
        var handledEightSig = null;
        var handledWuJinSig = null;
        var handledSnookerSig = null;
        var handledLuckBallSig = null;
        var wujinSettle = {sig: '', at: 0};
        var snookerSettle = {sig: '', at: 0};
        var luckBallSettle = {sig: '', at: 0};
        var failCooldown = {sig: null, until: 0};
        var rankMatchEnded = false;
        var rankStepKey = '';
        var rankStepSeenAt = 0;
        var rankCooldownUntil = 0;
        var sawActiveAutoMatch = false;
        var cueRepairDoneForMatch = false;
        var cueRepairWaitUntil = 0;
        function nowMs() {
            return typeof Date.now === 'function' ? Date.now() : new Date().getTime();
        }
        function clearActiveAutoJob(cancel) {
            if (cancel && activeAutoJob && typeof activeAutoJob.cancel === 'function') {
                try { activeAutoJob.cancel(); } catch (ignored) {}
            }
            activeAutoJob = null;
            activeAutoKind = null;
            activeAutoGuide = null;
            activeAutoStartedAt = 0;
        }
        function resetAutoSignatures() {
            handledBreakSig = null;
            handledNineBreak9Sig = null;
            handledLagSig = null;
            handledEightSig = null;
            handledWuJinSig = null;
            handledSnookerSig = null;
            handledLuckBallSig = null;
            wujinSettle.sig = '';
            wujinSettle.at = 0;
            snookerSettle.sig = '';
            snookerSettle.at = 0;
            luckBallSettle.sig = '';
            luckBallSettle.at = 0;
            failCooldown.sig = null;
            failCooldown.until = 0;
        }
        if (typeof state.configurePocket === 'function') {
            var expand = doc.createElement('button');
            expand.type = 'button';
            expand.id = 'poolguide-pocket-expand';
            expand.textContent = '入袋开关 ▸';
            expand.setAttribute('aria-expanded', 'false');
            expand.style.cssText = 'display:block;font:inherit;color:#e7f6f3;background:transparent;border:0;padding:8px 2px;min-height:36px;';
            var pocketPanel = doc.createElement('div');
            pocketPanel.id = 'poolguide-pocket-options';
            pocketPanel.style.cssText = 'display:none;max-height:46vh;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;padding-right:2px;';
            pocketPanel.style.display = 'none';
            expand.setAttribute('aria-controls', pocketPanel.id);
            var options = [
                ['firstHitPocket', '首碰目标必进'],
                ['snookerAllReds', '斯诺克：碰红全红入袋'],
                ['eightBallAllButBlack', '中八：碰球非黑八全入袋']
            ];
            for (var p = 0; p < options.length; p++) {
                (function (key, label) {
                    var button = doc.createElement('button');
                    button.type = 'button';
                    button.id = 'poolguide-toggle-' + key;
                    button.setAttribute('aria-label', label);
                    button.style.cssText = 'display:block;width:100%;text-align:left;font:inherit;color:#0b1b22;border:0;border-radius:5px;margin:3px 0;padding:7px 8px;min-height:38px;touch-action:pan-y;';
                    button.addEventListener('click', function (event) {
                        event.stopPropagation();
                        try {
                            state.configurePocket(key, !state.settings[key]);
                            pocketHint.textContent = '开启从下一杆生效；关闭阻止后续触发。已入袋球不会还原。';
                        } catch (error) { pocketHint.textContent = String(error); }
                        refresh();
                    });
                    pocketButtons.push({key: key, label: label, button: button});
                    pocketPanel.appendChild(button);
                }(options[p][0], options[p][1]));
            }
            pocketHint = doc.createElement('div');
            pocketHint.style.cssText = 'font-size:10px;color:#b3cdc9;max-width:240px;margin-top:6px;';
            pocketHint.setAttribute('aria-live', 'polite');
            pocketHint.textContent = '开启从下一杆生效；全入清完后由已开启的首碰接管剩余球，原有犯规规则继续生效。';
            pocketPanel.appendChild(pocketHint);
            expand.addEventListener('click', function (event) {
                event.stopPropagation();
                var opened = pocketPanel.style.display === 'none';
                pocketPanel.style.display = opened ? 'block' : 'none';
                expand.textContent = '入袋开关 ' + (opened ? '▾' : '▸');
                expand.setAttribute('aria-expanded', String(opened));
            });
            panel.appendChild(expand);
            panel.appendChild(pocketPanel);
        }
        if (root.__poolGuideBreakSolver && typeof state.configureAuto === 'function') {
            var autoExpand = doc.createElement('button');
            autoExpand.type = 'button';
            autoExpand.id = 'poolguide-auto-expand';
            autoExpand.textContent = '自动打球 ▸';
            autoExpand.setAttribute('aria-expanded', 'false');
            autoExpand.style.cssText = 'display:block;font:inherit;color:#e7f6f3;background:transparent;border:0;padding:8px 2px;min-height:36px;';
            var autoPanel = doc.createElement('div');
            autoPanel.id = 'poolguide-auto-options';
            autoPanel.style.cssText = 'display:none;max-height:46vh;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;padding-right:2px;';
            autoPanel.style.display = 'none';
            autoExpand.setAttribute('aria-controls', autoPanel.id);
            var speedRow = doc.createElement('div');
            speedRow.id = 'poolguide-shot-speed-row';
            speedRow.style.cssText = 'display:flex;align-items:center;gap:4px;margin:2px 0 4px 0;touch-action:pan-y;';
            var speedLabel = doc.createElement('span');
            speedLabel.textContent = '打球速度';
            speedLabel.style.cssText = 'font-size:11px;color:#b3cdc9;white-space:nowrap;margin-right:2px;';
            speedRow.appendChild(speedLabel);
            var speedOptions = [
                ['slow', '慢', '打球速度慢（默认）'],
                ['medium', '中', '打球速度中（+20%）'],
                ['fast', '快', '打球速度快（+40%）']
            ];
            for (var sp = 0; sp < speedOptions.length; sp++) {
                (function (speedKey, speedText, speedAria) {
                    var spBtn = doc.createElement('button');
                    spBtn.type = 'button';
                    spBtn.id = 'poolguide-speed-' + speedKey;
                    spBtn.textContent = speedText;
                    spBtn.setAttribute('aria-label', speedAria);
                    spBtn.style.cssText = 'flex:1;font:inherit;font-size:12px;border-radius:5px;padding:6px 4px;min-height:34px;touch-action:pan-y;';
                    spBtn.addEventListener('click', function (event) {
                        event.stopPropagation();
                        try {
                            state.configureAuto('autoShotSpeed', speedKey);
                            try { root.localStorage.setItem(SPEED_KEY, speedKey); } catch (ignored) {}
                            if (root.__poolGuideBreakSolver && typeof root.__poolGuideBreakSolver.setShotSpeedMode === 'function') {
                                root.__poolGuideBreakSolver.setShotSpeedMode(speedKey);
                            }
                            if (autoHint) {
                                autoHint.textContent = speedKey === 'fast' ?
                                    '已切换打球速度为【快】：出杆与瞄准速度提升 40%（1.4x）。' :
                                    (speedKey === 'medium' ?
                                        '已切换打球速度为【中】：出杆与瞄准速度提升 20%（1.2x）。' :
                                        '已切换打球速度为【慢】：当前默认节奏（1.0x）。');
                            }
                        } catch (error) {
                            if (autoHint) { autoHint.textContent = String(error); }
                        }
                        refresh();
                    });
                    shotSpeedButtons.push({mode: speedKey, label: speedText, button: spBtn});
                    speedRow.appendChild(spBtn);
                }(speedOptions[sp][0], speedOptions[sp][1], speedOptions[sp][2]));
            }
            autoPanel.appendChild(speedRow);
            var autoOptions = [
                ['autoBreak', '自动物理开球（含10倍袋）'],
                ['autoNineBreak9', '自动9球开球进9号（纯物理黄金9）'],
                ['autoLagLeftRail', '排位推球贴左库']
            ];
            if (root.__poolGuideEightBallAuto) {
                autoOptions.push(['autoEightBall', '全自动打中八（纯物理+报袋）']);
            }
            if (root.__poolGuideWuJinAuto) {
                autoOptions.push(['autoWuJin', '全自动单人无尽（纯物理闯关+选增益）']);
                autoOptions.push(['autoWuJinLoop', '无尽结算自动下一轮（体力≥20）']);
            }
            if (root.__poolGuideSnookerAuto) {
                autoOptions.push(['autoSnooker', '全自动打斯诺克（冲147+做斯诺克）']);
            }
            if (root.__poolGuideLuckBallAuto) {
                autoOptions.push(['autoLuckBall', '全自动打幸运球（纯物理冲最高环）']);
            }
            autoOptions.push(['autoRankMatch', '自动开局排位（结束自动下一局）']);
            for (var a = 0; a < autoOptions.length; a++) {
                (function (key, label) {
                    var button = doc.createElement('button');
                    button.type = 'button';
                    button.id = 'poolguide-toggle-' + key;
                    button.setAttribute('aria-label', label);
                    button.style.cssText = 'display:block;width:100%;text-align:left;font:inherit;color:#0b1b22;border:0;border-radius:5px;margin:3px 0;padding:7px 8px;min-height:38px;touch-action:pan-y;';
                    button.addEventListener('click', function (event) {
                        event.stopPropagation();
                        var next = !state.settings[key];
                        state.configureAuto(key, next);
                        if (!next && activeAutoJob &&
                            ((key === 'autoBreak' && activeAutoKind === 'break') ||
                             (key === 'autoNineBreak9' && activeAutoKind === 'ninebreak9') ||
                             (key === 'autoLagLeftRail' && activeAutoKind === 'lag') ||
                             (key === 'autoEightBall' && activeAutoKind === 'eight') ||
                             (key === 'autoWuJin' && activeAutoKind === 'wujin') ||
                             (key === 'autoSnooker' && activeAutoKind === 'snooker') ||
                             (key === 'autoLuckBall' && activeAutoKind === 'luckball'))) {
                            clearActiveAutoJob(true);
                        }
                        if (next) {
                            if (key === 'autoBreak') { handledBreakSig = null; }
                            if (key === 'autoNineBreak9') { handledNineBreak9Sig = null; }
                            if (key === 'autoLagLeftRail') { handledLagSig = null; }
                            if (key === 'autoEightBall') { handledEightSig = null; }
                            if (key === 'autoWuJin') {
                                handledWuJinSig = null;
                                wujinSettle.sig = '';
                                wujinSettle.at = 0;
                            }
                            if (key === 'autoSnooker') {
                                handledSnookerSig = null;
                                snookerSettle.sig = '';
                                snookerSettle.at = 0;
                            }
                            if (key === 'autoLuckBall') {
                                handledLuckBallSig = null;
                                luckBallSettle.sig = '';
                                luckBallSettle.at = 0;
                            }
                            failCooldown.sig = null;
                            failCooldown.until = 0;
                        }
                        if (key === 'autoSnooker' && !next) {
                            snookerSettle.sig = '';
                            snookerSettle.at = 0;
                            if (root.__poolGuideSnookerAuto && typeof root.__poolGuideSnookerAuto.clear === 'function') {
                                root.__poolGuideSnookerAuto.clear();
                            }
                        }
                        if (key === 'autoLuckBall' && !next) {
                            luckBallSettle.sig = '';
                            luckBallSettle.at = 0;
                            if (root.__poolGuideLuckBallAuto && typeof root.__poolGuideLuckBallAuto.clear === 'function') {
                                root.__poolGuideLuckBallAuto.clear();
                            }
                        }
                        if ((key === 'autoWuJin' || key === 'autoWuJinLoop') && !next) {
                            if (key === 'autoWuJin') {
                                wujinSettle.sig = '';
                                wujinSettle.at = 0;
                            }
                            if (!state.settings.autoWuJin && !state.settings.autoWuJinLoop &&
                                root.__poolGuideWuJinAuto && typeof root.__poolGuideWuJinAuto.clear === 'function') {
                                root.__poolGuideWuJinAuto.clear();
                            }
                        }
                        if (key === 'autoRankMatch' && !next) {
                            rankMatchEnded = false;
                            rankStepKey = '';
                            rankStepSeenAt = 0;
                            rankCooldownUntil = 0;
                        }
                        if (key === 'autoBreak') {
                            autoHint.textContent = next ?
                                '已开启：轮到我方开球将实时物理算解并自动出杆（含中八/幸运球/九球/赏金10倍袋）。' :
                                '已关闭自动物理开球。';
                        } else if (key === 'autoNineBreak9') {
                            autoHint.textContent = next ?
                                '已开启自动9球开球进9号：轮到我方9球开球将纯物理深度算解黄金9直胜（无黄金9时兜底合法开球）。' :
                                '已关闭自动9球开球进9号。';
                        } else if (key === 'autoLagLeftRail') {
                            autoHint.textContent = next ?
                                '已开启：排位推球争球权时将自动算力并贴左库出杆。' :
                                '已关闭排位推球贴左库。';
                        } else if (key === 'autoRankMatch') {
                            autoHint.textContent = next ?
                                '已开启自动开局排位：排位对局结束后将自动结算并开始下一局匹配。' :
                                '已关闭自动开局排位。';
                        } else if (key === 'autoWuJin') {
                            autoHint.textContent = next ?
                                '已开启全自动单人无尽：自动避让玻璃球、纯物理走位报袋并自动选择增益。' :
                                '已关闭全自动单人无尽。';
                        } else if (key === 'autoWuJinLoop') {
                            autoHint.textContent = next ?
                                '已开启无尽结算自动下一轮：失败或结算后若体力≥20将自动继续挑战。' :
                                '已关闭无尽结算自动下一轮。';
                        } else if (key === 'autoSnooker') {
                            autoHint.textContent = next ?
                                '已开启全自动打斯诺克：纯物理瞄准走位冲147，无路线时做斯诺克防守（不炸球）。' :
                                '已关闭全自动打斯诺克。';
                        } else if (key === 'autoLuckBall') {
                            autoHint.textContent = next ?
                                '已开启全自动打幸运球：纯物理算解冲击最高环，道具或次数充足时自动开始下一局。' :
                                '已关闭全自动打幸运球。';
                        } else {
                            autoHint.textContent = next ?
                                '已开启全自动打中八：本人回合将纯物理算解走位、自动报袋并出杆。' :
                                '已关闭全自动打中八。';
                        }
                        refresh();
                    });
                    autoButtons.push({key: key, label: label, button: button});
                    autoPanel.appendChild(button);
                    if (key === 'autoEightBall') {
                        var styleRow = doc.createElement('div');
                        styleRow.id = 'poolguide-eight-style-row';
                        styleRow.style.cssText = 'display:flex;align-items:center;gap:4px;margin:2px 0 4px 0;touch-action:pan-y;';
                        var styleLabel = doc.createElement('span');
                        styleLabel.textContent = '打法风格';
                        styleLabel.style.cssText = 'font-size:11px;color:#b3cdc9;white-space:nowrap;margin-right:2px;';
                        styleRow.appendChild(styleLabel);
                        var styleOptions = [
                            ['steady', '稳健型', '自动打球稳健型'],
                            ['aggressive', '激进型', '自动打球激进型']
                        ];
                        for (var so = 0; so < styleOptions.length; so++) {
                            (function (modeKey, modeText, modeAria) {
                                var sBtn = doc.createElement('button');
                                sBtn.type = 'button';
                                sBtn.id = 'poolguide-style-' + modeKey;
                                sBtn.textContent = modeText;
                                sBtn.setAttribute('aria-label', modeAria);
                                sBtn.style.cssText = 'flex:1;font:inherit;font-size:12px;border-radius:5px;padding:6px 6px;min-height:34px;touch-action:pan-y;';
                                sBtn.addEventListener('click', function (event) {
                                    event.stopPropagation();
                                    try {
                                        state.configureAuto('autoEightStyle', modeKey);
                                        try { root.localStorage.setItem(STYLE_KEY, modeKey); } catch (ignored) {}
                                        if (root.__poolGuideEightBallAuto && typeof root.__poolGuideEightBallAuto.setStyleMode === 'function') {
                                            root.__poolGuideEightBallAuto.setStyleMode(modeKey);
                                        }
                                        if (root.__poolGuideSnookerAuto && typeof root.__poolGuideSnookerAuto.setStyleMode === 'function') {
                                            root.__poolGuideSnookerAuto.setStyleMode(modeKey);
                                        }
                                        if ((activeAutoKind === 'eight' || activeAutoKind === 'snooker') && activeAutoJob && typeof activeAutoJob.cancel === 'function') {
                                            clearActiveAutoJob(true);
                                        }
                                        handledEightSig = null;
                                        handledSnookerSig = null;
                                        failCooldown.sig = null;
                                        failCooldown.until = 0;
                                        autoHint.textContent = modeKey === 'aggressive' ?
                                            '已切换为【激进型】：原版强攻参数，放开多库翻袋、借球传球与大力破堆极限进攻。' :
                                            '已切换为【稳健型】：新训练参数，优先干净直球与自然走位，仅无遮挡时尝试一库翻袋/二传。';
                                    } catch (error) {
                                        autoHint.textContent = String(error);
                                    }
                                    refresh();
                                });
                                eightStyleButtons.push({mode: modeKey, label: modeText, button: sBtn});
                                styleRow.appendChild(sBtn);
                            }(styleOptions[so][0], styleOptions[so][1], styleOptions[so][2]));
                        }
                        autoPanel.appendChild(styleRow);
                    }
                }(autoOptions[a][0], autoOptions[a][1]));
            }
            autoHint = doc.createElement('div');
            autoHint.id = 'poolguide-auto-hint';
            autoHint.style.cssText = 'font-size:10px;color:#b3cdc9;max-width:240px;margin-top:6px;';
            autoHint.setAttribute('aria-live', 'polite');
            autoHint.textContent = '开启后在对应模式轮到我方出杆时纯物理自动算解并出杆。';
            autoPanel.appendChild(autoHint);
            autoExpand.addEventListener('click', function (event) {
                event.stopPropagation();
                var opened = autoPanel.style.display === 'none';
                autoPanel.style.display = opened ? 'block' : 'none';
                autoExpand.textContent = '自动打球 ' + (opened ? '▾' : '▸');
                autoExpand.setAttribute('aria-expanded', String(opened));
            });
            panel.appendChild(autoExpand);
            panel.appendChild(autoPanel);
        }
        function readVisible(node) {
            try { return node.visible; }
            catch (ignored) { return node.$visible; }
        }
        function activeGuide() {
            var guides = typeof state.findGuides === 'function' ? state.findGuides() : [];
            var fallback = null;
            for (var g = 0; g < guides.length; g++) {
                var guide = guides[g];
                var cue = guide.visualCue;
                var view = guide._gameView || (cue && cue._gameView);
                var pool = view && view.poolCanvas;
                var isOtherCue = !!(cue && pool && ((pool.otherPlayerCue && pool.otherPlayerCue === cue) ||
                    (pool.visualCue && pool.visualCue !== cue)));
                if (guide._isGuanZhan || isOtherCue) { continue; }
                if (!fallback) { fallback = guide; }
                var callingPocket = !!(view && readVisible(view) !== false &&
                    ((pool && pool.m_isCallingPockets) || (view.rule && view.rule.isNeedNominate)));
                if ((readVisible(guide) !== false && (!cue || readVisible(cue) !== false)) || callingPocket) {
                    return guide;
                }
            }
            return fallback;
        }
        function anyAutoModeEnabled() {
            return !!(state.settings.autoRankMatch || state.settings.autoEightBall ||
                state.settings.autoBreak || state.settings.autoNineBreak9 ||
                state.settings.autoLagLeftRail ||
                state.settings.autoWuJin || state.settings.autoWuJinLoop ||
                state.settings.autoSnooker || state.settings.autoLuckBall);
        }
        function readEquippedCueDurability() {
            var user = root.MainUser && root.MainUser.instance;
            var cueId = user ? Number(user.usingCubeId) : 0;
            if (!cueId || cueId === 90001) { return {needRepair: false}; }
            if (root.DingYueModel && root.DingYueModel.instance &&
                typeof root.DingYueModel.instance.getDingYueData === 'function') {
                try {
                    var dy = root.DingYueModel.instance.getDingYueData();
                    if (dy && dy[0] && Number(dy[0].time) > 0) { return {needRepair: false}; }
                } catch (ignored) {}
            }
            var cfg = root.CueConfigModel && root.CueConfigModel.instance &&
                typeof root.CueConfigModel.instance.getCueConfigData === 'function' ?
                root.CueConfigModel.instance.getCueConfigData(cueId) : null;
            var bagCue = root.BagModel && root.BagModel.instance &&
                typeof root.BagModel.instance.getBagCue === 'function' ?
                root.BagModel.instance.getBagCue(cueId) : null;
            if (!cfg || !bagCue) { return {needRepair: false}; }
            var maxDurable = Number(cfg.durable);
            var curDurable = Number(bagCue.durable);
            if (!isFinite(maxDurable) || maxDurable <= 0 || !isFinite(curDurable) || curDurable < 0) {
                return {needRepair: false};
            }
            var ratio = curDurable / maxDurable;
            if (curDurable >= maxDurable || ratio >= 0.2) {
                return {needRepair: false, ratio: ratio};
            }
            var fixArr = cfg.fix_cost && cfg.fix_cost[0];
            var itemId = fixArr ? Number(fixArr[0]) : 10001;
            var perPt = fixArr ? Number(fixArr[1]) : 0;
            var cost = isFinite(perPt) && perPt > 0 ? perPt * (maxDurable - curDurable) : 0;
            var buffs = cfg.buff || [];
            for (var u = 0; u < buffs.length; u++) {
                var bf = buffs[u];
                if (bf && bf[1] && bf[1][0] === 103 && bf[0] && Number(bagCue.color) >= Number(bf[0][0])) {
                    cost = Math.ceil(cost * (100 - Number(bf[1][1])) / 100);
                    break;
                }
            }
            var affordable = true;
            if (cost > 0) {
                if (itemId === 10001) {
                    if (user && typeof user.coins === 'number' && user.coins < cost) { affordable = false; }
                } else if (root.BagModel && root.BagModel.instance &&
                    typeof root.BagModel.instance.getGoodsNum === 'function') {
                    if (root.BagModel.instance.getGoodsNum(itemId) < cost) { affordable = false; }
                }
            }
            return {
                needRepair: true,
                cueId: (bagCue.id !== undefined && bagCue.id !== null) ? bagCue.id : cueId,
                ratio: ratio,
                pct: Math.round(ratio * 100),
                cost: cost,
                affordable: affordable
            };
        }
        function maybeCheckAndRepairCue(now) {
            if (!anyAutoModeEnabled() || cueRepairDoneForMatch) { return false; }
            var info = readEquippedCueDurability();
            if (!info.needRepair) {
                cueRepairDoneForMatch = true;
                return false;
            }
            if (!info.affordable) {
                cueRepairDoneForMatch = true;
                if (autoHint) { autoHint.textContent = '球杆耐久 ' + info.pct + '%（低于20%），余额不足无法自动修杆'; }
                return false;
            }
            if (root.MessageHelper && typeof root.MessageHelper.xiubu === 'function') {
                cueRepairDoneForMatch = true;
                cueRepairWaitUntil = now + 900;
                try { root.MessageHelper.xiubu(info.cueId); } catch (ignored) {}
                if (autoHint) { autoHint.textContent = '球杆耐久 ' + info.pct + '%（低于20%），已先自动修补球杆'; }
                return true;
            }
            return false;
        }
        function trackMatchAndCueRepair() {
            if (!anyAutoModeEnabled()) {
                sawActiveAutoMatch = false;
                cueRepairDoneForMatch = false;
                return;
            }
            var mm = root.ModuleManager;
            var rtm = mm && mm.resultTipsModule;
            var hasResultModal = !!(rtm && (rtm.PoolRankResultWinView || rtm.PoolRankResultWinNexView ||
                rtm.poolRankResultView || rtm.ballView || rtm._PrivateResultView));
            var onevone = (mm.ball8OneVOne && mm.ball8OneVOne.onevoneView) ||
                (mm.snkModule && mm.snkModule.snkOneVOne) ||
                (mm.ball9Module && mm.ball9Module.ball9OneVOne);
            var hasOnevoneEnd = !!(onevone && (onevone.resultTipsView || onevone.rankGameResultView));
            var user = root.MainUser && root.MainUser.instance;
            var isGameFlag = !!(user && user.isGame === true);
            var notEndedFlag = !user || user.isGame !== false;
            var hasGuides = typeof state.findGuides === 'function' && state.findGuides().length > 0;
            var inLiveMatch = !hasResultModal && !hasOnevoneEnd &&
                (isGameFlag || (!!onevone && notEndedFlag) || (hasGuides && notEndedFlag));
            if (inLiveMatch) {
                sawActiveAutoMatch = true;
                cueRepairDoneForMatch = false;
                return;
            }
            if (sawActiveAutoMatch && (hasResultModal || hasOnevoneEnd || !isGameFlag)) {
                maybeCheckAndRepairCue(nowMs());
                if (cueRepairDoneForMatch && !hasResultModal && !hasOnevoneEnd && !isGameFlag) {
                    sawActiveAutoMatch = false;
                }
            }
        }
        function noteRankStep(key, now) {
            if (rankStepKey !== key) {
                rankStepKey = key;
                rankStepSeenAt = now;
            }
            return now - rankStepSeenAt;
        }
        function closeLevelUpIfOpen(mm) {
            if (mm && mm.indexModule && root.IndexModule && root.IndexModule.LevelUP &&
                typeof mm.indexModule.closeWindow === 'function') {
                try { mm.indexModule.closeWindow(root.IndexModule.LevelUP); } catch (ignored) {}
            }
        }
        function clickRankResultContinue(winView, rtm) {
            if (root.MainUser && root.MainUser.instance) {
                root.MainUser.instance.currentCueIsBeOverDue = false;
            }
            closeLevelUpIfOpen(root.ModuleManager);
            if (winView._gameView) {
                try { winView._gameView.quitGame(); } catch (ignored) {}
                try { winView._gameView.close(); } catch (ignored) {}
            }
            rtm.closeWindow(root.ResultTipsModule.RankResult, winView._gameView);
            if (root.MessageHelper && typeof root.MessageHelper.sendTouchBtn === 'function') {
                try { root.MessageHelper.sendTouchBtn('RankResult_coninueBtn'); } catch (ignored) {}
            }
        }
        function maybeRunAutoRankMatch() {
            if (!state.settings.autoRankMatch) { return; }
            var mm = root.ModuleManager;
            if (!mm) { return; }
            var now = nowMs();
            if (now < rankCooldownUntil) { return; }
            var isRankType = !!(root.BaseDef && root.GameType &&
                (root.BaseDef.gameType === root.GameType.RANK_BALL_8 ||
                 (root.GameType.RANK_BALL_SNK !== undefined && root.BaseDef.gameType === root.GameType.RANK_BALL_SNK)));

            if (mm.paiwei && mm.paiwei._PaiWeiSaiMatchingView) {
                noteRankStep('matching', now);
                if (autoHint) { autoHint.textContent = '自动排位：正在匹配对手...'; }
                return;
            }
            var promo = mm.paiwei && mm.paiwei._pwsPromotion;
            if (promo) {
                if (noteRankStep('promo', now) >= 600) {
                    rankCooldownUntil = now + 2500;
                    if (typeof promo.enterRankScene === 'function') { promo.enterRankScene(); }
                    else if (typeof promo.clickHandler === 'function' && promo.startBtn) {
                        promo.clickHandler({target: promo.startBtn});
                    }
                }
                return;
            }
            if (mm.FreeCueModule && typeof mm.FreeCueModule.FreeCueUsedViewIsShow === 'function' &&
                mm.FreeCueModule.FreeCueUsedViewIsShow() && mm.FreeCueModule._FreeCueUsedView) {
                if (noteRankStep('freecue', now) >= 600) {
                    rankCooldownUntil = now + 2500;
                    mm.FreeCueModule._FreeCueUsedView.close();
                }
                return;
            }
            var rtm = mm.resultTipsModule;
            if (rtm && rtm.PoolRankResultWinView) {
                rankMatchEnded = true;
                var winView = rtm.PoolRankResultWinView;
                var winElapsed = noteRankStep('rank-win', now);
                var btnReady = !winView.coninueBtn || winView.coninueBtn.touchEnabled !== false;
                if ((btnReady && winElapsed >= 600) || winElapsed >= 6500) {
                    rankCooldownUntil = now + 1000;
                    clickRankResultContinue(winView, rtm);
                    if (autoHint) { autoHint.textContent = '自动排位：已结算，准备开始下一局...'; }
                }
                return;
            }
            if (rtm && rtm.PoolRankResultWinNexView) {
                rankMatchEnded = true;
                if (noteRankStep('rank-nex', now) >= 900) {
                    rankCooldownUntil = now + 800;
                    rtm.PoolRankResultWinNexView.onBtnClick(rtm.PoolRankResultWinNexView.coninueBtn);
                }
                return;
            }
            if (rtm && rtm.poolRankResultView) {
                rankMatchEnded = true;
                if (noteRankStep('rank-last', now) >= 900) {
                    rankCooldownUntil = now + 2500;
                    rtm.poolRankResultView.onBtnClick(rtm.poolRankResultView.continueBtn);
                }
                return;
            }
            var onevone = (mm.ball8OneVOne && mm.ball8OneVOne.onevoneView) ||
                (mm.snkModule && mm.snkModule.snkOneVOne) ||
                (mm.ball9Module && mm.ball9Module.ball9OneVOne);
            if (onevone) {
                if (onevone.resultTipsView && isRankType) {
                    rankMatchEnded = true;
                    if (onevone.resultTipsView._levelup) {
                        if (noteRankStep('result-lv', now) >= 800) {
                            rankCooldownUntil = now + 600;
                            try { onevone.resultTipsView._levelup.close(true); }
                            catch (ignored) {
                                try { onevone.resultTipsView.removeLevelUP(); } catch (ignored2) {}
                            }
                        }
                    } else if (noteRankStep('result-tips', now) >= 1200) {
                        rankCooldownUntil = now + 800;
                        onevone.resultTipsView.close(true);
                        if (autoHint) { autoHint.textContent = '自动排位：对局结束，正在进入结算...'; }
                    }
                    return;
                }
                if (onevone.rankGameResultView && isRankType) {
                    rankMatchEnded = true;
                    return;
                }
                var stillInGame = !root.MainUser || !root.MainUser.instance || root.MainUser.instance.isGame !== false;
                if (isRankType && stillInGame) {
                    rankMatchEnded = false;
                    noteRankStep('playing', now);
                }
                return;
            }
            if (!rankMatchEnded) {
                rankStepKey = '';
                return;
            }
            if (maybeCheckAndRepairCue(now)) {
                rankCooldownUntil = now + 900;
                return;
            }
            if (now < cueRepairWaitUntil) { return; }
            closeLevelUpIfOpen(mm);
            if (mm.activityRechargeM && mm.activityRechargeM.commEvent &&
                typeof mm.activityRechargeM.disposeCommEventView === 'function') {
                try { mm.activityRechargeM.disposeCommEventView(); } catch (ignored) {}
            }
            var pwsai = mm.paiwei && mm.paiwei.pwsai;
            if (pwsai) {
                if (pwsai.dsPiPeiBtn && pwsai.dsPiPeiBtn.enabled === false) { return; }
                if (typeof pwsai.checkGoldIsEnough === 'function' && root.GameType &&
                    !pwsai.checkGoldIsEnough(root.GameType.RANK_BALL_8)) {
                    rankMatchEnded = false;
                    if (autoHint) { autoHint.textContent = '自动排位已暂停：金币不足以开始下一局。'; }
                    return;
                }
                if (noteRankStep('pwsai-ready', now) >= 800) {
                    rankMatchEnded = false;
                    rankCooldownUntil = now + 3500;
                    pwsai.tryStartRank();
                    if (autoHint) { autoHint.textContent = '自动排位：已自动开始下一局匹配...'; }
                }
                return;
            }
            if (mm.paiwei && root.PaiWeiSaiModule && root.PaiWeiSaiModule.PWSView) {
                if (noteRankStep('open-pwsai', now) >= 800) {
                    rankMatchEnded = false;
                    rankCooldownUntil = now + 3500;
                    mm.paiwei.openWindow(root.PaiWeiSaiModule.PWSView, {isStartPipei: true, sceneId: 10001});
                    if (autoHint) { autoHint.textContent = '自动排位：已自动打开排位并开始匹配...'; }
                }
            }
        }
        function markAutoFailure(sig) {
            failCooldown.sig = sig;
            failCooldown.until = nowMs() + 900;
        }
        function onCooldown(sig, now) {
            return !!(failCooldown.sig === sig && now < failCooldown.until);
        }
        function launchSolverShot(kind, guide, sig, startSolve, formatOk, failText, stillEnabledFn, onSuccessSig) {
            var solver = root.__poolGuideBreakSolver;
            activeAutoKind = kind;
            activeAutoGuide = guide;
            activeAutoStartedAt = nowMs();
            try {
                activeAutoJob = startSolve(guide, {
                    onProgress: function (done, total, best) {
                        if (!activeAutoJob || !autoHint) { return; }
                        var prefix = kind === 'ninebreak9' ? '9球黄金9算解 ' : (kind === 'break' ? '开球算解 ' : '算解 ');
                        autoHint.textContent = prefix + done + '/' + total +
                            (best ? '（已找到：' + solver.formatRecommendation(best) + '）' : '...');
                    },
                    onDone: function (res) {
                        if (!stillEnabledFn()) {
                            clearActiveAutoJob(false);
                            return;
                        }
                        var chosen = (res && res.ok) ? res :
                            ((kind === 'break' || kind === 'ninebreak9') && res && res.bestSpread && res.bestSpread.ok ? res.bestSpread : null);
                        if (chosen) {
                            var execFn = typeof solver.executeShotAsync === 'function' ? solver.executeShotAsync : null;
                            if (execFn) {
                                if (autoHint) {
                                    autoHint.textContent = kind === 'lag' ? '推球瞄准蓄力中...' :
                                        (kind === 'ninebreak9' ? '9球开球进9号：瞄准蓄力中...' : '我方开球：瞄准蓄力中...');
                                }
                                try {
                                    activeAutoJob = execFn(guide, chosen, {
                                        onDone: function (fired) {
                                            clearActiveAutoJob(false);
                                            if (!stillEnabledFn()) { return; }
                                            if (fired && fired.ok) {
                                                onSuccessSig(sig);
                                                failCooldown.sig = null;
                                                failCooldown.until = 0;
                                            } else {
                                                markAutoFailure(sig);
                                            }
                                            if (autoHint) {
                                                autoHint.textContent = fired && fired.ok ?
                                                    formatOk(chosen) :
                                                    ((fired && fired.reason) || (kind === 'lag' ? '推球出杆失败' : '开球出杆失败'));
                                            }
                                            refresh();
                                        }
                                    });
                                    return;
                                } catch (err) {
                                    clearActiveAutoJob(false);
                                    markAutoFailure(sig);
                                    if (autoHint) { autoHint.textContent = String(err); }
                                    refresh();
                                    return;
                                }
                            }
                            clearActiveAutoJob(false);
                            var fired = null;
                            try { fired = solver.executeShot(guide, chosen); }
                            catch (err) { fired = {ok: false, reason: String(err)}; }
                            if (fired && fired.ok) {
                                onSuccessSig(sig);
                                failCooldown.sig = null;
                                failCooldown.until = 0;
                            } else {
                                markAutoFailure(sig);
                            }
                            if (autoHint) {
                                autoHint.textContent = fired && fired.ok ?
                                    formatOk(chosen) :
                                    ((fired && fired.reason) || (kind === 'lag' ? '推球出杆失败' : '开球出杆失败'));
                            }
                        } else {
                            clearActiveAutoJob(false);
                            markAutoFailure(sig);
                            if (autoHint) {
                                autoHint.textContent = (res && res.error) || failText;
                            }
                        }
                        refresh();
                    }
                });
            } catch (err) {
                clearActiveAutoJob(false);
                markAutoFailure(sig);
                if (autoHint) { autoHint.textContent = String(err); }
                refresh();
            }
        }
        function maybeRunAutoPhysics() {
            var solver = root.__poolGuideBreakSolver;
            var eightAuto = root.__poolGuideEightBallAuto;
            var wujinAuto = root.__poolGuideWuJinAuto;
            var snookerAuto = root.__poolGuideSnookerAuto;
            var luckAuto = root.__poolGuideLuckBallAuto;
            var anyAuto = state.settings.autoBreak || state.settings.autoNineBreak9 ||
                state.settings.autoLagLeftRail ||
                state.settings.autoEightBall || state.settings.autoWuJin ||
                state.settings.autoSnooker || state.settings.autoLuckBall;
            var now = nowMs();
            if (activeAutoJob) {
                if (!solver || !anyAuto ||
                    (activeAutoGuide && activeAutoGuide.stage === null) ||
                    (now - activeAutoStartedAt > 15000)) {
                    clearActiveAutoJob(true);
                } else {
                    return;
                }
            }
            if (!solver || !anyAuto) { return; }
            var guide = activeGuide();
            if (!guide) {
                if (lastAutoGuide !== null) {
                    lastAutoGuide = null;
                    resetAutoSignatures();
                }
                return;
            }
            if (guide !== lastAutoGuide) {
                lastAutoGuide = guide;
                resetAutoSignatures();
            }
            if (state.settings.autoLuckBall && luckAuto) {
                var lInfo = luckAuto.inspectTurn(guide);
                if (lInfo && lInfo.ready) {
                    var lSig = luckAuto.turnSignature(guide, lInfo);
                    if (lSig && lSig !== handledLuckBallSig && !onCooldown(lSig, now)) {
                        if (luckBallSettle.sig !== lSig) {
                            luckBallSettle.sig = lSig;
                            luckBallSettle.at = now;
                            return;
                        }
                        if (now - luckBallSettle.at < 220) {
                            return;
                        }
                        activeAutoKind = 'luckball';
                        activeAutoGuide = guide;
                        activeAutoStartedAt = now;
                        if (autoHint) { autoHint.textContent = '全自动幸运球：纯物理算解最高环中...'; }
                        try {
                            activeAutoJob = luckAuto.runTurnAsync(guide, {
                                onProgress: function (done, total, best) {
                                    if (!activeAutoJob || !autoHint) { return; }
                                    autoHint.textContent = '幸运球算解 ' + done + '/' + total +
                                        (best ? '（' + luckAuto.formatAction(best) + '）' : '...');
                                },
                                onDone: function (res) {
                                    clearActiveAutoJob(false);
                                    if (!state.settings.autoLuckBall) { return; }
                                    if (res && res.ok && res.fired) {
                                        handledLuckBallSig = lSig;
                                        luckBallSettle.sig = '';
                                        luckBallSettle.at = 0;
                                        var afterLSig = luckAuto.turnSignature(guide);
                                        if (afterLSig) { handledLuckBallSig = afterLSig; }
                                        failCooldown.sig = null;
                                        failCooldown.until = 0;
                                    } else {
                                        markAutoFailure(lSig);
                                    }
                                    if (autoHint) {
                                        autoHint.textContent = res && res.ok ?
                                            luckAuto.formatAction(res) :
                                            ((res && res.error) || '未找到有效幸运球击球路线');
                                    }
                                    refresh();
                                }
                            });
                        } catch (err) {
                            clearActiveAutoJob(false);
                            markAutoFailure(lSig);
                            if (autoHint) { autoHint.textContent = String(err); }
                            refresh();
                        }
                        return;
                    }
                } else {
                    luckBallSettle.sig = '';
                    luckBallSettle.at = 0;
                }
            }
            if (state.settings.autoWuJin && wujinAuto) {
                var wInfo = wujinAuto.inspectTurn(guide);
                if (wInfo && wInfo.ready) {
                    var wSig = wujinAuto.turnSignature(guide, wInfo);
                    if (wSig && wSig !== handledWuJinSig && !onCooldown(wSig, now)) {
                        if (wujinSettle.sig !== wSig) {
                            wujinSettle.sig = wSig;
                            wujinSettle.at = now;
                            return;
                        }
                        if (now - wujinSettle.at < 320) {
                            return;
                        }
                        activeAutoKind = 'wujin';
                        activeAutoGuide = guide;
                        activeAutoStartedAt = now;
                        if (autoHint) { autoHint.textContent = '单人无尽：纯物理算解中...'; }
                        try {
                            activeAutoJob = wujinAuto.runTurnAsync(guide, {
                                onProgress: function (done, total, best) {
                                    if (!activeAutoJob || !autoHint) { return; }
                                    autoHint.textContent = '无尽算解 ' + done + '/' + total +
                                        (best ? '（' + wujinAuto.formatAction(best) + '）' : '...');
                                },
                                onDone: function (res) {
                                    clearActiveAutoJob(false);
                                    if (!state.settings.autoWuJin) { return; }
                                    if (res && res.ok && res.fired) {
                                        handledWuJinSig = wSig;
                                        wujinSettle.sig = '';
                                        wujinSettle.at = 0;
                                        var afterWSig = wujinAuto.turnSignature(guide);
                                        if (afterWSig) { handledWuJinSig = afterWSig; }
                                        failCooldown.sig = null;
                                        failCooldown.until = 0;
                                    } else {
                                        markAutoFailure(wSig);
                                    }
                                    if (autoHint) {
                                        autoHint.textContent = res && res.ok ?
                                            wujinAuto.formatAction(res) :
                                            ((res && res.error) || '未找到合法无尽击球路线');
                                    }
                                    refresh();
                                }
                            });
                        } catch (err) {
                            clearActiveAutoJob(false);
                            markAutoFailure(wSig);
                            if (autoHint) { autoHint.textContent = String(err); }
                            refresh();
                        }
                        return;
                    }
                } else {
                    wujinSettle.sig = '';
                    wujinSettle.at = 0;
                }
            }
            if (state.settings.autoSnooker && snookerAuto) {
                var snkInfo = snookerAuto.inspectTurn(guide);
                if (snkInfo && snkInfo.ready) {
                    var snkSig = snookerAuto.turnSignature(guide, snkInfo);
                    if (snkSig && snkSig !== handledSnookerSig && !onCooldown(snkSig, now)) {
                        if (snookerSettle.sig !== snkSig) {
                            snookerSettle.sig = snkSig;
                            snookerSettle.at = now;
                            return;
                        }
                        if (now - snookerSettle.at < 180) {
                            return;
                        }
                        activeAutoKind = 'snooker';
                        activeAutoGuide = guide;
                        activeAutoStartedAt = now;
                        if (autoHint) { autoHint.textContent = '全自动斯诺克：纯物理算解中...'; }
                        try {
                            activeAutoJob = snookerAuto.runTurnAsync(guide, {
                                onProgress: function (done, total, best) {
                                    if (!activeAutoJob || !autoHint) { return; }
                                    autoHint.textContent = '斯诺克算解 ' + done + '/' + total +
                                        (best ? '（' + snookerAuto.formatAction(best) + '）' : '...');
                                },
                                onDone: function (res) {
                                    clearActiveAutoJob(false);
                                    if (!state.settings.autoSnooker) { return; }
                                    if (res && res.ok && res.fired) {
                                        handledSnookerSig = snkSig;
                                        snookerSettle.sig = '';
                                        snookerSettle.at = 0;
                                        var afterSnkSig = snookerAuto.turnSignature(guide);
                                        if (afterSnkSig) { handledSnookerSig = afterSnkSig; }
                                        failCooldown.sig = null;
                                        failCooldown.until = 0;
                                    } else {
                                        markAutoFailure(snkSig);
                                    }
                                    if (autoHint) {
                                        autoHint.textContent = res && res.ok ?
                                            snookerAuto.formatAction(res) :
                                            ((res && res.error) || '未找到合法斯诺克击球路线');
                                    }
                                    refresh();
                                }
                            });
                        } catch (err) {
                            clearActiveAutoJob(false);
                            markAutoFailure(snkSig);
                            if (autoHint) { autoHint.textContent = String(err); }
                            refresh();
                        }
                        return;
                    }
                } else {
                    snookerSettle.sig = '';
                    snookerSettle.at = 0;
                }
            }
            if (state.settings.autoEightBall && eightAuto) {
                var info = eightAuto.inspectTurn(guide);
                if (info && info.ready) {
                    var eightSig = eightAuto.turnSignature(guide, info);
                    if (eightSig && eightSig !== handledEightSig && !onCooldown(eightSig, now)) {
                        activeAutoKind = 'eight';
                        activeAutoGuide = guide;
                        activeAutoStartedAt = now;
                        if (autoHint) { autoHint.textContent = '全自动中八：纯物理算解中...'; }
                        try {
                            activeAutoJob = eightAuto.runTurnAsync(guide, {
                                onProgress: function (done, total, best) {
                                    if (!activeAutoJob || !autoHint) { return; }
                                    autoHint.textContent = '中八算解 ' + done + '/' + total +
                                        (best ? '（' + eightAuto.formatAction(best) + '）' : '...');
                                },
                                onDone: function (res) {
                                    clearActiveAutoJob(false);
                                    if (!state.settings.autoEightBall) { return; }
                                    if (res && res.ok && res.fired) {
                                        handledEightSig = eightSig;
                                        var afterSig = eightAuto.turnSignature(guide);
                                        if (afterSig) { handledEightSig = afterSig; }
                                        failCooldown.sig = null;
                                        failCooldown.until = 0;
                                    } else {
                                        markAutoFailure(eightSig);
                                    }
                                    if (autoHint) {
                                        autoHint.textContent = res && res.ok ?
                                            eightAuto.formatAction(res) :
                                            ((res && res.error) || '未找到合法纯物理击球路线');
                                    }
                                    refresh();
                                }
                            });
                        } catch (err) {
                            clearActiveAutoJob(false);
                            markAutoFailure(eightSig);
                            if (autoHint) { autoHint.textContent = String(err); }
                            refresh();
                        }
                        return;
                    }
                }
            }
            if (state.settings.autoLagLeftRail && solver.isReadyForAutoLag(guide)) {
                var lagSig = solver.lagSignature(guide);
                if (lagSig !== handledLagSig && !onCooldown(lagSig, now)) {
                    if (autoHint) { autoHint.textContent = '推球自动算力中...'; }
                    launchSolverShot(
                        'lag', guide, lagSig,
                        function (g, cb) { return solver.solveTuiQiuLagAsync(g, cb); },
                        function (res) {
                            return '已自动推球贴左库（力度 ' + res.powerPct + '%，距左库 ' + res.distToLeftRail.toFixed(2) + '）';
                        },
                        '推球算力失败',
                        function () { return state.settings.autoLagLeftRail === true; },
                        function (sig) { handledLagSig = sig; }
                    );
                    return;
                }
            }
            if (state.settings.autoNineBreak9 &&
                typeof solver.isReadyForAutoNineBreak9 === 'function' &&
                solver.isReadyForAutoNineBreak9(guide)) {
                var nineBrkSig = solver.breakSignature(guide);
                if (nineBrkSig !== handledNineBreak9Sig && !onCooldown(nineBrkSig, now)) {
                    if (autoHint) { autoHint.textContent = '9球开球进9号：纯物理深度算解黄金9中...'; }
                    launchSolverShot(
                        'ninebreak9', guide, nineBrkSig,
                        function (g, cb) { return solver.solveNineGoldenBreakAsync(g, cb); },
                        function (res) {
                            return res && res.goldenNine ?
                                ('已自动9球开球进9号：' + solver.formatRecommendation(res)) :
                                ('未找到黄金9，已执行最优合法开球：' + solver.formatRecommendation(res));
                        },
                        '当前9球球形未找到合法开球方案',
                        function () { return state.settings.autoNineBreak9 === true; },
                        function (sig) {
                            handledNineBreak9Sig = sig;
                            handledBreakSig = sig;
                        }
                    );
                    return;
                }
            }
            if (state.settings.autoBreak && solver.isReadyForAutoBreak(guide)) {
                var brkSig = solver.breakSignature(guide);
                if (brkSig !== handledBreakSig && !onCooldown(brkSig, now)) {
                    if (autoHint) { autoHint.textContent = '我方开球：实时物理算解中...'; }
                    launchSolverShot(
                        'break', guide, brkSig,
                        function (g, cb) { return solver.solveAsync(g, cb); },
                        function (res) {
                            return '已自动物理开球：' + solver.formatRecommendation(res);
                        },
                        '当前球形未找到零洗袋必下球',
                        function () { return state.settings.autoBreak === true; },
                        function (sig) { handledBreakSig = sig; }
                    );
                }
            }
        }
        doc.body.appendChild(panel);
        doc.body.appendChild(show);
        function setHidden(value) {
            hidden = value;
            panel.style.display = hidden ? 'none' : '';
            show.style.display = hidden ? 'block' : 'none';
            show.setAttribute('aria-expanded', String(!hidden));
            try { root.localStorage.setItem(HIDDEN_KEY, String(hidden)); } catch (ignored) {}
            refresh();
        }
        hide.addEventListener('click', function (event) {
            event.stopPropagation();
            setHidden(true);
        });
        show.addEventListener('click', function (event) {
            event.stopPropagation();
            setHidden(false);
        });
        function refresh() {
            var isOriginal = state.settings.originalGuide === true;
            toggle.textContent = '反弹预测：' + (state.settings.bankPrediction ? '开' : '关');
            toggle.setAttribute('aria-pressed', String(state.settings.bankPrediction));
            toggle.style.background = state.settings.bankPrediction ? '#68e8c9' : '#9ab7bb';
            toggle.disabled = isOriginal;
            toggle.style.opacity = isOriginal ? '.45' : '1';
            count.textContent = state.settings.bankCount + ' 次';
            minus.disabled = isOriginal || state.settings.bankCount <= 1;
            plus.disabled = isOriginal || state.settings.bankCount >= 6;
            minus.style.opacity = minus.disabled ? '.4' : '1';
            plus.style.opacity = plus.disabled ? '.4' : '1';
            originalGuideBtn.textContent = '原版辅助线：' + (isOriginal ? '开' : '关');
            originalGuideBtn.setAttribute('aria-pressed', String(isOriginal));
            originalGuideBtn.style.background = isOriginal ? '#68e8c9' : '#9ab7bb';
            var plan = state.lastPrediction;
            if (isOriginal) {
                hint.textContent = '已开启原版辅助线：暂停反弹预测与线长加长，使用游戏原生辅助线';
            } else if (!state.settings.bankPrediction) { hint.textContent = '未拉杆按满力预览，拉杆后跟随实际力度'; }
            else if (plan && plan.model === 'game-physics') {
                hint.textContent = (plan.shot.estimated ? '未拉杆：100% 满力预览' :
                    '当前力度：' + Math.round(plan.shot.power / plan.shot.maxPower * 100) + '%') +
                    (plan.truncated ? ' · 轨迹已截断' : '');
            } else {
                hint.textContent = state.physicsError || (plan && plan.model !== 'game-physics') ||
                    !root.__poolGuidePhysics || !root.__poolGuidePhysics.available() ?
                    '物理试算暂不可用，显示方向近似' : '未拉杆按满力预览，拉杆后跟随实际力度';
            }
            if (!isOriginal && state.settings.bankPrediction && root.__poolGuideRemote) {
                var remote = root.__poolGuideRemote.stats;
                hint.textContent = remote.connected ?
                    (remote.rttMs === null ? '电脑已连接 · 等待预测' : '电脑计算 · 往返 ' + remote.rttMs + ' ms') +
                    (plan && plan.shot ? (plan.shot.estimated ? ' · 满力预览' :
                        ' · 当前力度 ' + Math.round(plan.shot.power / plan.shot.maxPower * 100) + '%') : '') +
                    (plan && plan.truncated ? ' · 轨迹已截断' : '') : '电脑未连接 · 自动重连中';
                if (remote.error) { hint.textContent += ' · ' + remote.error; }
            }
            for (var p = 0; p < pocketButtons.length; p++) {
                var option = pocketButtons[p];
                var enabled = state.settings[option.key] === true;
                option.button.textContent = option.label + '：' + (enabled ? '开' : '关');
                option.button.setAttribute('aria-pressed', String(enabled));
                option.button.style.background = enabled ? '#68e8c9' : '#9ab7bb';
            }
            for (var ab = 0; ab < autoButtons.length; ab++) {
                var aOption = autoButtons[ab];
                var aEnabled = state.settings[aOption.key] === true;
                aOption.button.textContent = aOption.label + '：' + (aEnabled ? '开' : '关');
                aOption.button.setAttribute('aria-pressed', String(aEnabled));
                aOption.button.style.background = aEnabled ? '#68e8c9' : '#9ab7bb';
            }
            var curShotSpeed = (state.settings.autoShotSpeed === 'medium' || state.settings.autoShotSpeed === 'fast') ?
                state.settings.autoShotSpeed : 'slow';
            for (var ss = 0; ss < shotSpeedButtons.length; ss++) {
                var spOpt = shotSpeedButtons[ss];
                var spSelected = spOpt.mode === curShotSpeed;
                spOpt.button.textContent = (spSelected ? '✓ ' : '') + spOpt.label;
                spOpt.button.setAttribute('aria-pressed', String(spSelected));
                spOpt.button.style.background = spSelected ? '#68e8c9' : '#152d36';
                spOpt.button.style.color = spSelected ? '#0b1b22' : '#e7f6f3';
                spOpt.button.style.border = spSelected ? '1px solid #68e8c9' : '1px solid #48737a';
                spOpt.button.style.fontWeight = spSelected ? 'bold' : 'normal';
            }
            var curEightStyle = state.settings.autoEightStyle === 'aggressive' ? 'aggressive' : 'steady';
            for (var es = 0; es < eightStyleButtons.length; es++) {
                var sOpt = eightStyleButtons[es];
                var isSelected = sOpt.mode === curEightStyle;
                sOpt.button.textContent = (isSelected ? '✓ ' : '') + sOpt.label;
                sOpt.button.setAttribute('aria-pressed', String(isSelected));
                sOpt.button.style.background = isSelected ? '#68e8c9' : '#152d36';
                sOpt.button.style.color = isSelected ? '#0b1b22' : '#e7f6f3';
                sOpt.button.style.border = isSelected ? '1px solid #68e8c9' : '1px solid #48737a';
                sOpt.button.style.fontWeight = isSelected ? 'bold' : 'normal';
            }
            var badge = doc.getElementById('poolguide-status');
            if (badge) {
                badge.style.display = hidden ? 'none' : '';
                badge.textContent = isOriginal ? '原版辅助线' :
                    (state.settings.bankPrediction ? '反弹预测 · 最多' + state.settings.bankCount + '次' :
                        '辅助线 ' + (state.settings.mode === 'fixed' ? state.settings.length : state.settings.factor + 'x'));
                if (state.settings.firstHitPocket && state.pocketHooks) { badge.textContent += ' · 首碰必进'; }
                if (state.settings.snookerAllReds && state.pocketHooks) { badge.textContent += ' · 全红'; }
                if (state.settings.eightBallAllButBlack && state.pocketHooks) { badge.textContent += ' · 非黑八全入'; }
                if (state.settings.autoBreak) { badge.textContent += ' · 自动开球'; }
                if (state.settings.autoNineBreak9) { badge.textContent += ' · 9球黄金9'; }
                if (state.settings.autoLagLeftRail) { badge.textContent += ' · 推球贴左库'; }
                if (state.settings.autoEightBall) { badge.textContent += ' · 全自动中八(' + (curEightStyle === 'aggressive' ? '激进' : '稳健') + ')'; }
                if (state.settings.autoWuJin) { badge.textContent += ' · 全自动无尽'; }
                if (state.settings.autoWuJinLoop) { badge.textContent += ' · 无尽循环'; }
                if (state.settings.autoSnooker) { badge.textContent += ' · 全自动斯诺克'; }
                if (state.settings.autoLuckBall) { badge.textContent += ' · 全自动幸运球'; }
                if (state.settings.autoRankMatch) { badge.textContent += ' · 自动排位'; }
                if (anyAutoModeEnabled() && curShotSpeed !== 'slow') {
                    badge.textContent += ' · 速度' + (curShotSpeed === 'fast' ? '快' : '中');
                }
            }
        }
        function change(enabled, value) {
            state.configureBanks(enabled, Number(value));
            try { root.localStorage.setItem(COUNT_KEY, String(state.settings.bankCount)); } catch (ignored) {}
            refresh();
        }
        toggle.addEventListener('click', function (event) {
            event.stopPropagation();
            if (state.settings.originalGuide) { return; }
            change(!state.settings.bankPrediction, state.settings.bankCount);
        });
        minus.addEventListener('click', function (event) {
            event.stopPropagation();
            if (state.settings.originalGuide) { return; }
            change(state.settings.bankPrediction, Math.max(1, state.settings.bankCount - 1));
        });
        plus.addEventListener('click', function (event) {
            event.stopPropagation();
            if (state.settings.originalGuide) { return; }
            change(state.settings.bankPrediction, Math.min(6, state.settings.bankCount + 1));
        });
        originalGuideBtn.addEventListener('click', function (event) {
            event.stopPropagation();
            var next = !state.settings.originalGuide;
            if (typeof state.configureOriginalGuide === 'function') {
                state.configureOriginalGuide(next);
            } else {
                state.settings.originalGuide = next;
            }
            try { root.localStorage.setItem(ORIGINAL_GUIDE_KEY, String(state.settings.originalGuide)); } catch (ignored) {}
            refresh();
        });
        var stop = function (event) { event.stopPropagation(); };
        var touchState = {startY: 0, lastY: 0, moved: false, scrolledByFallback: false};
        function readTouchY(event) {
            var list = event && (event.touches && event.touches.length ? event.touches : event.changedTouches);
            return list && list[0] ? list[0].clientY : null;
        }
        panel.addEventListener('touchstart', function (event) {
            event.stopPropagation();
            var y = readTouchY(event);
            touchState.moved = false;
            touchState.scrolledByFallback = false;
            if (y !== null) {
                touchState.startY = y;
                touchState.lastY = y;
            }
        });
        panel.addEventListener('touchmove', function (event) {
            event.stopPropagation();
            var y = readTouchY(event);
            if (y === null) { return; }
            var dy = touchState.lastY - y;
            touchState.lastY = y;
            if (Math.abs(y - touchState.startY) > 6) {
                touchState.moved = true;
            }
            if (event.defaultPrevented && dy !== 0) {
                var node = event.target || panel;
                while (node) {
                    if (typeof node.scrollHeight === 'number' && typeof node.clientHeight === 'number' &&
                        node.scrollHeight > node.clientHeight) {
                        var maxScroll = node.scrollHeight - node.clientHeight;
                        var cur = Number(node.scrollTop) || 0;
                        var next = Math.max(0, Math.min(maxScroll, cur + dy));
                        if (next !== cur || node === panel) {
                            node.scrollTop = next;
                            touchState.scrolledByFallback = true;
                            break;
                        }
                    }
                    if (node === panel) { break; }
                    node = node.parentNode;
                }
            }
        });
        panel.addEventListener('touchend', stop);
        panel.addEventListener('click', function (event) {
            if (touchState.scrolledByFallback && touchState.moved) {
                touchState.scrolledByFallback = false;
                touchState.moved = false;
                if (typeof event.preventDefault === 'function') { event.preventDefault(); }
                event.stopPropagation();
            }
        }, true);
        panel.addEventListener('mousedown', stop);
        panel.addEventListener('wheel', stop);
        for (var e = 0; e < 4; e++) {
            show.addEventListener(['touchstart', 'touchmove', 'touchend', 'mousedown'][e], stop);
        }
        try {
            var saved = Number(root.localStorage.getItem(COUNT_KEY));
            if (!root.__poolGuideRemoteConfig && saved >= 1 && saved <= 6 && Math.floor(saved) === saved) {
                state.configureBanks(state.settings.bankPrediction, saved);
            }
            if (root.__poolGuideRemoteConfig) { root.localStorage.setItem(COUNT_KEY, String(state.settings.bankCount)); }
            if (!root.__poolGuideEmbeddedSettings && !root.__poolGuideRemoteConfig &&
                typeof state.configureOriginalGuide === 'function') {
                var savedOriginal = root.localStorage.getItem(ORIGINAL_GUIDE_KEY);
                if (savedOriginal === 'true' || savedOriginal === 'false') {
                    state.configureOriginalGuide(savedOriginal === 'true');
                }
            }
            if (!root.__poolGuideEmbeddedSettings && typeof state.configureAuto === 'function') {
                var savedStyle = root.localStorage.getItem(STYLE_KEY);
                if (savedStyle === 'steady' || savedStyle === 'aggressive') {
                    state.configureAuto('autoEightStyle', savedStyle);
                }
                var savedSpeed = root.localStorage.getItem(SPEED_KEY);
                if (savedSpeed === 'slow' || savedSpeed === 'medium' || savedSpeed === 'fast') {
                    state.configureAuto('autoShotSpeed', savedSpeed);
                }
            }
        } catch (ignored) {}
        if (root.__poolGuideBreakSolver && typeof root.__poolGuideBreakSolver.setShotSpeedMode === 'function') {
            var initSpeed = (state.settings.autoShotSpeed === 'medium' || state.settings.autoShotSpeed === 'fast') ?
                state.settings.autoShotSpeed : 'slow';
            root.__poolGuideBreakSolver.setShotSpeedMode(initSpeed);
        }
        if (root.__poolGuideEightBallAuto && typeof root.__poolGuideEightBallAuto.setStyleMode === 'function') {
            root.__poolGuideEightBallAuto.setStyleMode(state.settings.autoEightStyle === 'aggressive' ? 'aggressive' : 'steady');
        }
        if (root.__poolGuideSnookerAuto && typeof root.__poolGuideSnookerAuto.setStyleMode === 'function') {
            root.__poolGuideSnookerAuto.setStyleMode(state.settings.autoEightStyle === 'aggressive' ? 'aggressive' : 'steady');
        }
        try { setHidden(root.localStorage.getItem(HIDDEN_KEY) === 'true'); } catch (ignored) {}
        var drillRec = {
            tableRef: null,
            capturedFirstVisit: false,
            pending: null,
            resolved: false,
            hadShot: false,
            wasMoving: false,
            lastOwnCount: -1,
            lastTotalObj: -1,
            lastEventText: ''
        };

        function readDrillBank() {
            try {
                var raw = root.localStorage.getItem(DRILL_BANK_KEY);
                var parsed = raw ? JSON.parse(raw) : [];
                return Array.isArray(parsed) ? parsed : [];
            } catch (ignored) {
                return [];
            }
        }

        function writeDrillBank(list) {
            try {
                root.localStorage.setItem(DRILL_BANK_KEY, JSON.stringify(list));
                return true;
            } catch (ignored) {
                return false;
            }
        }

        function drillBoardSignature(balls) {
            var parts = [];
            for (var i = 0; i < balls.length; i++) {
                var b = balls[i];
                parts.push(b.number + ':' + Math.round(b.x * 5) + ',' + Math.round(b.y * 5));
            }
            parts.sort();
            return parts.join('|');
        }

        function readFiniteNum(obj, key) {
            if (!obj) { return null; }
            var v = Number(obj[key]);
            return isFinite(v) ? v : null;
        }

        function readCueAttributes(ctx, guide) {
            var pm = root.PoolMath || {};
            var view = ctx.view;
            var vCue = guide && guide.visualCue;
            var pool = view && view.poolCanvas;
            var maxPower = readFiniteNum(pm, 'CUE_PROPERTIES_MAX_POWER');
            if (maxPower === null || maxPower <= 0) { maxPower = ctx.maxPower || 350; }
            var maxSpin = readFiniteNum(pm, 'CUE_PROPERTIES_SPIN');
            if (maxSpin === null || maxSpin <= 0) { maxSpin = ctx.maxSpin || 1; }
            var accuracy = readFiniteNum(pm, 'CUE_PROPERTIES_ACCURACY');
            var cueForce = readFiniteNum(vCue, '_cueForce');
            if (cueForce === null) { cueForce = readFiniteNum(pool, '_cueForce'); }
            if (cueForce === null) { cueForce = readFiniteNum(view, '_cueForce'); }
            var cueSpin = readFiniteNum(vCue, '_cueSpin');
            if (cueSpin === null) { cueSpin = readFiniteNum(pool, '_cueSpin'); }
            if (cueSpin === null) { cueSpin = readFiniteNum(view, '_cueSpin'); }
            var cueTipLine = readFiniteNum(vCue, '_cueTipLine');
            if (cueTipLine === null) { cueTipLine = readFiniteNum(pool, '_cueTipLine'); }
            var out = {
                maxPower: Math.round(maxPower * 10000) / 10000,
                maxSpin: Math.round(Math.min(1, maxSpin) * 10000) / 10000
            };
            if (accuracy !== null) { out.accuracy = Math.round(accuracy * 10000) / 10000; }
            if (cueForce !== null) { out.cueForce = cueForce; }
            if (cueSpin !== null) { out.cueSpin = cueSpin; }
            if (cueTipLine !== null) { out.cueTipLine = cueTipLine; }
            return out;
        }

        function captureFirstVisitSnapshot(info) {
            var ctx = info.ctx;
            var table = ctx.table;
            var cue = ctx.cue;
            var balls = (table && table.m_cBalls) || [];
            var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
            var list = [];
            for (var i = 0; i < balls.length; i++) {
                var b = balls[i];
                if (!b || !b.position) { continue; }
                var onTbl = (b.state === inPlay) || (b === cue && b.onTable);
                if (!onTbl) { continue; }
                list.push({
                    number: b.number,
                    x: Math.round(b.position.x * 1000) / 1000,
                    y: Math.round(b.position.y * 1000) / 1000
                });
            }
            var myGroup = info.myGroup;
            var oppGroup = myGroup === 1 ? 2 : (myGroup === 2 ? 1 : -1);
            var props = table.m_cTableProperties || {};
            var bounds = table.m_cTableCollisionBounds || {};
            var tLen = props.length || ((bounds.right !== undefined && bounds.left !== undefined) ? (bounds.right - bounds.left) : 246);
            var tWid = props.width || ((bounds.bottom !== undefined && bounds.top !== undefined) ? (bounds.bottom - bounds.top) : 123);
            var nowMs = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
            return {
                id: 'live_' + nowMs + '_' + Math.floor(Math.random() * 1000),
                capturedAt: new Date(nowMs).toISOString(),
                source: 'live-mobile',
                ruleState: info.rState,
                playerInTurn: 0,
                playerGroups: [myGroup, oppGroup],
                myGroup: myGroup,
                oppGroup: oppGroup,
                cueMovable: !!ctx.cueMovable,
                isPractice: !!info.isPractice,
                nominatePocket: !!info.mustCallPocket,
                table: {
                    length: Math.round(tLen * 1000) / 1000,
                    width: Math.round(tWid * 1000) / 1000,
                    pocketRadius: props.pocketRadius || 8,
                    ballRadius: (cue && cue.radius) || 3.52758375
                },
                cueProps: readCueAttributes(ctx, info.guide),
                balls: list,
                sig: drillBoardSignature(list)
            };
        }

        function saveFailedDrill(snap, failReason) {
            if (!snap || !snap.balls || snap.balls.length < 3) { return false; }
            var bank = readDrillBank();
            for (var i = 0; i < bank.length; i++) {
                if (bank[i] && bank[i].sig && snap.sig && bank[i].sig === snap.sig) {
                    return false;
                }
            }
            snap.failReason = failReason || 'failed-runout';
            snap.baselineCleared = false;
            bank.push(snap);
            if (bank.length > MAX_SAVED_DRILLS) {
                bank.splice(0, bank.length - MAX_SAVED_DRILLS);
            }
            var ok = writeDrillBank(bank);
            if (ok) {
                drillRec.lastEventText = '错题库 +1（共 ' + bank.length + ' 题）';
            }
            return ok;
        }

        function isOwnTurnSimple(guide, ctx, solver) {
            if (!solver || !solver.isOwnTurn(guide)) { return false; }
            if (root.GameModel && root.GameModel.instance && root.GameModel.instance.tableState === 10) {
                return false;
            }
            if (ctx.rules && ctx.rules._isGameEnd === true) { return false; }
            var view = ctx.view;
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

        function isTableMoving(ctx) {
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

        function countTableBalls(ctx, solver) {
            var balls = (ctx.table && ctx.table.m_cBalls) || [];
            var solids = 0;
            var stripes = 0;
            var eightOn = false;
            var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
            var cueOn = !!(ctx.cue && (ctx.cue.state === inPlay || ctx.cue.onTable));
            for (var i = 0; i < balls.length; i++) {
                var b = balls[i];
                if (!solver.onPlayTable(b, ctx.cue)) { continue; }
                if (b.number === 8 || b.classification === 3) { eightOn = true; }
                else if (b.classification === 2 || (b.number >= 9 && b.number <= 15)) { stripes++; }
                else { solids++; }
            }
            return {
                solids: solids,
                stripes: stripes,
                eightOn: eightOn,
                cueOn: cueOn,
                totalObj: solids + stripes + (eightOn ? 1 : 0)
            };
        }

        function resolveCurrentGroup(rules, fallbackGroup) {
            if (rules) {
                var g = -1;
                if (typeof rules.getPlayerBallGroup === 'function') {
                    try { g = rules.getPlayerBallGroup(rules.playerInTurn); } catch (ignored) {}
                }
                if ((g === undefined || g === null || g < 0) && Array.isArray(rules.m_cPlayerBallGroup) &&
                    typeof rules.m_nPlayerInTurn === 'number' && rules.m_nPlayerInTurn >= 0) {
                    g = rules.m_cPlayerBallGroup[rules.m_nPlayerInTurn];
                }
                if (g === 1 || g === 2 || g === 3) { return g; }
            }
            return fallbackGroup;
        }

        function resetDrillRack(tableRef, totalObj) {
            drillRec.tableRef = tableRef || null;
            drillRec.capturedFirstVisit = false;
            drillRec.pending = null;
            drillRec.resolved = false;
            drillRec.hadShot = false;
            drillRec.wasMoving = false;
            drillRec.lastOwnCount = -1;
            drillRec.lastTotalObj = totalObj !== undefined ? totalObj : -1;
        }

        function captureSnookerVisitSnapshot(info) {
            var ctx = info.ctx;
            var table = ctx.table;
            var cue = ctx.cue;
            var balls = (table && table.m_cBalls) || [];
            var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
            var list = [];
            for (var i = 0; i < balls.length; i++) {
                var b = balls[i];
                if (!b || !b.position) { continue; }
                var onTbl = (b.state === inPlay) || (b === cue && b.onTable);
                if (!onTbl) { continue; }
                list.push({
                    ballIndex: typeof b.ballIndex === 'number' ? b.ballIndex : i,
                    number: b.number,
                    classification: b.classification,
                    x: Math.round(b.position.x * 1000) / 1000,
                    y: Math.round(b.position.y * 1000) / 1000
                });
            }
            var props = table.m_cTableProperties || {};
            var bounds = table.m_cTableCollisionBounds || {};
            var tLen = props.length || ((bounds.right !== undefined && bounds.left !== undefined) ? (bounds.right - bounds.left) : 257);
            var tWid = props.width || ((bounds.bottom !== undefined && bounds.top !== undefined) ? (bounds.bottom - bounds.top) : 127);
            var nowMsVal = typeof Date.now === 'function' ? Date.now() : new Date().getTime();
            return {
                id: 'live_snk_' + nowMsVal + '_' + Math.floor(Math.random() * 1000),
                gameMode: 'snooker',
                capturedAt: new Date(nowMsVal).toISOString(),
                source: 'live-mobile',
                ruleState: info.rState,
                targetColorNum: info.targetColorNum,
                myBreak: info.myBreak || 0,
                scores: [info.myScore || 0, info.oppScore || 0],
                playerInTurn: 0,
                cueMovable: !!ctx.cueMovable,
                isPractice: !!info.isPractice,
                table: {
                    length: Math.round(tLen * 1000) / 1000,
                    width: Math.round(tWid * 1000) / 1000,
                    pocketRadius: props.pocketRadius || 8,
                    ballRadius: (cue && cue.radius) || 3.52758375
                },
                cueProps: readCueAttributes(ctx, info.guide),
                balls: list,
                sig: drillBoardSignature(list)
            };
        }

        function countSnookerBalls(ctx, solver) {
            var balls = (ctx.table && ctx.table.m_cBalls) || [];
            var reds = 0;
            var colors = 0;
            var inPlay = root.LogicalBall ? root.LogicalBall.nSTATE_IN_PLAY : 1;
            var cueOn = !!(ctx.cue && (ctx.cue.state === inPlay || ctx.cue.onTable));
            for (var i = 0; i < balls.length; i++) {
                var b = balls[i];
                if (!solver.onPlayTable(b, ctx.cue)) { continue; }
                if (b.number === 1) { reds++; }
                else if (b.number >= 2 && b.number <= 7) { colors++; }
            }
            return {
                reds: reds,
                colors: colors,
                cueOn: cueOn,
                totalObj: reds + colors
            };
        }

        function trackSnookerFailedDrill(guide, ctx, solver) {
            var snkAuto = root.__poolGuideSnookerAuto;
            if (!snkAuto || typeof snkAuto.inspectTurn !== 'function') { return; }
            var counts = countSnookerBalls(ctx, solver);
            var moving = isTableMoving(ctx);
            var isBreakOrLag = !!ctx.isBreak || !!(ctx.rules && ctx.rules.isTuiQiu) || !!ctx.table._isTuiQiu;
            var rackRestarted = (drillRec.tableRef !== ctx.table) ||
                isBreakOrLag ||
                (drillRec.lastTotalObj > 0 && counts.totalObj >= drillRec.lastTotalObj + 6 && counts.totalObj >= 18);

            if (rackRestarted) {
                if (drillRec.pending && !drillRec.resolved && drillRec.hadShot) {
                    saveFailedDrill(drillRec.pending, 'rack-reset-before-clear');
                }
                resetDrillRack(ctx.table, counts.totalObj);
                if (isBreakOrLag) { return; }
            }
            drillRec.lastTotalObj = counts.totalObj;

            if (!drillRec.capturedFirstVisit) {
                if (moving) { return; }
                var info = snkAuto.inspectTurn(guide);
                if (info && info.ready && info.phase !== 'break' &&
                    (info.reds.length + info.colors.length) >= 2) {
                    var snap = captureSnookerVisitSnapshot(info);
                    drillRec.capturedFirstVisit = true;
                    drillRec.pending = snap;
                    drillRec.resolved = false;
                    drillRec.hadShot = false;
                    drillRec.wasMoving = false;
                    drillRec.lastOwnCount = counts.totalObj;
                }
                return;
            }

            if (!drillRec.pending || drillRec.resolved) { return; }
            if (moving) {
                drillRec.hadShot = true;
                drillRec.wasMoving = true;
                return;
            }

            var ownTurnNow = isOwnTurnSimple(guide, ctx, solver);
            var gameEnded = !!(ctx.rules && ctx.rules._isGameEnd === true) ||
                !!(root.GameModel && root.GameModel.instance && root.GameModel.instance.tableState === 10);

            if (drillRec.hadShot && counts.totalObj === 0 && counts.cueOn && (ownTurnNow || gameEnded)) {
                drillRec.pending = null;
                drillRec.resolved = true;
                drillRec.lastEventText = '斯诺克一杆清台，未收录';
                return;
            }

            if (drillRec.pending.isPractice) {
                if (drillRec.wasMoving) {
                    drillRec.wasMoving = false;
                    if (!counts.cueOn || counts.totalObj >= drillRec.lastOwnCount) {
                        saveFailedDrill(drillRec.pending, !counts.cueOn ? 'practice-scratch' : 'practice-miss');
                        drillRec.pending = null;
                        drillRec.resolved = true;
                        return;
                    }
                    drillRec.lastOwnCount = counts.totalObj;
                }
                return;
            }

            if (!ownTurnNow || gameEnded) {
                var reason = !counts.cueOn ? 'scratch' : (gameEnded ? 'game-ended' : 'turn-lost');
                saveFailedDrill(drillRec.pending, reason);
                drillRec.pending = null;
                drillRec.resolved = true;
            }
        }

        function trackFailedRunoutDrill() {
            var solver = root.__poolGuideBreakSolver;
            var eightAuto = root.__poolGuideEightBallAuto;
            var snkAuto = root.__poolGuideSnookerAuto;
            if (!solver) { return; }
            var guides = state.findGuides();
            var guide = null;
            for (var i = 0; i < guides.length; i++) {
                var cand = guides[i];
                var vc = cand && cand.visualCue;
                var vw = (cand && cand._gameView) || (vc && vc._gameView);
                var pl = vw && vw.poolCanvas;
                var isOther = !!(vc && pl && ((pl.otherPlayerCue && pl.otherPlayerCue === vc) ||
                    (pl.visualCue && pl.visualCue !== vc)));
                if (cand && !cand._isGuanZhan && !isOther) { guide = cand; break; }
            }
            if (!guide) { return; }
            var ctx = solver.detectContext(guide);
            if (!ctx || !ctx.table || !ctx.cue) {
                if (drillRec.pending && !drillRec.resolved) {
                    saveFailedDrill(drillRec.pending, 'left-table');
                }
                resetDrillRack(null, -1);
                return;
            }
            if (ctx.mode === 'snooker' && snkAuto) {
                trackSnookerFailedDrill(guide, ctx, solver);
                return;
            }
            if (ctx.mode !== 'eight' || !eightAuto || typeof eightAuto.inspectTurn !== 'function') {
                if (drillRec.pending && !drillRec.resolved) {
                    saveFailedDrill(drillRec.pending, 'left-table');
                }
                resetDrillRack(null, -1);
                return;
            }

            var counts = countTableBalls(ctx, solver);
            var moving = isTableMoving(ctx);
            var isBreakOrLag = !!ctx.isBreak || !!(ctx.rules && ctx.rules.isTuiQiu) || !!ctx.table._isTuiQiu;
            var rackRestarted = (drillRec.tableRef !== ctx.table) ||
                isBreakOrLag ||
                (drillRec.lastTotalObj > 0 && counts.totalObj >= drillRec.lastTotalObj + 5 && counts.totalObj >= 13);

            if (rackRestarted) {
                if (drillRec.pending && !drillRec.resolved && drillRec.hadShot) {
                    saveFailedDrill(drillRec.pending, 'rack-reset-before-clear');
                }
                resetDrillRack(ctx.table, counts.totalObj);
                if (isBreakOrLag) { return; }
            }
            drillRec.lastTotalObj = counts.totalObj;

            // Step 1: Capture our FIRST post-break visit on this rack
            if (!drillRec.capturedFirstVisit) {
                if (moving) { return; }
                var info = eightAuto.inspectTurn(guide);
                if (info && info.ready &&
                    (info.phase === 'open' || info.phase === 'group' || info.phase === 'practice') &&
                    info.eightBall && info.totalObjectBalls >= 2) {
                    var snap = captureFirstVisitSnapshot(info);
                    drillRec.capturedFirstVisit = true;
                    drillRec.pending = snap;
                    drillRec.resolved = false;
                    drillRec.hadShot = false;
                    drillRec.wasMoving = false;
                    drillRec.lastOwnCount = counts.totalObj;
                }
                return;
            }

            // Step 2: Observe whether this first visit clears the table or fails
            if (!drillRec.pending || drillRec.resolved) { return; }
            if (moving) {
                drillRec.hadShot = true;
                drillRec.wasMoving = true;
                return;
            }

            var ownTurnNow = isOwnTurnSimple(guide, ctx, solver);
            var gameEnded = !!(ctx.rules && ctx.rules._isGameEnd === true) ||
                !!(root.GameModel && root.GameModel.instance && root.GameModel.instance.tableState === 10);
            var curGrp = resolveCurrentGroup(ctx.rules, drillRec.pending.myGroup);
            var ownRem = curGrp === 1 ? counts.solids :
                (curGrp === 2 ? counts.stripes :
                    (curGrp === 3 ? 0 : Math.min(counts.solids, counts.stripes)));

            // Cleared in one visit -> discard (do NOT save!)
            if (drillRec.hadShot && !counts.eightOn && ownRem === 0 && counts.cueOn && (ownTurnNow || gameEnded)) {
                drillRec.pending = null;
                drillRec.resolved = true;
                drillRec.lastEventText = '一杆清台，未收录';
                return;
            }

            // Practice mode: check after each shot stops
            if (drillRec.pending.isPractice) {
                if (drillRec.wasMoving) {
                    drillRec.wasMoving = false;
                    if (!counts.cueOn || (!counts.eightOn && ownRem > 0) || counts.totalObj >= drillRec.lastOwnCount) {
                        saveFailedDrill(drillRec.pending, !counts.cueOn ? 'practice-scratch' : 'practice-miss');
                        drillRec.pending = null;
                        drillRec.resolved = true;
                        return;
                    }
                    drillRec.lastOwnCount = counts.totalObj;
                }
                return;
            }

            // 2-player / ranked / AI: turn lost or game ended without us clearing -> SAVE!
            if (!ownTurnNow || gameEnded) {
                var reason = !counts.cueOn ? 'scratch' :
                    (!counts.eightOn ? 'early-eight-or-foul' : (gameEnded ? 'game-ended' : 'turn-lost'));
                saveFailedDrill(drillRec.pending, reason);
                drillRec.pending = null;
                drillRec.resolved = true;
            }
        }

        function exportDrillBankJson() {
            var bank = readDrillBank();
            return JSON.stringify({
                version: 2,
                source: 'live-mobile',
                exportedAt: new Date().toISOString(),
                count: bank.length,
                drills: bank
            }, null, 2);
        }

        root.__poolGuideDrillRecorder = {
            getDrills: readDrillBank,
            getCount: function () { return readDrillBank().length; },
            exportJson: exportDrillBankJson,
            clearDrills: function () {
                writeDrillBank([]);
                drillRec.lastEventText = '已清空错题库';
                return true;
            },
            getStatusText: function () {
                return drillRec.lastEventText || '';
            },
            getPending: function () {
                return drillRec.pending;
            },
            tick: trackFailedRunoutDrill
        };

        var timer = root.setInterval(function () {
            if (root[ '__poolGuideExtender' ] !== state) { dispose(); return; }
            if (state.settings.bankPrediction && !state.settings.originalGuide && !doc.hidden) {
                var guides = state.findGuides();
                for (var g = 0; g < guides.length; g++) {
                    var guide = guides[g];
                    var cue = guide.visualCue;
                    var view = guide._gameView || (cue && cue._gameView);
                    var pool = view && view.poolCanvas;
                    var isOtherCue = !!(cue && pool && ((pool.otherPlayerCue && pool.otherPlayerCue === cue) ||
                        (pool.visualCue && pool.visualCue !== cue)));
                    if (!guide._isGuanZhan && !isOtherCue && readVisible(guide) !== false &&
                        (!cue || readVisible(cue) !== false)) {
                        try { guide.updateGuide(); } catch (error) { state.physicsError = String(error); }
                    }
                }
            }
            if (!doc.hidden) {
                try { maybeRunAutoPhysics(); }
                catch (err) { clearActiveAutoJob(false); }
                try { trackFailedRunoutDrill(); }
                catch (ignored) {}
                try { trackMatchAndCueRepair(); }
                catch (ignored) {}
                try { maybeRunAutoRankMatch(); }
                catch (ignored) {}
                try {
                    if (root.__poolGuideWuJinAuto && typeof root.__poolGuideWuJinAuto.stepUiFlow === 'function') {
                        var wui = root.__poolGuideWuJinAuto.stepUiFlow({
                            autoWuJin: state.settings.autoWuJin === true,
                            autoWuJinLoop: state.settings.autoWuJinLoop === true
                        });
                        if (wui && wui.message && autoHint) {
                            autoHint.textContent = wui.message;
                        }
                    }
                } catch (ignored) {}
                try {
                    if (root.__poolGuideSnookerAuto && typeof root.__poolGuideSnookerAuto.stepUiFlow === 'function') {
                        var sui = root.__poolGuideSnookerAuto.stepUiFlow({
                            autoSnooker: state.settings.autoSnooker === true
                        });
                        if (sui && sui.message && autoHint) {
                            autoHint.textContent = sui.message;
                        }
                    }
                } catch (ignored) {}
                try {
                    if (root.__poolGuideLuckBallAuto && typeof root.__poolGuideLuckBallAuto.stepUiFlow === 'function') {
                        var lui = root.__poolGuideLuckBallAuto.stepUiFlow({
                            autoLuckBall: state.settings.autoLuckBall === true,
                            guide: activeGuide()
                        });
                        if (lui) {
                            if (lui.action === 'next-round') {
                                handledLuckBallSig = null;
                                luckBallSettle.sig = '';
                                luckBallSettle.at = 0;
                            }
                            if (lui.message && autoHint) {
                                autoHint.textContent = lui.message;
                            }
                        }
                    }
                } catch (ignored) {}
            }
            if (state.controls) { state.controls.refresh(); }
        }, 200);
        function dispose() {
            root.clearInterval(timer);
            clearActiveAutoJob(true);
            lastAutoGuide = null;
            resetAutoSignatures();
            rankMatchEnded = false;
            rankStepKey = '';
            rankStepSeenAt = 0;
            rankCooldownUntil = 0;
            sawActiveAutoMatch = false;
            cueRepairDoneForMatch = false;
            cueRepairWaitUntil = 0;
            if (root.__poolGuideWuJinAuto && typeof root.__poolGuideWuJinAuto.clear === 'function') {
                root.__poolGuideWuJinAuto.clear();
            }
            if (root.__poolGuideSnookerAuto && typeof root.__poolGuideSnookerAuto.clear === 'function') {
                root.__poolGuideSnookerAuto.clear();
            }
            if (root.__poolGuideLuckBallAuto && typeof root.__poolGuideLuckBallAuto.clear === 'function') {
                root.__poolGuideLuckBallAuto.clear();
            }
            if (root.__poolGuideBreakSolver && typeof root.__poolGuideBreakSolver.clearRecommendation === 'function') {
                root.__poolGuideBreakSolver.clearRecommendation();
            }
            if (panel.parentNode) { panel.parentNode.removeChild(panel); }
            if (show.parentNode) { show.parentNode.removeChild(show); }
            var badge = doc.getElementById('poolguide-status');
            if (badge) { badge.style.display = ''; }
        }
        state.controls = {refresh: refresh, dispose: dispose};
        refresh();
    }
    root.__poolGuideControls = {mount: mount};
}(window));
