import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(process.cwd(), '.env') });

const PROJECT_ROOT = process.cwd();

function readInt(name: string, fallback: number, min = 1): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value >= min ? value : fallback;
}

function readFloat(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : fallback;
}

function readDir(name: string, fallback: string): string {
  const raw = process.env[name];
  const value = raw !== undefined && raw.trim() !== '' ? raw.trim() : fallback;
  return path.isAbsolute(value) ? value : path.join(PROJECT_ROOT, value);
}

function readPath(name: string, fallback: string): string {
  const raw = process.env[name];
  if (raw !== undefined && raw.trim() !== '') {
    const value = raw.trim();
    return path.isAbsolute(value) ? value : path.join(PROJECT_ROOT, value);
  }
  return path.join(PROJECT_ROOT, fallback);
}

const dataDir = readDir('DATA_DIR', 'data');
const modelsDir = readDir('MODELS_DIR', 'models');
const publicDir = readDir('PUBLIC_DIR', 'public');

export const config = {
  projectRoot: PROJECT_ROOT,
  port: readInt('PORT', 3000, 1),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  dirs: {
    data: dataDir,
    models: modelsDir,
    public: publicDir,
  },
  files: {
    dataset: path.join(dataDir, process.env.CSV_FILENAME?.trim() || 'creditcard.csv'),
    syntheticDataset: path.join(dataDir, 'synthetic_creditcard.csv'),
    model: path.join(modelsDir, 'model.json'),
    scaler: path.join(modelsDir, 'scaler.json'),
    metadata: path.join(modelsDir, 'metadata.json'),
  },
  pdf: {
    fontRegular: readPath('PDF_FONT_PATH', path.join('assets', 'fonts', 'PTSans-Regular.ttf')),
    fontBold: readPath('PDF_FONT_BOLD_PATH', path.join('assets', 'fonts', 'PTSans-Bold.ttf')),
  },
  upload: {
    maxFileSizeBytes: readInt('MAX_FILE_SIZE_MB', 50, 1) * 1024 * 1024,
    maxScoringRows: readInt('MAX_SCORING_ROWS', 200_000, 1),
    maxResultRows: readInt('MAX_RESULT_ROWS', 5000, 1),
  },
  threshold: Math.min(0.95, Math.max(0.05, readFloat('DEFAULT_THRESHOLD', 0.5))),
  model: {
    nEstimators: readInt('RF_TREES', 100, 1),
    trainMaxRows: readInt('TRAIN_MAX_ROWS', 60_000, 50),
    fraudRatio: Math.min(0.45, Math.max(0.01, readFloat('TRAIN_FRAUD_RATIO', 0.4))),
    seed: 42,
  },
} as const;

export type AppConfig = typeof config;
