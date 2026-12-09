import fs from 'node:fs';

import PDFDocument from 'pdfkit';

import { config } from '../config';
import type { ModelMetrics } from '../ml/train';

export interface PdfSummary {
  total: number;
  fraudCount: number;
  fraudShare: number;
  amountAtRisk: number;
  totalAmount: number;
}

export interface PdfRow {
  index: number;
  time: number;
  amount: number;
  probability: number;
  prediction: number;
  actualClass: number | null;
}

export interface PdfBusiness {
  reviewCost: number;
  recoveryRate: number;
  saved: number;
  reviewTotal: number;
  netSaving: number;
}

export interface PdfReportInput {
  fileName: string;
  generatedAt: string;
  threshold: number;
  summary: PdfSummary;
  rows: PdfRow[];
  business: PdfBusiness;
  model: {
    trainedAt: string | null;
    source: string | null;
    nEstimators: number | null;
    metrics: ModelMetrics | null;
  };
}

const COLORS = {
  background: '#140C0E',
  panel: '#22181A',
  panelAlt: '#2A1E20',
  border: '#3A3A3A',
  text: '#F0EDE6',
  muted: '#A9A29A',
  accent: '#E53935',
  darkAccent: '#D32F2F',
  green: '#4CAF50',
};

const PAGE_MARGIN = 46;

function money(value: number): string {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(value)} KZT`;
}

function integer(value: number): string {
  return new Intl.NumberFormat('ru-RU').format(Math.round(value));
}

function percent(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

function drawBackground(doc: PDFKit.PDFDocument): void {
  const width = doc.page.width;
  const height = doc.page.height;
  doc.save();
  doc.rect(0, 0, width, height).fill(COLORS.background);
  doc.rect(0, 0, width, 6).fill(COLORS.accent);
  doc.restore();
}

function registerFonts(doc: PDFKit.PDFDocument): { regular: string; bold: string } {
  let regular = 'Helvetica';
  let bold = 'Helvetica-Bold';

  try {
    if (fs.existsSync(config.pdf.fontRegular)) {
      doc.registerFont('ReportRegular', config.pdf.fontRegular);
      regular = 'ReportRegular';
    }
    if (fs.existsSync(config.pdf.fontBold)) {
      doc.registerFont('ReportBold', config.pdf.fontBold);
      bold = 'ReportBold';
    }
  } catch {
    regular = 'Helvetica';
    bold = 'Helvetica-Bold';
  }

  return { regular, bold };
}

function drawSummaryCard(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  label: string,
  value: string,
  accent = false,
): void {
  doc.roundedRect(x, y, width, 64, 6).fill(COLORS.panel);
  doc.roundedRect(x, y, width, 64, 6).lineWidth(0.7).stroke(COLORS.border);
  doc
    .font('ReportBold')
    .fontSize(7.5)
    .fillColor(COLORS.muted)
    .text(label.toUpperCase(), x + 12, y + 12, { width: width - 24, characterSpacing: 1 });
  doc
    .font('ReportBold')
    .fontSize(16)
    .fillColor(accent ? COLORS.accent : COLORS.text)
    .text(value, x + 12, y + 31, { width: width - 24, ellipsis: true });
}

export async function buildPdfReport(input: PdfReportInput): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: PAGE_MARGIN, bottom: PAGE_MARGIN, left: PAGE_MARGIN, right: PAGE_MARGIN },
      bufferPages: true,
      info: {
        Title: 'AI Fraud Detection Report — TechLine Bank',
        Author: 'TechLine Bank',
        Subject: 'Отчёт по оценке мошеннических транзакций',
        CreationDate: new Date(),
      },
    });

    const fonts = registerFonts(doc);
    if (fonts.regular === 'Helvetica') {
      doc.registerFont('ReportRegular', 'Helvetica');
    }
    if (fonts.bold === 'Helvetica-Bold') {
      doc.registerFont('ReportBold', 'Helvetica-Bold');
    }

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - PAGE_MARGIN * 2;

    drawBackground(doc);
    doc.on('pageAdded', () => {
      drawBackground(doc);
    });

    doc
      .font('ReportBold')
      .fontSize(8)
      .fillColor(COLORS.accent)
      .text('TECHLINE BANK', PAGE_MARGIN, PAGE_MARGIN, { characterSpacing: 2 });
    doc
      .font('ReportRegular')
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text('SECURE INTELLIGENCE DIVISION', PAGE_MARGIN + 105, PAGE_MARGIN, {
        characterSpacing: 1,
      });

    doc
      .font('ReportBold')
      .fontSize(23)
      .fillColor(COLORS.text)
      .text('AI FRAUD DETECTION', PAGE_MARGIN, PAGE_MARGIN + 22, { characterSpacing: 1 });
    doc
      .font('ReportRegular')
      .fontSize(10)
      .fillColor(COLORS.muted)
      .text('Отчёт о сканировании транзакций', PAGE_MARGIN, PAGE_MARGIN + 52);

    doc
      .moveTo(PAGE_MARGIN, PAGE_MARGIN + 72)
      .lineTo(pageWidth - PAGE_MARGIN, PAGE_MARGIN + 72)
      .lineWidth(1)
      .stroke(COLORS.accent);

    const generated = new Date(input.generatedAt);
    const generatedText = Number.isNaN(generated.getTime())
      ? input.generatedAt
      : generated.toLocaleString('ru-RU');

    doc
      .font('ReportRegular')
      .fontSize(8.5)
      .fillColor(COLORS.muted)
      .text(`Файл: ${input.fileName}`, PAGE_MARGIN, PAGE_MARGIN + 84, { width: contentWidth * 0.6 })
      .text(`Сформирован: ${generatedText}`, PAGE_MARGIN + contentWidth * 0.6, PAGE_MARGIN + 84, {
        width: contentWidth * 0.4,
        align: 'right',
      });

    let cursorY = PAGE_MARGIN + 112;

    doc
      .font('ReportBold')
      .fontSize(11)
      .fillColor(COLORS.text)
      .text('СВОДКА СКАНИРОВАНИЯ', PAGE_MARGIN, cursorY);
    cursorY += 20;

    const cardGap = 9;
    const cardWidth = (contentWidth - cardGap * 3) / 4;
    drawSummaryCard(doc, PAGE_MARGIN, cursorY, cardWidth, 'Транзакций', integer(input.summary.total));
    drawSummaryCard(
      doc,
      PAGE_MARGIN + (cardWidth + cardGap),
      cursorY,
      cardWidth,
      'Доля мошенничества',
      percent(input.summary.fraudShare * 100, 2),
    );
    drawSummaryCard(
      doc,
      PAGE_MARGIN + (cardWidth + cardGap) * 2,
      cursorY,
      cardWidth,
      'Обнаружено',
      integer(input.summary.fraudCount),
      true,
    );
    drawSummaryCard(
      doc,
      PAGE_MARGIN + (cardWidth + cardGap) * 3,
      cursorY,
      cardWidth,
      'Сумма под риском',
      money(input.summary.amountAtRisk),
      true,
    );

    cursorY += 82;

    doc
      .font('ReportBold')
      .fontSize(11)
      .fillColor(COLORS.text)
      .text('ПАРАМЕТРЫ МОДЕЛИ', PAGE_MARGIN, cursorY);
    cursorY += 17;

    const metrics = input.model.metrics;
    const modelLines = [
      `Алгоритм: Random Forest (ml-random-forest), деревьев: ${input.model.nEstimators ?? '—'}`,
      `Порог решения: ${(input.threshold * 100).toFixed(0)}%`,
      `Модель обучена: ${
        input.model.trainedAt ? new Date(input.model.trainedAt).toLocaleString('ru-RU') : '—'
      }`,
      `Источник данных: ${input.model.source ?? '—'}`,
    ];
    doc
      .font('ReportRegular')
      .fontSize(8.8)
      .fillColor(COLORS.muted)
      .text(modelLines.join('\n'), PAGE_MARGIN, cursorY, { width: contentWidth, lineGap: 3 });
    cursorY += 62;

    if (metrics) {
      const metricValues = [
        ['Precision', percent(metrics.precision * 100)],
        ['Recall', percent(metrics.recall * 100)],
        ['F1-score', percent(metrics.f1 * 100)],
        ['AUC', metrics.auc.toFixed(3)],
        ['Accuracy', percent(metrics.accuracy * 100)],
      ];
      const metricWidth = contentWidth / metricValues.length;
      metricValues.forEach(([label, value], index) => {
        const x = PAGE_MARGIN + metricWidth * index;
        doc
          .font('ReportBold')
          .fontSize(13)
          .fillColor(index === 1 ? COLORS.accent : COLORS.text)
          .text(value ?? '—', x, cursorY, { width: metricWidth - 8 });
        doc
          .font('ReportRegular')
          .fontSize(7)
          .fillColor(COLORS.muted)
          .text((label ?? '').toUpperCase(), x, cursorY + 17, {
            width: metricWidth - 8,
            characterSpacing: 0.6,
          });
      });
      cursorY += 40;

      const matrix = metrics.confusionMatrix;
      doc
        .font('ReportRegular')
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(
          `Confusion matrix (порог ${(metrics.threshold * 100).toFixed(0)}%): TN ${matrix.tn} · FP ${matrix.fp} · FN ${matrix.fn} · TP ${matrix.tp}`,
          PAGE_MARGIN,
          cursorY,
          { width: contentWidth },
        );
      cursorY += 24;
    }

    doc
      .font('ReportBold')
      .fontSize(11)
      .fillColor(COLORS.text)
      .text('ЭКОНОМИЧЕСКИЙ ЭФФЕКТ', PAGE_MARGIN, cursorY);
    cursorY += 18;

    const businessCards: Array<[string, string, boolean]> = [
      ['Предотвращённые потери', money(input.business.saved), true],
      ['Стоимость проверки', money(input.business.reviewTotal), false],
      ['Чистая экономия', money(input.business.netSaving), true],
    ];
    const businessWidth = (contentWidth - cardGap * 2) / 3;
    businessCards.forEach(([label, value, accent], index) => {
      drawSummaryCard(
        doc,
        PAGE_MARGIN + (businessWidth + cardGap) * index,
        cursorY,
        businessWidth,
        label,
        value,
        accent,
      );
    });
    cursorY += 78;

    doc
      .font('ReportRegular')
      .fontSize(7.5)
      .fillColor(COLORS.muted)
      .text(
        `Тарифы: проверка ${money(input.business.reviewCost)} за транзакцию, доля предотвращённых потерь ${percent(
          input.business.recoveryRate * 100,
          0,
        )}.`,
        PAGE_MARGIN,
        cursorY,
        { width: contentWidth },
      );
    cursorY += 22;

    doc
      .font('ReportBold')
      .fontSize(11)
      .fillColor(COLORS.text)
      .text('ТОП ПОДОЗРИТЕЛЬНЫХ ТРАНЗАКЦИЙ', PAGE_MARGIN, cursorY);
    cursorY += 18;

    const columns = [
      { label: '#', x: PAGE_MARGIN, width: 48, align: 'left' as const },
      { label: 'ВРЕМЯ, С', x: PAGE_MARGIN + 50, width: 78, align: 'right' as const },
      { label: 'СУММА', x: PAGE_MARGIN + 140, width: 95, align: 'right' as const },
      { label: 'ВЕРОЯТНОСТЬ', x: PAGE_MARGIN + 250, width: 110, align: 'right' as const },
      { label: 'ВЕРДИКТ', x: PAGE_MARGIN + 370, width: 100, align: 'right' as const },
    ];

    const drawTableHeader = (): void => {
      doc.rect(PAGE_MARGIN, cursorY, contentWidth, 20).fill(COLORS.panelAlt);
      columns.forEach((column) => {
        doc
          .font('ReportBold')
          .fontSize(7)
          .fillColor(COLORS.muted)
          .text(column.label, column.x, cursorY + 7, {
            width: column.width,
            align: column.align,
            characterSpacing: 0.7,
          });
      });
      cursorY += 20;
    };

    drawTableHeader();

    if (input.rows.length === 0) {
      doc
        .font('ReportRegular')
        .fontSize(9)
        .fillColor(COLORS.muted)
        .text('Подозрительных транзакций при выбранном пороге не обнаружено.', PAGE_MARGIN, cursorY + 10, {
          width: contentWidth,
        });
      cursorY += 36;
    }

    input.rows.forEach((row, index) => {
      if (cursorY > doc.page.height - 100) {
        doc.addPage();
        cursorY = PAGE_MARGIN;
        drawTableHeader();
      }

      if (row.prediction === 1) {
        doc.rect(PAGE_MARGIN, cursorY, contentWidth, 20).fill('#2A1517');
      } else if (index % 2 === 1) {
        doc.rect(PAGE_MARGIN, cursorY, contentWidth, 20).fill('#191113');
      }

      const values = [
        String(row.index),
        Math.round(row.time).toString(),
        money(row.amount),
        percent(row.probability * 100, 1),
        row.prediction === 1 ? 'МОШЕННИЧЕСТВО' : 'НОРМА',
      ];

      values.forEach((value, columnIndex) => {
        const column = columns[columnIndex];
        if (!column) {
          return;
        }
        doc
          .font('ReportRegular')
          .fontSize(8)
          .fillColor(
            columnIndex === 4
              ? row.prediction === 1
                ? COLORS.accent
                : COLORS.green
              : COLORS.text,
          )
          .text(value, column.x, cursorY + 6.5, {
            width: column.width,
            align: column.align,
            ellipsis: true,
          });
      });

      doc
        .moveTo(PAGE_MARGIN, cursorY + 20)
        .lineTo(pageWidth - PAGE_MARGIN, cursorY + 20)
        .lineWidth(0.3)
        .stroke(COLORS.border);
      cursorY += 20;
    });

    cursorY += 14;
    if (cursorY > doc.page.height - 90) {
      doc.addPage();
      cursorY = PAGE_MARGIN;
    }
    doc
      .font('ReportRegular')
      .fontSize(7.3)
      .fillColor(COLORS.muted)
      .text(
        'Отчёт сформирован автоматически системой AI Fraud Detection System. Вероятность мошенничества рассчитана моделью Random Forest и не является юридическим заключением. Все суммы указаны в KZT.',
        PAGE_MARGIN,
        cursorY,
        { width: contentWidth, lineGap: 2 },
      );

    const range = doc.bufferedPageRange();
    for (let pageIndex = range.start; pageIndex < range.start + range.count; pageIndex += 1) {
      doc.switchToPage(pageIndex);
      doc
        .font('ReportRegular')
        .fontSize(7)
        .fillColor(COLORS.muted)
        .text(
          'TECHLINE BANK // AI FRAUD DETECTION SYSTEM // КОНФИДЕНЦИАЛЬНО',
          PAGE_MARGIN,
          doc.page.height - 34,
          { width: contentWidth * 0.75, lineBreak: false },
        );
      doc.text(`Стр. ${pageIndex + 1} из ${range.count}`, PAGE_MARGIN + contentWidth * 0.75, doc.page.height - 34, {
        width: contentWidth * 0.25,
        align: 'right',
        lineBreak: false,
      });
    }

    doc.end();
  });
}

export { COLORS as pdfColors };
