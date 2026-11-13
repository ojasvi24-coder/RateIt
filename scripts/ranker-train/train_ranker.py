"""
Trains a lightweight pairwise ranker over the real feature vectors dumped by
scripts/dump-ranker-features.ts (data/eval/ranker-training-data.json), and compares it
against the existing weighted baseline (lib/matching/index.ts's own priorityMatchScore,
the first feature) on a held-out split.

Writes data/eval/ranker-eval-results.json always, reporting the comparison honestly.
Only writes lib/ranking/rankerWeights.json (the one artifact Node ever reads, via
lib/ranking/rankerGate.ts) when the learned ranker beats the baseline by a real margin on
the held-out split; otherwise the baseline stays the only thing in effect at runtime, per
the brief's own stated fallback rule.

No ML dependency ever enters the deployed app: this script and its venv are a one-off
local tool, same pattern as scripts/kaggle-sales-import/.

Usage:
    cd scripts/ranker-train
    .venv\\Scripts\\python.exe train_ranker.py
"""

import json
import os
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression

SEED = 42
TEST_FRACTION = 0.2
# The learned ranker must beat the baseline by at least this many percentage points of
# held-out pairwise accuracy to be activated; a smaller edge is not worth the added
# complexity of a second ranking path for a model trained on a few dozen hand-labeled
# pairs, where some of that edge is plausibly noise.
ACTIVATION_MARGIN = 0.05

ROOT = Path(__file__).resolve().parents[2]
TRAINING_DATA_PATH = ROOT / "data" / "eval" / "ranker-training-data.json"
EVAL_RESULTS_PATH = ROOT / "data" / "eval" / "ranker-eval-results.json"
WEIGHTS_PATH = ROOT / "lib" / "ranking" / "rankerWeights.json"


def grouped_split(rows, seed, test_fraction):
    """Groups pairs that share a product (via union-find) so the same real product never
    appears in both train and test, then assigns whole groups to the test split by a
    shuffled order until roughly test_fraction of pairs are covered."""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    for row in rows:
        union(row["productIdA"], row["productIdB"])

    groups = {}
    for i, row in enumerate(rows):
        root = find(row["productIdA"])
        groups.setdefault(root, []).append(i)

    group_ids = list(groups.keys())
    rng = np.random.RandomState(seed)
    rng.shuffle(group_ids)

    test_indices = set()
    target = int(len(rows) * test_fraction)
    for gid in group_ids:
        if len(test_indices) >= target:
            break
        test_indices.update(groups[gid])

    train_rows = [r for i, r in enumerate(rows) if i not in test_indices]
    test_rows = [r for i, r in enumerate(rows) if i in test_indices]
    return train_rows, test_rows


def baseline_accuracy(rows):
    """Today's actual behavior: prefer whichever product has the higher raw
    priorityMatchScore (feature index 0), lib/matching/index.ts's own score. A tie in that
    score counts as a miss (half credit), never guessed as a win."""
    if not rows:
        return None
    correct = 0.0
    for row in rows:
        score_a, score_b = row["featuresA"][0], row["featuresB"][0]
        predicted = "A" if score_a > score_b else "B" if score_b > score_a else "tie"
        if predicted == row["preferred"]:
            correct += 1
        elif predicted == "tie":
            correct += 0.5
    return correct / len(rows)


def main():
    with open(TRAINING_DATA_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    feature_order = data["featureOrder"]
    all_rows = data["rows"]

    decisive_rows = [r for r in all_rows if r["preferred"] in ("A", "B")]
    tie_count = len(all_rows) - len(decisive_rows)
    print(f"Loaded {len(all_rows)} pairs ({tie_count} ties, excluded from training/eval).")

    train_rows, test_rows = grouped_split(decisive_rows, SEED, TEST_FRACTION)
    print(f"Grouped split (seed={SEED}): {len(train_rows)} train, {len(test_rows)} test pairs.")

    # Augment training with the mirrored direction (B-A, flipped label) so the model does
    # not learn a spurious bias toward whichever side a pair happened to list first.
    X_train, y_train = [], []
    for row in train_rows:
        a, b = np.array(row["featuresA"]), np.array(row["featuresB"])
        label = 1 if row["preferred"] == "A" else 0
        X_train.append(a - b)
        y_train.append(label)
        X_train.append(b - a)
        y_train.append(1 - label)

    model = LogisticRegression(random_state=SEED)
    model.fit(np.array(X_train), np.array(y_train))

    correct = 0.0
    for row in test_rows:
        a, b = np.array(row["featuresA"]), np.array(row["featuresB"])
        pred = model.predict(np.array([a - b]))[0]
        predicted = "A" if pred == 1 else "B"
        if predicted == row["preferred"]:
            correct += 1
    learned_acc = correct / len(test_rows) if test_rows else None

    baseline_acc = baseline_accuracy(test_rows)

    print(f"Baseline held-out pairwise accuracy: {baseline_acc}")
    print(f"Learned ranker held-out pairwise accuracy: {learned_acc}")

    active = (
        learned_acc is not None
        and baseline_acc is not None
        and learned_acc >= baseline_acc + ACTIVATION_MARGIN
    )
    print(f"Activation decision: {'ACTIVE' if active else 'baseline stays active'} "
          f"(margin required: {ACTIVATION_MARGIN})")

    EVAL_RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(EVAL_RESULTS_PATH, "w", encoding="utf-8") as f:
        json.dump(
            {
                "seed": SEED,
                "testFraction": TEST_FRACTION,
                "activationMargin": ACTIVATION_MARGIN,
                "totalPairs": len(all_rows),
                "tiePairs": tie_count,
                "trainPairs": len(train_rows),
                "testPairs": len(test_rows),
                "baselineAccuracy": baseline_acc,
                "learnedAccuracy": learned_acc,
                "active": active,
            },
            f,
            indent=2,
        )
    print(f"Wrote {EVAL_RESULTS_PATH}")

    if active:
        coefficients = dict(zip(feature_order, model.coef_[0].tolist()))
        WEIGHTS_PATH.parent.mkdir(parents=True, exist_ok=True)
        with open(WEIGHTS_PATH, "w", encoding="utf-8") as f:
            json.dump({"featureOrder": feature_order, "coefficients": coefficients,
                       "intercept": model.intercept_[0]}, f, indent=2)
        print(f"Wrote {WEIGHTS_PATH} (ranker is active)")
    elif WEIGHTS_PATH.exists():
        os.remove(WEIGHTS_PATH)
        print(f"Removed stale {WEIGHTS_PATH} (ranker is not active)")
    else:
        print(f"{WEIGHTS_PATH} not written (ranker is not active)")


if __name__ == "__main__":
    main()
