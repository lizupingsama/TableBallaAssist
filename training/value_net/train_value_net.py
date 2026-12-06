"""Train a compact MLP position value network V(state) -> P(shooter wins) from self-play JSONL."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import numpy as np


def load_dataset(path: Path, max_samples: int) -> tuple[np.ndarray, np.ndarray]:
    features = []
    labels = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            f = row.get("f") or row.get("features")
            y = row.get("y") if "y" in row else row.get("label")
            if f is None or y is None:
                continue
            features.append(f)
            labels.append(float(y))
    if not features:
        raise RuntimeError(f"No valid training samples found in {path}")
    if max_samples > 0 and len(features) > max_samples:
        features = features[-max_samples:]
        labels = labels[-max_samples:]
    return np.asarray(features, dtype=np.float64), np.asarray(labels, dtype=np.float64).reshape(-1, 1)


def sigmoid(z: np.ndarray) -> np.ndarray:
    z = np.clip(z, -20.0, 20.0)
    return 1.0 / (1.0 + np.exp(-z))


def bce_loss(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    eps = 1e-7
    p = np.clip(y_pred, eps, 1.0 - eps)
    return float(-np.mean(y_true * np.log(p) + (1.0 - y_true) * np.log(1.0 - p)))


def roc_auc(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    y = y_true.ravel()
    p = y_pred.ravel()
    pos = p[y >= 0.5]
    neg = p[y < 0.5]
    if len(pos) == 0 or len(neg) == 0:
        return 0.5
    # Exact rank-based AUC
    order = np.argsort(p)
    ranks = np.empty_like(order, dtype=np.float64)
    ranks[order] = np.arange(1, len(p) + 1, dtype=np.float64)
    pos_ranks = ranks[y >= 0.5]
    n_pos = len(pos)
    n_neg = len(neg)
    return float((np.sum(pos_ranks) - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg))


class CompactMLP:
    def __init__(self, dims: list[int], seed: int = 42):
        rng = np.random.default_rng(seed)
        self.dims = dims
        self.weights: list[np.ndarray] = []
        self.biases: list[np.ndarray] = []
        for i in range(len(dims) - 1):
            fan_in, fan_out = dims[i], dims[i + 1]
            scale = np.sqrt(2.0 / fan_in) if i < len(dims) - 2 else np.sqrt(1.0 / fan_in)
            self.weights.append(rng.normal(0.0, scale, size=(fan_in, fan_out)))
            self.biases.append(np.zeros((1, fan_out), dtype=np.float64))

        # Adam state
        self.mw = [np.zeros_like(w) for w in self.weights]
        self.vw = [np.zeros_like(w) for w in self.weights]
        self.mb = [np.zeros_like(b) for b in self.biases]
        self.vb = [np.zeros_like(b) for b in self.biases]
        self.t = 0

    def forward(self, x: np.ndarray) -> tuple[list[np.ndarray], list[np.ndarray]]:
        activations = [x]
        pre_acts = []
        h = x
        for i, (w, b) in enumerate(zip(self.weights, self.biases)):
            z = h @ w + b
            pre_acts.append(z)
            if i < len(self.weights) - 1:
                h = np.maximum(0.0, z)
            else:
                h = sigmoid(z)
            activations.append(h)
        return activations, pre_acts

    def predict(self, x: np.ndarray) -> np.ndarray:
        acts, _ = self.forward(x)
        return acts[-1]

    def step(self, x: np.ndarray, y: np.ndarray, lr: float, l2: float) -> float:
        acts, pre_acts = self.forward(x)
        n = x.shape[0]
        pred = acts[-1]
        loss = bce_loss(y, pred)

        # Gradient of BCE + sigmoid wrt last pre-activation z_L is (pred - y) / n
        dz = (pred - y) / n
        grad_w = [None] * len(self.weights)
        grad_b = [None] * len(self.biases)

        for i in range(len(self.weights) - 1, -1, -1):
            grad_w[i] = acts[i].T @ dz + l2 * self.weights[i]
            grad_b[i] = np.sum(dz, axis=0, keepdims=True)
            if i > 0:
                dh = dz @ self.weights[i].T
                dz = dh * (pre_acts[i - 1] > 0.0)

        self.t += 1
        beta1, beta2, eps = 0.9, 0.999, 1e-8
        for i in range(len(self.weights)):
            self.mw[i] = beta1 * self.mw[i] + (1.0 - beta1) * grad_w[i]
            self.vw[i] = beta2 * self.vw[i] + (1.0 - beta2) * (grad_w[i] ** 2)
            mw_hat = self.mw[i] / (1.0 - beta1 ** self.t)
            vw_hat = self.vw[i] / (1.0 - beta2 ** self.t)
            self.weights[i] -= lr * mw_hat / (np.sqrt(vw_hat) + eps)

            self.mb[i] = beta1 * self.mb[i] + (1.0 - beta1) * grad_b[i]
            self.vb[i] = beta2 * self.vb[i] + (1.0 - beta2) * (grad_b[i] ** 2)
            mb_hat = self.mb[i] / (1.0 - beta1 ** self.t)
            vb_hat = self.vb[i] / (1.0 - beta2 ** self.t)
            self.biases[i] -= lr * mb_hat / (np.sqrt(vb_hat) + eps)

        return loss

    def clone_state(self) -> tuple[list[np.ndarray], list[np.ndarray]]:
        return [w.copy() for w in self.weights], [b.copy() for b in self.biases]

    def load_state(self, state: tuple[list[np.ndarray], list[np.ndarray]]) -> None:
        self.weights = [w.copy() for w in state[0]]
        self.biases = [b.copy() for b in state[1]]

    def export_layers(self) -> list[dict]:
        layers = []
        for i, (w, b) in enumerate(zip(self.weights, self.biases)):
            act = "relu" if i < len(self.weights) - 1 else "sigmoid"
            # Export as [out_dim][in_dim] for fast dot-product in JS
            layers.append({
                "w": np.round(w.T, 6).tolist(),
                "b": np.round(b.ravel(), 6).tolist(),
                "activation": act,
            })
        return layers


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Phase-B billiard value network.")
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parent.parent / "data" / "selfplay_dataset.jsonl")
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parent.parent / "models" / "value_net_candidate.json")
    parser.add_argument("--max-samples", type=int, default=200000)
    parser.add_argument("--hidden", type=str, default="48,24")
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--batch-size", type=int, default=128)
    parser.add_argument("--lr", type=float, default=1.5e-3)
    parser.add_argument("--l2", type=float, default=1.5e-3)
    parser.add_argument("--value-weight", type=float, default=4000.0)
    parser.add_argument("--value-blend", type=float, default=0.5)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    X, y = load_dataset(args.data, args.max_samples)
    n_samples, input_dim = X.shape
    rng = np.random.default_rng(args.seed)
    perm = rng.permutation(n_samples)
    X, y = X[perm], y[perm]

    val_size = max(1, int(n_samples * 0.15)) if n_samples >= 10 else 0
    if val_size > 0:
        X_train, y_train = X[:-val_size], y[:-val_size]
        X_val, y_val = X[-val_size:], y[-val_size:]
    else:
        X_train, y_train = X, y
        X_val, y_val = X, y

    mean = np.mean(X_train, axis=0)
    std = np.std(X_train, axis=0)
    std = np.where(std > 1e-6, std, 1.0)

    X_train_n = (X_train - mean) / std
    X_val_n = (X_val - mean) / std

    hidden_dims = [int(h.strip()) for h in args.hidden.split(",") if h.strip()]
    dims = [input_dim] + hidden_dims + [1]

    best_val_loss = float("inf")
    best_model = CompactMLP(dims, seed=args.seed)
    best_state = best_model.clone_state()
    best_epoch = 0

    for seed_offset in (0, 101, 202):
        cand_rng = np.random.default_rng(args.seed + seed_offset)
        cand = CompactMLP(dims, seed=args.seed + seed_offset)
        for epoch in range(1, args.epochs + 1):
            cur_lr = args.lr * (0.6 ** (epoch // 20))
            idx = cand_rng.permutation(len(X_train_n))
            for start in range(0, len(X_train_n), args.batch_size):
                batch_idx = idx[start:start + args.batch_size]
                cand.step(X_train_n[batch_idx], y_train[batch_idx], lr=cur_lr, l2=args.l2)

            val_pred = cand.predict(X_val_n)
            v_loss = bce_loss(y_val, val_pred)
            if v_loss < best_val_loss:
                best_val_loss = v_loss
                best_state = cand.clone_state()
                best_epoch = epoch

    model = best_model
    model.load_state(best_state)
    train_pred = model.predict(X_train_n)
    val_pred = model.predict(X_val_n)
    metrics = {
        "samples": int(n_samples),
        "trainSamples": int(len(X_train_n)),
        "valSamples": int(len(X_val_n)),
        "bestEpoch": int(best_epoch),
        "trainLoss": round(bce_loss(y_train, train_pred), 5),
        "valLoss": round(bce_loss(y_val, val_pred), 5),
        "valAcc": round(float(np.mean((val_pred >= 0.5) == (y_val >= 0.5))), 4),
        "valAuc": round(roc_auc(y_val, val_pred), 4),
    }

    payload = {
        "version": 1,
        "inputDim": int(input_dim),
        "hiddenDims": hidden_dims,
        "valueNetWeight": float(args.value_weight),
        "valueNetBlend": float(args.value_blend),
        "mean": np.round(mean, 6).tolist(),
        "std": np.round(std, 6).tolist(),
        "layers": model.export_layers(),
        "metrics": metrics,
    }

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"out": str(args.out), "metrics": metrics}, indent=2))


if __name__ == "__main__":
    main()
