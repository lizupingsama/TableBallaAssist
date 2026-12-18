'use strict';

/**
 * Bake evolved training/snooker/params/best.json (and optionally training/snooker/models/value_net.json)
 * back into snooker_auto.js as strict ES5 defaults for phone deployment.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const AUTO_JS = path.join(ROOT, 'snooker_auto.js');
const DEFAULT_BEST = path.join(__dirname, 'params', 'best.json');
const DEFAULT_MODEL = path.join(__dirname, 'models', 'value_net.json');

function formatEs5Params(params) {
    const entries = Object.entries(params).map(([k, v]) => `        ${k}: ${JSON.stringify(v)}`);
    return `    var DEFAULT_PARAMS = {\n${entries.join(',\n')}\n    };`;
}

function applyBest(options = {}) {
    const paramsPath = path.resolve(options.paramsPath || DEFAULT_BEST);
    const modelPath = options.includeModel ? path.resolve(options.modelPath || DEFAULT_MODEL) : null;
    const dryRun = !!options.dryRun;

    const params = JSON.parse(fs.readFileSync(paramsPath, 'utf8'));
    let src = fs.readFileSync(AUTO_JS, 'utf8');

    const paramsRe = /    var DEFAULT_PARAMS = \{[\s\S]*?\n    \};/;
    if (!paramsRe.test(src)) {
        throw new Error('Could not locate DEFAULT_PARAMS block in snooker_auto.js');
    }
    src = src.replace(paramsRe, formatEs5Params(params));

    if (modelPath && fs.existsSync(modelPath)) {
        const model = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
        const compactModel = {
            version: model.version || 1,
            inputDim: model.inputDim,
            valueNetWeight: model.valueNetWeight,
            valueNetBlend: model.valueNetBlend,
            mean: model.mean,
            std: model.std,
            layers: model.layers
        };
        const modelRe = /    var VALUE_MODEL = [^;]+;/;
        if (!modelRe.test(src)) {
            throw new Error('Could not locate VALUE_MODEL declaration in snooker_auto.js');
        }
        src = src.replace(modelRe, `    var VALUE_MODEL = ${JSON.stringify(compactModel)};`);
    }

    if (!dryRun) {
        fs.writeFileSync(AUTO_JS, src, 'utf8');
    }
    return { updated: !dryRun, paramsCount: Object.keys(params).length, embeddedModel: !!(modelPath && fs.existsSync(modelPath)) };
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const getArg = (flag, fallback) => {
        const idx = args.indexOf(flag);
        return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
    };
    const res = applyBest({
        paramsPath: getArg('--params', DEFAULT_BEST),
        modelPath: getArg('--model', DEFAULT_MODEL),
        includeModel: args.includes('--with-model'),
        dryRun: args.includes('--dry-run')
    });
    console.log('[snooker:apply_best]', JSON.stringify(res));
}

module.exports = { applyBest };
