import { parse } from 'csv-parse/sync';

import { FEATURE_NAMES, TARGET_NAME, TIME_INDEX, AMOUNT_INDEX } from '../ml/features';

export class CsvValidationError extends Error {
  public readonly code: string;

  constructor(message: string, code = 'CSV_INVALID') {
    super(message);
    this.name = 'CsvValidationError';
    this.code = code;
  }
}

export interface ParsedCsv {
  headers: string[];
  records: Array<Record<string, string>>;
  delimiter: string;
}

export interface TransactionRow {
  /** Номер строки данных (1 — первая транзакция после заголовка). */
  index: number;
  time: number;
  amount: number;
  /** 30 признаков в порядке FEATURE_NAMES. */
  features: number[];
  actualClass: 0 | 1 | null;
}

export interface SkippedRows {
  total: number;
  nonNumeric: number;
  invalidTarget: number;
  missingTarget: number;
}

export interface ExtractedDataset {
  rows: TransactionRow[];
  skipped: SkippedRows;
}

export interface ExtractOptions {
  requireTarget?: boolean;
}

const KNOWN_COLUMNS = new Map<string, string>(
  [...FEATURE_NAMES, TARGET_NAME].map((name) => [name.toLowerCase(), name]),
);

function canonicalHeader(header: string): string {
  const cleaned = header.replace(/^\uFEFF/, '').trim();
  return KNOWN_COLUMNS.get(cleaned.toLowerCase()) ?? cleaned;
}

function detectDelimiter(text: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) {
    return ',';
  }

  const candidates: Array<{ delimiter: string; count: number }> = [
    { delimiter: ',', count: (firstLine.match(/,/g) ?? []).length },
    { delimiter: ';', count: (firstLine.match(/;/g) ?? []).length },
    { delimiter: '\t', count: (firstLine.match(/\t/g) ?? []).length },
  ];

  candidates.sort((a, b) => b.count - a.count);
  return candidates[0]?.count ? (candidates[0]?.delimiter ?? ',') : ',';
}

function decodeBuffer(buffer: Buffer): string {
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  return text;
}

export function parseCsvBuffer(
  buffer: Buffer,
  requiredColumns: readonly string[] = FEATURE_NAMES,
): ParsedCsv {
  if (!buffer || buffer.length === 0) {
    throw new CsvValidationError('CSV-файл пуст.', 'CSV_EMPTY');
  }

  const text = decodeBuffer(buffer);
  if (text.trim().length === 0) {
    throw new CsvValidationError('CSV-файл пуст.', 'CSV_EMPTY');
  }

  const delimiter = detectDelimiter(text);

  let rawRows: string[][];
  try {
    rawRows = parse(text, {
      delimiter,
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: true,
      trim: true,
    }) as string[][];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'неизвестная ошибка';
    throw new CsvValidationError(`Не удалось разобрать CSV: ${message}`, 'CSV_PARSE');
  }

  if (rawRows.length === 0) {
    throw new CsvValidationError('CSV-файл пуст.', 'CSV_EMPTY');
  }

  const rawHeaders = rawRows[0];
  if (!rawHeaders || rawHeaders.length === 0) {
    throw new CsvValidationError('В CSV отсутствует строка заголовков.', 'CSV_NO_HEADER');
  }

  const headers = rawHeaders.map(canonicalHeader);
  const duplicate = headers.find((header, index) => headers.indexOf(header) !== index);
  if (duplicate) {
    throw new CsvValidationError(`В CSV продублирована колонка «${duplicate}».`, 'CSV_DUPLICATE');
  }

  const missing = requiredColumns.filter((column) => !headers.includes(column));
  if (missing.length > 0) {
    throw new CsvValidationError(
      `В CSV отсутствуют обязательные колонки: ${missing.join(', ')}.`,
      'CSV_MISSING_COLUMNS',
    );
  }

  const records: Array<Record<string, string>> = [];
  for (let rowIndex = 1; rowIndex < rawRows.length; rowIndex += 1) {
    const cells = rawRows[rowIndex];
    if (!cells) {
      continue;
    }
    const record: Record<string, string> = {};
    let hasValue = false;
    for (let columnIndex = 0; columnIndex < headers.length; columnIndex += 1) {
      const header = headers[columnIndex];
      if (!header) {
        continue;
      }
      const value = cells[columnIndex]?.trim() ?? '';
      record[header] = value;
      if (value !== '') {
        hasValue = true;
      }
    }
    if (hasValue) {
      records.push(record);
    }
  }

  return { headers, records, delimiter };
}

function parseNumeric(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return Number.NaN;
  }
  const normalized = value.replace(',', '.').replace(/\s+/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function extractTransactions(
  records: Array<Record<string, string>>,
  options: ExtractOptions = {},
): ExtractedDataset {
  const rows: TransactionRow[] = [];
  const skipped: SkippedRows = {
    total: 0,
    nonNumeric: 0,
    invalidTarget: 0,
    missingTarget: 0,
  };

  records.forEach((record, recordIndex) => {
    const features: number[] = [];
    let numeric = true;

    for (const name of FEATURE_NAMES) {
      const value = parseNumeric(record[name]);
      if (!Number.isFinite(value)) {
        numeric = false;
        break;
      }
      features.push(value);
    }

    if (!numeric) {
      skipped.nonNumeric += 1;
      skipped.total += 1;
      return;
    }

    const rawTarget = record[TARGET_NAME];
    let actualClass: 0 | 1 | null = null;

    if (rawTarget !== undefined && rawTarget.trim() !== '') {
      const target = parseNumeric(rawTarget);
      if (target === 0 || target === 1) {
        actualClass = target;
      } else {
        skipped.invalidTarget += 1;
        if (options.requireTarget) {
          skipped.total += 1;
          return;
        }
        actualClass = null;
      }
    } else if (options.requireTarget) {
      skipped.missingTarget += 1;
      skipped.total += 1;
      return;
    }

    const time = features[TIME_INDEX];
    const amount = features[AMOUNT_INDEX];
    if (time === undefined || amount === undefined) {
      skipped.nonNumeric += 1;
      skipped.total += 1;
      return;
    }

    rows.push({
      index: recordIndex + 1,
      time,
      amount,
      features,
      actualClass,
    });
  });

  return { rows, skipped };
}

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(
  records: Array<Record<string, string | number>>,
  headers: readonly string[],
  delimiter = ',',
): string {
  const lines = [headers.map(escapeCsvCell).join(delimiter)];
  for (const record of records) {
    lines.push(headers.map((header) => escapeCsvCell(record[header] ?? '')).join(delimiter));
  }
  return `${lines.join('\n')}\n`;
}
