import fs from 'node:fs';
import path from 'node:path';

import express, { type Express } from 'express';

import { config } from './config';
import apiRouter, { apiErrorHandler, modelService } from './routes/api';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '8mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use('/api', apiRouter);

  fs.mkdirSync(config.dirs.public, { recursive: true });
  app.use(
    express.static(config.dirs.public, {
      maxAge: config.nodeEnv === 'production' ? '1h' : 0,
      etag: true,
    }),
  );

  app.get('*', (request, response, next) => {
    if (request.path.startsWith('/api/')) {
      next();
      return;
    }
    response.sendFile(path.join(config.dirs.public, 'index.html'));
  });

  app.use(apiErrorHandler);

  return app;
}

function start(): void {
  fs.mkdirSync(config.dirs.data, { recursive: true });
  fs.mkdirSync(config.dirs.models, { recursive: true });

  const status = modelService.load();
  if (status.modelReady) {
    console.log(
      `[model] Загружена модель от ${status.trainedAt ?? '—'}: F1=${status.metrics?.f1 ?? '—'}, деревьев=${status.nEstimators ?? '—'}.`,
    );
  } else {
    console.warn(`[model] ${status.error ?? 'Модель не загружена.'}`);
    console.warn('[model] Запустите «npm run train» или переобучите модель через интерфейс.');
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log('');
    console.log('  TECHLINE BANK // AI FRAUD DETECTION SYSTEM');
    console.log(`  Сервер запущен: http://localhost:${config.port}`);
    console.log(`  Режим: ${config.nodeEnv}`);
    console.log('');
  });

  const shutdown = (signal: string): void => {
    console.log(`\n[server] Получен ${signal}, остановка...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  server.on('error', (error) => {
    console.error('[server] Не удалось запустить сервер:', error.message);
    process.exitCode = 1;
  });
}

if (require.main === module) {
  start();
}

export default createApp;
