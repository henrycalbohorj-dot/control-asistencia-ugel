import { Body, CanActivate, Controller, createParamDecorator, ExecutionContext, ForbiddenException, Get, HttpCode, HttpException, Injectable, Post, Req, Res, SetMetadata, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { q } from './db';

export interface Usuario { id: number; usuario: string; nombre: string; rol: 'ADMIN' | 'PERSONAL'; debe_cambiar: boolean; sesion: number }
export const Publico = () => SetMetadata('publico', true);
export const SoloAdmin = () => SetMetadata('admin', true);
/** Lo unico que PERSONAL puede hacer ademas de consultar: sincronizar, y registrar permisos o justificaciones */
export const TambienPersonal = () => SetMetadata('personal', true);
export const Quien = createParamDecorator((_: unknown, c: ExecutionContext): Usuario => c.switchToHttp().getRequest().usuario);

const secreto = () => { const s = process.env.JWT_SECRETO; if (!s || s.length < 32) throw new Error('Falta JWT_SECRETO en .env'); return s; };
const COOKIE = 'asistencia';
const opciones = () => ({ httpOnly: true, sameSite: 'strict' as const, secure: process.env.HTTPS === 'si', path: '/' });
const HASH_FALSO = bcrypt.hashSync('no-existe', 12);

export async function auditar(req: Request, usuario: string, accion: string, detalle: object = {}) {
  await q('insert into auditoria(usuario, accion, detalle, ip) values ($1,$2,$3,$4)', [usuario, accion, JSON.stringify(detalle), req.ip]);
}
export function validarClave(c: unknown): string {
  if (typeof c !== 'string' || c.length < 10 || Buffer.byteLength(c) > 72) throw new BadRequestException('La contraseña debe tener entre 10 y 72 caracteres');
  if (!/[a-zA-Z]/.test(c) || !/\d/.test(c)) throw new BadRequestException('La contraseña debe combinar letras y números');
  return c;
}

@Injectable()
export class Guardia implements CanActivate {
  constructor(private r: Reflector) {}
  async canActivate(c: ExecutionContext) {
    const meta = (k: string) => this.r.getAllAndOverride<boolean>(k, [c.getHandler(), c.getClass()]);
    if (meta('publico')) return true;
    const req = c.switchToHttp().getRequest();
    let id: number, sesion: number;
    try { ({ id, sesion } = jwt.verify(req.cookies?.[COOKIE] ?? '', secreto(), { algorithms: ['HS256'] }) as any); }
    catch { throw new UnauthorizedException('Inicia sesión'); }
    const [u] = await q<Usuario>('select id, usuario, nombre, rol, debe_cambiar, sesion from usuario where id=$1 and activo', [id]);
    if (!u || u.sesion !== sesion) throw new UnauthorizedException('Inicia sesión');
    if (u.debe_cambiar && !req.path.startsWith('/api/auth/')) throw new ForbiddenException('Primero cambia tu contraseña');
    // PERSONAL solo consulta: ninguna ruta que cambie datos le responde, este marcada o no
    if (u.rol !== 'ADMIN' && (meta('admin') || (!['GET', 'HEAD'].includes(req.method) && !req.path.startsWith('/api/auth/') && !meta('personal')))) throw new ForbiddenException('Solo Informática puede hacer esto');
    req.usuario = u;
    return true;
  }
}

const intentos = new Map<string, { n: number; hasta: number }>();

@Controller('api/auth')
export class AuthController {
  @Publico() @Post('entrar') @HttpCode(200)
  async entrar(@Body() b: any, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const nombre = String(b?.usuario ?? '').trim().toLowerCase().slice(0, 60), clave = String(b?.clave ?? '');
    const llave = `${req.ip}|${nombre}`, t = intentos.get(llave);
    if (t && t.hasta < Date.now()) intentos.delete(llave);
    else if (t && t.n >= 5) throw new HttpException('Demasiados intentos. Espera 15 minutos.', 429);
    const [u] = await q('select * from usuario where usuario=$1 and activo', [nombre]);
    const ok = await bcrypt.compare(clave, u?.clave_hash ?? HASH_FALSO);
    if (!u || !ok) {
      if (intentos.size > 5000) intentos.clear();
      intentos.set(llave, { n: (intentos.get(llave)?.n ?? 0) + 1, hasta: Date.now() + 15 * 60e3 });
      await auditar(req, nombre || '(vacío)', 'INGRESO FALLIDO');
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }
    intentos.delete(llave);
    res.cookie(COOKIE, jwt.sign({ id: u.id, sesion: u.sesion }, secreto(), { expiresIn: '9h' }), { ...opciones(), maxAge: 9 * 3600e3 });
    await auditar(req, u.usuario, 'INGRESO');
    return { ok: true };
  }
  @Get('yo') yo(@Quien() u: Usuario) { const { sesion, ...resto } = u; return resto; }
  @Publico() @Post('salir') @HttpCode(200)
  salir(@Res({ passthrough: true }) res: Response) { res.clearCookie(COOKIE, opciones()); return { ok: true }; }
  @Post('clave') @HttpCode(200)
  async clave(@Body() b: any, @Quien() u: Usuario, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const [f] = await q('select clave_hash from usuario where id=$1', [u.id]);
    if (!(await bcrypt.compare(String(b?.actual ?? ''), f.clave_hash))) throw new BadRequestException('La contraseña actual no es correcta');
    const nueva = validarClave(b?.nueva);
    if (nueva === b.actual) throw new BadRequestException('La nueva contraseña debe ser distinta');
    await q('update usuario set clave_hash=$1, debe_cambiar=false, sesion=sesion+1 where id=$2', [await bcrypt.hash(nueva, 12), u.id]);
    await auditar(req, u.usuario, 'CAMBIO DE CONTRASEÑA');
    res.clearCookie(COOKIE, opciones());
    return { ok: true };
  }
}
