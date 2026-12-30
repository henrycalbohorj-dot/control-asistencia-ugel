// Enlace del trabajador: con su DNI y su contraseña ve y descarga SOLO su asistencia. No escribe nada ni abre el resto del sistema
import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpException, NotFoundException, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import * as bcrypt from 'bcryptjs';
import { randomInt } from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { auditar, Publico } from './auth';
import type { Dia } from './calculo';
import { CUMPLE } from './calculo';
import { asistencia, FilaAsistencia, HOY, limpio, rango, sumar } from './comun';
import { q } from './db';
import { mandar } from './excel';
import { miExcel } from './mi-excel';

const COOKIE = 'mi_asistencia', MINUTOS = 20;
const HASH_FALSO = bcrypt.hashSync('no-existe', 10);
const secreto = () => `${process.env.JWT_SECRETO}|consulta`; // distinto del que usan INFORMATICA y PERSONAL: esta sesion no sirve en otras rutas
const opciones = () => ({ httpOnly: true, sameSite: 'strict' as const, secure: process.env.HTTPS === 'si', path: '/api/consulta' });

/** Intentos fallidos recientes */
const fallos = new Map<string, { n: number; hasta: number }>();
function vigente<T extends { hasta: number }>(m: Map<string, T>, k: string, nuevo: () => T): T { let x = m.get(k); if (!x || x.hasta < Date.now()) { if (m.size > 5000) m.clear(); m.set(k, x = nuevo()); } return x; }

export const reloj = (h: string) => { const n = +h.slice(0, 2); return `${n % 12 || 12}:${h.slice(3, 5)} ${n < 12 ? 'am' : 'pm'}`; };
export const enPalabras = (m: number) => { const h = Math.floor(m / 60), r = m % 60, a = h ? `${h} ${h === 1 ? 'hora' : 'horas'}` : '', b = r || !h ? `${r} ${r === 1 ? 'minuto' : 'minutos'}` : ''; return [a, b].filter(Boolean).join(' y '); };
export type Tono = 'bien' | 'tarde' | 'falta' | 'olvido' | 'libre';
export interface MiDia { fecha: string; horas: [string, string, string, string]; tarde: [boolean, boolean]; resultado: string; tono: Tono; trabajado: number; tarda: number }

const NOMBRE = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
function diasDe(d: string) {
  const k = ['1', '2', '3', '4', '5', '6', '0'].filter(x => d.includes(x)), n = k.map(x => NOMBRE[+x]);
  if (k.length === 7) return 'todos los días';
  return '1234560'.includes(k.join('')) && k.length > 2 ? `de ${n[0]} a ${n[n.length - 1]}` : n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}` : n[0] ?? '';
}
/** Los horarios que Informatica le asigno en esas fechas. Son varios si cambio de horario a medio camino */
function horariosDe(x: FilaAsistencia) {
  return x.horarios.map(({ desde, regla: r }) => ({ desde, texto: `${diasDe(r.dias)}, de ${reloj(r.m_ingreso)} a ${reloj(r.m_salida)}${r.t_ingreso ? ` y de ${reloj(r.t_ingreso)} a ${reloj(r.t_salida!)}` : ''}` }))
    .filter((h, i, l) => !i || h.texto !== l[i - 1].texto);
}
/** El dia contado en una frase. No revela el motivo de un permiso ni la fecha de nacimiento */
function frase(d: Dia, corte: string): [string, Tono] {
  const donde: Record<string, string> = { 'entrada mañana': 'el ingreso de la mañana', 'salida mañana': 'la salida de la mañana', 'entrada tarde': 'el ingreso de la tarde', 'salida tarde': 'la salida de la tarde', entrada: 'su ingreso', salida: 'su salida' };
  const sin = d.sinMarcar.map(s => donde[s] ?? s), olvido = sin.length ? `no marcó ${sin.length > 1 ? sin.slice(0, -1).join(', ') + ' ni ' + sin[sin.length - 1] : sin[0]}` : '', t = d.tardeM + d.tardeT, media = d.faltaM !== d.faltaT ? `no vino en la ${d.faltaM ? 'mañana' : 'tarde'}` : '';
  const juntar = (...x: string[]) => { const p = x.filter(Boolean), s = p.length > 2 ? `${p.slice(0, -1).join(', ')} y ${p[p.length - 1]}` : p.join(' y '); return s.charAt(0).toUpperCase() + s.slice(1); };
  if (d.feriado === CUMPLE) return ['Día libre', 'libre'];
  if (d.feriado) return [`Feriado: ${d.feriado}`, 'libre'];
  if (!d.laborable) return ['Día no laborable', 'libre'];
  if (d.faltaM && d.faltaT) return ['No vino', 'falta'];
  if (t) return [juntar(`llegó ${enPalabras(t)} tarde`, media, olvido), 'tarde'];
  if (media) return [juntar(media, olvido), 'falta'];
  if (d.justTarde) return [juntar('tardanza justificada', olvido), 'libre'];
  if (d.justM && d.justT) return ['Con permiso', 'libre'];
  if (olvido) return [juntar(olvido), 'olvido'];
  if (d.justM || d.justT) return [`Con permiso en la ${d.justM ? 'mañana' : 'tarde'}`, 'libre'];
  return d.marcas.length ? ['Bien', 'bien'] : [d.fecha < corte.slice(0, 10) ? 'Sin marcas' : 'Todavía sin marcas', 'libre'];
}
/** Primer dia completo que guarda el sistema. Lo anterior no se trajo del huellero y no debe mostrarse como falta */
export async function primerDia(): Promise<string | null> {
  const d: string | null = (await q("select to_char(importar_desde, 'YYYY-MM-DD HH24:MI:SS') as d from ajuste"))[0]?.d ?? null;
  return !d ? null : d.endsWith('00:00:00') ? d.slice(0, 10) : sumar(d.slice(0, 10), 1);
}
function contar(x: FilaAsistencia, corte: string, primero: string | null) {
  // Tolerancia: se descuenta lo que ya habia gastado antes del rango elegido, para no repetir tardanzas de otros dias
  const u = x.dias[0], antes = u ? u.acumulado - u.tardeM - u.tardeT : 0, exceso = Math.max(0, x.exceso - Math.max(0, antes - x.regla.tolerancia_mes));
  const usados = primero && u?.fecha.slice(0, 7) === x.dias[x.dias.length - 1].fecha.slice(0, 7) ? x.usados - antes : x.usados;
  const p = x.persona, r = x.regla;
  const dias: MiDia[] = x.dias.filter(d => d.fecha <= corte.slice(0, 10) && (d.marcas.length || ((d.laborable || d.feriado) && d.fecha >= p.fecha_inicio))).map(d => {
    const [resultado, tono] = frase(d, corte), h = (v?: string) => v ? reloj(v) : '';
    return { fecha: d.fecha, horas: d.corrido ? [h(d.ingresoM), '', '', h(d.salidaM)] : [h(d.ingresoM), h(d.salidaM), h(d.ingresoT), h(d.salidaT)], tarde: [d.tardeM > 0, d.tardeT > 0], resultado, tono, trabajado: d.trabajado, tarda: d.tardeM + d.tardeT };
  });
  return {
    nombre: p.nombre, dni: p.dni, regimen: p.regimen, area: p.area, cargo: p.cargo, corte, actualizado: reloj(corte.slice(11, 16)), corrido: x.dias.length > 0 && x.dias.every(d => d.corrido), controla: p.controla,
    horarios: horariosDe(x),
    tolerancia: r.tolerancia_mes, usados, primero, vino: x.asistidos, veces: x.tardanzas, minutos: x.minutos, tardanza: primero && usados !== x.usados ? Math.max(0, usados - r.tolerancia_mes) : exceso, faltas: x.faltas, medias: x.medias, olvidos: x.incompletos, dias,
  };
}
export type MiAsistencia = ReturnType<typeof contar>;

/** Palabra y cuatro numeros: facil de dictar y de escribir, sin letras ni numeros que se confundan */
const PALABRAS = ['Paloma', 'Camino', 'Naranja', 'Ventana', 'Campana', 'Estrella', 'Semilla', 'Escuela', 'Girasol', 'Caballo', 'Madera', 'Pelota', 'Cometa', 'Jardin', 'Manzana', 'Tambor', 'Puente', 'Guitarra', 'Barco', 'Cereza', 'Farol', 'Laguna', 'Melon', 'Zapato'];
export const claveNueva = () => PALABRAS[randomInt(PALABRAS.length)] + Array.from({ length: 4 }, () => '23456789'[randomInt(8)]).join('');
/** Minimo 6 caracteres y nada que se adivine a la primera */
export function claveSimple(c: unknown, dni: string): string {
  const t = typeof c === 'string' ? c.trim() : '';
  if (t.length < 6 || Buffer.byteLength(t) > 72) throw new BadRequestException('La contraseña debe tener al menos 6 caracteres');
  if (t.includes(dni)) throw new BadRequestException('La contraseña no puede ser el DNI: es lo primero que alguien probaría');
  if (/^(.)\1+$/.test(t) || '01234567890'.includes(t) || '9876543210'.includes(t)) throw new BadRequestException('Esa contraseña es muy fácil de adivinar. Prueba con una palabra y números, como en el botón Sugerir.');
  return t;
}
@Publico()
@Controller('api/consulta')
export class Consulta {
  private async modo(): Promise<string> { return (await q('select consulta from ajuste'))[0]?.consulta ?? 'APAGADO'; }
  /** Cada pedido confirma que siga activo y que no le hayan cambiado o quitado la contraseña */
  private async quien(req: Request): Promise<{ id: number; nombre: string }> {
    if (await this.modo() === 'APAGADO') throw new ForbiddenException('La consulta no está disponible por ahora. Pregunte en Informática.');
    let s: any; try { s = jwt.verify(req.cookies?.[COOKIE] ?? '', secreto(), { algorithms: ['HS256'] }); } catch { throw new UnauthorizedException('Ingrese otra vez, por favor'); }
    const [p] = await q('select p.id, p.nombre from persona p join clave_personal c on c.persona_id=p.id where p.id=$1 and p.activo and c.sesion=$2', [s.persona, s.sesion ?? 0]);
    if (!p) throw new UnauthorizedException('Ingrese otra vez, por favor'); return p;
  }
  private async datos(req: Request, f: any): Promise<MiAsistencia> {
    const { id } = await this.quien(req), [pide, z] = rango(f), dia1 = await primerDia(), a = dia1 && dia1 > pide ? dia1 : pide;
    if (a > z) throw new NotFoundException(`El sistema tiene marcaciones desde el ${a.split('-').reverse().join('/')}. Elija una fecha más reciente.`);
    const d = await asistencia(a, z, { ids: String(id) });
    if (d.filas[0]) return contar(d.filas[0], d.corte, a > pide ? a : null);
    throw new NotFoundException('Usted no tiene marcaciones registradas en esas fechas.');
  }

  @Get('estado') async estado(@Req() req: Request) {
    const modo = await this.modo(); let nombre: string | null = null;
    if (modo !== 'APAGADO') try { nombre = (await this.quien(req)).nombre; } catch {}
    return { modo, nombre };
  }
  @Post() @HttpCode(200) async entrar(@Body() b: any, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const ip = req.ip ?? '', dni = limpio(b?.dni).replace(/\D/g, ''), clave = typeof b?.clave === 'string' ? b.clave.trim().slice(0, 72) : '';
    if (await this.modo() === 'APAGADO') throw new ForbiddenException('La consulta no está disponible por ahora. Pregunte en Informática.');
    if (!/^\d{8}$/.test(dni)) throw new BadRequestException('Escriba los 8 números de su DNI');
    // Tres frenos: a esa persona desde esa PC, a esa persona desde cualquier lugar, y a esa PC probando con muchos DNI
    const frenos = ([[`${ip}|${dni}`, 5], [dni, 20], [ip, 40]] as [string, number][]).map(([k, max]) => ({ max, f: vigente(fallos, k, () => ({ n: 0, hasta: Date.now() + 10 * 60e3 })) }));
    if (frenos.some(x => x.f.n >= x.max)) throw new HttpException('Demasiados intentos. Espere 10 minutos y vuelva a probar.', 429);
    frenos.forEach(x => x.f.n++); // se cuenta antes de comprobar, para que no sirva enviar muchos a la vez
    const [p] = await q('select p.id, p.nombre, c.clave_hash, c.sesion from persona p join clave_personal c on c.persona_id=p.id where p.dni=$1 and p.activo', [dni]);
    const ok = await bcrypt.compare(clave, p?.clave_hash ?? HASH_FALSO);
    if (!p || !ok) { await auditar(req, 'enlace', 'INGRESO FALLIDO AL ENLACE', { dni }); throw new UnauthorizedException('El DNI o la contraseña no son correctos. Si no recuerda su contraseña o aún no la tiene, pídala en Informática.'); }
    fallos.delete(`${ip}|${dni}`); frenos.slice(1).forEach(x => x.f.n--);
    await q('update clave_personal set ultimo=now() where persona_id=$1', [p.id]); await auditar(req, 'enlace', 'CONSULTA DE ASISTENCIA', { persona: p.nombre });
    res.cookie(COOKIE, jwt.sign({ persona: p.id, sesion: p.sesion }, secreto(), { expiresIn: `${MINUTOS}m` }), { ...opciones(), maxAge: MINUTOS * 60e3 });
    return { nombre: p.nombre };
  }
  @Post('salir') @HttpCode(200) salir(@Res({ passthrough: true }) res: Response) { res.clearCookie(COOKIE, opciones()); return { ok: true }; }
  @Get('datos') ver(@Query() f: any, @Req() req: Request) { return this.datos(req, f); }
  @Get('excel') async excel(@Query() f: any, @Req() req: Request, @Res() res: Response) {
    const d = await this.datos(req, f), hasta = f.hasta > HOY() ? HOY() : f.hasta;
    await mandar(res, miExcel(d, d.primero ?? f.desde, hasta), `mi_asistencia_${d.primero ?? f.desde}_${hasta}`);
  }
}
