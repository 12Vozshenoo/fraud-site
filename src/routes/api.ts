import path from 'node:path';

import express, {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';

import { config } from '../config';
import { FEATURE_NAMES, TARGET_NAME, roundTo } from '../ml/features';
import { ModelService, type ScoredTransaction } from '../ml/predict';
import { trainModelFromRows, saveModelArtifacts } from '../ml/train';
import {
  CsvValidationError,
  extractTransactions,
  parseCsvBuffer,
  type SkippedRows,
  type TransactionRow,
} from '../utils/csv';
import { ApiError } from '../utils/errors';
import { buildPdfReport, type PdfRow } from '../utils/pdf';

export const modelService = new ModelService(config.dirs.models);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.upload.maxFileSizeBytes,
    files: 1,
  },
  fileFilter: (_request, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (extension !== '.csv') {
      callback(new ApiError(400, 'Допустим только CSV-файл (расширение .csv).', 'FILE_TYPE'));
      return;
    }
    callback(null, true);
  },
});

let trainingInProgress = false;

function asyncHandler(
  handler: (request: Request, response: Response) => Promise<void>,
): RequestHandler {
  return (request, response, next) => {
    handler(request, response).catch(next);
  };
}

function parseThreshold(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return roundTo(Math.min(0.95, Math.max(0.05, numeric)), 4);
}

function ensureFile(request: Request): Express.Multer.File {
  if (!request.file) {
    throw new ApiError(400, 'Файл не загружен. Выберите CSV-файл.', 'FILE_REQUIRED');
  }
  return request.file;
}

function skippedMessage(skipped: SkippedRows): string | null {
  if (skipped.total === 0 && skipped.invalidTarget === 0) {
    return null;
  }
  const reasons: string[] = [];
  if (skipped.nonNumeric > 0) {
    reasons.push(`нечисловые значения — ${skipped.nonNumeric}`);
  }
  if (skipped.invalidTarget > 0) {
    reasons.push(`некорректный Class — ${skipped.invalidTarget}`);
  }
  if (skipped.missingTarget > 0) {
    reasons.push(`нет Class — ${skipped.missingTarget}`);
  }
  return `Пропущено строк: ${skipped.total}${reasons.length > 0 ? ` (${reasons.join(', ')})` : ''}.`;
}

interface Summary {
  total: number;
  fraudCount: number;
  fraudShare: number;
  amountAtRisk: number;
  totalAmount: number;
  averageAmount: number;
}

function buildSummary(rows: TransactionRow[], probabilities: number[], threshold: number): Summary {
  let fraudCount = 0;
  let amountAtRisk = 0;
  let totalAmount = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const probability = probabilities[index] ?? 0;
    if (!row) {
      continue;
    }
    totalAmount += row.amount;
    if (probability >= threshold) {
      fraudCount += 1;
      amountAtRisk += row.amount;
    }
  }

  return {
    total: rows.length,
    fraudCount,
    fraudShare: rows.length > 0 ? roundTo(fraudCount / rows.length, 6) : 0,
    amountAtRisk: roundTo(amountAtRisk, 2),
    totalAmount: roundTo(totalAmount, 2),
    averageAmount: rows.length > 0 ? roundTo(totalAmount / rows.length, 2) : 0,
  };
}

interface ThresholdPoint {
  threshold: number;
  fraudCount: number;
  fraudShare: number;
  amountAtRisk: number;
}

function buildThresholdCurve(
  rows: TransactionRow[],
  probabilities: number[],
): ThresholdPoint[] {
  const points: ThresholdPoint[] = [];
  const total = rows.length;

  for (let step = 5; step <= 95; step += 1) {
    const threshold = roundTo(step / 100, 2);
    let fraudCount = 0;
    let amountAtRisk = 0;
    for (let index = 0; index < probabilities.length; index += 1) {
      if ((probabilities[index] ?? 0) >= threshold) {
        fraudCount += 1;
        amountAtRisk += rows[index]?.amount ?? 0;
      }
    }
    points.push({
      threshold,
      fraudCount,
      fraudShare: total > 0 ? roundTo(fraudCount / total, 6) : 0,
      amountAtRisk: roundTo(amountAtRisk, 2),
    });
  }

  return points;
}

function probabilityBuckets(probabilities: number[]): Array<{ label: string; count: number }> {
  const buckets = new Array<number>(10).fill(0);
  for (const probability of probabilities) {
    const bucket = Math.min(9, Math.max(0, Math.floor(probability * 10)));
    buckets[bucket] = (buckets[bucket] ?? 0) + 1;
  }
  return buckets.map((count, index) => ({
    label: `${(index / 10).toFixed(1)}–${((index + 1) / 10).toFixed(1)}`,
    count,
  }));
}

function safeSourceName(fileName: string): string {
  return path.basename(fileName).slice(0, 120);
}

function buildScoredResponse(
  rows: TransactionRow[],
  probabilities: number[],
  threshold: number,
): {
  summary: Summary;
  rows: ScoredTransaction[];
  topSuspicious: Array<{ index: number; amount: number; probability: number }>;
  pie: { normal: number; fraud: number };
} {
  const summary = buildSummary(rows, probabilities, threshold);

  const ranked = rows
    .map((row, index) => ({ row, probability: probabilities[index] ?? 0 }))
    .sort((a, b) =>
      b.probability === a.probability ? b.row.amount - a.row.amount : b.probability - a.probability,
    );

  const topSuspicious = rows
    .map((row, index) => ({
      index: row.index,
      amount: roundTo(row.amount, 2),
      probability: roundTo(probabilities[index] ?? 0, 6),
    }))
    .filter((item) => item.probability >= threshold)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10);

  const resultRows = ranked
    .slice(0, config.upload.maxResultRows)
    .map(({ row, probability }) =>
      modelService.buildScoredTransaction(row, probability, threshold),
    );

  return {
    summary,
    rows: resultRows,
    topSuspicious,
    pie: {
      normal: summary.total - summary.fraudCount,
      fraud: summary.fraudCount,
    },
  };
}

const router = express.Router();

router.get('/health', (_request, response) => {
  const status = modelService.getStatus();
  response.json({
    status: status.modelReady ? 'ok' : 'degraded',
    service: 'AI Fraud Detection System',
    bank: 'TechLine Bank',
    now: new Date().toISOString(),
    threshold: config.threshold,
    limits: {
      maxFileSizeMb: Math.round(config.upload.maxFileSizeBytes / (1024 * 1024)),
      maxScoringRows: config.upload.maxScoringRows,
      maxResultRows: config.upload.maxResultRows,
    },
    ...status,
  });
});

router.post(
  '/upload',
  upload.single('file'),
  asyncHandler(async (request, response) => {
    const file = ensureFile(request);
    const parsed = parseCsvBuffer(file.buffer, FEATURE_NAMES);
    const extracted = extractTransactions(parsed.records, { requireTarget: false });

    if (extracted.rows.length === 0) {
      throw new ApiError(
        422,
        'В файле не найдено ни одной корректной транзакции. Проверьте числовые значения колонок Time, V1–V28 и Amount.',
        'NO_VALID_ROWS',
      );
    }

    let rows = extracted.rows;
    const warnings: string[] = [];

    if (rows.length > config.upload.maxScoringRows) {
      warnings.push(
        `Файл содержит ${rows.length} строк. Оценены первые ${config.upload.maxScoringRows} — лимит MAX_SCORING_ROWS.`,
      );
      rows = rows.slice(0, config.upload.maxScoringRows);
    }

    const skipWarning = skippedMessage(extracted.skipped);
    if (skipWarning) {
      warnings.push(skipWarning);
    }

    const threshold = parseThreshold(request.body?.threshold, config.threshold);
    const probabilities = modelService.predictProbabilities(rows);
    const scored = buildScoredResponse(rows, probabilities, threshold);
    const thresholds = buildThresholdCurve(rows, probabilities);

    const labeled = rows.some((row) => row.actualClass !== null);
    const actualFraudCount = labeled
      ? rows.reduce((sum, row) => sum + (row.actualClass === 1 ? 1 : 0), 0)
      : null;

    if (rows.length > config.upload.maxResultRows) {
      warnings.push(
        `В таблицу возвращены ${config.upload.maxResultRows} наиболее подозрительных строк из ${rows.length}. Сводка и графики рассчитаны по всем строкам.`,
      );
    }

    const status = modelService.getStatus();

    response.json({
      success: true,
      fileName: safeSourceName(file.originalname),
      generatedAt: new Date().toISOString(),
      threshold,
      totalRows: rows.length,
      skippedRows: extracted.skipped.total,
      labeled,
      actualFraudCount,
      truncated: rows.length > config.upload.maxResultRows,
      summary: scored.summary,
      rows: scored.rows,
      charts: {
        pie: scored.pie,
        topSuspicious: scored.topSuspicious,
        probabilityBuckets: probabilityBuckets(probabilities),
      },
      thresholds,
      warnings,
      model: {
        trainedAt: status.trainedAt,
        source: status.source,
        nEstimators: status.nEstimators,
        metrics: status.metrics,
      },
    });
  }),
);

router.post(
  '/train',
  upload.single('file'),
  asyncHandler(async (request, response) => {
    if (trainingInProgress) {
      throw new ApiError(409, 'Обучение уже выполняется. Дождитесь завершения.', 'TRAINING_BUSY');
    }

    const file = ensureFile(request);
    trainingInProgress = true;

    try {
      const parsed = parseCsvBuffer(file.buffer, [...FEATURE_NAMES, TARGET_NAME]);
      const extracted = extractTransactions(parsed.records, { requireTarget: true });

      if (extracted.rows.length < 10) {
        throw new ApiError(
          422,
          'Для обучения нужно минимум 10 размеченных строк с колонкой Class (0/1) и корректными числами.',
          'TRAINING_ROWS',
        );
      }

      const hasFraud = extracted.rows.some((row) => row.actualClass === 1);
      const hasLegit = extracted.rows.some((row) => row.actualClass === 0);
      if (!hasFraud || !hasLegit) {
        throw new ApiError(
          422,
          'В датасете должны быть оба класса: Class=0 и Class=1.',
          'TRAINING_CLASSES',
        );
      }

      const result = trainModelFromRows(extracted.rows, {
        nEstimators: config.model.nEstimators,
        trainMaxRows: config.model.trainMaxRows,
        fraudRatio: config.model.fraudRatio,
        seed: config.model.seed,
        source: `upload:${safeSourceName(file.originalname)}`,
        threshold: config.threshold,
      });

      saveModelArtifacts(result.artifacts, config.dirs.models);
      const status = modelService.load(true);

      if (!status.modelReady) {
        throw new ApiError(
          500,
          `Модель обучена, но не загружена: ${status.error ?? 'неизвестная ошибка'}.`,
          'MODEL_RELOAD',
        );
      }

      response.json({
        success: true,
        message: 'Модель успешно переобучена и загружена.',
        trainedAt: result.metadata.trainedAt,
        durationMs: result.metadata.durationMs,
        metrics: result.metrics,
        dataset: result.metadata.dataset,
        model: result.metadata.model,
        skippedRows: extracted.skipped.total,
        warnings: skippedMessage(extracted.skipped) ? [skippedMessage(extracted.skipped)] : [],
      });
    } finally {
      trainingInProgress = false;
    }
  }),
);

router.post(
  '/report/pdf',
  asyncHandler(async (request, response) => {
    const body = request.body as Record<string, unknown> | undefined;
    const summary = body?.summary as Record<string, unknown> | undefined;

    if (!summary) {
      throw new ApiError(400, 'Не переданы данные сводки для отчёта.', 'PDF_SUMMARY');
    }

    const total = Number(summary.total);
    const fraudCount = Number(summary.fraudCount);
    const fraudShare = Number(summary.fraudShare);
    const amountAtRisk = Number(summary.amountAtRisk);
    const totalAmount = Number(summary.totalAmount);

    if (
      !Number.isFinite(total) ||
      !Number.isFinite(fraudCount) ||
      !Number.isFinite(fraudShare) ||
      !Number.isFinite(amountAtRisk) ||
      !Number.isFinite(totalAmount)
    ) {
      throw new ApiError(400, 'Сводка содержит некорректные числовые значения.', 'PDF_SUMMARY');
    }

    const threshold = parseThreshold(body?.threshold, config.threshold);
    const fileName =
      typeof body?.fileName === 'string' && body.fileName.trim() !== ''
        ? safeSourceName(body.fileName)
        : 'transactions.csv';

    const rates = body?.rates as Record<string, unknown> | undefined;
    const reviewCost = Math.max(0, Number(rates?.reviewCost ?? 250));
    const recoveryRate = Math.min(1, Math.max(0, Number(rates?.recoveryRate ?? 0.7)));
    const safeReviewCost = Number.isFinite(reviewCost) ? reviewCost : 250;
    const safeRecoveryRate = Number.isFinite(recoveryRate) ? recoveryRate : 0.7;

    const saved = roundTo(Math.max(0, amountAtRisk) * safeRecoveryRate, 2);
    const reviewTotal = roundTo(Math.max(0, fraudCount) * safeReviewCost, 2);

    const rawRows = Array.isArray(body?.rows) ? body.rows : [];
    const rows: PdfRow[] = rawRows.slice(0, 100).map((item) => {
      const row = item as Record<string, unknown>;
      return {
        index: Number(row.index ?? 0),
        time: Number(row.time ?? 0),
        amount: Number(row.amount ?? 0),
        probability: Number(row.probability ?? 0),
        prediction: Number(row.prediction ?? 0) === 1 ? 1 : 0,
        actualClass:
          row.actualClass === 0 || row.actualClass === 1 ? (row.actualClass as 0 | 1) : null,
      };
    });

    const status = modelService.getStatus();
    const pdfBuffer = await buildPdfReport({
      fileName,
      generatedAt:
        typeof body?.generatedAt === 'string' ? body.generatedAt : new Date().toISOString(),
      threshold,
      summary: {
        total: Math.max(0, Math.round(total)),
        fraudCount: Math.max(0, Math.round(fraudCount)),
        fraudShare: Math.min(1, Math.max(0, fraudShare)),
        amountAtRisk: Math.max(0, amountAtRisk),
        totalAmount: Math.max(0, totalAmount),
      },
      rows,
      business: {
        reviewCost: safeReviewCost,
        recoveryRate: safeRecoveryRate,
        saved,
        reviewTotal,
        netSaving: roundTo(saved - reviewTotal, 2),
      },
      model: {
        trainedAt: status.trainedAt,
        source: status.source,
        nEstimators: status.nEstimators,
        metrics: status.metrics,
      },
    });

    const date = new Date().toISOString().slice(0, 10);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="techline-fraud-report-${date}.pdf"`,
    );
    response.setHeader('Content-Length', String(pdfBuffer.length));
    response.send(pdfBuffer);
  }),
);

router.use((_request, _response, next) => {
  next(new ApiError(404, 'API-маршрут не найден.', 'NOT_FOUND'));
});

export function apiErrorHandler(
  error: unknown,
  _request: Request,
  response: Response,
  _next: NextFunction,
): void {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      response.status(413).json({
        success: false,
        error: `Файл превышает лимит ${Math.round(config.upload.maxFileSizeBytes / (1024 * 1024))} МБ.`,
        code: 'FILE_TOO_LARGE',
      });
      return;
    }
    response.status(400).json({
      success: false,
      error: `Ошибка загрузки файла: ${error.message}`,
      code: error.code,
    });
    return;
  }

  if (error instanceof ApiError) {
    response.status(error.status).json({
      success: false,
      error: error.message,
      code: error.code,
    });
    return;
  }

  if (error instanceof CsvValidationError) {
    response.status(400).json({
      success: false,
      error: error.message,
      code: error.code,
    });
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    response.status(400).json({
      success: false,
      error: 'Некорректный JSON в теле запроса.',
      code: 'INVALID_JSON',
    });
    return;
  }

  const message = error instanceof Error ? error.message : 'Неизвестная ошибка.';
  console.error('[api] Необработанная ошибка:', error);
  response.status(500).json({
    success: false,
    error:
      config.nodeEnv === 'production'
        ? 'Внутренняя ошибка сервера.'
        : `Внутренняя ошибка сервера: ${message}`,
    code: 'INTERNAL',
  });
}

export default router;
