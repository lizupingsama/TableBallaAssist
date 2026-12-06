'use strict';

const { createRng } = require('../env/eight_ball_env.cjs');

/**
 * Pure-JS CMA-ES (Covariance Matrix Adaptation Evolution Strategy) for maximizing fitness.
 * Operates in standardized coordinate space where each parameter is scaled by its schema sigma,
 * and clamped to [min, max] when materialized to a parameter dictionary.
 */
function symmetricEigenJacobi(matrix, maxSweeps = 40) {
    const n = matrix.length;
    const A = matrix.map(row => row.slice());
    const V = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
    );

    for (let sweep = 0; sweep < maxSweeps; sweep++) {
        let maxOff = 0;
        for (let p = 0; p < n - 1; p++) {
            for (let q = p + 1; q < n; q++) {
                const apq = A[p][q];
                if (Math.abs(apq) > maxOff) maxOff = Math.abs(apq);
                if (Math.abs(apq) < 1e-12) continue;
                const app = A[p][p];
                const aqq = A[q][q];
                const tau = (aqq - app) / (2 * apq);
                const t = tau >= 0
                    ? 1 / (tau + Math.sqrt(1 + tau * tau))
                    : -1 / (-tau + Math.sqrt(1 + tau * tau));
                const c = 1 / Math.sqrt(1 + t * t);
                const s = t * c;

                A[p][p] = app - t * apq;
                A[q][q] = aqq + t * apq;
                A[p][q] = 0;
                A[q][p] = 0;

                for (let r = 0; r < n; r++) {
                    if (r === p || r === q) continue;
                    const arp = A[r][p];
                    const arq = A[r][q];
                    A[r][p] = c * arp - s * arq;
                    A[p][r] = A[r][p];
                    A[r][q] = s * arp + c * arq;
                    A[q][r] = A[r][q];
                }
                for (let r = 0; r < n; r++) {
                    const vrp = V[r][p];
                    const vrq = V[r][q];
                    V[r][p] = c * vrp - s * vrq;
                    V[r][q] = s * vrp + c * vrq;
                }
            }
        }
        if (maxOff < 1e-10) break;
    }

    const eigenvalues = new Array(n);
    for (let i = 0; i < n; i++) {
        eigenvalues[i] = Math.max(1e-12, A[i][i]);
    }
    return { eigenvalues, eigenvectors: V };
}

class CMAES {
    /**
     * @param {object} initialParams - Starting parameter dictionary (e.g. best.json)
     * @param {object} schema - { key: { min, max, sigma } }
     * @param {object} opts - { popSize, sigma, seed }
     */
    constructor(initialParams, schema, opts = {}) {
        this.keys = Object.keys(schema);
        this.n = this.keys.length;
        this.schema = schema;
        this.baseParams = { ...initialParams };
        this.seedState = ((opts.seed || 2026) >>> 0) || 1;
        this.rng = () => {
            let a = (this.seedState + 0x6D2B79F5) | 0;
            this.seedState = a >>> 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };

        // Parameter scaling: x_i = (param_i - init_i) / schema_sigma_i
        this.scales = this.keys.map(k => Math.max(1e-6, schema[k].sigma));
        this.mins = this.keys.map(k => schema[k].min);
        this.maxs = this.keys.map(k => schema[k].max);
        this.inits = this.keys.map(k => initialParams[k]);

        // Mean vector in standardized space starts at 0
        this.mean = new Array(this.n).fill(0);
        this.sigma = opts.sigma !== undefined ? opts.sigma : 1.0;

        // Strategy parameters (Hansen 2016)
        this.lambda = opts.popSize || (4 + Math.floor(3 * Math.log(this.n)));
        this.mu = Math.max(1, Math.floor(this.lambda / 2));

        const rawWeights = [];
        let wSum = 0;
        for (let i = 0; i < this.mu; i++) {
            const w = Math.log(this.mu + 0.5) - Math.log(i + 1);
            rawWeights.push(w);
            wSum += w;
        }
        this.weights = rawWeights.map(w => w / wSum);
        let wSqSum = 0;
        for (const w of this.weights) wSqSum += w * w;
        this.mueff = 1 / wSqSum;

        const n = this.n;
        this.cc = (4 + this.mueff / n) / (n + 4 + 2 * this.mueff / n);
        this.cs = (this.mueff + 2) / (n + this.mueff + 5);
        this.c1 = 2 / ((n + 1.3) * (n + 1.3) + this.mueff);
        this.cmu = Math.min(
            1 - this.c1,
            2 * (this.mueff - 2 + 1 / this.mueff) / ((n + 2) * (n + 2) + this.mueff)
        );
        this.damps = 1 + 2 * Math.max(0, Math.sqrt((this.mueff - 1) / (n + 1)) - 1) + this.cs;
        this.chiN = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));

        this.pc = new Array(n).fill(0);
        this.ps = new Array(n).fill(0);
        this.B = Array.from({ length: n }, (_, i) =>
            Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
        );
        this.D = new Array(n).fill(1);
        this.C = Array.from({ length: n }, (_, i) =>
            Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
        );

        this.generation = 0;
        this.eigenInterval = Math.max(1, Math.floor(1 / (this.c1 + this.cmu) / n / 10));
    }

    randn() {
        let u = 0;
        let v = 0;
        while (u === 0) u = this.rng();
        while (v === 0) v = this.rng();
        return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    }

    vecToParams(x) {
        const out = { ...this.baseParams };
        for (let i = 0; i < this.n; i++) {
            const k = this.keys[i];
            const raw = this.inits[i] + x[i] * this.scales[i];
            const clamped = Math.max(this.mins[i], Math.min(this.maxs[i], raw));
            out[k] = Math.round(clamped * 10000) / 10000;
        }
        return out;
    }

    ask() {
        const population = [];
        for (let k = 0; k < this.lambda; k++) {
            const z = new Array(this.n);
            for (let i = 0; i < this.n; i++) z[i] = this.randn();
            // y = B * (D .* z)
            const y = new Array(this.n).fill(0);
            for (let i = 0; i < this.n; i++) {
                let sum = 0;
                for (let j = 0; j < this.n; j++) {
                    sum += this.B[i][j] * this.D[j] * z[j];
                }
                y[i] = sum;
            }
            const x = new Array(this.n);
            for (let i = 0; i < this.n; i++) {
                x[i] = this.mean[i] + this.sigma * y[i];
            }
            population.push({
                x,
                y,
                params: this.vecToParams(x)
            });
        }
        return population;
    }

    /**
     * Update distribution given population and corresponding fitness scores (HIGHER is better).
     */
    tell(population, fitnesses) {
        const n = this.n;
        const ranked = population.map((ind, idx) => ({ ind, fitness: fitnesses[idx] }));
        ranked.sort((a, b) => b.fitness - a.fitness);

        const oldMean = this.mean.slice();
        const newMean = new Array(n).fill(0);
        for (let i = 0; i < this.mu; i++) {
            const w = this.weights[i];
            const xi = ranked[i].ind.x;
            for (let d = 0; d < n; d++) {
                newMean[d] += w * xi[d];
            }
        }
        this.mean = newMean;

        // y_w = (newMean - oldMean) / sigma
        const yw = new Array(n);
        for (let d = 0; d < n; d++) {
            yw[d] = (newMean[d] - oldMean[d]) / this.sigma;
        }

        // C^{-1/2} * y_w = B * (D^{-1} .* (B^T * y_w))
        const Bty = new Array(n).fill(0);
        for (let j = 0; j < n; j++) {
            let sum = 0;
            for (let i = 0; i < n; i++) sum += this.B[i][j] * yw[i];
            Bty[j] = sum / this.D[j];
        }
        const invSqrtCy = new Array(n).fill(0);
        for (let i = 0; i < n; i++) {
            let sum = 0;
            for (let j = 0; j < n; j++) sum += this.B[i][j] * Bty[j];
            invSqrtCy[i] = sum;
        }

        // Evolution path for sigma
        const csFactor = Math.sqrt(this.cs * (2 - this.cs) * this.mueff);
        let psNormSq = 0;
        for (let i = 0; i < n; i++) {
            this.ps[i] = (1 - this.cs) * this.ps[i] + csFactor * invSqrtCy[i];
            psNormSq += this.ps[i] * this.ps[i];
        }
        const psNorm = Math.sqrt(psNormSq);

        this.generation++;
        const hsig = (psNorm / Math.sqrt(1 - Math.pow(1 - this.cs, 2 * this.generation)) / this.chiN) < (1.4 + 2 / (n + 1)) ? 1 : 0;

        // Evolution path for covariance
        const ccFactor = Math.sqrt(this.cc * (2 - this.cc) * this.mueff);
        for (let i = 0; i < n; i++) {
            this.pc[i] = (1 - this.cc) * this.pc[i] + hsig * ccFactor * yw[i];
        }

        // Covariance matrix update
        const oldCoeff = 1 - this.c1 - this.cmu + (1 - hsig) * this.c1 * this.cc * (2 - this.cc);
        for (let i = 0; i < n; i++) {
            for (let j = 0; j <= i; j++) {
                let rankMu = 0;
                for (let k = 0; k < this.mu; k++) {
                    const yk = ranked[k].ind.y;
                    rankMu += this.weights[k] * yk[i] * yk[j];
                }
                const val = oldCoeff * this.C[i][j] + this.c1 * this.pc[i] * this.pc[j] + this.cmu * rankMu;
                this.C[i][j] = val;
                this.C[j][i] = val;
            }
        }

        // Step-size adaptation
        this.sigma *= Math.exp((this.cs / this.damps) * (psNorm / this.chiN - 1));
        this.sigma = Math.max(0.05, Math.min(3.0, this.sigma));

        // Eigendecomposition
        if (this.generation % this.eigenInterval === 0) {
            const { eigenvalues, eigenvectors } = symmetricEigenJacobi(this.C);
            this.B = eigenvectors;
            this.D = eigenvalues.map(ev => Math.sqrt(Math.max(1e-12, ev)));
        }

        return {
            bestFitness: ranked[0].fitness,
            bestParams: ranked[0].ind.params,
            meanParams: this.vecToParams(this.mean),
            sigma: this.sigma
        };
    }

    serialize() {
        return {
            keys: this.keys,
            seedState: this.seedState,
            mean: this.mean,
            sigma: this.sigma,
            lambda: this.lambda,
            generation: this.generation,
            pc: this.pc,
            ps: this.ps,
            B: this.B,
            D: this.D,
            C: this.C
        };
    }

    static deserialize(state, initialParams, schema) {
        const cma = new CMAES(initialParams, schema, {
            popSize: state.lambda,
            sigma: state.sigma,
            seed: state.seedState
        });
        cma.seedState = state.seedState >>> 0;
        cma.mean = state.mean.slice();
        cma.sigma = state.sigma;
        cma.generation = state.generation;
        cma.pc = state.pc.slice();
        cma.ps = state.ps.slice();
        cma.B = state.B.map(r => r.slice());
        cma.D = state.D.slice();
        cma.C = state.C.map(r => r.slice());
        return cma;
    }
}

module.exports = { CMAES, symmetricEigenJacobi };
