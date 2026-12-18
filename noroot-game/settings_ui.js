/* Persistent settings extend the existing in-game panel without another timer. */
(function (root) {
    'use strict';
    var KEY = 'poolguide-embedded-settings-v1';
    var FIELDS = ['mode', 'length', 'factor', 'showSplit', 'bankPrediction', 'bankCount',
        'originalGuide', 'firstHitPocket', 'snookerAllReds', 'eightBallAllButBlack', 'autoBreak', 'autoNineBreak9', 'autoLagLeftRail',
        'autoEightBall', 'autoEightStyle', 'autoShotSpeed', 'autoRankMatch', 'autoWuJin', 'autoWuJinLoop', 'autoSnooker',
        'autoLuckBall'];

    function snapshot(settings) {
        var value = {};
        for (var i = 0; i < FIELDS.length; i++) { value[FIELDS[i]] = settings[FIELDS[i]]; }
        return value;
    }
    function valid(name, value) {
        if (name === 'mode') { return value === 'fixed' || value === 'multiply'; }
        if (name === 'autoEightStyle') { return value === 'steady' || value === 'aggressive'; }
        if (name === 'autoShotSpeed') { return value === 'slow' || value === 'medium' || value === 'fast'; }
        if (name === 'length') { return typeof value === 'number' && isFinite(value) && value >= 10 && value <= 1500; }
        if (name === 'factor') { return typeof value === 'number' && isFinite(value) && value >= 1 && value <= 30; }
        if (name === 'bankCount') { return typeof value === 'number' && Math.floor(value) === value && value >= 1 && value <= 6; }
        return typeof value === 'boolean';
    }
    function readSettings(defaults) {
        var settings = snapshot(defaults);
        try {
            var saved = JSON.parse(root.localStorage.getItem(KEY) || 'null');
            if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
                for (var i = 0; i < FIELDS.length; i++) {
                    var key = FIELDS[i];
                    if (valid(key, saved[key])) { settings[key] = saved[key]; }
                }
            }
        } catch (ignored) {}
        // The embedded config is authoritative over an older panel's count key.
        try { root.localStorage.setItem('poolguide-bank-count-v1', String(settings.bankCount)); } catch (ignored) {}
        return settings;
    }

    function attach(state) {
        if (state.embeddedSettings) { return state.embeddedSettings; }
        var doc = root.document;
        var panel = doc.getElementById('poolguide-live-controls');
        if (!panel) { throw new Error('game-controls-not-mounted'); }

        function persist() {
            try {
                root.localStorage.setItem(KEY, JSON.stringify(snapshot(state.settings)));
                return true;
            } catch (ignored) { return false; }
        }
        // Existing buttons keep using their original API; all their changes persist.
        var banks = state.configureBanks;
        state.configureBanks = function () {
            var result = banks.apply(state, arguments);
            persist();
            return result;
        };
        if (typeof state.configureOriginalGuide === 'function') {
            var originalGuideConfig = state.configureOriginalGuide;
            state.configureOriginalGuide = function () {
                var result = originalGuideConfig.apply(state, arguments);
                persist();
                return result;
            };
        }
        var pocket = state.configurePocket;
        state.configurePocket = function () {
            var result = pocket.apply(state, arguments);
            persist();
            return result;
        };
        if (typeof state.configureAuto === 'function') {
            var autoConfig = state.configureAuto;
            state.configureAuto = function () {
                var result = autoConfig.apply(state, arguments);
                persist();
                return result;
            };
        }

        var expand = doc.createElement('button');
        expand.id = 'poolguide-line-expand';
        expand.type = 'button';
        expand.textContent = '线长设置 ▸';
        expand.setAttribute('aria-expanded', 'false');
        expand.style.cssText = 'display:block;font:inherit;color:#e7f6f3;background:transparent;border:0;padding:8px 2px;min-height:36px;';
        var section = doc.createElement('div');
        section.id = 'poolguide-line-options';
        section.style.cssText = 'max-width:260px;max-height:46vh;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;';
        section.style.display = 'none';
        expand.setAttribute('aria-controls', section.id);

        function row(label, input) {
            var container = doc.createElement('label');
            container.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0;';
            var caption = doc.createElement('span');
            caption.textContent = label;
            container.appendChild(caption);
            input.setAttribute('aria-label', label);
            input.style.cssText = 'font:inherit;max-width:112px;min-height:34px;color:#e7f6f3;background:#152d36;border:1px solid #9ab7bb;border-radius:4px;padding:4px;box-sizing:border-box;';
            container.appendChild(input);
            section.appendChild(container);
        }
        var mode = doc.createElement('select');
        mode.id = 'poolguide-line-mode';
        var fixed = doc.createElement('option'); fixed.value = 'fixed'; fixed.textContent = '固定长度'; mode.appendChild(fixed);
        var multiply = doc.createElement('option'); multiply.value = 'multiply'; multiply.textContent = '按倍数'; mode.appendChild(multiply);
        row('加长方式', mode);
        var length = doc.createElement('input');
        length.id = 'poolguide-line-length'; length.type = 'number'; length.min = '10'; length.max = '1500'; length.step = '10';
        row('直线长度（10–1500）', length);
        var factor = doc.createElement('input');
        factor.id = 'poolguide-line-factor'; factor.type = 'number'; factor.min = '1'; factor.max = '30'; factor.step = '1';
        row('加长倍数（1–30）', factor);
        var split = doc.createElement('input');
        split.id = 'poolguide-line-split'; split.type = 'checkbox';
        row('显示碰撞后分裂线', split);
        var apply = doc.createElement('button');
        apply.id = 'poolguide-line-apply'; apply.type = 'button'; apply.textContent = '应用并记住';
        apply.style.cssText = 'font:inherit;color:#0b1b22;background:#68e8c9;border:0;border-radius:5px;padding:8px;min-height:36px;width:100%;';
        var message = doc.createElement('div');
        message.id = 'poolguide-line-message';
        message.setAttribute('aria-live', 'polite');
        message.style.cssText = 'font-size:10px;color:#b3cdc9;margin-top:6px;';
        message.textContent = '直线模式使用线长；开启反弹时使用物理预测；开启原版辅助线时使用游戏原生辅助线。设置自动记住。';
        section.appendChild(apply);
        section.appendChild(message);
        panel.appendChild(expand);
        panel.appendChild(section);

        function refresh() {
            mode.value = state.settings.mode;
            length.value = String(state.settings.length);
            factor.value = String(state.settings.factor);
            split.checked = state.settings.showSplit;
            length.disabled = mode.value !== 'fixed';
            factor.disabled = mode.value !== 'multiply';
        }
        function configure(patch) {
            var next = snapshot(state.settings);
            var names = ['mode', 'length', 'factor', 'showSplit'];
            for (var i = 0; i < names.length; i++) {
                var key = names[i];
                if (!Object.prototype.hasOwnProperty.call(patch, key)) { continue; }
                if (!valid(key, patch[key])) { throw new Error('长度需为 10–1500，倍数需为 1–30。'); }
                next[key] = patch[key];
            }
            for (var n = 0; n < names.length; n++) { state.settings[names[n]] = next[names[n]]; }
            // This API already invalidates physics caches and redraws active guides.
            state.configureBanks(state.settings.bankPrediction, state.settings.bankCount);
            var saved = persist();
            refresh();
            if (state.controls) { state.controls.refresh(); }
            return saved;
        }
        expand.addEventListener('click', function (event) {
            event.stopPropagation();
            var opened = section.style.display === 'none';
            section.style.display = opened ? 'block' : 'none';
            expand.textContent = '线长设置 ' + (opened ? '▾' : '▸');
            expand.setAttribute('aria-expanded', String(opened));
        });
        mode.addEventListener('change', function () {
            length.disabled = mode.value !== 'fixed';
            factor.disabled = mode.value !== 'multiply';
        });
        apply.addEventListener('click', function (event) {
            event.stopPropagation();
            try {
                var saved = configure({mode: mode.value, length: Number(length.value),
                    factor: Number(factor.value), showSplit: split.checked === true});
                if (state.settings.originalGuide) {
                    message.textContent = saved ?
                        '已保存（当前开启原版辅助线，关闭后生效）。' :
                        '已记录；当前无法保存，关闭原版辅助线后生效。';
                } else {
                    message.textContent = saved ? '已应用并保存，重新打开游戏后继续生效。' : '已应用；当前无法保存，重新打开后恢复默认。';
                }
            } catch (error) { message.textContent = String(error.message || error); }
        });

        // Failed-runout live drill bank UI (copy/export JSON to PC for training)
        var drillExpand = doc.createElement('button');
        drillExpand.id = 'poolguide-drill-expand';
        drillExpand.type = 'button';
        drillExpand.setAttribute('aria-expanded', 'false');
        drillExpand.style.cssText = 'font:inherit;color:#e7f6f3;background:transparent;border:0;padding:8px 2px;min-height:36px;display:block;';
        var drillSection = doc.createElement('div');
        drillSection.id = 'poolguide-drill-options';
        drillSection.style.cssText = 'max-width:260px;display:none;padding-bottom:4px;';
        drillExpand.setAttribute('aria-controls', drillSection.id);

        var drillInfo = doc.createElement('div');
        drillInfo.id = 'poolguide-drill-info';
        drillInfo.style.cssText = 'font-size:11px;color:#b3cdc9;margin:2px 0 6px 0;';
        drillSection.appendChild(drillInfo);

        var drillBtnRow = doc.createElement('div');
        drillBtnRow.style.cssText = 'display:flex;gap:6px;';
        var drillCopy = doc.createElement('button');
        drillCopy.id = 'poolguide-drill-copy';
        drillCopy.type = 'button';
        drillCopy.textContent = '复制 JSON';
        drillCopy.style.cssText = 'font:inherit;color:#0b1b22;background:#68e8c9;border:0;border-radius:5px;padding:6px 8px;min-height:34px;flex:1;';
        var drillClear = doc.createElement('button');
        drillClear.id = 'poolguide-drill-clear';
        drillClear.type = 'button';
        drillClear.textContent = '清空';
        drillClear.style.cssText = 'font:inherit;color:#ffd2d2;background:#3a1d22;border:1px solid #b46b75;border-radius:5px;padding:6px 10px;min-height:34px;';
        drillBtnRow.appendChild(drillCopy);
        drillBtnRow.appendChild(drillClear);
        drillSection.appendChild(drillBtnRow);

        var drillBox = doc.createElement('textarea');
        drillBox.id = 'poolguide-drill-json';
        drillBox.readOnly = true;
        drillBox.rows = 4;
        drillBox.style.cssText = 'display:none;width:100%;margin-top:6px;font:10px monospace;color:#d5fff4;background:#09161c;border:1px solid #48737a;border-radius:4px;padding:4px;box-sizing:border-box;';
        drillSection.appendChild(drillBox);

        var drillMsg = doc.createElement('div');
        drillMsg.id = 'poolguide-drill-message';
        drillMsg.style.cssText = 'font-size:10px;color:#b3cdc9;margin-top:4px;';
        drillMsg.textContent = '开球后我方首杆上手：未清台自动收录（含球杆属性），清台不存。';
        drillSection.appendChild(drillMsg);

        panel.appendChild(drillExpand);
        panel.appendChild(drillSection);

        var clearArmed = false;
        function refreshDrills() {
            var rec = root.__poolGuideDrillRecorder;
            var cnt = rec && typeof rec.getCount === 'function' ? rec.getCount() : 0;
            var opened = drillSection.style.display !== 'none';
            drillExpand.textContent = '实战错题库 (' + cnt + ') ' + (opened ? '▾' : '▸');
            var statusTxt = rec && typeof rec.getStatusText === 'function' ? rec.getStatusText() : '';
            drillInfo.textContent = '已收录 ' + cnt + ' 道未清台局面' + (statusTxt ? ' · ' + statusTxt : '');
        }

        drillExpand.addEventListener('click', function (event) {
            event.stopPropagation();
            var opened = drillSection.style.display === 'none';
            drillSection.style.display = opened ? 'block' : 'none';
            drillExpand.setAttribute('aria-expanded', String(opened));
            clearArmed = false;
            drillClear.textContent = '清空';
            refreshDrills();
        });

        drillCopy.addEventListener('click', function (event) {
            event.stopPropagation();
            var rec = root.__poolGuideDrillRecorder;
            if (!rec || typeof rec.exportJson !== 'function') {
                drillMsg.textContent = '记录器未就绪。';
                return;
            }
            var text = rec.exportJson();
            drillBox.value = text;
            drillBox.style.display = 'block';
            var copied = false;
            try {
                if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === 'function') {
                    root.navigator.clipboard.writeText(text);
                    copied = true;
                }
            } catch (ignored) {}
            if (!copied) {
                try {
                    drillBox.focus();
                    drillBox.select();
                    copied = !!doc.execCommand('copy');
                } catch (ignored) {}
            }
            drillMsg.textContent = copied
                ? '已复制 JSON 到剪贴板（共 ' + rec.getCount() + ' 题），传到电脑保存后导入训练即可。'
                : '已在下方展开 JSON，全选复制传到电脑即可。';
        });

        drillClear.addEventListener('click', function (event) {
            event.stopPropagation();
            var rec = root.__poolGuideDrillRecorder;
            if (!rec || typeof rec.clearDrills !== 'function') { return; }
            if (!clearArmed) {
                clearArmed = true;
                drillClear.textContent = '确认清空?';
                drillMsg.textContent = '再次点击“确认清空?”将清空手机本地错题库。';
                return;
            }
            rec.clearDrills();
            clearArmed = false;
            drillClear.textContent = '清空';
            drillBox.style.display = 'none';
            drillBox.value = '';
            drillMsg.textContent = '已清空手机本地错题库。';
            refreshDrills();
        });

        if (state.controls && typeof state.controls.refresh === 'function') {
            var origRefresh = state.controls.refresh;
            state.controls.refresh = function () {
                var r = origRefresh.apply(this, arguments);
                refreshDrills();
                return r;
            };
        }

        state.embeddedSettings = {configure: configure, refresh: refresh, refreshDrills: refreshDrills};
        refresh();
        refreshDrills();
        persist();
        return state.embeddedSettings;
    }
    root.__poolGuideEmbeddedSettings = {readSettings: readSettings, attach: attach};
}(window));
