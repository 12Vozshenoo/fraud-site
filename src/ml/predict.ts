import fs from 'node:fs';
import path from 'node:path';

import { RandomForestClassifier } from 'ml-random-forest';

import {
  FEATURE_COUNT,
  buildModelInput,
  explainTransaction,
  roundTo,
  type FeatureInfluence,
  type FeatureScaler,
} from './features';
import type { DatasetInfo, ModelMetadata, ModelMetrics } from './train';
import type { TransactionRow } from '../utils/csv';

export class ModelNotReadyError extends Error {
  public readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = 'ModelNotReadyError';
  }
}

export interface ScoredTransaction {
  index: number;
  time: number;
  amount: number;
  probability: number;
  prediction: 0 | 1;
  actualClass: 0 | 1 | null;
  topFeatures: FeatureInfluence[];
}

export interface ModelStatus {
  modelReady: boolean;
  loadedAt: string | null;
  trainedAt: string | null;
  source: string | null;
  metrics: ModelMetrics | null;
  dataset: DatasetInfo | null;
  features: string[] | null;
  nEstimators: number | null;
  error: string | null;
}

interface StoredFiles {
  modelPath: string;
  scalerPath: string;
  metadataPath: string;
}

const PREDICT_CHUNK_SIZE = 2500;

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

export class ModelService {
  private readonly files: StoredFiles;
  private classifier: RandomForestClassifier | null = null;
  private scaler: FeatureScaler | null = null;
  private metadata: ModelMetadata | null = null;
  private loadedAt: string | null = null;
  private loadError: string | null = null;

  constructor(modelsDir: string) {
    this.files = {
      modelPath: path.join(modelsDir, 'model.json'),
      scalerPath: path.join(modelsDir, 'scaler.json'),
      metadataPath: path.join(modelsDir, 'metadata.json'),
    };
  }

  load(force = false): ModelStatus {
    if (this.classifier && !force) {
      return this.getStatus();
    }

    this.classifier = null;
    this.scaler = null;
    this.metadata = null;
    this.loadedAt = null;
    this.loadError = null;

    try {
      for (const filePath of Object.values(this.files)) {
        if (!fs.existsSync(filePath)) {
          throw new Error(
            `Файл модели не найден: ${path.basename(filePath)}. Выполните «npm run train».`,
          );
        }
      }

      const metadata = readJson<ModelMetadata>(this.files.metadataPath);
      const scaler = readJson<FeatureScaler>(this.files.scalerPath);
      const rawModel = readJson<{ name?: string }>(this.files.modelPath);

      if (!Array.isArray(metadata.features) || metadata.features.length !== FEATURE_COUNT) {
        throw new Error('Повреждён metadata.json: неверный список признаков.');
      }
      if (!Array.isArray(scaler.means) || !Array.isArray(scaler.stds)) {
        throw new Error('Повреждён scaler.json: отсутствуют mean/std.');
      }
      if (scaler.means.length !== FEATURE_COUNT || scaler.stds.length !== FEATURE_COUNT) {
        throw new Error('Повреждён scaler.json: неверная размерность.');
      }

      const classifier = RandomForestClassifier.load(
        rawModel as Parameters<typeof RandomForestClassifier.load>[0],
      );

      this.classifier = classifier;
      this.scaler = scaler;
      this.metadata = metadata;
      this.loadedAt = new Date().toISOString();
      return this.getStatus();
    } catch (error) {
      this.loadError = error instanceof Error ? error.message : 'Неизвестная ошибка загрузки модели.';
      return this.getStatus();
    }
  }

  getStatus(): ModelStatus {
    if (!this.classifier && !this.loadError) {
      return this.load();
    }

    return {
      modelReady: Boolean(this.classifier && this.scaler && this.metadata),
      loadedAt: this.loadedAt,
      trainedAt: this.metadata?.trainedAt ?? null,
      source: this.metadata?.source ?? null,
      metrics: this.metadata?.metrics ?? null,
      dataset: this.metadata?.dataset ?? null,
      features: this.metadata?.features ?? null,
      nEstimators: this.metadata?.model.nEstimators ?? null,
      error: this.loadError,
    };
  }

  getMetadata(): ModelMetadata {
    this.ensureReady();
    if (!this.metadata) {
      throw new ModelNotReadyError('Модель не загружена.');
    }
    return this.metadata;
  }

  private ensureReady(): void {
    if (!this.classifier || !this.scaler || !this.metadata) {
      this.load();
    }
    if (!this.classifier || !this.scaler || !this.metadata) {
      throw new ModelNotReadyError(
        this.loadError ?? 'Модель не обучена. Выполните «npm run train» или загрузите CSV с Class.',
      );
    }
  }

  /** Возвращает вероятность мошенничества для каждой транзакции. */
  predictProbabilities(rows: TransactionRow[]): number[] {
    this.ensureReady();
    const classifier = this.classifier;
    const scaler = this.scaler;
    if (!classifier || !scaler) {
      throw new ModelNotReadyError('Модель не загружена.');
    }

    const probabilities: number[] = new Array<number>(rows.length).fill(0);

    for (let start = 0; start < rows.length; start += PREDICT_CHUNK_SIZE) {
      const chunk = rows.slice(start, start + PREDICT_CHUNK_SIZE);
      const matrix = chunk.map((row) =>
        buildModelInput({ time: row.time, amount: row.amount, features: row.features }, scaler),
      );
      const chunkProbabilities = classifier.predictProbability(matrix, 1);
      for (let index = 0; index < chunkProbabilities.length; index += 1) {
        probabilities[start + index] = chunkProbabilities[index] ?? 0;
      }
    }

    return probabilities;
  }

  buildScoredTransaction(
    row: TransactionRow,
    probability: number,
    threshold: number,
  ): ScoredTransaction {
    const metadata = this.getMetadata();
    const safeProbability = Math.min(1, Math.max(0, probability));
    return {
      index: row.index,
      time: row.time,
      amount: roundTo(row.amount, 2),
      probability: roundTo(safeProbability, 6),
      prediction: safeProbability >= threshold ? 1 : 0,
      actualClass: row.actualClass,
      topFeatures: explainTransaction(row.features, metadata.explain, 3),
    };
  }

  scoreRows(rows: TransactionRow[], threshold: number): ScoredTransaction[] {
    const probabilities = this.predictProbabilities(rows);
    return rows.map((row, index) =>
      this.buildScoredTransaction(row, probabilities[index] ?? 0, threshold),
    );
  }
}
