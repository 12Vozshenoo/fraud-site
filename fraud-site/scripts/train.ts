import fs from 'node:fs';

import { config } from '../src/config';
import { FEATURE_NAMES, TARGET_NAME } from '../src/ml/features';
import {
  describeConfusionMatrix,
  generateSyntheticDataset,
  saveModelArtifacts,
  syntheticDatasetToCsv,
  trainModelFromRows,
} from '../src/ml/train';
import { extractTransactions, parseCsvBuffer } from '../src/utils/csv';

function formatPercent(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}

function main(): void {
  const startedAt = Date.now();
  const datasetPath = config.files.dataset;
  let source = 'file';
  let buffer: Buffer;

  console.log('');
  console.log('============================================================');
  console.log('  TECHLINE BANK // ОБУЧЕНИЕ МОДЕЛИ FRAUD DETECTION');
  console.log('============================================================');

  if (fs.existsSync(datasetPath)) {
    console.log(`[data] Читаю датасет: ${datasetPath}`);
    buffer = fs.readFileSync(datasetPath);
  } else {
    console.warn('');
    console.warn('  ⚠  ВНИМАНИЕ: файл data/creditcard.csv не найден.');
    console.warn('  ⚠  Генерирую СИНТЕТИЧЕСКИЙ демо-датасет (~20 000 строк, ~0.2% fraud).');
    console.warn('  ⚠  Это НЕ реальные данные Kaggle — только для демонстрации.');
    console.warn('');

    const synthetic = generateSyntheticDataset(20_000, 0.002, 2026);
    fs.mkdirSync(config.dirs.data, { recursive: true });
    fs.writeFileSync(config.files.syntheticDataset, syntheticDatasetToCsv(synthetic), 'utf8');
    console.log(`[data] Синтетический датасет сохранён: ${config.files.syntheticDataset}`);
    console.log('[data] Его можно использовать как демо-файл для загрузки в интерфейсе.');
    buffer = Buffer.from(syntheticDatasetToCsv(synthetic), 'utf8');
    source = 'synthetic';
  }

  const parsed = parseCsvBuffer(buffer, [...FEATURE_NAMES, TARGET_NAME]);
  const extracted = extractTransactions(parsed.records, { requireTarget: true });

  if (extracted.skipped.total > 0) {
    console.warn(
      `[data] Пропущено некорректных строк: ${extracted.skipped.total} ` +
        `(нечисловые: ${extracted.skipped.nonNumeric}, Class: ${extracted.skipped.invalidTarget + extracted.skipped.missingTarget}).`,
    );
  }

  if (extracted.rows.length < 10) {
    throw new Error('В датасете меньше 10 корректных размеченных строк.');
  }

  const frauds = extracted.rows.filter((row) => row.actualClass === 1).length;
  const legit = extracted.rows.length - frauds;

  if (frauds < 2 || legit < 2) {
    throw new Error('В датасете должны быть оба класса (Class=0 и Class=1), минимум по 2 записи.');
  }

  console.log(`[data] Всего строк: ${extracted.rows.length}`);
  console.log(`[data] Легитимных: ${legit} (${formatPercent(legit / extracted.rows.length)})`);
  console.log(`[data] Мошеннических: ${frauds} (${formatPercent(frauds / extracted.rows.length)})`);
  console.log(
    `[train] Random Forest: ${config.model.nEstimators} деревьев, target fraud ratio=${config.model.fraudRatio}, max rows=${config.model.trainMaxRows}...`,
  );
  console.log('[train] Обучение может занять от нескольких секунд до нескольких минут.');

  const result = trainModelFromRows(extracted.rows, {
    nEstimators: config.model.nEstimators,
    trainMaxRows: config.model.trainMaxRows,
    fraudRatio: config.model.fraudRatio,
    seed: config.model.seed,
    source,
    threshold: config.threshold,
  });

  saveModelArtifacts(result.artifacts, config.dirs.models);

  const metrics = result.metrics;
  console.log('');
  console.log('------------------------------------------------------------');
  console.log('  МЕТРИКИ НА ТЕСТОВОЙ ВЫБОРКЕ (20%)');
  console.log('------------------------------------------------------------');
  console.log(`  Precision : ${formatPercent(metrics.precision)}`);
  console.log(`  Recall    : ${formatPercent(metrics.recall)}`);
  console.log(`  F1-score  : ${formatPercent(metrics.f1)}`);
  console.log(`  Accuracy  : ${formatPercent(metrics.accuracy)}`);
  console.log(`  ROC AUC   : ${metrics.auc.toFixed(4)}`);
  console.log(`  Confusion : ${describeConfusionMatrix(metrics.confusionMatrix)}`);
  console.log(
    `  Support   : test=${metrics.support.total}, fraud=${metrics.support.frauds}, legit=${metrics.support.legit}`,
  );
  console.log('------------------------------------------------------------');
  console.log(`  Модель сохранена: ${config.files.model}`);
  console.log(`  Scaler сохранён: ${config.files.scaler}`);
  console.log(`  Metadata: ${config.files.metadata}`);
  console.log(
    `  Подготовлено строк: ${result.metadata.model.preparedTrainRows} ` +
      `(fraud=${result.metadata.model.preparedFraudRows}, legit=${result.metadata.model.preparedLegitRows}).`,
  );
  console.log(`  Время обучения: ${((Date.now() - startedAt) / 1000).toFixed(1)} с.`);
  console.log('============================================================');
  console.log('');
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('');
  console.error(`[train] ОШИБКА: ${message}`);
  console.error('');
  process.exitCode = 1;
}
