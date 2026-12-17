import fs from 'node:fs';
import path from 'node:path';

import { RandomForestClassifier } from 'ml-random-forest';

import {
  FEATURE_COUNT,
  FEATURE_NAMES,
  SCALED_INDICES,
  buildModelInput,
  computeInfluenceWeights,
  fitScaler,
  roundTo,
  type ExplainStats,
  type FeatureScaler,
} from './features';
import { toCsv, type TransactionRow } from '../utils/csv';

export interface ConfusionMatrix {
  tn: number;
  fp: number;
  fn: number;
  tp: number;
}

export interface ModelMetrics {
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  auc: number;
  threshold: number;
  confusionMatrix: ConfusionMatrix;
  support: {
    total: number;
    frauds: number;
    legit: number;
  };
  predictedFraud: number;
  trainSize: number;
  testSize: number;
}

export interface DatasetInfo {
  source: string;
  totalRows: number;
  trainRows: number;
  testRows: number;
  frauds: number;
  legit: number;
  fraudShare: number;
}

export interface TrainingSummary {
  algorithm: 'RandomForestClassifier';
  library: 'ml-random-forest';
  nEstimators: number;
  maxFeatures: number;
  seed: number;
  preparedTrainRows: number;
  preparedFraudRows: number;
  preparedLegitRows: number;
  oversampleFactor: number;
  targetFraudRatio: number;
}

export interface ModelMetadata {
  version: number;
  trainedAt: string;
  durationMs: number;
  source: string;
  features: string[];
  dataset: DatasetInfo;
  preprocessing: {
    scaler: 'StandardScaler';
    scaledFeatures: string[];
    balance: 'oversampling+undersampling';
  };
  model: TrainingSummary;
  metrics: ModelMetrics;
  explain: ExplainStats;
  threshold: number;
}

export interface TrainOptions {
  nEstimators?: number;
  trainMaxRows?: number;
  fraudRatio?: number;
  seed?: number;
  testRatio?: number;
  source?: string;
  threshold?: number;
}

export interface TrainingArtifacts {
  modelJson: string;
  scaler: FeatureScaler;
  metadata: ModelMetadata;
}

export interface TrainResult {
  artifacts: TrainingArtifacts;
  metrics: ModelMetrics;
  metadata: ModelMetadata;
}

const DEFAULT_TEST_RATIO = 0.2;
const DEFAULT_THRESHOLD = 0.5;
const DEFAULT_MAX_ROWS = 60_000;
const DEFAULT_FRAUD_RATIO = 0.4;
const MAX_OVERSAMPLE_FACTOR = 25;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1));
    const current = copy[index];
    const other = copy[swapIndex];
    if (current !== undefined && other !== undefined) {
      copy[index] = other;
      copy[swapIndex] = current;
    }
  }
  return copy;
}

function normalRandom(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) {
    u = rng();
  }
  while (v === 0) {
    v = rng();
  }
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function logNormal(rng: () => number, mu: number, sigma: number): number {
  return Math.exp(mu + sigma * normalRandom(rng));
}

/**
 * Синтетический датасет той же структуры, что и creditcard.csv.
 * Нужен только как демо-замена, если пользователь не положил датасет Kaggle.
 */
export function generateSyntheticDataset(
  totalRows = 20_000,
  fraudRate = 0.002,
  seed = 2026,
): Array<Record<string, string | number>> {
  const rng = createRng(seed);
  const fraudCount = Math.max(2, Math.round(totalRows * fraudRate));
  const records: Array<Record<string, string | number>> = [];

  const fraudShifts: Record<string, number> = {
    V1: -2.8,
    V2: 2.3,
    V3: -3.2,
    V4: 2.9,
    V7: -1.7,
    V9: -1.5,
    V10: -3.7,
    V11: 3.1,
    V12: -3.8,
    V14: -4.4,
    V16: 2.0,
    V17: -2.9,
  };

  for (let row = 0; row < totalRows; row += 1) {
    const isFraud = row < fraudCount;
    const record: Record<string, string | number> = {};

    const subtle = isFraud && row % 6 === 0;
    const shiftScale = !isFraud ? 0 : subtle ? 0.35 : 1;

    record.Time = Math.round(rng() * 172_800);
    for (let vIndex = 1; vIndex <= 28; vIndex += 1) {
      const name = `V${vIndex}`;
      const shift = (fraudShifts[name] ?? 0) * shiftScale;
      const value = normalRandom(rng) + shift;
      record[name] = roundTo(value, 6);
    }

    const amount = isFraud
      ? logNormal(rng, 4.8, 0.9) + 20
      : logNormal(rng, 3.2, 1.1);
    record.Amount = roundTo(Math.min(amount, 25_000), 2);
    record.Class = isFraud ? 1 : 0;
    records.push(record);
  }

  records.sort((a, b) => Number(a.Time) - Number(b.Time));
  return records;
}

export function syntheticDatasetToCsv(
  records: Array<Record<string, string | number>>,
): string {
  return toCsv(records, [...FEATURE_NAMES, 'Class']);
}

function stratifiedSplit(
  rows: TransactionRow[],
  testRatio: number,
  rng: () => number,
): { train: TransactionRow[]; test: TransactionRow[] } {
  const frauds = rows.filter((row) => row.actualClass === 1);
  const legit = rows.filter((row) => row.actualClass === 0);

  if (frauds.length < 2 || legit.length < 2) {
    throw new Error(
      'Для обучения нужно минимум 2 мошеннические и 2 легитимные транзакции с колонкой Class.',
    );
  }

  const ratio = Math.min(0.5, Math.max(0.05, testRatio));
  const testFraud = Math.min(frauds.length - 1, Math.max(1, Math.round(frauds.length * ratio)));
  const testLegit = Math.min(legit.length - 1, Math.max(1, Math.round(legit.length * ratio)));

  const shuffledFrauds = shuffle(frauds, rng);
  const shuffledLegit = shuffle(legit, rng);

  const test = [
    ...shuffledFrauds.slice(0, testFraud),
    ...shuffledLegit.slice(0, testLegit),
  ];
  const train = [
    ...shuffledFrauds.slice(testFraud),
    ...shuffledLegit.slice(testLegit),
  ];

  return { train: shuffle(train, rng), test: shuffle(test, rng) };
}

interface BalancedSet {
  rows: TransactionRow[];
  fraudRows: number;
  legitRows: number;
  oversampleFactor: number;
}

function balanceTrainingSet(
  rows: TransactionRow[],
  fraudRatio: number,
  maxRows: number,
  rng: () => number,
): BalancedSet {
  const frauds = rows.filter((row) => row.actualClass === 1);
  const legit = rows.filter((row) => row.actualClass === 0);

  if (frauds.length === 0 || legit.length === 0) {
    throw new Error('В обучающей выборке должны присутствовать оба класса.');
  }

  const ratio = Math.min(0.45, Math.max(0.01, fraudRatio));
  const desiredByRatio = Math.ceil((legit.length * ratio) / (1 - ratio));
  const desiredByCap = Math.floor(maxRows * ratio);
  const targetFraudRows = Math.max(
    frauds.length,
    Math.min(frauds.length * MAX_OVERSAMPLE_FACTOR, desiredByRatio, desiredByCap),
  );

  const balancedFrauds: TransactionRow[] = [...frauds];
  while (balancedFrauds.length < targetFraudRows) {
    const candidate = frauds[Math.floor(rng() * frauds.length)];
    if (candidate) {
      balancedFrauds.push(candidate);
    }
  }

  const negativeBudget = Math.max(
    50,
    Math.min(
      legit.length,
      Math.ceil((targetFraudRows * (1 - ratio)) / ratio),
      Math.max(50, maxRows - balancedFrauds.length),
    ),
  );
  const balancedLegit = shuffle(legit, rng).slice(0, negativeBudget);

  let combined = shuffle([...balancedFrauds, ...balancedLegit], rng);
  if (combined.length > maxRows) {
    combined = combined.slice(0, maxRows);
  }

  const preparedFraud = combined.reduce(
    (sum, row) => sum + (row.actualClass === 1 ? 1 : 0),
    0,
  );

  return {
    rows: combined,
    fraudRows: preparedFraud,
    legitRows: combined.length - preparedFraud,
    oversampleFactor: Number((balancedFrauds.length / frauds.length).toFixed(2)),
  };
}

function calculateAuc(probabilities: number[], labels: number[]): number {
  const positives = labels.reduce((sum, label) => sum + (label === 1 ? 1 : 0), 0);
  const negatives = labels.length - positives;
  if (positives === 0 || negatives === 0) {
    return 0.5;
  }

  const pairs = probabilities
    .map((probability, index) => ({ probability, label: labels[index] ?? 0 }))
    .sort((a, b) => b.probability - a.probability);

  let rank = 1;
  let positiveRankSum = 0;
  let index = 0;

  while (index < pairs.length) {
    let end = index;
    while (
      end + 1 < pairs.length &&
      pairs[end + 1]?.probability === pairs[index]?.probability
    ) {
      end += 1;
    }
    const averageRank = (rank + (rank + (end - index))) / 2;
    for (let tie = index; tie <= end; tie += 1) {
      if (pairs[tie]?.label === 1) {
        positiveRankSum += averageRank;
      }
    }
    rank += end - index + 1;
    index = end + 1;
  }

  const uStatistic = positiveRankSum - (positives * (positives + 1)) / 2;
  return 1 - uStatistic / (positives * negatives);
}

function calculateMetrics(
  probabilities: number[],
  labels: number[],
  threshold: number,
  trainSize: number,
): ModelMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  for (let index = 0; index < labels.length; index += 1) {
    const label = labels[index] ?? 0;
    const predicted = (probabilities[index] ?? 0) >= threshold ? 1 : 0;
    if (label === 1 && predicted === 1) {
      tp += 1;
    } else if (label === 0 && predicted === 1) {
      fp += 1;
    } else if (label === 0 && predicted === 0) {
      tn += 1;
    } else {
      fn += 1;
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const total = labels.length;
  const frauds = tp + fn;

  return {
    precision: roundTo(precision, 6),
    recall: roundTo(recall, 6),
    f1: roundTo(f1, 6),
    accuracy: total > 0 ? roundTo((tp + tn) / total, 6) : 0,
    auc: roundTo(calculateAuc(probabilities, labels), 6),
    threshold,
    confusionMatrix: { tn, fp, fn, tp },
    support: {
      total,
      frauds,
      legit: total - frauds,
    },
    predictedFraud: tp + fp,
    trainSize,
    testSize: total,
  };
}

function writeJsonAtomic(filePath: string, payload: unknown, pretty = false): void {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  const content = pretty ? JSON.stringify(payload, null, 2) : JSON.stringify(payload);
  fs.writeFileSync(temporaryPath, content, 'utf8');
  fs.renameSync(temporaryPath, filePath);
}

export function saveModelArtifacts(
  artifacts: TrainingArtifacts,
  modelsDir: string,
): void {
  fs.mkdirSync(modelsDir, { recursive: true });
  writeJsonAtomic(path.join(modelsDir, 'model.json'), JSON.parse(artifacts.modelJson));
  writeJsonAtomic(path.join(modelsDir, 'scaler.json'), artifacts.scaler, true);
  writeJsonAtomic(path.join(modelsDir, 'metadata.json'), artifacts.metadata, true);
}

export function trainModelFromRows(
  rows: TransactionRow[],
  options: TrainOptions = {},
): TrainResult {
  const startedAt = Date.now();
  const source = options.source ?? 'upload';
  const threshold =
    options.threshold !== undefined && Number.isFinite(options.threshold)
      ? Math.min(0.95, Math.max(0.05, options.threshold))
      : DEFAULT_THRESHOLD;
  const nEstimators = Math.max(1, options.nEstimators ?? 100);
  const maxRows = Math.max(50, options.trainMaxRows ?? DEFAULT_MAX_ROWS);
  const fraudRatio = Math.min(0.45, Math.max(0.01, options.fraudRatio ?? DEFAULT_FRAUD_RATIO));
  const seed = options.seed ?? 42;
  const rng = createRng(seed);

  const labeledRows = rows.filter((row) => row.actualClass === 1 || row.actualClass === 0);
  if (labeledRows.length < 10) {
    throw new Error(
      'Недостаточно строк с корректной колонкой Class. Нужно минимум 10 размеченных транзакций.',
    );
  }

  const { train, test } = stratifiedSplit(
    labeledRows,
    options.testRatio ?? DEFAULT_TEST_RATIO,
    rng,
  );

  const rawTrainMatrix = train.map((row) => [...row.features]);
  const scaler = fitScaler(rawTrainMatrix);
  const balanced = balanceTrainingSet(train, fraudRatio, maxRows, rng);

  const trainX = balanced.rows.map((row) =>
    buildModelInput({ time: row.time, amount: row.amount, features: row.features }, scaler),
  );
  const trainY = balanced.rows.map((row) => row.actualClass ?? 0);

  const classifier = new RandomForestClassifier({
    seed,
    nEstimators,
    maxFeatures: 0.5,
    replacement: true,
    useSampleBagging: true,
    noOOB: true,
    treeOptions: {
      minNumSamples: 2,
      maxDepth: 24,
    },
  });

  classifier.train(trainX, trainY);

  const testX = test.map((row) =>
    buildModelInput({ time: row.time, amount: row.amount, features: row.features }, scaler),
  );
  const testY = test.map((row) => row.actualClass ?? 0);
  const testProbabilities = classifier.predictProbability(testX, 1);

  const metrics = calculateMetrics(testProbabilities, testY, threshold, balanced.rows.length);

  const trainLabels = train.map((row) => row.actualClass ?? 0);
  const weights = computeInfluenceWeights(
    rawTrainMatrix,
    trainLabels,
    { means: scaler.means, stds: scaler.stds },
  );

  const datasetInfo: DatasetInfo = {
    source,
    totalRows: labeledRows.length,
    trainRows: train.length,
    testRows: test.length,
    frauds: labeledRows.reduce((sum, row) => sum + (row.actualClass === 1 ? 1 : 0), 0),
    legit: labeledRows.reduce((sum, row) => sum + (row.actualClass === 0 ? 1 : 0), 0),
    fraudShare: roundTo(
      labeledRows.reduce((sum, row) => sum + (row.actualClass === 1 ? 1 : 0), 0) /
        labeledRows.length,
      6,
    ),
  };

  const metadata: ModelMetadata = {
    version: 1,
    trainedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    source,
    features: [...FEATURE_NAMES],
    dataset: datasetInfo,
    preprocessing: {
      scaler: 'StandardScaler',
      scaledFeatures: SCALED_INDICES.map((index) => FEATURE_NAMES[index] ?? String(index)),
      balance: 'oversampling+undersampling',
    },
    model: {
      algorithm: 'RandomForestClassifier',
      library: 'ml-random-forest',
      nEstimators,
      maxFeatures: 0.5,
      seed,
      preparedTrainRows: balanced.rows.length,
      preparedFraudRows: balanced.fraudRows,
      preparedLegitRows: balanced.legitRows,
      oversampleFactor: balanced.oversampleFactor,
      targetFraudRatio: fraudRatio,
    },
    metrics,
    explain: {
      means: scaler.means,
      stds: scaler.stds,
      weights: weights.map((weight) => roundTo(weight, 8)),
    },
    threshold,
  };

  const modelJson = JSON.stringify(classifier.toJSON());

  return {
    artifacts: { modelJson, scaler, metadata },
    metrics,
    metadata,
  };
}

export function describeConfusionMatrix(matrix: ConfusionMatrix): string {
  return [
    `TN=${matrix.tn}`,
    `FP=${matrix.fp}`,
    `FN=${matrix.fn}`,
    `TP=${matrix.tp}`,
  ].join(' | ');
}

export function datasetCsvHeader(): string[] {
  return [...FEATURE_NAMES, 'Class'];
}

export function ensureFeatureVectorLength(features: number[]): boolean {
  return features.length === FEATURE_COUNT;
}
