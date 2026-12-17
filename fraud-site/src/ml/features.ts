/**
 * Признаки датасета кредитных транзакций (Kaggle Credit Card Fraud Detection).
 * Порядок колонок строго фиксирован и используется моделью.
 */
export const FEATURE_NAMES: readonly string[] = [
  'Time',
  ...Array.from({ length: 28 }, (_unused, index) => `V${index + 1}`),
  'Amount',
];

export const TARGET_NAME = 'Class';
export const FEATURE_COUNT = FEATURE_NAMES.length;
export const TIME_INDEX = 0;
export const AMOUNT_INDEX = FEATURE_COUNT - 1;
export const SCALED_INDICES: readonly number[] = [TIME_INDEX, AMOUNT_INDEX];

export interface FeatureScaler {
  featureNames: string[];
  /** Индексы признаков, к которым применяется StandardScaler (Time и Amount). */
  scaledIndices: number[];
  means: number[];
  stds: number[];
}

export interface FeatureStats {
  means: number[];
  stds: number[];
}

export interface ExplainStats extends FeatureStats {
  /** Направление связи признака с мошенничеством (point-biserial correlation). */
  weights: number[];
}

export interface FeatureInfluence {
  name: string;
  value: number;
  zScore: number;
  contribution: number;
  /** Доля влияния среди топ-N признаков, 0–100. */
  share: number;
  direction: 'risk' | 'safe';
}

export interface TransactionFeatures {
  time: number;
  amount: number;
  features: number[];
}

const EPSILON = 1e-9;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** StandardScaler: среднее и стандартное отклонение по каждому признаку. */
export function fitScaler(matrix: number[][]): FeatureScaler {
  if (matrix.length === 0) {
    throw new Error('Невозможно рассчитать scaler: пустая выборка.');
  }

  const means = new Array<number>(FEATURE_COUNT).fill(0);
  const stds = new Array<number>(FEATURE_COUNT).fill(0);

  for (const row of matrix) {
    if (row.length !== FEATURE_COUNT) {
      throw new Error(`Ожидалось ${FEATURE_COUNT} признаков, получено ${row.length}.`);
    }
    for (let index = 0; index < FEATURE_COUNT; index += 1) {
      const value = row[index];
      if (value === undefined || !Number.isFinite(value)) {
        throw new Error(`Некорректное значение признака ${FEATURE_NAMES[index] ?? index}.`);
      }
      means[index] = (means[index] ?? 0) + value;
    }
  }

  for (let index = 0; index < FEATURE_COUNT; index += 1) {
    means[index] = (means[index] ?? 0) / matrix.length;
  }

  for (const row of matrix) {
    for (let index = 0; index < FEATURE_COUNT; index += 1) {
      const value = row[index] ?? 0;
      const mean = means[index] ?? 0;
      const delta = value - mean;
      stds[index] = (stds[index] ?? 0) + delta * delta;
    }
  }

  for (let index = 0; index < FEATURE_COUNT; index += 1) {
    const variance = (stds[index] ?? 0) / matrix.length;
    const std = Math.sqrt(variance);
    stds[index] = std > EPSILON ? std : 1;
  }

  return {
    featureNames: [...FEATURE_NAMES],
    scaledIndices: [...SCALED_INDICES],
    means,
    stds,
  };
}

/** Нормализует Time и Amount, остальные признаки (V1–V28) остаются как есть. */
export function buildModelInput(row: TransactionFeatures, scaler: FeatureScaler): number[] {
  const input = [...row.features];
  for (const index of scaler.scaledIndices) {
    const mean = scaler.means[index] ?? 0;
    const std = scaler.stds[index] ?? 1;
    const value = input[index];
    if (value === undefined) {
      throw new Error(`Отсутствует признак с индексом ${index}.`);
    }
    input[index] = (value - mean) / (std > EPSILON ? std : 1);
  }
  return input;
}

/** Стандартизация всех признаков — используется для объяснения вклада. */
export function scaleAllFeatures(features: number[], stats: FeatureStats): number[] {
  return features.map((value, index) => {
    const mean = stats.means[index] ?? 0;
    const std = stats.stds[index] ?? 1;
    return (value - mean) / (std > EPSILON ? std : 1);
  });
}

/**
 * Эвристическое объяснение: вес признака (корреляция с классом мошенничества)
 * умножается на его z-score конкретной транзакции.
 */
export function explainTransaction(
  features: number[],
  stats: ExplainStats,
  topN = 3,
): FeatureInfluence[] {
  const zScores = scaleAllFeatures(features, stats);
  const contributions = zScores.map((z, index) => {
    const weight = stats.weights[index] ?? 0;
    return weight * z;
  });

  const indices = contributions
    .map((_value, index) => index)
    .sort((a, b) => Math.abs(contributions[b] ?? 0) - Math.abs(contributions[a] ?? 0))
    .slice(0, Math.max(1, topN));

  const total = indices.reduce((sum, index) => sum + Math.abs(contributions[index] ?? 0), 0);

  return indices.map((index) => {
    const contribution = contributions[index] ?? 0;
    return {
      name: FEATURE_NAMES[index] ?? `F${index}`,
      value: features[index] ?? 0,
      zScore: zScores[index] ?? 0,
      contribution,
      share: total > EPSILON ? (Math.abs(contribution) / total) * 100 : 100 / indices.length,
      direction: contribution >= 0 ? 'risk' : 'safe',
    };
  });
}

/** Точечно-биссериальная корреляция каждого признака с целевой переменной. */
export function computeInfluenceWeights(
  rows: number[][],
  labels: number[],
  stats: FeatureStats,
): number[] {
  if (rows.length === 0 || rows.length !== labels.length) {
    return new Array<number>(FEATURE_COUNT).fill(0);
  }

  const fraudCount = labels.reduce((sum, label) => sum + (label === 1 ? 1 : 0), 0);
  if (fraudCount === 0 || fraudCount === labels.length) {
    return new Array<number>(FEATURE_COUNT).fill(0);
  }

  const share = fraudCount / labels.length;
  const weights = new Array<number>(FEATURE_COUNT).fill(0);

  for (let index = 0; index < FEATURE_COUNT; index += 1) {
    let fraudSum = 0;
    let legitSum = 0;
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const value = rows[rowIndex]?.[index] ?? 0;
      if (labels[rowIndex] === 1) {
        fraudSum += value;
      } else {
        legitSum += value;
      }
    }
    const legitCount = labels.length - fraudCount;
    const meanFraud = fraudSum / fraudCount;
    const meanLegit = legitSum / legitCount;
    const std = stats.stds[index] ?? 1;
    const correlation = ((meanFraud - meanLegit) / (std > EPSILON ? std : 1)) *
      Math.sqrt(share * (1 - share));
    weights[index] = Number.isFinite(correlation) ? correlation : 0;
  }

  return weights;
}

export function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}

export function roundTo(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
