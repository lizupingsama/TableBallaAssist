"""Execute the generated embedded loader against existing game-class fixtures."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

from payload import DEFAULT_PACKAGE_NAME, build_payload

ROOT = Path(__file__).resolve().parent

HARNESS = r"""
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const {fixture} = require(path.resolve('../tests/pocket-fixture.cjs'));
class Element {
    constructor(tag) {
        this.tagName = tag; this.style = {}; this.children = [];
        this.events = {}; this.attributes = {}; this.value = ''; this.checked = false;
    }
    appendChild(item) { item.parentNode = this; this.children.push(item); return item; }
    removeChild(item) { this.children = this.children.filter(child => child !== item); item.parentNode = null; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this.events[name] = callback; }
    fire(name = 'click') { this.events[name]({stopPropagation() {}}); }
}
function setup(saved = new Map(), url = 'file:///data/user/0/com.krmtqds.aligames/files/swgn8ball/index.html') {
    const f = fixture();
    const s = f.s;
    s.console = {info() {}, error() {}};
    s.location = {href: url};
    const body = new Element('body');
    function find(node, id) {
        if (node.id === id) return node;
        for (const child of node.children) { const result = find(child, id); if (result) return result; }
        return null;
    }
    s.document = {body, createElement: tag => new Element(tag), getElementById: id => find(body, id)};
    s.localStorage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)};
    let next = 0;
    const timeouts = new Map(), intervals = new Map();
    s.setTimeout = callback => { timeouts.set(++next, callback); return next; };
    s.clearTimeout = id => timeouts.delete(id);
    s.setInterval = callback => { intervals.set(++next, callback); return next; };
    s.clearInterval = id => intervals.delete(id);
    // Exercise actual length hooks and split-flag preservation during a draw.
    s.VisualGuide.prototype.drawGuideLessSharpAngle = function () {
        return {length: s.VisualGuide.calculateGuideLength(1), split: this._isOpenFuZhu};
    };
    const guide = Object.create(s.VisualGuide.prototype);
    guide._isOpenFuZhu = false;
    guide.updateGuide = function () { this.lastDraw = this.drawGuideLessSharpAngle(0, .5); };
    s.egret.MainContext.instance.stage.$children = [guide];
    function run() { vm.runInContext(input.payload, s, {timeout: 3000}); }
    function tick() {
        const pending = [...timeouts.entries()];
        for (const [id, callback] of pending) { timeouts.delete(id); callback(); }
    }
    return {...f, guide, saved, timeouts, intervals, run, tick, get: id => s.document.getElementById(id)};
}
const KEY = 'poolguide-embedded-settings-v1';
"""


class PayloadTests(unittest.TestCase):
    def run_js(self, assertions, settings=None, package_name=DEFAULT_PACKAGE_NAME):
        completed = subprocess.run(
            ["node", "-e", HARNESS + "\n" + assertions],
            cwd=ROOT,
            input=json.dumps({"payload": build_payload(settings, package_name=package_name)}),
            capture_output=True,
            encoding="utf-8",
            timeout=20,
        )
        self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)

    def test_waits_once_and_does_not_reinstall_or_duplicate_timers(self):
        self.run_js(r"""
const f = setup();
const ctor = f.s.VisualGuide;
f.s.VisualGuide = undefined;
f.run(); f.run();
assert.equal(f.timeouts.size, 1);
assert.equal(f.intervals.size, 0);
assert.equal(f.s.__poolGuideEmbeddedDocument.phase, 'waiting');
f.s.VisualGuide = ctor; f.tick();
assert.equal(f.s.__poolGuideEmbeddedDocument.phase, 'installed');
assert.equal(f.timeouts.size, 0);
assert.equal(f.intervals.size, 1);
const installed = ctor.calculateGuideLength;
const state = f.s.__poolGuideExtender;
f.run(); f.run();
assert.equal(ctor.calculateGuideLength, installed);
assert.equal(f.s.__poolGuideExtender, state);
assert.equal(f.intervals.size, 1);
assert.equal(f.s.document.body.children.length, 3);
assert.equal(state.settings.bankPrediction, true);
assert.equal(state.settings.bankCount, 3);
assert.equal(state.settings.length, 220);
assert.equal(state.settings.showSplit, true);
assert.equal(state.settings.firstHitPocket, false);
assert.equal(f.get('poolguide-line-options').style.display, 'none');
f.get('poolguide-line-expand').fire();
assert.equal(f.get('poolguide-line-options').style.display, 'block');
assert.match(f.get('poolguide-live-controls').style.cssText, /max-height:/);
assert.match(f.get('poolguide-live-controls').style.cssText, /overflow-y:auto/);
assert.match(f.get('poolguide-pocket-options').style.cssText, /max-height:/);
assert.match(f.get('poolguide-pocket-options').style.cssText, /overflow-y:auto/);
assert.equal(f.get('poolguide-pocket-options').style.display, 'none');
f.get('poolguide-pocket-expand').fire();
assert.equal(f.get('poolguide-pocket-options').style.display, 'block');
f.get('poolguide-pocket-expand').fire();
assert.equal(f.get('poolguide-pocket-options').style.display, 'none');
assert.match(f.get('poolguide-auto-options').style.cssText, /max-height:/);
assert.match(f.get('poolguide-auto-options').style.cssText, /overflow-y:auto/);
assert.equal(f.get('poolguide-auto-options').style.display, 'none');
f.get('poolguide-auto-expand').fire();
assert.equal(f.get('poolguide-auto-options').style.display, 'block');
f.get('poolguide-auto-expand').fire();
assert.equal(f.get('poolguide-auto-options').style.display, 'none');
assert.equal(f.get('poolguide-toggle-autoEightBall').parentNode, f.get('poolguide-auto-options'));
assert.equal(f.get('poolguide-toggle-autoNineBreak9').parentNode, f.get('poolguide-auto-options'));
assert.equal(f.get('poolguide-toggle-autoLuckBall').parentNode, f.get('poolguide-auto-options'));
assert.notEqual(f.get('poolguide-toggle-autoEightBall').parentNode, f.get('poolguide-pocket-options'));
""")

    def test_game_controls_change_live_behavior_and_restore_after_relaunch(self):
        self.run_js(r"""
const f = setup(); f.run();
const state = f.s.__poolGuideExtender;
const hooks = f.s.VisualGuide.calculateGuideLength;
const toggle = f.get('poolguide-live-controls').children[0].children[0];
toggle.fire();
assert.equal(state.settings.bankPrediction, false);
f.get('poolguide-line-length').value = '440';
f.get('poolguide-line-split').checked = false;
f.get('poolguide-line-apply').fire();
assert.equal(state.settings.length, 440);
assert.equal(f.guide.lastDraw.length, 440);
assert.equal(f.guide.lastDraw.split, false);
f.get('poolguide-line-mode').value = 'multiply';
f.get('poolguide-line-mode').fire('change');
f.get('poolguide-line-factor').value = '8';
f.get('poolguide-line-split').checked = true;
f.get('poolguide-line-apply').fire();
assert.equal(f.guide.lastDraw.length, 42.5 * 8);
assert.equal(f.guide.lastDraw.split, true);
assert.equal(f.s.VisualGuide.calculateGuideLength, hooks);
f.get('poolguide-live-controls').children[0].children[3].fire();
assert.equal(state.settings.bankCount, 4);
f.get('poolguide-toggle-firstHitPocket').fire();
assert.equal(state.settings.firstHitPocket, true);
assert.equal(state.pocketHooks, true);
assert.ok(f.get('poolguide-toggle-autoEightBall'), 'autoEightBall toggle must exist');
assert.equal(state.settings.autoEightBall, false);
assert.equal(state.settings.autoEightStyle, 'steady');
assert.equal(state.settings.autoShotSpeed, 'slow');
assert.equal(f.s.__poolGuideBreakSolver.getShotSpeedMode(), 'slow');
assert.ok(f.get('poolguide-speed-slow'), 'slow speed button must exist');
assert.ok(f.get('poolguide-speed-medium'), 'medium speed button must exist');
assert.ok(f.get('poolguide-speed-fast'), 'fast speed button must exist');
assert.equal(f.get('poolguide-speed-slow').attributes['aria-pressed'], 'true');
f.get('poolguide-speed-medium').fire();
assert.equal(state.settings.autoShotSpeed, 'medium');
assert.equal(f.s.__poolGuideBreakSolver.getShotSpeedMode(), 'medium');
assert.equal(f.get('poolguide-speed-medium').attributes['aria-pressed'], 'true');
f.get('poolguide-speed-fast').fire();
assert.equal(state.settings.autoShotSpeed, 'fast');
assert.equal(f.s.__poolGuideBreakSolver.getShotSpeedMode(), 'fast');
assert.equal(f.get('poolguide-speed-fast').attributes['aria-pressed'], 'true');
assert.equal(f.s.__poolGuideEightBallAuto.getStyleMode(), 'steady');
assert.ok(f.get('poolguide-style-steady'), 'steady style button must exist');
assert.ok(f.get('poolguide-style-aggressive'), 'aggressive style button must exist');
assert.equal(f.get('poolguide-style-steady').attributes['aria-pressed'], 'true');
assert.equal(f.get('poolguide-style-aggressive').attributes['aria-pressed'], 'false');
f.get('poolguide-toggle-autoEightBall').fire();
assert.equal(state.settings.autoEightBall, true);
f.get('poolguide-style-aggressive').fire();
assert.equal(state.settings.autoEightStyle, 'aggressive');
assert.equal(f.s.__poolGuideEightBallAuto.getStyleMode(), 'aggressive');
assert.equal(f.get('poolguide-style-aggressive').attributes['aria-pressed'], 'true');
assert.equal(f.get('poolguide-style-steady').attributes['aria-pressed'], 'false');
assert.match(f.get('poolguide-status').textContent, /激进/);
assert.ok(f.get('poolguide-toggle-autoRankMatch'), 'autoRankMatch toggle must exist');
assert.equal(state.settings.autoRankMatch, false);
f.get('poolguide-toggle-autoRankMatch').fire();
assert.equal(state.settings.autoRankMatch, true);
assert.ok(f.get('poolguide-toggle-autoNineBreak9'), 'autoNineBreak9 toggle must exist');
assert.ok(f.get('poolguide-toggle-autoWuJin'), 'autoWuJin toggle must exist');
assert.ok(f.get('poolguide-toggle-autoWuJinLoop'), 'autoWuJinLoop toggle must exist');
assert.ok(f.get('poolguide-toggle-autoSnooker'), 'autoSnooker toggle must exist');
assert.ok(f.get('poolguide-toggle-autoLuckBall'), 'autoLuckBall toggle must exist');
assert.equal(state.settings.autoNineBreak9, false);
assert.equal(state.settings.autoWuJin, false);
assert.equal(state.settings.autoWuJinLoop, false);
assert.equal(state.settings.autoSnooker, false);
assert.equal(state.settings.autoLuckBall, false);
f.get('poolguide-toggle-autoNineBreak9').fire();
f.get('poolguide-toggle-autoWuJin').fire();
f.get('poolguide-toggle-autoWuJinLoop').fire();
f.get('poolguide-toggle-autoSnooker').fire();
f.get('poolguide-toggle-autoLuckBall').fire();
assert.equal(state.settings.autoNineBreak9, true);
assert.equal(state.settings.autoWuJin, true);
assert.equal(state.settings.autoWuJinLoop, true);
assert.equal(state.settings.autoSnooker, true);
assert.equal(state.settings.autoLuckBall, true);
assert.match(f.get('poolguide-status').textContent, /9球黄金9/);
assert.match(f.get('poolguide-status').textContent, /全自动无尽/);
assert.match(f.get('poolguide-status').textContent, /无尽循环/);
assert.match(f.get('poolguide-status').textContent, /全自动斯诺克/);
assert.match(f.get('poolguide-status').textContent, /全自动幸运球/);
f.get('poolguide-controls-hide').fire();
assert.equal(f.get('poolguide-live-controls').style.display, 'none');
const again = setup(f.saved); again.run();
assert.equal(again.s.__poolGuideEmbeddedDocument.phase, 'installed');
const restored = again.s.__poolGuideExtender.settings;
assert.equal(restored.mode, 'multiply');
assert.equal(restored.length, 440);
assert.equal(restored.factor, 8);
assert.equal(restored.showSplit, true);
assert.equal(restored.bankPrediction, false);
assert.equal(restored.bankCount, 4);
assert.equal(restored.firstHitPocket, true);
assert.equal(restored.snookerAllReds, false);
assert.equal(restored.eightBallAllButBlack, false);
assert.equal(restored.autoEightBall, true);
assert.equal(restored.autoEightStyle, 'aggressive');
assert.equal(restored.autoShotSpeed, 'fast');
assert.equal(again.s.__poolGuideBreakSolver.getShotSpeedMode(), 'fast');
assert.equal(again.s.__poolGuideEightBallAuto.getStyleMode(), 'aggressive');
assert.equal(restored.autoRankMatch, true);
assert.equal(restored.autoNineBreak9, true);
assert.equal(restored.autoWuJin, true);
assert.equal(restored.autoWuJinLoop, true);
assert.equal(restored.autoSnooker, true);
assert.equal(restored.autoLuckBall, true);
assert.equal(again.get('poolguide-live-controls').style.display, 'none');
again.get('poolguide-controls-show').fire();
assert.equal(again.get('poolguide-live-controls').style.display, '');
assert.equal(again.intervals.size, 1);
""")

    def test_invalid_input_storage_and_unavailable_storage_do_not_break_install(self):
        self.run_js(r"""
const saved = new Map([[KEY, '{bad json'], ['poolguide-bank-count-v1', '6']]);
const f = setup(saved); f.run();
assert.equal(f.s.__poolGuideExtender.settings.bankCount, 3);
const before = f.saved.get(KEY);
f.get('poolguide-line-length').value = '0';
f.get('poolguide-line-apply').fire();
assert.equal(f.s.__poolGuideExtender.settings.length, 220);
assert.equal(f.saved.get(KEY), before);
assert.match(f.get('poolguide-line-message').textContent, /10/);
const partial = setup(new Map([[KEY, JSON.stringify({mode:'multiply', length:9000, factor:4, showSplit:'false', bankCount:9})]]));
partial.run();
assert.equal(partial.s.__poolGuideExtender.settings.mode, 'multiply');
assert.equal(partial.s.__poolGuideExtender.settings.length, 220);
assert.equal(partial.s.__poolGuideExtender.settings.factor, 4);
assert.equal(partial.s.__poolGuideExtender.settings.showSplit, true);
assert.equal(partial.s.__poolGuideExtender.settings.bankCount, 3);
const denied = setup();
denied.s.localStorage = {getItem() {throw Error('denied');}, setItem() {throw Error('denied');}};
denied.run();
assert.equal(denied.s.__poolGuideEmbeddedDocument.phase, 'installed');
denied.get('poolguide-line-length').value = '330';
denied.get('poolguide-line-apply').fire();
assert.equal(denied.s.__poolGuideExtender.settings.length, 330);
assert.match(denied.get('poolguide-line-message').textContent, /无法保存/);
""")

    def test_only_local_game_pages_are_eligible(self):
        self.run_js(r"""
for (const url of [
    'https://example.com/swgn8ball/index.html',
    'file:///android_asset/www/login.html',
    'file:///data/user/0/other.app/files/swgn8ball/index.html',
    'file:///data/user/0/com.krmtqds.aligames/files/swgn8ball/other.html',
    'about:blank'
]) {
    const f = setup(new Map(), url); f.run();
    assert.equal(f.s.__poolGuideEmbeddedDocument, undefined, url);
    assert.equal(f.timeouts.size + f.intervals.size, 0, url);
}
for (const url of [
    'file:///android_asset/www/index.html',
    'file:/android_asset/www/index.html?foo=1#game',
    'file:///data/data/com.krmtqds.aligames/files/swgn8ball/index.html#game',
    'file:/data/user/0/com.krmtqds.aligames/files/swgn8ball/index.html?version=3'
]) {
    const f = setup(new Map(), url); f.run();
    assert.equal(f.s.__poolGuideEmbeddedDocument.phase, 'installed', url);
}
""")

    def test_build_overrides_are_used_and_disposal_releases_the_panel_timer(self):
        self.run_js(r"""
const f = setup(); f.run();
const state = f.s.__poolGuideExtender;
assert.equal(state.settings.length, 500);
assert.equal(state.settings.bankPrediction, false);
assert.equal(state.settings.bankCount, 5);
assert.equal(f.guide.lastDraw.length, 500);
f.s.__poolGuideRequest = {action:'restore'};
vm.runInContext(fs.readFileSync(path.resolve('../guide.js'), 'utf8'), f.s);
assert.equal(f.intervals.size, 0);
assert.equal(f.get('poolguide-live-controls'), null);
assert.equal(f.get('poolguide-line-options'), null);
""", {"length": 500, "bankPrediction": False, "bankCount": 5})

    def test_coexisting_package_keeps_all_feature_settings_and_rejects_other_packages(self):
        settings = {
            "mode": "multiply", "length": 440, "factor": 8, "showSplit": True,
            "bankPrediction": True, "bankCount": 6, "firstHitPocket": True,
            "snookerAllReds": True, "eightBallAllButBlack": True,
        }
        self.run_js(r"""
for (const url of [
    'file:///data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html',
    'file:/data/user/10/io.lizuping.poolguide.game/files/swgn8ball/index.html?version=3#table',
    'file:///data/data/io.lizuping.poolguide.game/files/swgn8ball/index.html#cue',
    'file:///android_asset/www/index.html'
]) {
    const f = setup(new Map(), url); f.run();
    assert.equal(f.s.__poolGuideEmbeddedDocument.phase, 'installed', url);
    const state = f.s.__poolGuideExtender;
    assert.equal(state.settings.mode, 'multiply');
    assert.equal(state.settings.length, 440);
    assert.equal(state.settings.factor, 8);
    assert.equal(state.settings.showSplit, true);
    assert.equal(state.settings.bankPrediction, true);
    assert.equal(state.settings.bankCount, 6);
    assert.equal(state.settings.firstHitPocket, true);
    assert.equal(state.settings.snookerAllReds, true);
    assert.equal(state.settings.eightBallAllButBlack, true);
    assert.equal(state.pocketHooks, true);
    for (const name of ['firstHitPocket', 'snookerAllReds', 'eightBallAllButBlack']) {
        assert.ok(f.get('poolguide-toggle-' + name), name + ' control must exist');
    }
    // The same live controls and length hooks remain usable under the new identity.
    f.get('poolguide-live-controls').children[0].children[0].fire();
    assert.equal(state.settings.bankPrediction, false);
    assert.equal(f.guide.lastDraw.length, 42.5 * 8);
    assert.equal(f.guide.lastDraw.split, true);
    const again = setup(f.saved, url); again.run();
    assert.equal(again.s.__poolGuideEmbeddedDocument.phase, 'installed');
    assert.equal(again.s.__poolGuideExtender.settings.bankPrediction, false);
    assert.equal(again.s.__poolGuideExtender.settings.bankCount, 6);
    assert.equal(again.s.__poolGuideExtender.settings.snookerAllReds, true);
}
for (const url of [
    'file:///data/user/0/com.krmtqds.aligames/files/swgn8ball/index.html',
    'file:///data/data/com.krmtqds.aligames/files/swgn8ball/index.html?version=3',
    'file:///data/user/10/other.app/files/swgn8ball/index.html',
    'file:///data/user/0/ioXlizupingXpoolguideXgame/files/swgn8ball/index.html',
    'file:///data/user/0/io.lizuping.poolguide.game.extra/files/swgn8ball/index.html',
    'https://example.com/data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html'
]) {
    const f = setup(new Map(), url); f.run();
    assert.equal(f.s.__poolGuideEmbeddedDocument, undefined, url);
    assert.equal(f.timeouts.size + f.intervals.size, 0, url);
}
""", settings, package_name="io.lizuping.poolguide.game")

    def test_package_name_rejects_regex_and_javascript_injection(self):
        for package_name in [
            "", "game", "io..game", "io.game.", ".io.game", "io.1game",
            "io.game|com.krmtqds.aligames", "io.game.*", "io.game/../../other.app",
            "io.game\\.other", "io.game[abc]", "io.game\n", "io.game');throw 1;//",
        ]:
            with self.subTest(package_name=package_name), self.assertRaises(ValueError):
                build_payload(package_name=package_name)
        for package_name in [None, 7, {}, ["io.game"]]:
            with self.subTest(package_name=package_name), self.assertRaises(TypeError):
                build_payload(package_name=package_name)

    def test_local_cue_controls_are_in_the_generated_asset_and_follow_guide_disposal(self):
        self.run_js(r"""
const f = setup(); f.run();
const state = f.s.__poolGuideExtender;
assert.equal(f.s.__poolGuideEmbeddedDocument.phase, 'installed');
assert.equal(typeof f.s.__poolGuideLocalCues.attach, 'function');
assert.ok(f.s.__poolGuideCueLevels, 'max-level helper must be embedded before the local cue panel');
assert.ok(state.localCues);
assert.equal(f.s.__poolGuideLocalCues.attach(state), state.localCues);
assert.ok(f.get('poolguide-cue-expand'));
assert.ok(f.get('poolguide-cue-options'));
assert.ok(f.get('poolguide-cue-apply'));
assert.ok(f.get('poolguide-cue-reset'));
assert.equal(f.get('poolguide-cue-practice'), null, 'practice attributes no longer require a checkbox');
f.run(); f.run();
assert.equal(f.intervals.size, 1);
f.s.__poolGuideRequest = {action:'restore'};
vm.runInContext(fs.readFileSync(path.resolve('../guide.js'), 'utf8'), f.s);
assert.equal(f.intervals.size, 0);
assert.equal(f.get('poolguide-cue-expand'), null);
assert.equal(f.get('poolguide-cue-options'), null);
""")

    def test_top_endpoint_markers_are_embedded_as_valid_es5_for_coexist_package(self):
        self.run_js(r"""
const acorn = require(path.resolve('../node_modules/acorn'));
acorn.parse(input.payload, {ecmaVersion: 5});
const f = setup(new Map(), 'file:///data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html');
const shapeGraphics = () => ({
    lines: [], circles: [],
    clear() { this.lines = []; this.circles = []; },
    lineStyle() {}, beginFill() {}, endFill() {},
    moveTo(x, y) { this.start = [x, y]; },
    lineTo(x, y) { this.lines.push([...this.start, x, y]); },
    drawCircle(...circle) { this.circles.push(circle); }
});
f.s.egret.Shape = function () { this.graphics = shapeGraphics(); };
f.s.egret.Event.REMOVED_FROM_STAGE = 'removedFromStage';
f.s.egret.Event.ENTER_FRAME = 'enterFrame';
f.s.LogicalBall = class {
    constructor(number = 0, radius = 2, classification = 0) {
        this.number = number; this.radius = radius; this.classification = classification;
        this.position = {x: 0, y: 0}; this.velocity = {x: 0, y: 0}; this.spin = {x: 0, y: 0, z: 0};
        this.state = 1;
    }
    init(number, radius, classification) { this.number = number; this.radius = radius; this.classification = classification; }
};
f.s.LogicalBall.nSTATE_IN_PLAY = 1;
f.s.LogicalBall.BALL_CLASSIFICATION_VIRTUAL = -2;
f.s.PoolMath = {ballLineCollision(ball) { ball.velocity.x *= -1; }, ballBallCollision() {}};
f.s.VisualGuide.prototype.drawGuideLessSharpAngle = function () {};
const gameView = {children: [], addChild(c) { c.parent = this; this.children.push(c); }, removeChild(c) { c.parent = null; this.children = this.children.filter(i => i !== c); }};
const cue = new f.s.LogicalBall(0, 2, 0); cue.position = {x: 40, y: 80};
f.guide.m_cTable = {
    cueBall: cue, m_cBalls: [cue],
    m_cTableCollisionBounds: {left: 0, right: 400, top: 0, bottom: 200},
    m_cTableProperties: {pockets: [], pocketRadius: 8},
    findFirstCollisionBall: () => ({__gameClass: 'BallLineCollision', time: 10, theta: Math.PI / 2})
};
f.s.egret.is = (hit, name) => hit && hit.__gameClass === name;
f.guide._gameView = gameView;
f.guide.m_cUnitConverter = {getVisualXPosition: v => v, getVisualYPosition: v => v, getVisualSize: v => v};
f.guide.children = [];
f.guide.addChild = function (c) { c.parent = this; this.children.push(c); };
f.guide.removeChild = function (c) { c.parent = null; this.children = this.children.filter(i => i !== c); };
f.run();
f.guide.drawGuideLessSharpAngle(0, .5);
const entry = f.s.__poolGuideExtender.overlays[0];
assert.equal(entry.topShape.parent, gameView);
assert.equal(entry.topShape.visible, true);
assert.ok(entry.topShape.graphics.circles.length >= 3);
""", package_name="io.lizuping.poolguide.game")

    def test_noroot_tuiqiu_shows_own_cue_guide_and_skips_other_player_cue(self):
        self.run_js(r"""
const f = setup(new Map(), 'file:///data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html');
const shapeGraphics = () => ({
    lines: [], circles: [],
    clear() { this.lines = []; this.circles = []; },
    lineStyle() {}, beginFill() {}, endFill() {},
    moveTo(x, y) { this.start = [x, y]; },
    lineTo(x, y) { this.lines.push([...this.start, x, y]); },
    drawCircle(...circle) { this.circles.push(circle); }
});
f.s.egret.Shape = function () { this.graphics = shapeGraphics(); };
f.s.egret.Event.REMOVED_FROM_STAGE = 'removedFromStage';
f.s.egret.Event.ENTER_FRAME = 'enterFrame';
f.s.egret.is = (hit, name) => hit && hit.__gameClass === name;
f.s.LogicalBall = class {
    constructor(number = 0, radius = 2, classification = 0) {
        this.number = number; this.radius = radius; this.classification = classification;
        this.position = {x: 0, y: 0}; this.velocity = {x: 0, y: 0}; this.spin = {x: 0, y: 0, z: 0};
        this.state = 1;
    }
    init(number, radius, classification) { this.number = number; this.radius = radius; this.classification = classification; }
};
f.s.LogicalBall.nSTATE_IN_PLAY = 1;
f.s.LogicalBall.BALL_CLASSIFICATION_VIRTUAL = -2;
f.s.PoolMath = {CUE_PROPERTIES_MAX_POWER: 350, ballLineCollision(ball) { ball.velocity.x *= -1; }, ballBallCollision() {}};

function VisualCue(gameView, guide) {
    this._gameView = gameView;
    this.m_cVisualGuide = guide;
    this.$visible = false;
    this.alpha = 1;
    this.power = 0;
    this.logicalRotation = 0;
}
Object.defineProperty(VisualCue.prototype, 'visible', {
    get() { return this.$visible; },
    set(v) {
        this.$visible = v;
        if (this.m_cVisualGuide) {
            this.m_cVisualGuide.visible = v;
            if (this._gameView.myChairId > 0 && this._gameView._curChairId != this._gameView.myChairId) {
                this.m_cVisualGuide.visible = false;
            }
        }
    },
    enumerable: true,
    configurable: true
});
f.s.VisualCue = VisualCue;

const ownBall = new f.s.LogicalBall(0, 2, 0); ownBall.position = {x: -63.5, y: 30};
const oppBall = new f.s.LogicalBall(0, 2, 0); oppBall.position = {x: -63.5, y: -30};
const table = {
    cueBall: ownBall, _isTuiQiu: true, m_cBalls: [ownBall, oppBall],
    m_cTableCollisionBounds: {left: -127, right: 127, top: -63.5, bottom: 63.5},
    m_cTableProperties: {pockets: [], pocketRadius: 8},
    findFirstCollisionBall(ball) {
        return ball.velocity.x > 0
            ? {__gameClass: 'BallLineCollision', time: 125 - ball.position.x, theta: Math.PI / 2}
            : {__gameClass: 'BallLineCollision', time: ball.position.x + 125, theta: Math.PI / 2};
    }
};
const gameView = {
    myChairId: 2, _curChairId: undefined, _isAddGame: true,
    _chairUsers: [null, {id: 11}, {id: 22}],
    rule: {isTuiQiu: true, table},
    children: [],
    addChild(c) { c.parent = this; this.children.push(c); },
    removeChild(c) { c.parent = null; this.children = this.children.filter(i => i !== c); }
};
const ownGuide = Object.create(f.s.VisualGuide.prototype);
const otherGuide = Object.create(f.s.VisualGuide.prototype);
const ownCue = new VisualCue(gameView, ownGuide);
const otherCue = new VisualCue(gameView, otherGuide);
otherCue.power = 111;
gameView.poolCanvas = {visualCue: ownCue, otherPlayerCue: otherCue, rules: gameView.rule, englishControl: {englishX: 0, englishY: 0}};

for (const [g, cue, ball] of [[ownGuide, ownCue, ownBall], [otherGuide, otherCue, oppBall]]) {
    g._gameView = gameView;
    g.visualCue = cue;
    g._cueBall = ball;
    g.getCueBall = () => ball;
    g.m_cTable = table;
    g.m_cUnitConverter = {getVisualXPosition: v => v, getVisualYPosition: v => v, getVisualSize: v => v};
    g.children = [];
    g.addChild = function (c) { c.parent = this; this.children.push(c); };
    g.removeChild = function (c) { c.parent = null; this.children = this.children.filter(i => i !== c); };
    g.updateGuide = function () { this.drawGuideLessSharpAngle(cue.logicalRotation, .5); };
}
f.s.egret.MainContext.instance.stage.$children = [ownGuide, otherGuide];

f.run();
ownCue.visible = true;
otherCue.visible = true;
assert.equal(ownGuide.visible, true);
assert.equal(otherGuide.visible, false);

ownGuide.updateGuide();
const ownPlan = f.s.__poolGuideExtender.lastPrediction;
assert.ok(ownPlan);
assert.equal(ownPlan.cue[0][1], 30);

// Opponent guide updates and 200ms timer ticks must not overwrite our plan or show an overlay.
otherGuide.updateGuide();
for (const tick of f.intervals.values()) { tick(); }
assert.equal(otherGuide.children.length, 0);
assert.equal(f.s.__poolGuideExtender.lastPrediction.cue[0][1], 30);
const entry = f.s.__poolGuideExtender.overlays[0];
assert.equal(entry.guide, ownGuide);
assert.equal(entry.topShape.visible, true);
""", package_name="io.lizuping.poolguide.game")

    def test_noroot_luck_shoot_uses_calculate_bot_shot(self):
        self.run_js(r"""
const f = setup(new Map(), 'file:///data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html');
const shapeGraphics = () => ({
    lines: [], circles: [],
    clear() { this.lines = []; this.circles = []; },
    lineStyle() {}, beginFill() {}, endFill() {},
    moveTo(x, y) { this.start = [x, y]; },
    lineTo(x, y) { this.lines.push([...this.start, x, y]); },
    drawCircle(...circle) { this.circles.push(circle); }
});
f.s.egret.Shape = function () { this.graphics = shapeGraphics(); };
f.s.egret.Event.REMOVED_FROM_STAGE = 'removedFromStage';
f.s.egret.Event.ENTER_FRAME = 'enterFrame';
f.s.egret.is = (hit, name) => hit && hit.__gameClass === name;
f.s.PoolMath.CUE_PROPERTIES_MAX_POWER = 350;
f.s.PoolMath.ALMOST_ZERO = 1e-6;
f.s.PoolMath.TWO_DIV_SEVEN = 2 / 7;
f.s.PoolMath.FIVE_DIV_TWO = 5 / 2;
f.s.PoolMath.COEFFICIENT_OF_SLIDING_FRICTION = 0.2;
f.s.PoolMath.COEFFICIENT_OF_ROLLING_FRICTION = 0.014;
f.s.PoolMath.COEFFICIENT_OF_SPINNING_FRICTION = 0.044;
f.s.PoolMath.GRAVITATIONAL_FORCE = 980;
f.s.PoolMath.tableBallFriction = function (ball, dt) {
    if (!ball.isMovingOrSpinning()) { return; }
    const decel = f.s.PoolMath.COEFFICIENT_OF_ROLLING_FRICTION * f.s.PoolMath.GRAVITATIONAL_FORCE * dt;
    const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
    if (speed <= decel) {
        ball.velocity.x = 0; ball.velocity.y = 0; ball.spin.x = 0; ball.spin.y = 0; ball.spin.z = 0;
    } else {
        const scale = 1 - decel / speed;
        ball.velocity.x *= scale; ball.velocity.y *= scale;
    }
};
let shotCalls = 0, botShotCalls = 0;
f.s.Table = function () {};
f.s.Table.calculateShot = function (ball, power, angle) {
    shotCalls++;
    ball.velocity.x = Math.cos(angle) * power;
    ball.velocity.y = Math.sin(angle) * power;
};
f.s.Table.calculateBotShot = function (ball, power, angle) {
    botShotCalls++;
    const o = power / f.s.PoolMath.CUE_PROPERTIES_MAX_POWER;
    const speed = (1 - Math.sqrt(1 - o)) * f.s.PoolMath.CUE_PROPERTIES_MAX_POWER;
    ball.velocity.x = Math.cos(angle) * speed;
    ball.velocity.y = Math.sin(angle) * speed;
};
f.s.TableTest = function () {
    this.m_cBalls = [];
    this.m_cShotResults = {clear() {}};
};
f.s.TableTest.prototype.init = function () {};
f.s.TableTest.prototype.setTableData = function () {};
f.s.TableTest.prototype.setBalls = function (balls) {
    this.m_cBalls = balls.map(b => ({
        number: b.number, radius: b.radius, classification: b.classification, state: b.state,
        position: {x: b.position.x, y: b.position.y},
        velocity: {x: 0, y: 0},
        spin: {x: 0, y: 0, z: 0},
        onTable: true,
        isMovingOrSpinning() { return this.velocity.x !== 0 || this.velocity.y !== 0; },
        stopMoving() { this.velocity.x = 0; this.velocity.y = 0; }
    }));
};
f.s.TableTest.prototype.resetBalls = function () {};
f.s.TableTest.prototype.process = function (dt) {
    const b = this.m_cBalls[0];
    b.position.x += b.velocity.x * dt;
    b.position.y += b.velocity.y * dt;
    this.rotateBalls(dt);
    return b.isMovingOrSpinning();
};
const cue = {
    number: 0, radius: 2, classification: 0, state: 1,
    position: {x: -100, y: 0}, velocity: {x: 0, y: 0}, spin: {x: 0, y: 0, z: 0}
};
f.s.LogicalBall.nSTATE_IN_PLAY = 1;
f.s.LogicalBall.nSTATE_IN_POCKET_BEFORE = 6;
f.s.LogicalBall.BALL_CLASSIFICATION_VIRTUAL = -2;
f.s.GameType = {BALL_8: '8ball', LUCK_SHOOT: 'luckshoot'};
f.s.BaseDef = {gameType: 'luckshoot'};
f.guide.m_cTable = {
    cueBall: cue, m_cBalls: [cue],
    m_cTableShape: [{x: -200, y: -100}, {x: 2000, y: -100}, {x: 2000, y: 100}, {x: -200, y: 100}],
    m_cTableCollisionBounds: {left: -200, right: 2000, top: -100, bottom: 100},
    m_cTableProperties: {pockets: [], pocketRadius: 8, length: 2200, width: 200}
};
f.guide._gameView = {poolCanvas: {englishControl: {englishX: 0, englishY: 0}}, addChild() {}, removeChild() {}};
f.guide.visualCue = {power: 175, visible: true, setRotationRate() {}};
f.guide.m_cUnitConverter = {getVisualXPosition: v => v, getVisualYPosition: v => v, getVisualSize: v => v};
f.guide.children = [];
f.guide.addChild = function (c) { c.parent = this; this.children.push(c); };
f.guide.removeChild = function (c) { c.parent = null; this.children = this.children.filter(i => i !== c); };
f.guide.m_nAimAngle = 0;
f.guide.updateGuide = function () { this.lastDraw = this.drawGuideLessSharpAngle(this.m_nAimAngle, .5); };
f.run();
assert.ok(botShotCalls >= 1);
assert.equal(shotCalls, 0);
const cachedCalls = botShotCalls;
f.guide.drawGuideLessSharpAngle(0, .5);
assert.equal(botShotCalls, cachedCalls);
assert.equal(shotCalls, 0);
const luckEnd = f.s.__poolGuideExtender.lastPrediction.cue.at(-1)[2];
f.s.BaseDef.gameType = '8ball';
f.guide.drawGuideLessSharpAngle(0, .5);
assert.equal(shotCalls, 1);
const normalEnd = f.s.__poolGuideExtender.lastPrediction.cue.at(-1)[2];
assert.ok(luckEnd < normalEnd);
""", package_name="io.lizuping.poolguide.game")

    def test_embedded_loader_suppresses_startup_gift_ad_popups_and_restores(self):
        self.run_js(r"""
const acorn = require(path.resolve('../node_modules/acorn'));
acorn.parse(input.payload, {ecmaVersion: 5});

const f = setup(new Map(), 'file:///data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html');
const firstRechargeModelInst = { id: 'first-recharge' };
let enterSceneCalls = 0;
const pushed = [];
const closed = [];
const tipsMod = { removeEventListener() {}, closeWindow() {} };
const otherMod = { removeEventListener() {}, closeWindow() {} };

f.s.FirstRechargeModelNew = { instance: firstRechargeModelInst };
f.s.GuideManager = { instance: { enterScene() { enterSceneCalls++; } } };
f.s.LoginModel = { instance: { getRankBuyId: 1002 } };
f.s.ModuleManager = { tipsManagerModule: tipsMod };
f.s.UIManager = {
    instance: {
        getWindowByClassName(name) {
            return { close() { closed.push(name); } };
        }
    }
};

function IndexView() { this.isOpen = false; this._model = null; }
const origOpenAdWindow = function () { pushed.push({ wdClassName: 'TipsManagerView' }); this.isOpen = true; };
const origUpdataRankGiftSate = function () { pushed.push({ wdClassName: 'RankEndView' }); };
IndexView.prototype.openAdWindow = origOpenAdWindow;
IndexView.prototype.updataRankGiftSate = origUpdataRankGiftSate;
f.s.IndexView = IndexView;

const origPush = function (item) {
    pushed.push(item);
    f.s.PopupWindowManager._popDataArr.push(item);
};
f.s.PopupWindowManager = function () {};
f.s.PopupWindowManager._curOpenData = { module: tipsMod, wdType: 'adTipsView', wdClassName: 'TipsManagerView' };
f.s.PopupWindowManager._popDataArr = [
    { module: otherMod, wdClassName: 'FirstRechargeView' },
    { module: otherMod, wdClassName: 'LevelRewardView' }
];
f.s.PopupWindowManager.push = origPush;
f.s.PopupWindowManager.onWindowOpenComplete = function () {};
f.s.PopupWindowManager.delayPlayNext = function () {};

f.run();
assert.equal(f.s.__poolGuideEmbeddedDocument.phase, 'installed');
assert.equal(f.s.PopupWindowManager._curOpenData, null);
assert.deepEqual(closed, ['TipsManagerView']);
assert.deepEqual(f.s.PopupWindowManager._popDataArr.map(i => i.wdClassName), ['LevelRewardView']);

const view = new IndexView();
view.openAdWindow();
assert.equal(view._model, firstRechargeModelInst);
assert.equal(enterSceneCalls, 1);
assert.equal(view.isOpen, true);
view.updataRankGiftSate();

for (const cls of [
    'TipsManagerView', 'FirstRechargeView', 'meiritehuiView',
    'monthCardView', 'noviceRechargeOneView', 'CommEventView', 'RankEndView'
]) {
    f.s.PopupWindowManager.push({ module: otherMod, wdClassName: cls });
}
f.s.PopupWindowManager.push({ module: otherMod, wdClassName: 'SeasonSettlementTipsView' });
f.s.PopupWindowManager.push({ module: otherMod, wdClassName: 'LevelRewardView' });
assert.deepEqual(pushed.map(i => i.wdClassName), ['SeasonSettlementTipsView', 'LevelRewardView']);

f.s.__poolGuideRequest = {action:'restore'};
vm.runInContext(fs.readFileSync(path.resolve('../guide.js'), 'utf8'), f.s);
assert.equal(IndexView.prototype.openAdWindow, origOpenAdWindow);
assert.equal(IndexView.prototype.updataRankGiftSate, origUpdataRankGiftSate);
assert.equal(f.s.PopupWindowManager.push, origPush);
""", package_name="io.lizuping.poolguide.game")

    def test_original_guide_toggle_switches_to_vanilla_and_persists_across_relaunch(self):
        self.run_js(r"""
const acorn = require(path.resolve('../node_modules/acorn'));
acorn.parse(input.payload, {ecmaVersion: 5});

const f = setup(new Map(), 'file:///data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html');
f.run();
const state = f.s.__poolGuideExtender;
assert.equal(state.settings.originalGuide, false);
assert.equal(state.settings.bankPrediction, true);

const origBtn = f.get('poolguide-toggle-originalGuide');
assert.ok(origBtn, 'originalGuide toggle must exist in embedded panel');
assert.equal(origBtn.textContent, '原版辅助线：关');

// Switch to straight extended mode first to verify length & split override.
f.get('poolguide-live-controls').children[0].children[0].fire();
assert.equal(state.settings.bankPrediction, false);
assert.equal(f.guide.lastDraw.length, 220);
assert.equal(f.guide.lastDraw.split, true);

// Enable originalGuide -> untouched game length and split flag.
origBtn.fire();
assert.equal(state.settings.originalGuide, true);
assert.equal(origBtn.textContent, '原版辅助线：开');
assert.equal(f.guide.lastDraw.length, 42.5);
assert.equal(f.guide.lastDraw.split, false);
assert.equal(f.get('poolguide-status').textContent, '原版辅助线');

// Relaunch preserves originalGuide=true and keeps drawing untouched original guide.
const again = setup(f.saved, 'file:///data/user/0/io.lizuping.poolguide.game/files/swgn8ball/index.html');
again.run();
assert.equal(again.s.__poolGuideEmbeddedDocument.phase, 'installed');
assert.equal(again.s.__poolGuideExtender.settings.originalGuide, true);
assert.equal(again.get('poolguide-toggle-originalGuide').textContent, '原版辅助线：开');
assert.equal(again.guide.lastDraw.length, 42.5);
assert.equal(again.guide.lastDraw.split, false);
assert.equal(again.get('poolguide-status').textContent, '原版辅助线');

// Turn off originalGuide -> restores previous extended line settings immediately.
again.get('poolguide-toggle-originalGuide').fire();
assert.equal(again.s.__poolGuideExtender.settings.originalGuide, false);
assert.equal(again.guide.lastDraw.length, 220);
assert.equal(again.guide.lastDraw.split, true);
""", package_name="io.lizuping.poolguide.game")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    unittest.main()
