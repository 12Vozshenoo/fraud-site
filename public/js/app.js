/* ==========================================================================
   TECHLINE BANK — AI FRAUD DETECTION SYSTEM
   Front-end application logic (vanilla JS)
   ========================================================================== */
(function () {
  'use strict';

  const MAX_FILE_MB = 50;
  const PAGE_SIZE = 50;
  const DEFAULT_RATES = { reviewCost: 250, recoveryRate: 70 };

  const state = {
    result: null,
    threshold: 0.5,
    thresholdTouched: false,
    filters: { min: null, max: null, onlyFraud: false },
    sort: { key: 'probability', dir: 'desc' },
    page: 1,
    selectedId: null,
    rates: { ...DEFAULT_RATES },
    model: null,
    uploading: false,
    training: false,
    healthLoaded: false,
    chartsWarned: false,
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    dropzone: $('dropzone'),
    fileInput: $('file-input'),
    retrainInput: $('retrain-input'),
    retrainBtn: $('retrain-btn'),
    uploadProgress: $('upload-progress'),
    uploadStatus: $('upload-status'),
    uploadPercent: $('upload-percent'),
    uploadBar: $('upload-bar'),
    fileMeta: $('file-meta'),
    fileName: $('file-name'),
    fileSize: $('file-size'),
    modelPill: $('model-pill'),
    modelPillText: $('model-pill-text'),
    modelBadge: $('model-badge'),
    modelStatusText: $('model-status-text'),
    statusPrecision: $('status-precision'),
    statusRecall: $('status-recall'),
    statusF1: $('status-f1'),
    statusAuc: $('status-auc'),
    statusTrees: $('status-trees'),
    statusTrained: $('status-trained'),
    statusDataset: $('status-dataset'),
    heroTrees: $('hero-trees'),
    heroF1: $('hero-f1'),
    heroRecall: $('hero-recall'),
    heroAuc: $('hero-auc'),
    trainStatus: $('train-status'),
    trainStatusTitle: $('train-status-title'),
    trainStatusNote: $('train-status-note'),
    results: $('results'),
    resultFile: $('result-file'),
    resultMeta: $('result-meta'),
    resultWarnings: $('result-warnings'),
    metricTotal: $('metric-total'),
    metricTotalNote: $('metric-total-note'),
    metricShare: $('metric-share'),
    metricShareNote: $('metric-share-note'),
    metricDetected: $('metric-detected'),
    metricDetectedNote: $('metric-detected-note'),
    metricRisk: $('metric-risk'),
    thresholdSlider: $('threshold-slider'),
    thresholdValue: $('threshold-value'),
    thresholdHint: $('threshold-hint'),
    pieNormal: $('pie-normal'),
    pieFraud: $('pie-fraud'),
    barNote: $('bar-note'),
    filterMin: $('filter-min'),
    filterMax: $('filter-max'),
    onlyFraud: $('only-fraud'),
    filtersReset: $('filters-reset'),
    visibleCount: $('visible-count'),
    resultsBody: $('results-body'),
    tableEmpty: $('table-empty'),
    pageInfo: $('page-info'),
    pagePrev: $('page-prev'),
    pageNext: $('page-next'),
    tableNote: $('table-note'),
    pdfBtn: $('pdf-btn'),
    csvBtn: $('csv-btn'),
    explanationEmpty: $('explanation-empty'),
    explanationContent: $('explanation-content'),
    explainVerdict: $('explain-verdict'),
    expVerdict: $('exp-verdict'),
    expProb: $('exp-prob'),
    expId: $('exp-id'),
    expTime: $('exp-time'),
    expAmount: $('exp-amount'),
    expActual: $('exp-actual'),
    expBars: $('exp-bars'),
    costInput: $('cost-per-review'),
    recoveryInput: $('recovery-rate'),
    businessRisk: $('business-risk'),
    savedAmount: $('saved-amount'),
    reviewCostTotal: $('review-cost-total'),
    netSaving: $('net-saving'),
    terminalOutput: $('terminal-output'),
    terminalClear: $('terminal-clear'),
    toasts: $('toasts'),
  };

  /* ------------------------------------------------------------------ utils */

  const numberFmt = new Intl.NumberFormat('ru-RU');

  function formatInt(value) {
    return numberFmt.format(Math.round(Number(value) || 0));
  }

  function formatMoney(value) {
    const number = Number(value) || 0;
    return `${new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(number)} ₸`;
  }

  function formatPercent(value, digits = 1) {
    return `${(Number(value) || 0).toFixed(digits)}%`;
  }

  function formatBytes(bytes) {
    const size = Number(bytes) || 0;
    if (size >= 1024 * 1024) {
      return `${(size / (1024 * 1024)).toFixed(2)} МБ`;
    }
    if (size >= 1024) {
      return `${(size / 1024).toFixed(1)} КБ`;
    }
    return `${size} Б`;
  }

  function formatSeconds(value) {
    const total = Math.max(0, Math.round(Number(value) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
  }

  function formatDate(iso) {
    if (!iso) {
      return '—';
    }
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    return date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function pluralize(count, forms) {
    const value = Math.abs(Math.round(Number(count) || 0)) % 100;
    const last = value % 10;
    if (value > 10 && value < 20) {
      return forms[2];
    }
    if (last > 1 && last < 5) {
      return forms[1];
    }
    if (last === 1) {
      return forms[0];
    }
    return forms[2];
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function parseInputNumber(input, fallback) {
    const parsed = Number.parseFloat(String(input.value).replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function sourceLabel(source) {
    if (!source) {
      return '—';
    }
    if (source === 'synthetic') {
      return 'синтетический демо-датасет';
    }
    if (source === 'file') {
      return 'data/creditcard.csv';
    }
    if (source.startsWith('upload:')) {
      return `загруженный CSV (${source.slice(7)})`;
    }
    return source;
  }

  function baseName(fileName) {
    return String(fileName || 'transactions').replace(/^.*[\\/]/, '') || 'transactions';
  }

  /* ----------------------------------------------------------------- toasts */

  function toast(message, type = 'success', title) {
    if (!els.toasts) {
      return;
    }

    const titles = {
      success: 'ГОТОВО',
      error: 'ОШИБКА',
      warn: 'ВНИМАНИЕ',
      info: 'СИСТЕМА',
    };

    const node = document.createElement('div');
    node.className = `toast ${type}`;

    const body = document.createElement('div');
    const head = document.createElement('strong');
    head.textContent = title || titles[type] || titles.info;
    const text = document.createElement('span');
    text.textContent = message;
    body.append(head, text);
    node.append(body);

    node.addEventListener('click', () => dismiss());
    els.toasts.appendChild(node);

    let removed = false;
    const dismiss = () => {
      if (removed) {
        return;
      }
      removed = true;
      node.classList.add('is-leaving');
      window.setTimeout(() => node.remove(), 300);
    };

    window.setTimeout(dismiss, 5600);
  }

  /* -------------------------------------------------------------- terminal */

  function log(level, message) {
    if (!els.terminalOutput) {
      return;
    }
    const line = document.createElement('div');
    line.className = `log-line ${level}`;

    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date().toLocaleTimeString('ru-RU', { hour12: false });

    const levelNode = document.createElement('span');
    levelNode.className = 'log-level';
    const labels = {
      info: 'ИНФО ',
      ok: 'ОК   ',
      alert: 'АЛЕРТ',
      warn: 'ВНИМ ',
      error: 'ОШБ  ',
      dim: 'СИС  ',
    };
    levelNode.textContent = labels[level] || 'ИНФО ';

    const text = document.createElement('span');
    text.className = 'log-msg';
    text.textContent = message;

    line.append(time, levelNode, text);
    els.terminalOutput.appendChild(line);

    while (els.terminalOutput.children.length > 240) {
      els.terminalOutput.firstElementChild?.remove();
    }
    els.terminalOutput.scrollTop = els.terminalOutput.scrollHeight;
  }

  /* ----------------------------------------------------------------- health */

  async function loadHealth(options = {}) {
    const silent = Boolean(options.silent);
    try {
      const response = await fetch('/api/health', {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      state.model = data;
      renderModel(data);

      if (!state.healthLoaded) {
        state.healthLoaded = true;
        if (data.modelReady) {
          const metrics = data.metrics || {};
          log(
            'ok',
            `Модель загружена: Random Forest, ${data.nEstimators ?? '—'} деревьев, F1 ${formatPercent(
              (metrics.f1 || 0) * 100,
            )}.`,
          );
        } else {
          log('alert', data.error || 'Модель не обучена. Выполните npm run train.');
        }
      } else if (!silent) {
        log('ok', 'Состояние модели обновлено после переобучения.');
      }

      if (!state.thresholdTouched && !state.result) {
        const threshold = Number(data.threshold);
        if (Number.isFinite(threshold)) {
          state.threshold = clamp(threshold, 0.05, 0.95);
          setThresholdUI();
        }
      }

      return data;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка';
      renderModelError(message);
      if (!silent) {
        toast('Сервер недоступен. Проверьте, запущен ли npm start.', 'error');
      }
      log('error', `Сервер недоступен: ${message}`);
      return null;
    }
  }

  function renderModel(data) {
    const ready = Boolean(data.modelReady);
    const metrics = data.metrics || null;

    if (els.modelPill) {
      els.modelPill.dataset.state = ready ? 'ready' : 'error';
      els.modelPillText.textContent = ready ? 'Модель активна' : 'Модель не обучена';
    }

    if (els.modelBadge) {
      els.modelBadge.dataset.state = ready ? 'ready' : 'error';
      els.modelBadge.textContent = ready ? 'ГОТОВА' : 'НЕТ МОДЕЛИ';
    }

    if (els.modelStatusText) {
      els.modelStatusText.textContent = ready
        ? `Random Forest · ${data.nEstimators ?? '—'} деревьев · ${sourceLabel(data.source)}`
        : data.error || 'Модель не обучена. Загрузите CSV с Class или выполните npm run train.';
    }

    const setMetric = (node, value) => {
      if (node) {
        node.textContent = value;
      }
    };

    if (ready && metrics) {
      setMetric(els.statusPrecision, formatPercent(metrics.precision * 100));
      setMetric(els.statusRecall, formatPercent(metrics.recall * 100));
      setMetric(els.statusF1, formatPercent(metrics.f1 * 100));
      setMetric(els.statusAuc, Number(metrics.auc).toFixed(3));
      setMetric(els.statusTrees, formatInt(data.nEstimators || 0));
      setMetric(els.statusTrained, formatDate(data.trainedAt));
      setMetric(
        els.statusDataset,
        data.dataset
          ? `${formatInt(data.dataset.totalRows)} строк · ${formatInt(data.dataset.frauds)} мошеннических`
          : '—',
      );

      setMetric(els.heroTrees, data.nEstimators ?? '—');
      setMetric(els.heroF1, formatPercent(metrics.f1 * 100));
      setMetric(els.heroRecall, formatPercent(metrics.recall * 100));
      setMetric(els.heroAuc, Number(metrics.auc).toFixed(3));
    } else {
      [
        els.statusPrecision,
        els.statusRecall,
        els.statusF1,
        els.statusAuc,
        els.statusTrees,
        els.statusTrained,
        els.statusDataset,
        els.heroF1,
        els.heroRecall,
        els.heroAuc,
      ].forEach((node) => setMetric(node, '—'));
      setMetric(els.heroTrees, '—');
    }
  }

  function renderModelError(message) {
    if (els.modelPill) {
      els.modelPill.dataset.state = 'error';
      els.modelPillText.textContent = 'Сервер недоступен';
    }
    if (els.modelBadge) {
      els.modelBadge.dataset.state = 'error';
      els.modelBadge.textContent = 'ОФЛАЙН';
    }
    if (els.modelStatusText) {
      els.modelStatusText.textContent = `Нет связи с fraud-core: ${message}`;
    }
  }

  /* --------------------------------------------------------------- uploads */

  function validateFile(file, requireLabeled = false) {
    if (!file) {
      return false;
    }
    if (!file.name.toLowerCase().endsWith('.csv')) {
      toast('Выберите файл с расширением .csv.', 'error');
      log('error', `Отклонён файл ${file.name}: неверное расширение.`);
      return false;
    }
    const maxBytes = Number(state.model?.limits?.maxFileSizeMb || MAX_FILE_MB) * 1024 * 1024;
    if (file.size > maxBytes) {
      toast(
        `Файл больше ${state.model?.limits?.maxFileSizeMb || MAX_FILE_MB} МБ. Уменьшите датасет.`,
        'error',
      );
      log('error', `Отклонён файл ${file.name}: превышен лимит размера.`);
      return false;
    }
    if (file.size === 0) {
      toast('Файл пуст.', 'error');
      log('error', `Отклонён файл ${file.name}: 0 байт.`);
      return false;
    }
    if (requireLabeled && file.name.length === 0) {
      return false;
    }
    return true;
  }

  function setUploadProgress(percent, status, processing = false) {
    if (!els.uploadProgress) {
      return;
    }
    els.uploadProgress.classList.remove('is-hidden');
    els.uploadProgress.classList.toggle('is-processing', processing);
    if (els.uploadBar) {
      els.uploadBar.style.width = `${clamp(percent, 0, 100)}%`;
    }
    if (els.uploadPercent) {
      els.uploadPercent.textContent = `${Math.round(clamp(percent, 0, 100))}%`;
    }
    if (els.uploadStatus && status) {
      els.uploadStatus.textContent = status;
    }
  }

  function hideUploadProgress() {
    if (els.uploadProgress) {
      els.uploadProgress.classList.add('is-hidden');
      els.uploadProgress.classList.remove('is-processing');
    }
  }

  function showFileMeta(file) {
    if (!els.fileMeta) {
      return;
    }
    els.fileMeta.classList.remove('is-hidden');
    if (els.fileName) {
      els.fileName.textContent = file.name;
    }
    if (els.fileSize) {
      els.fileSize.textContent = formatBytes(file.size);
    }
  }

  function xhrUpload(url, file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.responseType = 'json';
      xhr.timeout = 10 * 60 * 1000;

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && onProgress) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };

      xhr.onload = () => {
        let payload = xhr.response;
        if (!payload && xhr.responseText) {
          try {
            payload = JSON.parse(xhr.responseText);
          } catch {
            payload = null;
          }
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(payload);
        } else {
          const message =
            (payload && payload.error) || `Сервер вернул ошибку ${xhr.status}.`;
          reject(new Error(message));
        }
      };

      xhr.onerror = () => reject(new Error('Сетевая ошибка при загрузке файла.'));
      xhr.ontimeout = () => reject(new Error('Превышено время ожидания обработки файла.'));
      xhr.onabort = () => reject(new Error('Загрузка отменена.'));

      const form = new FormData();
      form.append('file', file, file.name);
      xhr.send(form);
    });
  }

  async function handleUpload(file) {
    if (state.uploading || state.training) {
      return;
    }
    if (!validateFile(file)) {
      return;
    }

    state.uploading = true;
    els.dropzone?.classList.add('is-busy');
    els.dropzone?.setAttribute('aria-busy', 'true');
    showFileMeta(file);
    setUploadProgress(0, 'Загрузка файла…');
    log('info', `ЗАГРУЗКА ${file.name} · ${formatBytes(file.size)}`);

    try {
      const data = await xhrUpload('/api/upload', file, (percent) => {
        if (percent >= 100) {
          setUploadProgress(100, 'Модель оценивает транзакции…', true);
        } else {
          setUploadProgress(percent, 'Загрузка файла…');
        }
      });

      if (!data || data.success !== true) {
        throw new Error((data && data.error) || 'Некорректный ответ сервера.');
      }

      setUploadProgress(100, 'Сканирование завершено', true);
      applyScanResult(data);
      window.setTimeout(hideUploadProgress, 900);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка';
      hideUploadProgress();
      toast(message, 'error');
      log('error', `СКАНИРОВАНИЕ НЕ ВЫПОЛНЕНО: ${message}`);
    } finally {
      state.uploading = false;
      els.dropzone?.classList.remove('is-busy');
      els.dropzone?.removeAttribute('aria-busy');
    }
  }

  /* ----------------------------------------------------------- scan result */

  function applyScanResult(data) {
    state.result = data;
    state.threshold = clamp(Number(data.threshold) || 0.5, 0.05, 0.95);
    state.thresholdTouched = false;
    state.filters = { min: null, max: null, onlyFraud: false };
    state.sort = { key: 'probability', dir: 'desc' };
    state.page = 1;
    state.selectedId = data.rows && data.rows.length > 0 ? data.rows[0].index : null;
    state.chartsWarned = false;

    setThresholdUI();
    resetFilterInputs();
    renderResultHeader();
    renderResultWarnings();

    els.results?.classList.remove('is-hidden');

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        ensureCharts();
        renderAll();
        renderExplanation();
        window.FraudCharts?.resize();
      });
    });

    const fraudCount = Number(data.summary?.fraudCount) || 0;
    const risk = Number(data.summary?.amountAtRisk) || 0;
    const share = (Number(data.summary?.fraudShare) || 0) * 100;

    log(
      'ok',
      `СКАН ${formatInt(data.totalRows)} транзакций · порог ${formatPercent(
        state.threshold * 100,
        0,
      )} · обнаружено ${formatInt(fraudCount)}.`,
    );
    if (data.skippedRows > 0) {
      log('warn', `Пропущено некорректных строк: ${formatInt(data.skippedRows)}.`);
    }
    if (fraudCount > 0) {
      log(
        'alert',
        `АЛЕРТ: ${formatInt(fraudCount)} подозрительных операций на ${formatMoney(
          risk,
        )} (${formatPercent(share, 2)}).`,
      );
    } else {
      log('ok', 'Мошеннических транзакций при текущем пороге не обнаружено.');
    }

    toast(
      fraudCount > 0
        ? `Найдено ${formatInt(fraudCount)} подозрительных ${pluralize(fraudCount, [
            'операция',
            'операции',
            'операций',
          ])} на ${formatMoney(risk)}.`
        : 'Сканирование завершено: мошеннических операций не обнаружено.',
      fraudCount > 0 ? 'warn' : 'success',
    );

    window.setTimeout(() => {
      els.results?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 380);
  }

  function renderResultHeader() {
    if (!state.result) {
      return;
    }
    if (els.resultFile) {
      els.resultFile.textContent = state.result.fileName || 'transactions.csv';
    }
    if (els.resultMeta) {
      els.resultMeta.textContent = `${formatDate(state.result.generatedAt)} · ${formatInt(
        state.result.totalRows,
      )} строк`;
    }
  }

  function renderResultWarnings() {
    if (!els.resultWarnings || !state.result) {
      return;
    }

    const warnings = Array.isArray(state.result.warnings) ? [...state.result.warnings] : [];

    if (
      state.result.model &&
      state.model &&
      state.result.model.trainedAt &&
      state.model.trainedAt &&
      state.result.model.trainedAt !== state.model.trainedAt
    ) {
      warnings.push(
        'Модель была переобучена после этого сканирования. Результаты ниже рассчитаны предыдущей версией — загрузите CSV повторно.',
      );
    }

    els.resultWarnings.replaceChildren();
    if (warnings.length === 0) {
      els.resultWarnings.classList.add('is-hidden');
      return;
    }

    const list = document.createElement('ul');
    warnings.forEach((warning) => {
      const item = document.createElement('li');
      item.textContent = warning;
      list.appendChild(item);
    });
    els.resultWarnings.appendChild(list);
    els.resultWarnings.classList.remove('is-hidden');
  }

  /* ----------------------------------------------------------- thresholds */

  function curvePoint(threshold) {
    if (!state.result) {
      return null;
    }
    const key = Math.round(clamp(threshold, 0.05, 0.95) * 100) / 100;
    const points = Array.isArray(state.result.thresholds) ? state.result.thresholds : [];
    const exact = points.find((point) => Math.abs(Number(point.threshold) - key) < 1e-9);
    if (exact) {
      return {
        threshold: key,
        fraudCount: Number(exact.fraudCount) || 0,
        fraudShare: Number(exact.fraudShare) || 0,
        amountAtRisk: Number(exact.amountAtRisk) || 0,
      };
    }

    const rows = state.result.rows || [];
    const flagged = rows.filter((row) => Number(row.probability) >= key);
    const total = Number(state.result.totalRows) || rows.length;
    return {
      threshold: key,
      fraudCount: flagged.length,
      fraudShare: total > 0 ? flagged.length / total : 0,
      amountAtRisk: flagged.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
    };
  }

  function setThresholdUI() {
    if (els.thresholdSlider) {
      els.thresholdSlider.value = String(state.threshold);
      els.thresholdSlider.setAttribute(
        'aria-valuetext',
        `Порог ${Math.round(state.threshold * 100)} процентов`,
      );
    }
    if (els.thresholdValue) {
      els.thresholdValue.textContent = `${Math.round(state.threshold * 100)}%`;
    }
    if (els.thresholdHint) {
      if (state.threshold < 0.3) {
        els.thresholdHint.textContent =
          'Высокая чувствительность: больше алертов и выше нагрузка на ручную проверку.';
      } else if (state.threshold > 0.6) {
        els.thresholdHint.textContent =
          'Консервативный режим: только самые уверенные срабатывания модели.';
      } else {
        els.thresholdHint.textContent =
          'Сбалансированный режим: компромисс между полнотой и ложными тревогами.';
      }
    }
  }

  /* ---------------------------------------------------------------- render */

  function renderAll() {
    if (!state.result) {
      return;
    }
    const point = curvePoint(state.threshold);
    if (!point) {
      return;
    }
    renderSummary(point);
    renderCharts(point);
    renderBusiness(point);
    renderTable();
  }

  function renderSummary(point) {
    const total = Number(state.result.totalRows) || 0;
    const share = point.fraudShare * 100;

    if (els.metricTotal) {
      els.metricTotal.textContent = formatInt(total);
    }
    if (els.metricTotalNote) {
      els.metricTotalNote.textContent = state.result.truncated
        ? `${formatInt(state.result.rows.length)} в таблице`
        : `${formatInt(state.result.skippedRows || 0)} пропущено`;
    }
    if (els.metricShare) {
      els.metricShare.textContent = formatPercent(share, 2);
    }
    if (els.metricShareNote) {
      els.metricShareNote.textContent = `${formatInt(point.fraudCount)} из ${formatInt(total)}`;
    }
    if (els.metricDetected) {
      els.metricDetected.textContent = formatInt(point.fraudCount);
    }
    if (els.metricDetectedNote) {
      els.metricDetectedNote.textContent = `порог ${Math.round(state.threshold * 100)}%`;
    }
    if (els.metricRisk) {
      els.metricRisk.textContent = formatMoney(point.amountAtRisk);
    }
    if (els.pieNormal) {
      els.pieNormal.textContent = formatInt(total - point.fraudCount);
    }
    if (els.pieFraud) {
      els.pieFraud.textContent = formatInt(point.fraudCount);
    }
  }

  function ensureCharts() {
    if (!window.FraudCharts) {
      return false;
    }
    if (!window.FraudCharts.available) {
      window.FraudCharts.init();
    }
    if (!window.FraudCharts.available && !state.chartsWarned) {
      state.chartsWarned = true;
      toast('Chart.js не загрузился. Проверьте доступ к CDN.', 'warn');
      log('warn', 'Chart.js недоступен: графики не построены.');
    }
    return window.FraudCharts.available;
  }

  function renderCharts(point) {
    if (!state.result) {
      return;
    }
    const available = ensureCharts();
    if (!available) {
      return;
    }

    const flagged = (state.result.rows || [])
      .filter((row) => Number(row.probability) >= state.threshold)
      .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))
      .slice(0, 10);

    window.FraudCharts.update({
      pie: {
        normal: Math.max(0, Number(state.result.totalRows) - point.fraudCount),
        fraud: point.fraudCount,
      },
      bars: flagged,
    });

    if (els.barNote) {
      els.barNote.textContent =
        flagged.length > 0
          ? `Топ-${flagged.length} из ${formatInt(point.fraudCount)} сработавших операций при пороге ${Math.round(
              state.threshold * 100,
            )}%.`
          : 'При текущем пороге мошеннических транзакций нет.';
    }
  }

  function renderBusiness(point) {
    if (!state.result) {
      return;
    }

    const risk = Math.max(0, Number(point.amountAtRisk) || 0);
    const detected = Math.max(0, Number(point.fraudCount) || 0);
    const reviewCost = Math.max(0, state.rates.reviewCost);
    const recovery = clamp(state.rates.recoveryRate, 0, 100) / 100;

    const saved = risk * recovery;
    const reviewTotal = detected * reviewCost;
    const net = saved - reviewTotal;

    if (els.businessRisk) {
      els.businessRisk.textContent = formatMoney(risk);
    }
    if (els.savedAmount) {
      els.savedAmount.textContent = formatMoney(saved);
    }
    if (els.reviewCostTotal) {
      els.reviewCostTotal.textContent = formatMoney(reviewTotal);
    }
    if (els.netSaving) {
      els.netSaving.textContent = formatMoney(net);
      els.netSaving.classList.toggle('green', net >= 0);
      els.netSaving.classList.toggle('danger', net < 0);
    }
  }

  /* ----------------------------------------------------------------- table */

  function resetFilterInputs() {
    if (els.filterMin) {
      els.filterMin.value = '';
    }
    if (els.filterMax) {
      els.filterMax.value = '';
    }
    if (els.onlyFraud) {
      els.onlyFraud.checked = false;
    }
  }

  function readFilters() {
    const min = els.filterMin ? Number.parseFloat(els.filterMin.value) : Number.NaN;
    const max = els.filterMax ? Number.parseFloat(els.filterMax.value) : Number.NaN;
    state.filters = {
      min: Number.isFinite(min) ? min : null,
      max: Number.isFinite(max) ? max : null,
      onlyFraud: Boolean(els.onlyFraud && els.onlyFraud.checked),
    };
  }

  function getFilteredRows() {
    if (!state.result) {
      return [];
    }
    const { min, max, onlyFraud } = state.filters;
    return (state.result.rows || []).filter((row) => {
      const amount = Number(row.amount) || 0;
      if (min !== null && amount < min) {
        return false;
      }
      if (max !== null && amount > max) {
        return false;
      }
      if (onlyFraud && Number(row.probability) < state.threshold) {
        return false;
      }
      return true;
    });
  }

  function sortRows(rows) {
    const { key, dir } = state.sort;
    const factor = dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av =
        key === 'time'
          ? Number(a.time)
          : key === 'amount'
            ? Number(a.amount)
            : Number(a.probability);
      const bv =
        key === 'time'
          ? Number(b.time)
          : key === 'amount'
            ? Number(b.amount)
            : Number(b.probability);
      if (av === bv) {
        return (Number(b.amount) - Number(a.amount)) * factor;
      }
      return (av - bv) * factor;
    });
  }

  function renderTable() {
    if (!state.result || !els.resultsBody) {
      return;
    }

    const filtered = sortRows(getFilteredRows());
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    state.page = clamp(state.page, 1, pageCount);
    const start = (state.page - 1) * PAGE_SIZE;
    const pageRows = filtered.slice(start, start + PAGE_SIZE);

    els.resultsBody.replaceChildren();

    pageRows.forEach((row) => {
      const tr = document.createElement('tr');
      const isFraud = Number(row.probability) >= state.threshold;
      tr.dataset.id = String(row.index);
      tr.tabIndex = 0;
      tr.setAttribute('aria-label', `Транзакция ${row.index}, объяснить вердикт`);
      if (isFraud) {
        tr.classList.add('row-fraud');
      }
      if (String(row.index) === String(state.selectedId)) {
        tr.classList.add('is-selected');
      }

      const idCell = document.createElement('td');
      idCell.className = 'cell-id';
      idCell.textContent = `#${formatInt(row.index)}`;

      const timeCell = document.createElement('td');
      timeCell.textContent = formatSeconds(row.time);

      const amountCell = document.createElement('td');
      amountCell.className = 'cell-amount';
      amountCell.textContent = formatMoney(row.amount);

      const probabilityCell = document.createElement('td');
      const probWrap = document.createElement('div');
      probWrap.className = 'prob-wrap';
      const probBar = document.createElement('div');
      probBar.className = 'prob-bar';
      const probFill = document.createElement('span');
      probFill.style.width = `${clamp((Number(row.probability) || 0) * 100, 2, 100)}%`;
      probBar.appendChild(probFill);
      const probText = document.createElement('span');
      probText.className = 'prob-text';
      probText.textContent = `${(Number(row.probability) * 100).toFixed(1)}%`;
      probWrap.append(probBar, probText);
      probabilityCell.appendChild(probWrap);

      const verdictCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `verdict ${isFraud ? 'fraud' : 'safe'}`;
      badge.textContent = isFraud ? 'Мошенничество' : 'Норма';
      verdictCell.appendChild(badge);

      tr.append(idCell, timeCell, amountCell, probabilityCell, verdictCell);
      els.resultsBody.appendChild(tr);
    });

    if (els.tableEmpty) {
      els.tableEmpty.classList.toggle('is-hidden', pageRows.length > 0);
    }

    if (els.visibleCount) {
      els.visibleCount.textContent = `${formatInt(filtered.length)} ${pluralize(filtered.length, [
        'транзакция',
        'транзакции',
        'транзакций',
      ])}`;
    }

    if (els.pageInfo) {
      els.pageInfo.textContent = `Стр. ${state.page} из ${pageCount} · ${formatInt(filtered.length)}`;
    }
    if (els.pagePrev) {
      els.pagePrev.disabled = state.page <= 1;
    }
    if (els.pageNext) {
      els.pageNext.disabled = state.page >= pageCount;
    }

    document.querySelectorAll('.sort-btn').forEach((button) => {
      const active = button.dataset.sort === state.sort.key;
      button.classList.toggle('is-active', active);
      const arrow = button.querySelector('.sort-arrow');
      if (arrow) {
        arrow.textContent = active ? (state.sort.dir === 'asc' ? '↑' : '↓') : '↕';
      }
    });

    if (els.tableNote) {
      if (state.result.truncated) {
        els.tableNote.textContent = `Показаны ${formatInt(
          state.result.rows.length,
        )} наиболее подозрительных строк из ${formatInt(state.result.totalRows)}. Сводка и графики рассчитаны по всем транзакциям.`;
        els.tableNote.classList.remove('is-hidden');
      } else {
        els.tableNote.classList.add('is-hidden');
      }
    }
  }

  /* ----------------------------------------------------------- explanation */

  function selectRow(id) {
    state.selectedId = id;
    renderTable();
    renderExplanation();
    if (window.matchMedia('(max-width: 1040px)').matches) {
      document.querySelector('.explain-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function renderExplanation() {
    if (!state.result) {
      return;
    }
    const row = (state.result.rows || []).find(
      (item) => String(item.index) === String(state.selectedId),
    );

    if (!row) {
      els.explanationContent?.classList.add('is-hidden');
      els.explanationEmpty?.classList.remove('is-hidden');
      return;
    }

    els.explanationEmpty?.classList.add('is-hidden');
    els.explanationContent?.classList.remove('is-hidden');

    const probability = Number(row.probability) || 0;
    const isFraud = probability >= state.threshold;

    if (els.explainVerdict) {
      els.explainVerdict.classList.toggle('is-safe', !isFraud);
    }
    if (els.expVerdict) {
      els.expVerdict.textContent = isFraud ? 'МОШЕННИЧЕСТВО' : 'НОРМА';
      els.expVerdict.className = isFraud ? 'accent' : 'green';
    }
    if (els.expProb) {
      els.expProb.textContent = `Вероятность ${formatPercent(probability * 100, 1)} · порог ${Math.round(
        state.threshold * 100,
      )}%`;
    }
    if (els.expId) {
      els.expId.textContent = `#${formatInt(row.index)}`;
    }
    if (els.expTime) {
      els.expTime.textContent = `${formatSeconds(row.time)} (${formatInt(row.time)} с)`;
    }
    if (els.expAmount) {
      els.expAmount.textContent = formatMoney(row.amount);
    }
    if (els.expActual) {
      els.expActual.textContent =
        row.actualClass === 1
          ? 'мошенничество (Class=1)'
          : row.actualClass === 0
            ? 'норма (Class=0)'
            : 'не размечен';
      els.expActual.className =
        row.actualClass === 1 ? 'accent' : row.actualClass === 0 ? 'green' : '';
    }

    if (els.expBars) {
      els.expBars.replaceChildren();
      const features = Array.isArray(row.topFeatures) ? row.topFeatures.slice(0, 3) : [];
      if (features.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'explain-note';
        empty.textContent = 'Для этой транзакции нет данных о вкладе признаков.';
        els.expBars.appendChild(empty);
      }
      features.forEach((feature) => {
        const share = clamp(Number(feature.share) || 0, 0, 100);
        const item = document.createElement('div');
        item.className = `bar-item ${feature.direction === 'safe' ? 'is-safe' : ''}`;

        const head = document.createElement('div');
        head.className = 'bar-item-head';

        const nameWrap = document.createElement('span');
        nameWrap.className = 'bar-name';
        nameWrap.textContent = String(feature.name);
        const raw = document.createElement('span');
        raw.className = 'bar-raw';
        raw.textContent = ` ${Number(feature.value).toFixed(4).replace(/\.?0+$/, '')}`;
        nameWrap.appendChild(raw);

        const shareNode = document.createElement('span');
        shareNode.className = 'bar-share';
        shareNode.textContent = `${share.toFixed(1)}%`;

        head.append(nameWrap, shareNode);

        const track = document.createElement('div');
        track.className = 'bar-track';
        const fill = document.createElement('span');
        fill.className = 'bar-fill';
        fill.style.width = `${Math.max(3, share)}%`;
        track.appendChild(fill);

        item.append(head, track);
        els.expBars.appendChild(item);
      });
    }
  }

  /* -------------------------------------------------------------- exports */

  function flaggedFromFiltered() {
    return sortRows(getFilteredRows())
      .filter((row) => Number(row.probability) >= state.threshold)
      .sort((a, b) => (Number(b.probability) || 0) - (Number(a.probability) || 0));
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function downloadPdf() {
    if (!state.result) {
      return;
    }
    const point = curvePoint(state.threshold);
    if (!point) {
      return;
    }

    const flagged = flaggedFromFiltered().slice(0, 80).map((row) => ({
      index: row.index,
      time: row.time,
      amount: row.amount,
      probability: row.probability,
      prediction: Number(row.probability) >= state.threshold ? 1 : 0,
      actualClass: row.actualClass,
    }));

    const reviewCost = Math.max(0, state.rates.reviewCost);
    const recoveryRate = clamp(state.rates.recoveryRate, 0, 100) / 100;

    const payload = {
      fileName: state.result.fileName,
      generatedAt: new Date().toISOString(),
      threshold: state.threshold,
      summary: {
        total: state.result.totalRows,
        fraudCount: point.fraudCount,
        fraudShare: point.fraudShare,
        amountAtRisk: point.amountAtRisk,
        totalAmount: state.result.summary?.totalAmount || 0,
      },
      rows: flagged,
      rates: { reviewCost, recoveryRate },
      model: state.model
        ? {
            trainedAt: state.model.trainedAt,
            source: state.model.source,
            nEstimators: state.model.nEstimators,
            metrics: state.model.metrics,
          }
        : null,
    };

    const original = els.pdfBtn ? els.pdfBtn.innerHTML : '';
    if (els.pdfBtn) {
      els.pdfBtn.disabled = true;
      els.pdfBtn.setAttribute('aria-busy', 'true');
      els.pdfBtn.textContent = 'Формирование PDF…';
    }

    try {
      const response = await fetch('/api/report/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/pdf' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const name =
        match && match[1]
          ? match[1]
          : `techline-fraud-report-${new Date().toISOString().slice(0, 10)}.pdf`;
      downloadBlob(blob, name);

      log('ok', `PDF отчёт сформирован: ${name} (${formatBytes(blob.size)}).`);
      toast('PDF-отчёт скачан.', 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка';
      toast(`Не удалось сформировать PDF: ${message}`, 'error');
      log('error', `ОШИБКА PDF: ${message}`);
    } finally {
      if (els.pdfBtn) {
        els.pdfBtn.disabled = false;
        els.pdfBtn.removeAttribute('aria-busy');
        els.pdfBtn.innerHTML = original;
      }
    }
  }

  function escapeCsvCell(value) {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function downloadCsv() {
    if (!state.result) {
      return;
    }
    const flagged = flaggedFromFiltered();
    if (flagged.length === 0) {
      toast('При текущем пороге и фильтрах подозрительных транзакций нет.', 'warn');
      return;
    }

    const headers = [
      'Line',
      'Time',
      'Amount',
      'Fraud Probability',
      'Prediction',
      'Actual Class',
      'Top Features',
    ];
    const lines = [headers.join(',')];

    flagged.forEach((row) => {
      const features = (row.topFeatures || [])
        .map((feature) => `${feature.name}:${Number(feature.contribution).toFixed(4)}`)
        .join(' | ');
      lines.push(
        [
          row.index,
          row.time,
          row.amount,
          Number(row.probability).toFixed(6),
          Number(row.probability) >= state.threshold ? 1 : 0,
          row.actualClass === null || row.actualClass === undefined ? '' : row.actualClass,
          features,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    });

    const base = baseName(state.result.fileName).replace(/\.csv$/i, '');
    const fileName = `${base}-suspicious.csv`;
    const blob = new Blob([`\uFEFF${lines.join('\n')}\n`], {
      type: 'text/csv;charset=utf-8',
    });
    downloadBlob(blob, fileName);

    log('ok', `CSV подозрительных: ${formatInt(flagged.length)} строк → ${fileName}.`);
    toast(`CSV с ${formatInt(flagged.length)} ${pluralize(flagged.length, [
      'строкой',
      'строками',
      'строками',
    ])} скачан.`, 'success');
  }

  async function readApiError(response) {
    const contentType = response.headers.get('Content-Type') || '';
    if (contentType.includes('application/json')) {
      try {
        const data = await response.json();
        return data.error || `HTTP ${response.status}`;
      } catch {
        return `HTTP ${response.status}`;
      }
    }
    const text = await response.text();
    return text.slice(0, 240) || `HTTP ${response.status}`;
  }

  /* -------------------------------------------------------------- retrain */

  async function handleRetrain(file) {
    if (state.training || state.uploading) {
      return;
    }
    if (!validateFile(file, true)) {
      return;
    }

    state.training = true;
    const started = Date.now();
    if (els.retrainBtn) {
      els.retrainBtn.disabled = true;
    }
    if (els.trainStatus) {
      els.trainStatus.classList.remove('is-hidden');
    }
    if (els.trainStatusTitle) {
      els.trainStatusTitle.textContent = 'Обучение Random Forest…';
    }
    if (els.trainStatusNote) {
      els.trainStatusNote.textContent = 'Подготовка данных и балансировка классов';
    }

    const timer = window.setInterval(() => {
      const seconds = Math.round((Date.now() - started) / 1000);
      if (els.trainStatusNote) {
        els.trainStatusNote.textContent = `Прошло ${seconds} с · не закрывайте вкладку`;
      }
    }, 1000);

    log('info', `ОБУЧЕНИЕ: запуск переобучения на ${file.name} (${formatBytes(file.size)}).`);
    toast('Переобучение запущено. Это может занять несколько минут.', 'info');

    try {
      const form = new FormData();
      form.append('file', file, file.name);

      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 20 * 60 * 1000);

      let response;
      try {
        response = await fetch('/api/train', {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeout);
      }

      if (!response.ok) {
        throw new Error(await readApiError(response));
      }

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'Переобучение не выполнено.');
      }

      const metrics = data.metrics || {};
      log(
        'ok',
        `ОБУЧЕНИЕ завершено за ${(data.durationMs / 1000).toFixed(1)} с · F1 ${formatPercent(
          (metrics.f1 || 0) * 100,
        )} · recall ${formatPercent((metrics.recall || 0) * 100)} · AUC ${Number(
          metrics.auc || 0,
        ).toFixed(3)}.`,
      );

      await loadHealth({ silent: true });
      if (state.result) {
        renderResultWarnings();
      }

      toast(
        `Модель переобучена. F1 ${formatPercent((metrics.f1 || 0) * 100)}, recall ${formatPercent(
          (metrics.recall || 0) * 100,
        )}.`,
        'success',
      );
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Превышено время ожидания обучения.'
          : error instanceof Error
            ? error.message
            : 'неизвестная ошибка';
      toast(`Ошибка обучения: ${message}`, 'error');
      log('error', `ОБУЧЕНИЕ НЕ ВЫПОЛНЕНО: ${message}`);
    } finally {
      window.clearInterval(timer);
      state.training = false;
      if (els.retrainBtn) {
        els.retrainBtn.disabled = false;
      }
      if (els.trainStatus) {
        els.trainStatus.classList.add('is-hidden');
      }
      if (els.retrainInput) {
        els.retrainInput.value = '';
      }
    }
  }

  /* ----------------------------------------------------------------- rates */

  function loadRates() {
    try {
      const raw = window.localStorage.getItem('techline-fraud-rates');
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw);
      const cost = Number(parsed.reviewCost);
      const recovery = Number(parsed.recoveryRate);
      if (Number.isFinite(cost) && cost >= 0) {
        state.rates.reviewCost = cost;
      }
      if (Number.isFinite(recovery)) {
        state.rates.recoveryRate = clamp(recovery, 0, 100);
      }
    } catch {
      /* localStorage may be unavailable */
    }
  }

  function syncRateInputs() {
    if (els.costInput) {
      els.costInput.value = String(state.rates.reviewCost);
    }
    if (els.recoveryInput) {
      els.recoveryInput.value = String(state.rates.recoveryRate);
    }
  }

  function handleRateInput() {
    state.rates.reviewCost = Math.max(0, parseInputNumber(els.costInput, DEFAULT_RATES.reviewCost));
    state.rates.recoveryRate = clamp(
      parseInputNumber(els.recoveryInput, DEFAULT_RATES.recoveryRate),
      0,
      100,
    );
    try {
      window.localStorage.setItem('techline-fraud-rates', JSON.stringify(state.rates));
    } catch {
      /* ignore */
    }
    const point = curvePoint(state.threshold);
    if (point) {
      renderBusiness(point);
    }
  }

  /* ---------------------------------------------------------------- events */

  function setupEvents() {
    if (els.fileInput) {
      els.fileInput.addEventListener('click', (event) => event.stopPropagation());
      els.fileInput.addEventListener('change', () => {
        const file = els.fileInput.files && els.fileInput.files[0];
        if (file) {
          handleUpload(file);
        }
        els.fileInput.value = '';
      });
    }

    if (els.dropzone) {
      els.dropzone.addEventListener('click', (event) => {
        if (event.target === els.fileInput) {
          return;
        }
        if (state.uploading) {
          return;
        }
        els.fileInput?.click();
      });

      els.dropzone.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!state.uploading) {
            els.fileInput?.click();
          }
        }
      });

      ['dragenter', 'dragover'].forEach((type) => {
        els.dropzone.addEventListener(type, (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!state.uploading) {
            els.dropzone.classList.add('is-dragover');
          }
        });
      });

      ['dragleave', 'dragend'].forEach((type) => {
        els.dropzone.addEventListener(type, (event) => {
          event.preventDefault();
          event.stopPropagation();
          els.dropzone.classList.remove('is-dragover');
        });
      });

      els.dropzone.addEventListener('drop', (event) => {
        event.preventDefault();
        event.stopPropagation();
        els.dropzone.classList.remove('is-dragover');
        const file = event.dataTransfer?.files?.[0];
        if (file && !state.uploading) {
          handleUpload(file);
        }
      });
    }

    if (els.retrainBtn) {
      els.retrainBtn.addEventListener('click', () => {
        if (!state.training) {
          els.retrainInput?.click();
        }
      });
    }

    if (els.retrainInput) {
      els.retrainInput.addEventListener('change', () => {
        const file = els.retrainInput.files && els.retrainInput.files[0];
        if (file) {
          handleRetrain(file);
        }
      });
    }

    if (els.thresholdSlider) {
      let frame = null;
      els.thresholdSlider.addEventListener('input', () => {
        state.threshold = clamp(Number(els.thresholdSlider.value) || 0.5, 0.05, 0.95);
        state.thresholdTouched = true;
        state.page = 1;
        setThresholdUI();
        if (!frame) {
          frame = window.requestAnimationFrame(() => {
            frame = null;
            renderAll();
            renderExplanation();
          });
        }
      });
    }

    [els.filterMin, els.filterMax].forEach((input) => {
      input?.addEventListener('input', () => {
        readFilters();
        state.page = 1;
        renderTable();
      });
    });

    els.onlyFraud?.addEventListener('change', () => {
      readFilters();
      state.page = 1;
      renderTable();
    });

    els.filtersReset?.addEventListener('click', () => {
      resetFilterInputs();
      state.filters = { min: null, max: null, onlyFraud: false };
      state.page = 1;
      renderTable();
      log('info', 'Фильтры таблицы сброшены.');
    });

    document.querySelectorAll('.sort-btn').forEach((button) => {
      button.addEventListener('click', () => {
        const key = button.dataset.sort || 'probability';
        if (state.sort.key === key) {
          state.sort.dir = state.sort.dir === 'desc' ? 'asc' : 'desc';
        } else {
          state.sort.key = key;
          state.sort.dir = key === 'time' ? 'asc' : 'desc';
        }
        state.page = 1;
        renderTable();
      });
    });

    els.pagePrev?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        renderTable();
      }
    });

    els.pageNext?.addEventListener('click', () => {
      state.page += 1;
      renderTable();
    });

    els.resultsBody?.addEventListener('click', (event) => {
      const row = event.target.closest('tr[data-id]');
      if (row) {
        selectRow(row.dataset.id);
      }
    });

    els.resultsBody?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      const row = event.target.closest('tr[data-id]');
      if (row) {
        event.preventDefault();
        selectRow(row.dataset.id);
      }
    });

    els.pdfBtn?.addEventListener('click', downloadPdf);
    els.csvBtn?.addEventListener('click', downloadCsv);

    [els.costInput, els.recoveryInput].forEach((input) => {
      input?.addEventListener('input', handleRateInput);
      input?.addEventListener('change', () => {
        syncRateInputs();
        handleRateInput();
      });
    });

    els.terminalClear?.addEventListener('click', () => {
      els.terminalOutput?.replaceChildren();
      log('info', 'Журнал событий очищен.');
    });
  }

  /* ------------------------------------------------------------------ init */

  function init() {
    loadRates();
    syncRateInputs();
    setThresholdUI();
    setupEvents();

    log('dim', 'TECHLINE // установка защищённого канала...');
    log('info', 'Инициализация системы обнаружения мошенничества.');
    log('info', 'Проверка соединения с fraud-core...');

    loadHealth();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
