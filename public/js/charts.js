/* Chart.js visualisations for TechLine Bank fraud scanner */
(function () {
  'use strict';

  const COLORS = {
    normal: '#4CAF50',
    fraud: '#E53935',
    text: '#F0EDE6',
    muted: '#A9A29A',
    panel: '#22181A',
    panel2: '#2A1E20',
    border: '#3A3A3A',
    grid: 'rgba(240, 237, 230, 0.07)',
  };

  let pieChart = null;
  let barChart = null;
  let chartReady = false;

  function hasChart() {
    return typeof window.Chart !== 'undefined';
  }

  function compactNumber(value) {
    const number = Number(value) || 0;
    if (Math.abs(number) >= 1000000) {
      return `${(number / 1000000).toFixed(1).replace('.', ',')} млн`;
    }
    if (Math.abs(number) >= 1000) {
      return `${(number / 1000).toFixed(1).replace('.', ',')} тыс`;
    }
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(number);
  }

  function money(value) {
    return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(
      Number(value) || 0,
    )} ₸`;
  }

  function centerTextPlugin() {
    return {
      id: 'techlineCenterText',
      afterDraw(chart) {
        const meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data || !meta.data[0]) {
          return;
        }
        const { ctx, chartArea } = chart;
        if (!chartArea) {
          return;
        }
        const x = (chartArea.left + chartArea.right) / 2;
        const y = (chartArea.top + chartArea.bottom) / 2;
        const total = chart.$centerTotal || 0;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        ctx.fillStyle = COLORS.muted;
        ctx.font = '600 9px "Cinzel", Georgia, serif';
        ctx.letterSpacing = '3px';
        ctx.fillText('СКАНИРОВАНО', x, y - 16);

        ctx.fillStyle = COLORS.text;
        ctx.font = '600 27px "Cinzel", Georgia, serif';
        ctx.fillText(new Intl.NumberFormat('ru-RU').format(total), x, y + 11);

        ctx.fillStyle = 'rgba(240, 237, 230, 0.35)';
        ctx.font = '400 8px "Inter", sans-serif';
        ctx.letterSpacing = '1px';
        ctx.fillText('ТРАНЗАКЦИЙ', x, y + 33);

        ctx.restore();
      },
    };
  }

  function baseLegend() {
    return {
      display: false,
    };
  }

  function initPie() {
    const canvas = document.getElementById('pie-chart');
    if (!canvas || pieChart) {
      return;
    }

    pieChart = new window.Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: ['Норма', 'Мошенничество'],
        datasets: [
          {
            data: [1, 0],
            backgroundColor: [COLORS.normal, COLORS.fraud],
            borderColor: COLORS.panel,
            borderWidth: 3,
            hoverBorderColor: COLORS.panel,
            hoverOffset: 7,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '75%',
        animation: {
          duration: 800,
          easing: 'easeOutQuart',
        },
        layout: { padding: 6 },
        plugins: {
          legend: baseLegend(),
          tooltip: {
            backgroundColor: '#140C0E',
            borderColor: COLORS.border,
            borderWidth: 1,
            titleColor: COLORS.text,
            bodyColor: COLORS.muted,
            padding: 10,
            displayColors: true,
            callbacks: {
              label(context) {
                const value = Number(context.raw) || 0;
                const total = context.dataset.data.reduce((sum, item) => sum + Number(item), 0);
                const share = total > 0 ? ((value / total) * 100).toFixed(2) : '0.00';
                return ` ${context.label}: ${new Intl.NumberFormat('ru-RU').format(value)} (${share}%)`;
              },
            },
          },
        },
      },
      plugins: [centerTextPlugin()],
    });
  }

  function initBar() {
    const canvas = document.getElementById('bar-chart');
    if (!canvas || barChart) {
      return;
    }

    barChart = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: [],
        datasets: [
          {
            label: 'Сумма',
            data: [],
            backgroundColor: 'rgba(229, 57, 53, 0.62)',
            hoverBackgroundColor: '#E53935',
            borderColor: 'rgba(255, 131, 124, 0.75)',
            borderWidth: 1,
            borderRadius: 4,
            borderSkipped: false,
            maxBarThickness: 34,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650, easing: 'easeOutQuart' },
        layout: { padding: { top: 8 } },
        scales: {
          x: {
            grid: { display: false },
            border: { color: 'rgba(58, 58, 58, 0.7)' },
            ticks: {
              color: COLORS.muted,
              font: { family: 'Inter', size: 9 },
              maxRotation: 0,
              autoSkip: false,
            },
          },
          y: {
            beginAtZero: true,
            grid: { color: COLORS.grid },
            border: { display: false },
            ticks: {
              color: COLORS.muted,
              font: { family: 'Inter', size: 9 },
              callback(value) {
                return compactNumber(value);
              },
            },
          },
        },
        plugins: {
          legend: baseLegend(),
          tooltip: {
            backgroundColor: '#140C0E',
            borderColor: COLORS.border,
            borderWidth: 1,
            titleColor: COLORS.text,
            bodyColor: COLORS.muted,
            padding: 10,
            callbacks: {
              title(items) {
                return items[0] ? `Транзакция ${items[0].label}` : '';
              },
              label(context) {
                const index = context.dataIndex;
                const probability = context.dataset.probabilities?.[index];
                const parts = [`Сумма: ${money(context.raw)}`];
                if (typeof probability === 'number') {
                  parts.push(`Вероятность: ${(probability * 100).toFixed(1)}%`);
                }
                return parts;
              },
            },
          },
        },
      },
    });
  }

  function updatePie(normal, fraud) {
    if (!pieChart) {
      return;
    }
    const safeNormal = Math.max(0, Number(normal) || 0);
    const safeFraud = Math.max(0, Number(fraud) || 0);
    pieChart.data.datasets[0].data = [safeNormal, safeFraud];
    pieChart.$centerTotal = safeNormal + safeFraud;
    pieChart.update();
  }

  function updateBar(items) {
    if (!barChart) {
      return;
    }
    const list = Array.isArray(items) ? items.slice(0, 10) : [];
    barChart.data.labels = list.length > 0 ? list.map((item) => `#${item.index}`) : ['Нет данных'];
    barChart.data.datasets[0].data = list.length > 0 ? list.map((item) => Number(item.amount) || 0) : [0];
    barChart.data.datasets[0].probabilities =
      list.length > 0 ? list.map((item) => Number(item.probability) || 0) : [];
    barChart.update();
  }

  function update(payload) {
    if (!chartReady) {
      return;
    }
    const pie = payload && payload.pie ? payload.pie : { normal: 0, fraud: 0 };
    updatePie(pie.normal, pie.fraud);
    updateBar(payload && payload.bars ? payload.bars : []);
  }

  function init() {
    if (!hasChart()) {
      chartReady = false;
      return false;
    }

    initPie();
    initBar();
    chartReady = Boolean(pieChart && barChart);
    return chartReady;
  }

  function resize() {
    if (pieChart) {
      pieChart.resize();
    }
    if (barChart) {
      barChart.resize();
    }
  }

  window.FraudCharts = {
    init,
    update,
    resize,
    get available() {
      return chartReady;
    },
    colors: COLORS,
  };
})();
