/* Scroll reveals, cursor glow and small ambient effects */
(function () {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function setupReveals() {
    const elements = Array.from(document.querySelectorAll('.reveal'));
    if (elements.length === 0) {
      return;
    }

    if (prefersReducedMotion || typeof window.IntersectionObserver === 'undefined') {
      elements.forEach((element) => element.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) {
            return;
          }
          const element = entry.target;
          const delay = Number(element.getAttribute('data-delay') || 0);
          element.style.transitionDelay = `${delay}ms`;
          element.classList.add('is-visible');
          observer.unobserve(element);
        });
      },
      {
        threshold: 0.12,
        rootMargin: '0px 0px -8% 0px',
      },
    );

    elements.forEach((element) => observer.observe(element));
  }

  function setupNav() {
    const nav = document.getElementById('site-nav');
    const progress = document.getElementById('scroll-bar');
    if (!nav && !progress) {
      return;
    }

    let ticking = false;

    const update = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      if (nav) {
        nav.classList.toggle('is-scrolled', scrollTop > 24);
      }
      if (progress) {
        const height = document.documentElement.scrollHeight - window.innerHeight;
        const ratio = height > 0 ? Math.min(1, Math.max(0, scrollTop / height)) : 0;
        progress.style.width = `${(ratio * 100).toFixed(2)}%`;
      }
      ticking = false;
    };

    window.addEventListener(
      'scroll',
      () => {
        if (!ticking) {
          window.requestAnimationFrame(update);
          ticking = true;
        }
      },
      { passive: true },
    );

    update();
  }

  function setupCursorGlow() {
    const glow = document.getElementById('cursor-glow');
    if (!glow || prefersReducedMotion) {
      return;
    }

    // The glow is a desktop nicety only: skip coarse/touch pointers.
    if (!window.matchMedia('(pointer: fine)').matches || !window.matchMedia('(hover: hover)').matches) {
      return;
    }

    let targetX = window.innerWidth / 2;
    let targetY = window.innerHeight / 2;
    let currentX = targetX;
    let currentY = targetY;
    let visible = false;
    let raf = null;

    const animate = () => {
      currentX += (targetX - currentX) * 0.16;
      currentY += (targetY - currentY) * 0.16;
      glow.style.transform = `translate3d(${currentX.toFixed(2)}px, ${currentY.toFixed(2)}px, 0)`;

      if (Math.abs(targetX - currentX) > 0.3 || Math.abs(targetY - currentY) > 0.3) {
        raf = window.requestAnimationFrame(animate);
      } else {
        raf = null;
      }
    };

    document.addEventListener(
      'mousemove',
      (event) => {
        targetX = event.clientX;
        targetY = event.clientY;
        if (!visible) {
          currentX = targetX;
          currentY = targetY;
          visible = true;
          glow.classList.add('is-active');
        }
        if (!raf) {
          raf = window.requestAnimationFrame(animate);
        }
      },
      { passive: true },
    );

    document.addEventListener('mouseleave', () => {
      visible = false;
      glow.classList.remove('is-active');
    });

    window.addEventListener('blur', () => {
      visible = false;
      glow.classList.remove('is-active');
    });
  }

  function setupRadarParallax() {
    if (prefersReducedMotion) {
      return;
    }
    const hero = document.getElementById('hero');
    const panel = document.querySelector('.radar-panel');
    if (!hero || !panel || !window.matchMedia('(pointer: fine)').matches) {
      return;
    }

    let frame = null;
    let lastX = 0;
    let lastY = 0;

    hero.addEventListener(
      'mousemove',
      (event) => {
        const rect = hero.getBoundingClientRect();
        lastX = (event.clientX - rect.left) / rect.width - 0.5;
        lastY = (event.clientY - rect.top) / rect.height - 0.5;

        if (frame) {
          return;
        }

        frame = window.requestAnimationFrame(() => {
          panel.style.rotate = `${(lastX * 2.2).toFixed(2)}deg`;
          panel.style.translate = `${(lastX * 5).toFixed(2)}px ${(lastY * 5).toFixed(2)}px`;
          frame = null;
        });
      },
      { passive: true },
    );

    hero.addEventListener('mouseleave', () => {
      panel.style.rotate = '';
      panel.style.translate = '';
    });
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function randomInt(min, max) {
    return Math.floor(randomBetween(min, max + 1));
  }

  function formatTenge(value) {
    return `${new Intl.NumberFormat('ru-RU').format(value)} ₸`;
  }

  function setupTicker() {
    const track = document.querySelector('.ticker-track');
    if (!track) {
      return;
    }

    const groups = Array.from(track.querySelectorAll('.ticker-group'));
    if (groups.length !== 2) {
      return;
    }

    const baseItems = Array.from(groups[0].children).map((node) => node.cloneNode(true));
    if (baseItems.length === 0) {
      return;
    }

    let sets = 0;
    let scheduled = false;

    const syncDuration = () => {
      const width = groups[0].getBoundingClientRect().width;
      if (width > 0) {
        track.style.animationDuration = `${Math.max(24, width / 27).toFixed(2)}s`;
      }
    };

    const fill = (count) => {
      groups.forEach((group) => {
        group.replaceChildren();
        for (let set = 0; set < count; set += 1) {
          baseItems.forEach((item) => group.appendChild(item.cloneNode(true)));
        }
      });
      sets = count;
      syncDuration();
    };

    const layout = () => {
      scheduled = false;
      const width = groups[0].getBoundingClientRect().width;
      if (width === 0 || sets === 0) {
        return;
      }
      const perSet = width / sets;
      // Each group must cover the viewport with a safety margin so the loop never shows a gap.
      const needed = Math.max(1, Math.ceil((window.innerWidth + 200) / perSet));
      if (needed !== sets) {
        fill(needed);
      } else {
        syncDuration();
      }
    };

    fill(1);

    const requestLayout = () => {
      if (scheduled) {
        return;
      }
      scheduled = true;
      window.requestAnimationFrame(layout);
    };

    window.addEventListener('resize', requestLayout, { passive: true });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(requestLayout).catch(() => {});
    }
  }

  function setupTransactionField() {
    const field = document.getElementById('tx-field');
    if (!field) {
      return;
    }

    const positionDot = (dot) => {
      dot.style.left = `${randomBetween(2, 98).toFixed(2)}%`;
      dot.style.top = `${randomBetween(4, 96).toFixed(2)}%`;
    };

    for (let index = 0; index < 20; index += 1) {
      const dot = document.createElement('span');
      dot.className = 'tx-dot';
      const fraud = Math.random() < 0.3;
      dot.style.setProperty('--dot-size', `${randomBetween(2, 4).toFixed(1)}px`);
      dot.style.setProperty('--dot-color', fraud ? '#e53935' : '#4caf50');
      dot.style.setProperty('--dot-opacity', randomBetween(0.25, 0.5).toFixed(2));
      dot.style.setProperty('--dot-duration', `${randomBetween(7, 13).toFixed(1)}s`);
      dot.style.setProperty('--dot-delay', `${(-randomBetween(0, 13)).toFixed(1)}s`);
      positionDot(dot);

      if (!prefersReducedMotion) {
        // Reposition while the dot is invisible at the end of each fade cycle.
        dot.addEventListener('animationiteration', () => positionDot(dot), { passive: true });
      }

      field.appendChild(dot);
    }
  }

  function setupNightScene() {
    const stage = document.getElementById('night-stage');
    const svg = document.getElementById('city-svg');
    const road = document.getElementById('city-road');
    const laneRight = document.getElementById('lane-right');
    const laneLeft = document.getElementById('lane-left');
    if (!stage || !svg || !road || !laneRight || !laneLeft) {
      return;
    }

    const ground = 270;
    const windows = [];

    const make = (name, attrs) => {
      const node = document.createElementNS(SVG_NS, name);
      Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
      return node;
    };

    const addRect = (parent, attrs) => {
      const rect = make('rect', attrs);
      parent.appendChild(rect);
      return rect;
    };

    const addWindows = (part) => {
      const margin = 6;
      const stepX = 14;
      const stepY = 16;
      const cols = Math.floor((part.w - margin * 2) / stepX);
      const rows = Math.floor((part.h - margin * 2) / stepY);

      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const dark = Math.random() < 0.24;
          const fraud = !dark && Math.random() < 0.1;
          const windowRect = addRect(svg, {
            x: (part.x + margin + col * stepX).toFixed(1),
            y: (part.y + margin + row * stepY).toFixed(1),
            width: 5,
            height: 5,
            rx: 0.8,
            class: dark ? 'city-window is-dark' : 'city-window',
            fill: fraud ? '#e53935' : '#f0c27a',
            opacity: dark ? '0.07' : randomBetween(0, 0.65).toFixed(2),
          });

          if (!dark) {
            windowRect.dataset.tip = fraud ? 'fraud' : 'ok';
            if (fraud) {
              windowRect.dataset.amount = String(randomInt(5, 500) * 100);
            }
            windows.push(windowRect);
          }
        }
      }
    };

    const addBuilding = (x, width, height, stepped) => {
      addRect(svg, {
        x,
        y: ground - height,
        width,
        height,
        class: 'city-building',
      });
      addWindows({ x, y: ground - height, w: width, h: height });

      if (stepped) {
        const topWidth = Math.max(10, Math.round(width * 0.56));
        const topHeight = Math.min(34, Math.round(height * 0.26));
        const topX = x + (width - topWidth) / 2;
        const topY = ground - height - topHeight;
        addRect(svg, {
          x: topX,
          y: topY,
          width: topWidth,
          height: topHeight,
          class: 'city-step',
        });
        addWindows({ x: topX, y: topY, w: topWidth, h: topHeight });
      }
    };

    // Central tower with antenna.
    const towerX = 566;
    const towerWidth = 68;
    const towerHeight = 232;
    addRect(svg, {
      x: towerX,
      y: ground - towerHeight,
      width: towerWidth,
      height: towerHeight,
      class: 'city-building',
    });
    addWindows({ x: towerX, y: ground - towerHeight, w: towerWidth, h: towerHeight });

    const towerTop = {
      x: towerX + 16,
      y: ground - towerHeight - 26,
      w: 36,
      h: 26,
    };
    addRect(svg, {
      x: towerTop.x,
      y: towerTop.y,
      width: towerTop.w,
      height: towerTop.h,
      class: 'city-step',
    });
    addWindows({ x: towerTop.x, y: towerTop.y, w: towerTop.w, h: towerTop.h });

    svg.appendChild(
      make('line', {
        x1: 600,
        y1: 4,
        x2: 600,
        y2: towerTop.y,
        class: 'city-antenna',
      }),
    );
    svg.appendChild(make('line', { x1: 594, y1: 13, x2: 606, y2: 13, class: 'city-antenna' }));
    svg.appendChild(make('circle', { cx: 600, cy: 4, r: 2, class: 'city-beacon' }));

    // Left and right blocks of the skyline.
    let cursor = 8;
    while (cursor < towerX - 16) {
      const width = randomInt(30, 62);
      if (cursor + width > towerX - 12) {
        break;
      }
      addBuilding(cursor, width, randomInt(56, 168), Math.random() < 0.42);
      cursor += width + randomInt(4, 10);
    }

    cursor = towerX + towerWidth + 14;
    while (cursor < 1188) {
      const width = randomInt(30, 62);
      if (cursor + width > 1192) {
        break;
      }
      addBuilding(cursor, width, randomInt(56, 172), Math.random() < 0.42);
      cursor += width + randomInt(4, 10);
    }

    svg.appendChild(
      make('line', {
        x1: 0,
        y1: ground,
        x2: 1200,
        y2: ground,
        class: 'city-antenna',
        opacity: '0.85',
      }),
    );
    svg.dataset.buildings = String(svg.querySelectorAll('.city-building').length);

    // Windows change state slowly; never faster than once per second.
    let windowTimer = null;

    const stopWindows = () => {
      if (windowTimer) {
        window.clearInterval(windowTimer);
        windowTimer = null;
      }
    };

    const startWindows = () => {
      if (windowTimer || motionQuery.matches || windows.length === 0) {
        return;
      }
      windowTimer = window.setInterval(() => {
        if (motionQuery.matches) {
          stopWindows();
          return;
        }
        const changes = randomInt(4, 9);
        for (let index = 0; index < changes; index += 1) {
          const windowRect = windows[randomInt(0, windows.length - 1)];
          const lit = Math.random() < 0.38;
          windowRect.style.opacity = lit
            ? windowRect.dataset.tip === 'fraud'
              ? '0.85'
              : '0.68'
            : '0.08';
        }
      }, 2400);
    };

    startWindows();
    motionQuery.addEventListener('change', (event) => {
      if (event.matches) {
        stopWindows();
      } else {
        startWindows();
      }
    });

    // Cars: seven vehicles, three of them suspicious and a bit faster.
    const carSvg = (fraud) => `
      <svg viewBox="0 0 68 28" fill="none" aria-hidden="true">
        <path d="M3 20.5 6.5 12l7-5.5h27L50 12l12 3v5.5H3Z" fill="#120b0d" stroke="${fraud ? '#e53935' : '#3a3a3a'}" stroke-width="1" />
        <path d="M15 12.5h11V7.2H19.5L15 12.5Z" fill="#1c1113" stroke="#3a3a3a" stroke-width="0.8" />
        <path d="M29 7.2v5.3h14l-4.5-5.3H29Z" fill="#1c1113" stroke="#3a3a3a" stroke-width="0.8" />
        <circle cx="18" cy="21" r="3.2" fill="#0a0507" stroke="#3a3a3a" />
        <circle cx="18" cy="21" r="1.3" fill="#3a3a3a" />
        <circle cx="50" cy="21" r="3.2" fill="#0a0507" stroke="#3a3a3a" />
        <circle cx="50" cy="21" r="1.3" fill="#3a3a3a" />
        <rect class="car-head" x="59" y="15.5" width="6" height="3" rx="1.2" fill="${fraud ? '#ffd79a' : '#f0c27a'}" />
        <rect class="car-tail" x="3" y="15.5" width="4" height="3" rx="1" fill="${fraud ? '#ff5a4f' : '#e53935'}" />
      </svg>`;

    const cars = [
      { lane: 'right', fraud: false, duration: 17, delay: -2, width: 54, staticLeft: '8%' },
      { lane: 'right', fraud: true, duration: 13, delay: -9, width: 58, staticLeft: '38%' },
      { lane: 'right', fraud: false, duration: 19, delay: -14, width: 50, staticLeft: '66%' },
      { lane: 'right', fraud: false, duration: 15, delay: -5, width: 60, staticLeft: '84%' },
      { lane: 'left', fraud: true, duration: 12, delay: -3, width: 57, staticLeft: '16%' },
      { lane: 'left', fraud: false, duration: 18, delay: -11, width: 53, staticLeft: '46%' },
      { lane: 'left', fraud: true, duration: 14, delay: -7, width: 59, staticLeft: '74%' },
    ];

    cars.forEach((config) => {
      const car = document.createElement('div');
      car.className = `night-car${config.fraud ? ' is-fraud' : ''}`;
      car.style.setProperty('--car-w', `${config.width}px`);
      car.style.setProperty('--car-static', config.staticLeft);
      car.style.animationDuration = `${config.duration}s`;
      car.style.animationDelay = `${config.delay}s`;
      car.dataset.tip = config.fraud ? 'fraud' : 'ok';

      if (config.fraud) {
        car.dataset.amount = String(randomInt(5, 500) * 100);
        car.setAttribute('aria-label', `Подозрительная операция, ${formatTenge(Number(car.dataset.amount))}`);
      } else {
        car.setAttribute('aria-label', 'Операция в норме');
      }

      car.tabIndex = 0;
      car.setAttribute('role', 'img');
      car.innerHTML = carSvg(config.fraud);
      (config.lane === 'right' ? laneRight : laneLeft).appendChild(car);
    });

    const updateMetrics = () => {
      stage.style.setProperty('--city-h', `${Math.max(120, svg.getBoundingClientRect().height - 30)}px`);
      road.style.setProperty('--road-w', `${road.getBoundingClientRect().width}px`);
    };

    updateMetrics();

    let metricsFrame = null;
    window.addEventListener(
      'resize',
      () => {
        if (metricsFrame) {
          return;
        }
        metricsFrame = window.requestAnimationFrame(() => {
          metricsFrame = null;
          updateMetrics();
        });
      },
      { passive: true },
    );

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(updateMetrics).catch(() => {});
    }
  }

  function setupNightTooltips() {
    const tooltip = document.getElementById('night-tooltip');
    if (!tooltip) {
      return;
    }

    let currentTarget = null;

    const textFor = (target) =>
      target.dataset.tip === 'fraud'
        ? `Подозрительная операция · ${formatTenge(Number(target.dataset.amount || 0))}`
        : 'Операция в норме';

    const position = (x, y) => {
      const rect = tooltip.getBoundingClientRect();
      let left = x + 14;
      let top = y - rect.height - 12;

      if (left + rect.width > window.innerWidth - 10) {
        left = x - rect.width - 14;
      }
      if (left < 10) {
        left = 10;
      }
      if (top < 10) {
        top = y + 16;
      }
      if (top + rect.height > window.innerHeight - 10) {
        top = window.innerHeight - rect.height - 10;
      }

      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    };

    const show = (target, x, y) => {
      currentTarget = target;
      tooltip.textContent = textFor(target);
      tooltip.dataset.kind = target.dataset.tip;
      tooltip.classList.add('is-visible');
      tooltip.setAttribute('aria-hidden', 'false');
      position(x, y);
    };

    const hide = () => {
      currentTarget = null;
      tooltip.classList.remove('is-visible');
      tooltip.setAttribute('aria-hidden', 'true');
    };

    const asTip = (target) => {
      if (!target || typeof target.closest !== 'function') {
        return null;
      }
      return target.closest('.city-window:not(.is-dark), .night-car');
    };

    const city = document.getElementById('city-svg');
    if (city) {
      city.addEventListener(
        'pointerover',
        (event) => {
          const tip = asTip(event.target);
          if (!tip || event.pointerType === 'touch') {
            return;
          }
          show(tip, event.clientX, event.clientY);
        },
        { passive: true },
      );

      city.addEventListener(
        'pointermove',
        (event) => {
          if (!currentTarget || !currentTarget.classList.contains('city-window')) {
            return;
          }
          position(event.clientX, event.clientY);
        },
        { passive: true },
      );

      city.addEventListener('pointerout', (event) => {
        const tip = asTip(event.target);
        if (!tip) {
          return;
        }
        const next = event.relatedTarget;
        if (next && next.closest && next.closest('.city-window') === tip) {
          return;
        }
        hide();
      });

      city.addEventListener('click', (event) => {
        const tip = asTip(event.target);
        if (!tip) {
          return;
        }
        if (!window.matchMedia('(hover: none)').matches && event.pointerType !== 'touch') {
          return;
        }
        if (currentTarget === tip && tooltip.classList.contains('is-visible')) {
          hide();
        } else {
          show(tip, event.clientX, event.clientY);
        }
      });
    }

    document.querySelectorAll('.night-car').forEach((car) => {
      car.addEventListener(
        'pointerenter',
        (event) => {
          if (event.pointerType === 'touch') {
            return;
          }
          show(car, event.clientX, event.clientY);
        },
        { passive: true },
      );

      car.addEventListener(
        'pointermove',
        (event) => {
          if (currentTarget !== car) {
            return;
          }
          position(event.clientX, event.clientY);
        },
        { passive: true },
      );

      car.addEventListener('pointerleave', hide);

      car.addEventListener('focus', () => {
        const rect = car.getBoundingClientRect();
        show(car, rect.left + rect.width / 2, rect.top);
      });

      car.addEventListener('blur', hide);

      car.addEventListener('click', (event) => {
        if (!window.matchMedia('(hover: none)').matches && event.pointerType !== 'touch') {
          return;
        }
        if (currentTarget === car && tooltip.classList.contains('is-visible')) {
          hide();
        } else {
          const rect = car.getBoundingClientRect();
          show(car, event.clientX || rect.left + rect.width / 2, event.clientY || rect.top);
        }
      });
    });

    document.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'touch') {
        return;
      }
      if (asTip(event.target)) {
        return;
      }
      hide();
    });

    window.addEventListener('scroll', hide, { passive: true });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupReveals();
    setupNav();
    setupCursorGlow();
    setupRadarParallax();
    setupTicker();
    setupTransactionField();
    setupNightScene();
    setupNightTooltips();
  });
})();
