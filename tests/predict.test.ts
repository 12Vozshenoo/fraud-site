import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  FEATURE_NAMES,
  TARGET_NAME,
  buildModelInput,
  explainTransaction,
  fitScaler,
} from '../src/ml/features';
import { ModelService } from '../src/ml/predict';
import {
  generateSyntheticDataset,
  saveModelArtifacts,
  syntheticDatasetToCsv,
  trainModelFromRows,
  type TrainResult,
} from '../src/ml/train';
import {
  CsvValidationError,
  extractTransactions,
  parseCsvBuffer,
  type TransactionRow,
} from '../src/utils/csv';
import { buildPdfReport } from '../src/utils/pdf';

const MODEL_FEATURES = [...FEATURE_NAMES, TARGET_NAME];

function makeRow(values: number[], actualClass: 0 | 1 | null = null): TransactionRow {
  return {
    index: 1,
    time: values[0] ?? 0,
    amount: values[values.length - 1] ?? 0,
    features: values,
    actualClass,
  };
}

describe('features', () => {
  it('contains the Kaggle feature set in the correct order', () => {
    expect(FEATURE_NAMES).toHaveLength(30);
    expect(FEATURE_NAMES[0]).toBe('Time');
    expect(FEATURE_NAMES[1]).toBe('V1');
    expect(FEATURE_NAMES[28]).toBe('V28');
    expect(FEATURE_NAMES[29]).toBe('Amount');
  });

  it('standardises only Time and Amount', () => {
    const rows = [
      makeRow([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 10]),
      makeRow([10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30]),
      makeRow([20, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 50]),
    ];
    const scaler = fitScaler(rows.map((row) => row.features));
    const input = buildModelInput(rows[0] as TransactionRow, scaler);

    expect(input[0]).toBeCloseTo(-1.2247, 3);
    expect(input[29]).toBeCloseTo(-1.2247, 3);
    expect(input[1]).toBe(1);
    expect(input[28]).toBe(28);
    expect(scaler.scaledIndices).toEqual([0, 29]);
  });

  it('returns three ranked explainability features with normalised shares', () => {
    const values = FEATURE_NAMES.map((_name, index) => (index === 14 ? -6 : 0));
    const stats = {
      means: new Array<number>(30).fill(0),
      stds: new Array<number>(30).fill(1),
      weights: FEATURE_NAMES.map((_name, index) => (index === 14 ? -0.5 : 0.1)),
    };
    const features = explainTransaction(values, stats, 3);

    expect(features).toHaveLength(3);
    expect(features[0]?.name).toBe('V14');
    const total = features.reduce((sum, item) => sum + item.share, 0);
    expect(total).toBeCloseTo(100, 6);
    expect(features[0]?.share).toBeGreaterThan(0);
  });
});

describe('CSV parsing', () => {
  it('rejects files without required columns', () => {
    const buffer = Buffer.from('Time,V1,Amount\n0,1,2\n');
    expect(() => parseCsvBuffer(buffer, FEATURE_NAMES)).toThrow(CsvValidationError);
  });

  it('rejects an empty file', () => {
    expect(() => parseCsvBuffer(Buffer.alloc(0), FEATURE_NAMES)).toThrow(/пуст/i);
  });

  it('skips rows with non-numeric values and counts them', () => {
    const header = [...FEATURE_NAMES, TARGET_NAME].join(',');
    const valid = FEATURE_NAMES.map((name) => (name === 'Time' ? '12' : name === 'Amount' ? '99.5' : '0.1')).join(',');
    const buffer = Buffer.from(`${header}\n${valid},0\n${valid.replace('99.5', 'abc')},1\n`, 'utf8');
    const parsed = parseCsvBuffer(buffer, MODEL_FEATURES);
    const extracted = extractTransactions(parsed.records, { requireTarget: true });

    expect(extracted.rows).toHaveLength(1);
    expect(extracted.skipped.nonNumeric).toBe(1);
    expect(extracted.skipped.total).toBe(1);
  });

  it('supports semicolon-separated CSV', () => {
    const header = [...FEATURE_NAMES, TARGET_NAME].join(';');
    const values = FEATURE_NAMES.map((name) => (name === 'Time' ? '12' : name === 'Amount' ? '99.5' : '0.1'));
    const buffer = Buffer.from(`${header}\n${values.join(';')};0\n`, 'utf8');
    const parsed = parseCsvBuffer(buffer, MODEL_FEATURES);
    const extracted = extractTransactions(parsed.records, { requireTarget: true });

    expect(parsed.delimiter).toBe(';');
    expect(extracted.rows).toHaveLength(1);
    expect(extracted.rows[0]?.time).toBe(12);
    expect(extracted.rows[0]?.amount).toBe(99.5);
  });
});

describe('training, persistence and prediction', () => {
  let tempDir = '';
  let result: TrainResult;
  let service: ModelService;
  let rows: TransactionRow[];

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techline-fraud-'));
    const records = generateSyntheticDataset(1200, 0.04, 7);
    const buffer = Buffer.from(syntheticDatasetToCsv(records), 'utf8');
    const parsed = parseCsvBuffer(buffer, MODEL_FEATURES);
    const extracted = extractTransactions(parsed.records, { requireTarget: true });
    rows = extracted.rows;

    result = trainModelFromRows(rows, {
      nEstimators: 16,
      trainMaxRows: 3000,
      fraudRatio: 0.4,
      seed: 7,
      source: 'test',
      threshold: 0.5,
    });
    saveModelArtifacts(result.artifacts, tempDir);
    service = new ModelService(tempDir);
    service.load();
  });

  afterAll(() => {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('trains a model and produces valid metrics', () => {
    expect(result.metadata.features).toEqual([...FEATURE_NAMES]);
    expect(result.metrics.support.frauds).toBeGreaterThan(0);
    expect(result.metrics.precision).toBeGreaterThanOrEqual(0);
    expect(result.metrics.precision).toBeLessThanOrEqual(1);
    expect(result.metrics.recall).toBeGreaterThanOrEqual(0);
    expect(result.metrics.recall).toBeLessThanOrEqual(1);
    expect(result.metrics.f1).toBeGreaterThanOrEqual(0);
    expect(result.metrics.auc).toBeGreaterThan(0.5);
    expect(
      result.metrics.support.total -
        (result.metrics.confusionMatrix.tn +
          result.metrics.confusionMatrix.fp +
          result.metrics.confusionMatrix.fn +
          result.metrics.confusionMatrix.tp),
    ).toBe(0);
  });

  it('persists model, scaler and metadata files', () => {
    expect(fs.existsSync(path.join(tempDir, 'model.json'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'scaler.json'))).toBe(true);
    expect(fs.existsSync(path.join(tempDir, 'metadata.json'))).toBe(true);
    expect(fs.statSync(path.join(tempDir, 'model.json')).size).toBeGreaterThan(100);
  });

  it('loads the model and scores transactions with probabilities in [0, 1]', () => {
    const status = service.getStatus();
    expect(status.modelReady).toBe(true);
    expect(status.error).toBeNull();

    const scored = service.scoreRows(rows.slice(0, 25), 0.5);
    expect(scored).toHaveLength(25);
    scored.forEach((row) => {
      expect(row.probability).toBeGreaterThanOrEqual(0);
      expect(row.probability).toBeLessThanOrEqual(1);
      expect(row.prediction === 0 || row.prediction === 1).toBe(true);
      expect(row.topFeatures).toHaveLength(3);
    });
  });

  it('reports model as unavailable in an empty directory', () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techline-empty-'));
    try {
      const emptyService = new ModelService(emptyDir);
      const status = emptyService.load();
      expect(status.modelReady).toBe(false);
      expect(status.error).toMatch(/model\.json/i);
      expect(() => emptyService.predictProbabilities(rows.slice(0, 2))).toThrow();
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('builds a PDF report with Cyrillic support', async () => {
    const pdf = await buildPdfReport({
      fileName: 'synthetic_creditcard.csv',
      generatedAt: new Date().toISOString(),
      threshold: 0.5,
      summary: {
        total: 1200,
        fraudCount: 48,
        fraudShare: 0.04,
        amountAtRisk: 12_345,
        totalAmount: 98_765,
      },
      rows: rows.slice(0, 10).map((row) => ({
        index: row.index,
        time: row.time,
        amount: row.amount,
        probability: 0.9,
        prediction: 1,
        actualClass: row.actualClass,
      })),
      business: {
        reviewCost: 250,
        recoveryRate: 0.7,
        saved: 8_641,
        reviewTotal: 48_000,
        netSaving: -39_359,
      },
      model: {
        trainedAt: result.metadata.trainedAt,
        source: 'test',
        nEstimators: result.metadata.model.nEstimators,
        metrics: result.metrics,
      },
    });

    expect(pdf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(5000);
  }, 30_000);
});
