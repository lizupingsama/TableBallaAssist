'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const { createHeadlessEngine } = require(path.join(ROOT, 'training', 'env', 'eight_ball_env.cjs'));
const { importLiveDrills } = require(path.join(ROOT, 'training', 'drills', 'import_live_drills.cjs'));
const liveControlsCode = fs.readFileSync(path.join(ROOT, 'live_controls.js'), 'utf8');

function createDomStub() {
    const byId = new Map();
    function makeEl(tag) {
        const el = {
            tagName: tag.toUpperCase(),
            style: {},
            children: [],
            attrs: {},
            listeners: {},
            _id: '',
            get id() { return this._id; },
            set id(v) { this._id = v; if (v) byId.set(v, this); },
            appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
            removeChild(child) { child.parentNode = null; this.children = this.children.filter(c => c !== child); },
            setAttribute(k, v) { this.attrs[k] = v; },
            addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
        };
        return el;
    }
    const body = makeEl('body');
    return {
        hidden: false,
        body,
        createElement: makeEl,
        getElementById: id => byId.get(id) || null
    };
}

test('Live drill recorder: skips cleared runouts, saves failed runouts with cueProps, and PC reproduces them', () => {
    const eng = createHeadlessEngine();
    const s = eng.sandbox;
    const store = new Map();
    s.localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v))
    };
    s.document = createDomStub();
    s.setInterval = () => 1;
    s.clearInterval = () => {};

    // Set custom phone cue attributes
    s.PoolMath.CUE_PROPERTIES_MAX_POWER = 620;
    s.PoolMath.CUE_PROPERTIES_SPIN = 0.65;
    s.PoolMath.CUE_PROPERTIES_ACCURACY = 0.88;

    vm.runInContext(liveControlsCode, s);

    const state = {
        settings: { mode: 'fixed', length: 220, factor: 6, showSplit: true, bankPrediction: true, bankCount: 3 },
        findGuides: () => [eng.guide],
        configureBanks() {},
        configurePocket() {},
        configureAuto() {}
    };
    s.__poolGuideExtender = state;
    s.__poolGuideControls.mount(state);
    const rec = s.__poolGuideDrillRecorder;
    assert.ok(rec, 'drill recorder should be mounted');
    assert.equal(rec.getCount(), 0);

    // --- Scenario A: Rack 1 -> Cleared in one visit -> MUST NOT be saved ---
    eng.rules.m_nState = 2;
    eng.rules.m_nPlayerInTurn = 0;
    eng.rules.m_cPlayerBallGroup = [1, 2];
    eng.cue.state = s.LogicalBall.nSTATE_IN_PLAY;
    eng.cue.position.init(-40, 0);
    for (let n = 1; n <= 15; n++) eng.balls[n].state = s.LogicalBall.nSTATE_OFF_TABLE;
    eng.balls[1].state = s.LogicalBall.nSTATE_IN_PLAY; eng.balls[1].position.init(20, 10);
    eng.balls[8].state = s.LogicalBall.nSTATE_IN_PLAY; eng.balls[8].position.init(60, -10);
    eng.balls[9].state = s.LogicalBall.nSTATE_IN_PLAY; eng.balls[9].position.init(-80, 30);

    rec.tick(); // captures first visit
    assert.ok(rec.getPending(), 'should capture first post-break visit');

    // Simulate shot in motion
    eng.cue.velocity.init(10, 0);
    rec.tick();
    eng.cue.velocity.init(0, 0);
    // All own balls + 8-ball cleared while keeping turn
    eng.balls[1].state = s.LogicalBall.nSTATE_OFF_TABLE;
    eng.balls[8].state = s.LogicalBall.nSTATE_OFF_TABLE;
    eng.rules._isGameEnd = true;
    rec.tick();
    assert.equal(rec.getCount(), 0, 'successful one-visit runout must NOT be saved');

    // --- Scenario B: Rack 2 (break -> open table) -> Failed to run out -> MUST be saved ---
    eng.rules._isGameEnd = false;
    eng.rules.m_nState = 0; // Break triggers new rack reset
    rec.tick();

    // Post-break first own visit
    eng.rules.m_nState = 2;
    eng.rules.m_cPlayerBallGroup = [2, 1];
    eng.guide._gameView._curChairId = 1;
    eng.cue.state = s.LogicalBall.nSTATE_IN_PLAY;
    eng.cue.position.init(-55.25, 12.5);
    for (let n = 1; n <= 15; n++) eng.balls[n].state = s.LogicalBall.nSTATE_OFF_TABLE;
    eng.balls[2].state = s.LogicalBall.nSTATE_IN_PLAY; eng.balls[2].position.init(10, 20);
    eng.balls[8].state = s.LogicalBall.nSTATE_IN_PLAY; eng.balls[8].position.init(75.5, -4.25);
    eng.balls[10].state = s.LogicalBall.nSTATE_IN_PLAY; eng.balls[10].position.init(42.1, -18.3);
    eng.balls[11].state = s.LogicalBall.nSTATE_IN_PLAY; eng.balls[11].position.init(55.0, 22.0);

    rec.tick(); // captures first visit
    assert.ok(rec.getPending(), 'should capture rack 2 first visit');

    // Shot moves and misses -> turn switches to opponent (chair 2)
    eng.cue.velocity.init(8, 0);
    rec.tick();
    eng.cue.velocity.init(0, 0);
    eng.guide._gameView._curChairId = 2;
    rec.tick();

    assert.equal(rec.getCount(), 1, 'failed runout must be saved to phone drill bank');
    const saved = rec.getDrills()[0];
    assert.equal(saved.cueProps.maxPower, 620);
    assert.equal(saved.cueProps.maxSpin, 0.65);
    assert.equal(saved.cueProps.accuracy, 0.88);
    assert.equal(saved.myGroup, 2);
    assert.equal(saved.balls.length, 5); // cue + 2, 8, 10, 11

    // --- Scenario C: Export JSON -> Import on PC -> Reproduce exact board & cue attributes ---
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-drills-'));
    const exportPath = path.join(tmpDir, 'phone_export.json');
    const liveOut = path.join(tmpDir, 'live_drills.json');
    fs.writeFileSync(exportPath, rec.exportJson(), 'utf8');

    const imported = importLiveDrills(exportPath, { outPath: liveOut });
    assert.equal(imported.parsedCount, 1);
    assert.equal(imported.live.added, 1);

    const pcBank = JSON.parse(fs.readFileSync(liveOut, 'utf8'));
    const pcEng = createHeadlessEngine();
    pcEng.loadSnapshot(pcBank.drills[0]);

    assert.equal(pcEng.sandbox.PoolMath.CUE_PROPERTIES_MAX_POWER, 620);
    assert.equal(pcEng.sandbox.PoolMath.CUE_PROPERTIES_SPIN, 0.65);
    assert.equal(pcEng.sandbox.PoolMath.CUE_PROPERTIES_ACCURACY, 0.88);
    assert.equal(pcEng.cue.position.x, -55.25);
    assert.equal(pcEng.cue.position.y, 12.5);
    assert.equal(pcEng.balls[10].position.x, 42.1);

    fs.rmSync(tmpDir, { recursive: true, force: true });
});
