'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const acorn = require('acorn');

const ROOT = path.resolve(__dirname, '..');
const { createSnookerHeadlessEngine, getDefaultColorSpots } = require(path.join(ROOT, 'training', 'env', 'snooker_env.cjs'));
const { createSnookerWorkerPool } = require(path.join(ROOT, 'training', 'env', 'parallel_runner.cjs'));
const { evaluateArena } = require(path.join(ROOT, 'training', 'snooker', 'arena', 'evaluate_arena.cjs'));
const { collectSelfPlayData } = require(path.join(ROOT, 'training', 'snooker', 'value_net', 'collect_data.cjs'));
const { applyBest } = require(path.join(ROOT, 'training', 'snooker', 'apply_best.cjs'));
const { importLiveDrills } = require(path.join(ROOT, 'training', 'snooker', 'drills', 'import_live_drills.cjs'));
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

test('1. Snooker default.json/best.json/schema.json sync with snooker_auto.js, ES5 valid, and apply_best dry-run works', () => {
    for (const rel of ['snooker_auto.js', 'guide.js', 'live_controls.js']) {
        const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        acorn.parse(code, { ecmaVersion: 5 });
    }

    const eng = createSnookerHeadlessEngine();
    const defaultJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'training', 'snooker', 'params', 'default.json'), 'utf8'));
    const bestJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'training', 'snooker', 'params', 'best.json'), 'utf8'));
    const schemaJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'training', 'snooker', 'params', 'schema.json'), 'utf8'));
    const inCode = eng.auto.getDefaultParams();

    assert.deepEqual(Object.keys(inCode).sort(), Object.keys(defaultJson).sort());
    assert.deepEqual(Object.keys(inCode).sort(), Object.keys(bestJson).sort());
    assert.deepEqual({ ...inCode }, bestJson);

    const paramCount = Object.keys(defaultJson).length;
    assert.ok(paramCount >= 50 && paramCount <= 75, `expected 50-75 params, got ${paramCount}`);

    for (const [k, spec] of Object.entries(schemaJson)) {
        assert.ok(k in defaultJson, `schema key ${k} missing in default.json`);
        assert.ok(k in bestJson, `schema key ${k} missing in best.json`);
        assert.ok(defaultJson[k] >= spec.min && defaultJson[k] <= spec.max,
            `default ${k}=${defaultJson[k]} outside [${spec.min}, ${spec.max}]`);
        assert.ok(bestJson[k] >= spec.min && bestJson[k] <= spec.max,
            `best ${k}=${bestJson[k]} outside [${spec.min}, ${spec.max}]`);
    }

    eng.auto.setParams({ directStyleBonus: 1234, safetySnookerBonus: 8888 });
    assert.equal(eng.auto.getParams().directStyleBonus, 1234);
    assert.equal(eng.auto.getParams().safetySnookerBonus, 8888);
    eng.auto.setStyleMode('aggressive');
    assert.equal(eng.auto.getStyleMode(), 'aggressive');
    assert.equal(eng.auto.getParams().plantStyleBonus, 950);
    eng.auto.resetParams();
    assert.equal(eng.auto.getStyleMode(), 'steady');
    assert.equal(eng.auto.getParams().directStyleBonus, bestJson.directStyleBonus);

    const dryRes = applyBest({ dryRun: true });
    assert.equal(dryRes.updated, false);
    assert.equal(dryRes.paramsCount, paramCount);
});

test('2. Headless Snooker env plays a frame with humanNoise, tracks scores/breaks/potStyles, and extracts 32-dim features', () => {
    const eng = createSnookerHeadlessEngine();
    const res = eng.playGame({}, {}, { seed: 42, fastBreak: true, humanNoise: true, maxShots: 24, recordStates: true });
    assert.ok(res.winner === 0 || res.winner === 1, `expected decisive winner, got ${res.winner}`);
    assert.ok(res.totalShots >= 2);
    assert.ok(res.stats && Array.isArray(res.stats.scores) && Array.isArray(res.stats.maxBreaks));
    assert.ok(res.stats && Array.isArray(res.stats.potStyles));
    assert.ok(res.recorded.length >= 1);
    assert.equal(res.recorded[0].features.length, 32);
    for (const v of res.recorded[0].features) {
        assert.ok(Number.isFinite(v), `non-finite feature: ${v}`);
    }
});

test('3. Snooker drill generator (redBlack, cluster, endgame, safety) and runSoloDrill produce valid fitness', () => {
    const eng = createSnookerHeadlessEngine();
    for (const tier of ['redBlack', 'cluster', 'endgame', 'safety']) {
        let drill = null;
        for (let seed = 9000; seed < 9025 && !drill; seed++) {
            drill = eng.generateMidgameDrill(seed, {}, { tier, allowBaselineCleared: true });
        }
        assert.ok(drill, `should generate a valid ${tier} Snooker drill`);
        assert.ok(Array.isArray(drill.balls) && drill.balls.length >= 3);

        const out = eng.runSoloDrill(drill, {}, { humanNoise: true });
        assert.ok(Number.isFinite(out.fitness), `${tier} fitness must be finite`);
        assert.ok(out.shots >= 1, `${tier} must execute at least 1 shot`);
        assert.ok(Number.isFinite(out.breakPoints));
    }
});

test('4. Same-board Snooker Arena visit comparison awards higher break score and collects Phase B data', async () => {
    const eng = createSnookerHeadlessEngine();
    const board0 = eng.generateArenaBoard(9101, { tier: 'endgame' });
    const board1 = eng.generateArenaBoard(9102, { tier: 'endgame' });
    assert.ok(board0 && board1, 'should generate playable Snooker arena boards');

    const pool = createSnookerWorkerPool(2);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-collect-'));
    const dataPath = path.join(tmpDir, 'selfplay.jsonl');
    try {
        const tieSummary = await evaluateArena({}, {}, {
            snapshots: [board0, board1],
            pool,
            humanNoise: true,
            maxVisitShots: 16,
            promoteThreshold: 0.55,
            logGames: false
        });
        assert.equal(tieSummary.totalGames, 2);
        assert.equal(tieSummary.gameMode, 'snooker');
        assert.equal(tieSummary.arenaFormat, 'same-board-visit');
        assert.equal(tieSummary.challengerWins, 0);
        assert.equal(tieSummary.championWins, 0);
        assert.equal(tieSummary.draws, 2);
        assert.equal(tieSummary.winRate, 0.5);
        assert.equal(tieSummary.promoted, false);

        const winSummary = await evaluateArena(
            {},
            { params: { directStyleBonus: -5000, potPowerPenalty: 60, offenseRejectFloor: 99999 } },
            {
                snapshots: [board0, board1],
                pool,
                humanNoise: false,
                maxVisitShots: 16,
                promoteThreshold: 0.55,
                logGames: false
            }
        );
        assert.equal(winSummary.totalGames, 2);
        assert.equal(winSummary.challengerWins, 2);
        assert.equal(winSummary.championWins, 0);
        assert.equal(winSummary.draws, 0);
        assert.equal(winSummary.winRate, 1);
        assert.ok(winSummary.challengerAvgBreak > winSummary.championAvgBreak,
            `expected higher break ${winSummary.challengerAvgBreak} > ${winSummary.championAvgBreak}`);
        assert.equal(winSummary.promoted, true);

        const collectRes = await collectSelfPlayData({
            games: 4,
            seedBase: 9200,
            tier: 'endgame',
            pool,
            maxShots: 16,
            outPath: dataPath,
            append: false
        });
        assert.equal(collectRes.games, 4);
        assert.ok(collectRes.samplesAdded >= 4, `expected >= 4 samples, got ${collectRes.samplesAdded}`);
        const rows = fs.readFileSync(dataPath, 'utf8').trim().split('\n').map(l => JSON.parse(l));
        assert.ok(rows.length >= 4);
        for (const row of rows) {
            assert.equal(row.f.length, 32);
            assert.ok(row.y >= 0 && row.y <= 1, `target y=${row.y} out of [0,1]`);
        }
    } finally {
        await pool.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('5. Phase B value net trainer exports 32-dim JSON model that runs in ES5 snooker_auto.js', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-vnet-'));
    const dataPath = path.join(tmpDir, 'samples.jsonl');
    const modelPath = path.join(tmpDir, 'model.json');

    const lines = [];
    for (let i = 0; i < 120; i++) {
        const label = i % 2;
        const f = new Array(32).fill(0).map((_, j) => {
            const base = j === 2 ? (label ? 0.6 : -0.6) : (j === 13 ? (label ? 0.8 : 0.1) : 0.2);
            return base + (((i * 17 + j * 31) % 100) / 1000);
        });
        lines.push(JSON.stringify({ f, y: label }));
    }
    fs.writeFileSync(dataPath, lines.join('\n') + '\n', 'utf8');

    const py = spawnSync('python', [
        path.join(ROOT, 'training', 'value_net', 'train_value_net.py'),
        '--data', dataPath,
        '--out', modelPath,
        '--epochs', '60',
        '--batch-size', '32',
        '--lr', '0.01',
        '--hidden', '16,8',
        '--value-weight', '3000',
        '--value-blend', '0.5'
    ], { encoding: 'utf8' });

    assert.equal(py.status, 0, py.stderr || py.stdout);
    const model = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
    assert.equal(model.inputDim, 32);
    assert.equal(model.layers.length, 3);
    assert.ok(model.metrics.valAcc >= 0.9, `expected high valAcc on synthetic data, got ${model.metrics.valAcc}`);

    const eng = createSnookerHeadlessEngine();
    assert.equal(eng.auto.setValueModel(model), true);
    assert.equal(eng.auto.getParams().valueNetWeight, 3000);
    assert.equal(eng.auto.getParams().valueNetBlend, 0.5);

    const posFeat = new Array(32).fill(0.2);
    posFeat[2] = 0.6; posFeat[13] = 0.8;
    const negFeat = new Array(32).fill(0.2);
    negFeat[2] = -0.6; negFeat[13] = 0.1;

    const pPos = eng.auto.evalValueModel(posFeat);
    const pNeg = eng.auto.evalValueModel(negFeat);
    assert.ok(pPos > 0.75 && pNeg < 0.25, `expected pPos>0.75 & pNeg<0.25, got ${pPos} vs ${pNeg}`);

    const rec = eng.auto.solveTurnSync(eng.guide);
    assert.equal(rec.ok, true);

    fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('6. Live drill recorder captures failed Snooker post-break visits and PC import_live_drills reproduces them', () => {
    const eng = createSnookerHeadlessEngine({ rState: 1, cueMovable: false });
    const s = eng.s;
    const spots = getDefaultColorSpots();
    const store = new Map();
    s.localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v))
    };
    s.document = createDomStub();
    s.setInterval = () => 1;
    s.clearInterval = () => {};

    s.PoolMath.CUE_PROPERTIES_MAX_POWER = 480;
    s.PoolMath.CUE_PROPERTIES_SPIN = 0.75;
    s.PoolMath.CUE_PROPERTIES_ACCURACY = 0.92;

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

    // Setup sparse Snooker board in rState=1 with 2 reds + pink/black
    const inPlay = s.LogicalBall.nSTATE_IN_PLAY;
    const offTable = s.LogicalBall.nSTATE_OFF_TABLE;
    for (let i = 1; i < eng.tableBalls.length; i++) eng.tableBalls[i].state = offTable;
    eng.cueBall.state = inPlay;
    eng.cueBall.position.init(-35.5, 18.25);
    eng.tableBalls[1].state = inPlay; eng.tableBalls[1].position.init(42.5, -14.5);
    eng.tableBalls[2].state = inPlay; eng.tableBalls[2].position.init(64.0, 12.0);
    eng.tableBalls[20].state = inPlay; eng.tableBalls[20].position.init(spots[6].x, spots[6].y);
    eng.tableBalls[21].state = inPlay; eng.tableBalls[21].position.init(spots[7].x, spots[7].y);

    eng.rules.m_nState = 1;
    eng.rules.playerScoreArr = [24, 12];
    eng.rules.danGanScoreArr = [8, 0];
    eng.view._curChairId = 1;

    rec.tick();
    assert.ok(rec.getPending(), 'should capture Snooker first post-break visit');
    assert.equal(rec.getPending().gameMode, 'snooker');

    // Simulate shot and turn lost to opponent
    eng.cueBall.velocity.init(5, 0);
    rec.tick();
    eng.cueBall.velocity.init(0, 0);
    eng.view._curChairId = 2;
    rec.tick();

    assert.equal(rec.getCount(), 1, 'failed Snooker visit must be saved');
    const saved = rec.getDrills()[0];
    assert.equal(saved.gameMode, 'snooker');
    assert.equal(saved.cueProps.maxPower, 480);
    assert.equal(saved.cueProps.maxSpin, 0.75);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snk-live-'));
    const exportPath = path.join(tmpDir, 'snk_export.json');
    const liveOut = path.join(tmpDir, 'live_drills.json');
    fs.writeFileSync(exportPath, rec.exportJson(), 'utf8');

    const imported = importLiveDrills(exportPath, { outPath: liveOut });
    assert.equal(imported.parsedCount, 1);
    assert.equal(imported.live.added, 1);

    const pcBank = JSON.parse(fs.readFileSync(liveOut, 'utf8'));
    const pcEng = createSnookerHeadlessEngine();
    pcEng.loadSnapshot(pcBank.drills[0]);

    assert.equal(pcEng.s.PoolMath.CUE_PROPERTIES_MAX_POWER, 480);
    assert.equal(pcEng.s.PoolMath.CUE_PROPERTIES_SPIN, 0.75);
    assert.equal(pcEng.s.PoolMath.CUE_PROPERTIES_ACCURACY, 0.92);
    assert.equal(pcEng.cueBall.position.x, -35.5);
    assert.equal(pcEng.cueBall.position.y, 18.25);
    assert.equal(pcEng.rules.playerScoreArr[0], 24);

    fs.rmSync(tmpDir, { recursive: true, force: true });
});
