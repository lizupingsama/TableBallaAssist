'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { createHeadlessEngine } = require(path.join(ROOT, 'training', 'env', 'eight_ball_env.cjs'));
const { createWorkerPool } = require(path.join(ROOT, 'training', 'env', 'parallel_runner.cjs'));
const { CMAES } = require(path.join(ROOT, 'training', 'cmaes', 'cmaes.cjs'));
const { evaluateArena } = require(path.join(ROOT, 'training', 'arena', 'evaluate_arena.cjs'));

test('1. default.json/best.json/schema.json stay in sync with eight_ball_auto.js and setParams/resetParams work', () => {
    const eng = createHeadlessEngine();
    const defaultJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'training', 'params', 'default.json'), 'utf8'));
    const bestJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'training', 'params', 'best.json'), 'utf8'));
    const schemaJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'training', 'params', 'schema.json'), 'utf8'));
    const inCode = eng.auto.getDefaultParams();

    assert.deepEqual(Object.keys(inCode).sort(), Object.keys(defaultJson).sort());
    assert.deepEqual(Object.keys(inCode).sort(), Object.keys(bestJson).sort());
    assert.deepEqual({ ...inCode }, bestJson);
    const paramCount = Object.keys(defaultJson).length;
    assert.ok(paramCount >= 40 && paramCount <= 85, `expected 40-85 params, got ${paramCount}`);

    // Every schema key must exist in default.json and best.json and stay within [min, max]
    for (const [k, spec] of Object.entries(schemaJson)) {
        assert.ok(k in defaultJson, `schema key ${k} missing in default.json`);
        assert.ok(k in bestJson, `schema key ${k} missing in best.json`);
        assert.ok(defaultJson[k] >= spec.min && defaultJson[k] <= spec.max,
            `default ${k}=${defaultJson[k]} outside [${spec.min}, ${spec.max}]`);
        assert.ok(bestJson[k] >= spec.min && bestJson[k] <= spec.max,
            `best ${k}=${bestJson[k]} outside [${spec.min}, ${spec.max}]`);
    }

    eng.auto.setParams({ potBaseScore: 7777, safetyBaseScore: 999 });
    assert.equal(eng.auto.getParams().potBaseScore, 7777);
    assert.equal(eng.auto.getParams().safetyBaseScore, 999);
    eng.auto.resetParams();
    assert.equal(eng.auto.getParams().potBaseScore, bestJson.potBaseScore);
});

test('2. Headless 8-ball env plays a complete game, tracks potStyles with humanNoise, and extracts 32-dim features', () => {
    const eng = createHeadlessEngine();
    const res = eng.playGame({}, {}, { seed: 42, fastBreak: true, humanNoise: true, recordStates: true });
    assert.ok(res.winner === 0 || res.winner === 1, `expected decisive winner, got ${res.winner}`);
    assert.ok(res.totalShots >= 2);
    assert.ok(res.stats && Array.isArray(res.stats.potStyles));
    assert.ok(res.stats.potStyles[0].potShots + res.stats.potStyles[1].potShots >= 1);
    assert.ok(res.recorded.length >= 1);
    assert.equal(res.recorded[0].features.length, 32);
    for (const v of res.recorded[0].features) {
        assert.ok(Number.isFinite(v), `non-finite feature: ${v}`);
    }
});

test('3. Solo drill generator and evaluator produce valid fitness and trajectory style metrics', () => {
    const eng = createHeadlessEngine();
    let drill = null;
    for (let seed = 5000; seed < 5020 && !drill; seed++) {
        drill = eng.generateMidgameDrill(seed, {});
    }
    assert.ok(drill, 'should generate a valid midgame drill');
    assert.ok(Array.isArray(drill.balls) && drill.balls.length >= 3);

    const out = eng.runSoloDrill(drill, {}, { maxVisitShots: 12, humanNoise: true });
    assert.ok(Number.isFinite(out.fitness));
    assert.ok(out.shots >= 1);
    assert.ok(out.clearRatio >= 0 && out.clearRatio <= 1);
    assert.ok(Number.isInteger(out.cleanDirectPots) && Number.isInteger(out.flukePots));
});

test('4. CMA-ES maximizes a 10D non-separable quadratic objective cleanly', () => {
    const schema = {};
    const init = {};
    const target = {};
    for (let i = 0; i < 10; i++) {
        const k = `p${i}`;
        schema[k] = { min: -5, max: 5, sigma: 1.0 };
        init[k] = 0;
        target[k] = (i % 2 === 0 ? 1.5 : -1.2);
    }
    const evalObj = (params) => {
        let loss = 0;
        for (let i = 0; i < 10; i++) {
            const d = params[`p${i}`] - target[`p${i}`];
            loss += d * d;
        }
        return -loss;
    };

    const startFitness = evalObj(init);
    const cma = new CMAES(init, schema, { popSize: 12, sigma: 0.8, seed: 123 });
    let bestFit = startFitness;
    for (let g = 0; g < 40; g++) {
        const pop = cma.ask();
        const fits = pop.map(ind => evalObj(ind.params));
        const info = cma.tell(pop, fits);
        if (info.bestFitness > bestFit) bestFit = info.bestFitness;
    }
    assert.ok(bestFit > startFitness * 0.1, `expected strong improvement from ${startFitness}, got ${bestFit}`);
});

test('5. Multi-core worker pool + Arena paired evaluation works end-to-end', async () => {
    const pool = createWorkerPool(2);
    try {
        const summary = await evaluateArena({}, {}, {
            games: 2,
            pool,
            seedBase: 42,
            promoteThreshold: 0.55
        });
        assert.equal(summary.totalGames, 2);
        // Mirror match with identical params on same seed swapped seats must be exactly 50%
        assert.equal(summary.challengerWins, 1);
        assert.equal(summary.championWins, 1);
        assert.equal(summary.winRate, 0.5);
        assert.equal(summary.promoted, false);
    } finally {
        await pool.close();
    }
});

test('6. Phase B value net trainer exports JSON model that runs in ES5 eight_ball_auto.js', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-vnet-'));
    const dataPath = path.join(tmpDir, 'samples.jsonl');
    const modelPath = path.join(tmpDir, 'model.json');

    // Synthetic linearly separable 32-dim dataset
    const lines = [];
    for (let i = 0; i < 120; i++) {
        const label = i % 2;
        const f = new Array(32).fill(0).map((_, j) => {
            const base = j === 2 ? (label ? 0.6 : -0.6) : (j === 7 ? (label ? 0.8 : 0.1) : 0.2);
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

    const eng = createHeadlessEngine();
    assert.equal(eng.auto.setValueModel(model), true);
    assert.equal(eng.auto.getParams().valueNetWeight, 3000);
    assert.equal(eng.auto.getParams().valueNetBlend, 0.5);

    const posFeat = new Array(32).fill(0.2);
    posFeat[2] = 0.6; posFeat[7] = 0.8;
    const negFeat = new Array(32).fill(0.2);
    negFeat[2] = -0.6; negFeat[7] = 0.1;

    const pPos = eng.auto.evalValueModel(posFeat);
    const pNeg = eng.auto.evalValueModel(negFeat);
    assert.ok(pPos > 0.75 && pNeg < 0.25, `expected pPos>0.75 & pNeg<0.25, got ${pPos} vs ${pNeg}`);

    // Confirm solveTurnSync runs cleanly with value model active
    const res = eng.playGame({ valueModel: model }, {}, { seed: 42, maxShots: 4 });
    assert.ok(res.totalShots >= 1);

    fs.rmSync(tmpDir, { recursive: true, force: true });
});
