import 'reflect-metadata';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
process.env.TZ = 'America/Lima';
const env = join(__dirname, '..', '..', '.env');
if (existsSync(env)) process.loadEnvFile(env);

import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AuthController, Guardia } from './auth';
import { Api } from './api';
import { Consulta } from './consulta';
import { Huellero } from './huellero';
import { q } from './db';

@Module({ controllers: [AuthController, Consulta, Api], providers: [Huellero, { provide: APP_GUARD, useClass: Guardia }] })
class App {}

(async () => {
  if (!process.env.DATABASE_URL || (process.env.JWT_SECRETO ?? '').length < 32) throw new Error('Falta el archivo .env. Ejecuta primero instalar.bat');
  await q('select 1 from regla limit 1');
  const app = await NestFactory.create<NestExpressApplication>(App, { logger: ['error', 'warn'] });
  if (process.env.DETRAS_DE_PROXY === 'si') app.set('trust proxy', 'loopback');
  app.use(helmet({
    contentSecurityPolicy: { directives: { scriptSrc: ["'self'", "'unsafe-inline'"], upgradeInsecureRequests: null } },
    hsts: process.env.HTTPS === 'si', crossOriginOpenerPolicy: process.env.HTTPS === 'si', originAgentCluster: false,
  }));
  app.useBodyParser('raw', { type: 'application/octet-stream', limit: '5mb' });
  app.use(cookieParser());
  app.use('/api', (req: any, res: any, next: any) => {
    res.setHeader('Cache-Control', 'no-store');
    // Solo se aceptan cambios enviados desde las propias páginas del sistema
    const origen = req.headers.origin;
    if (!['GET', 'HEAD'].includes(req.method) && origen && origen.split('://')[1] !== req.headers.host) return res.status(403).json({ message: 'Origen no permitido' });
    next();
  });
  app.useStaticAssets(join(__dirname, '..', 'public'), { index: 'index.html' });
  const puerto = Number(process.env.PUERTO || 3200), host = process.env.HOST || '127.0.0.1';
  await app.listen(puerto, host);
  console.log(`Sistema de Asistencia listo en http://${host === '0.0.0.0' ? 'localhost' : host}:${puerto}`);
  if (process.env.ABRIR === 'si' && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `http://localhost:${puerto}`], { windowsHide: true, stdio: 'ignore' });
})().catch(e => { console.error('No se pudo iniciar:', e.message); process.exit(1); });
