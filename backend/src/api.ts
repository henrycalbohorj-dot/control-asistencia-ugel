import { claveNueva, claveSimple, primerDia } from './consulta';
import { networkInterfaces } from 'node:os';
import { BadRequestException, Body, ConflictException, ForbiddenException, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import * as bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { q, tx } from './db';
import { auditar, Quien, SoloAdmin, TambienPersonal, Usuario, validarClave } from './auth';
import { asistencia, describir, fecha, filtro, HOY, indicadores, limpio, PERSONA, rango, REGLAS, sumar, texto, uno } from './comun';
import { hoja, hora, mandar, pintar, reporte } from './excel';
import { cifrar, descifrar, Huellero } from './huellero';
import { leerExcel, nacimientoValido, REGIMENES, leerClaves } from './importar';

/** Direccion de esta PC en la red del huellero. Deja fuera las de VirtualBox o VPN, que no abren en otras PC */
function direcciones(): string[] {
  if (process.env.HOST !== '0.0.0.0' || process.env.DETRAS_DE_PROXY === 'si') return [];
  const todas = Object.values(networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) as { address: string; netmask: string }[];
  const n = (ip: string) => ip.split('.').reduce((a, x) => a * 256 + +x, 0), h = n(process.env.HUELLERO_IP ?? ''), mia = todas.filter(i => { const t = 2 ** 32 - n(i.netmask); return Math.floor(n(i.address) / t) === Math.floor(h / t); });
  return (mia.length ? mia : todas).map(i => i.address);
}
const TIPOS = ['Permiso', 'Justificación', 'Licencia', 'Vacaciones', 'Comisión de servicio', 'Descanso médico', 'Compensación', 'Otro'] as const;
const METODO: Record<number, string> = { 1: 'Huella', 3: 'Clave', 4: 'Tarjeta', 15: 'Rostro', 100: 'Registro manual' };
const FORMAS = ['HUELLA', 'DNI', 'CODIGO'] as const;
const nacimiento = (f: any, oblig: boolean) => { if (!limpio(f) && !oblig) return null; const t = fecha(f, 'Fecha de nacimiento'); if (!nacimientoValido(t)) throw new BadRequestException('Revisa la fecha de nacimiento'); return t; };
const clavePin = (c: any, oblig: boolean) => { const t = limpio(c); if (!t && !oblig) return ''; if (!/^\d{4,8}$/.test(t)) throw new BadRequestException('La clave para marcar debe tener de 4 a 8 números'); return t; };
const dniValido = (d: any, oblig = true) => { const t = texto(d, 'DNI', 8, oblig); if (t && !/^\d{8}$/.test(t)) throw new BadRequestException('El DNI debe tener 8 dígitos'); return t || null; };

@Controller('api')
export class Api {
  constructor(private huellero: Huellero) {}

  /* ---------- Consulta ---------- */
  @Get('opciones') async opciones() {
    const personas = await q(`select ${PERSONA} from persona p where exists(select 1 from codigo k where k.persona_id=p.id) order by p.activo desc, p.nombre`);
    return { personas: personas.map(p => ({ id: p.id, nombre: p.nombre, dni: p.dni, codigos: p.codigos, regimen: p.regimen, area: p.area, horario_id: p.horario_id, activo: p.activo })), horarios: await q('select id, nombre from horario order by id'), areas: [...new Set(personas.map(p => p.area).filter(Boolean))].sort() };
  }
  @Get('asistencia') async asistencia(@Query() f: any) {
    const [a, z] = rango(f), d = await asistencia(a, z, f), detalle = f.detalle === 'si', largo = d.calendario.length > 62;
    let previo = null;
    if (f.comparar === 'si') { // mismo numero de dias, justo antes; si empieza en dia 1, los mismos dias del mes anterior
      const n = (Date.parse(z) - Date.parse(a)) / 864e5; let pa = sumar(a, -n - 1), pz = sumar(a, -1);
      if (a.endsWith('-01')) { const fin = sumar(a, -1); pa = fin.slice(0, 8) + '01'; const hasta = z > d.corte.slice(0, 10) && d.corte.slice(0, 10) >= a ? d.corte.slice(0, 10) : z; pz = sumar(pa, (Date.parse(hasta) - Date.parse(a)) / 864e5); if (z.slice(0, 7) === a.slice(0, 7) && pz > fin) pz = fin; }
      previo = { desde: pa, hasta: pz, ...indicadores((await asistencia(pa, pz, f)).filas) };
    }
    return { desde: a, hasta: z, corte: d.corte, regla: d.regla, calendario: d.calendario, indicadores: indicadores(d.filas), previo,
      regimenes: REGIMENES.map(r => ({ regimen: r, ...indicadores(d.filas.filter(x => x.persona.regimen === r)) })),
      filas: d.filas.map(({ dias, letras, ...r }) => ({ ...r, dias: detalle ? dias.map((x, i) => ({ ...x, e: letras[i] })) : largo ? undefined
        : dias.map((x, i) => ({ e: letras[i], m: x.tardeM + x.tardeT, h: [x.ingresoM, x.salidaM, x.ingresoT, x.salidaT].map(h => h?.slice(0, 5) ?? '') })) })) };
  }
  @Get('asistencia/excel') async excel(@Query() f: any, @Quien() u: Usuario, @Req() req: Request, @Res() res: Response) {
    const [a, z] = rango(f), d = await asistencia(a, z, f), t = await describir(f);
    if (!d.filas.length) throw new NotFoundException('No hay personas con esos filtros');
    await auditar(req, u.usuario, 'DESCARGAR REPORTE', { desde: a, hasta: z, filtros: t });
    await mandar(res, reporte(d, a, z, t, u.nombre), `asistencia_${a}_${z}`);
  }

  private async buscarMarcas(f: any, limite: number, salto: number, admin = true) {
    const [a, z] = rango(f), ps = (await q(`select ${PERSONA} from persona p`)).filter(filtro(f)), porId = new Map(ps.map(p => [p.id, p]));
    const w = `from marcacion m join codigo k using(codigo) left join marca_manual mm on mm.marcacion_id=m.id left join marca_anulada ma on ma.marcacion_id=m.id left join marca_editada me on me.marcacion_id=m.id
      where m.fecha_hora >= $1::date and m.fecha_hora < $2::date + 1 and k.persona_id = any($3::int[]) and ma.eliminada is not true and ($4 = '' or ($4='validas' and ma.marcacion_id is null) or ($4='corregidas' and (ma.marcacion_id is not null or mm.marcacion_id is not null or me.marcacion_id is not null))) and ($5 or ma.marcacion_id is null)`, v = [a, z, [...porId.keys()], admin ? limpio(f.estado) : '', admin];
    const [{ total }] = await q(`select count(*) as total ${w}`, v);
    const filas = (await q(`select m.id, coalesce(me.fecha_hora, m.fecha_hora) as fecha_hora, case when me.marcacion_id is not null then m.fecha_hora end as original, case when me.marcacion_id is not null then me.sentido else mm.sentido end as sentido, me.motivo as edicion, m.codigo, m.metodo, k.persona_id, mm.sustento, coalesce(ma.usuario, me.usuario, mm.usuario) as usuario, ma.motivo, ma.marcacion_id is not null as anulada ${w} order by 2 desc, m.id desc limit ${limite} offset ${salto}`, v))
      .map(({ persona_id, metodo, original, edicion, usuario, motivo, sustento, ...m }) => ({ ...m, ...(admin ? { original, edicion, usuario, motivo, sustento, metodo: METODO[metodo] ?? `Método ${metodo}` } : {}), persona: porId.get(persona_id) }));
    return { desde: a, hasta: z, total, filas };
  }
  /** Un cuadro por trabajador: cuantas veces marco y sus horas del ultimo dia */
  @Get('marcaciones') async marcaciones(@Query() f: any) {
    const [a, z] = rango(f), ps = (await q(`select ${PERSONA} from persona p where p.activo or exists(select 1 from marcacion m join codigo k using(codigo) where k.persona_id=p.id and m.fecha_hora >= $1::date and m.fecha_hora < $2::date + 1)`, [a, z])).filter(p => p.codigos.length).filter(filtro(f));
    const r = new Map((await q(`with v as (select k.persona_id, m.fecha_hora from marca_valida m join codigo k using(codigo) where m.fecha_hora >= $1::date and m.fecha_hora < $2::date + 1 and k.persona_id = any($3::int[])),
      u as (select persona_id, max(fecha_hora)::date as d from v group by 1)
      select v.persona_id, count(*) as total, count(distinct v.fecha_hora::date) as dias, u.d as ultimo, array_agg(to_char(v.fecha_hora,'HH24:MI') order by v.fecha_hora) filter (where v.fecha_hora::date = u.d) as horas from v join u using(persona_id) group by v.persona_id, u.d`, [a, z, ps.map(p => p.id)])).map(({ persona_id, ...x }) => [persona_id, x]));
    // Que horas de ese dia fueron un ingreso tarde, segun el horario asignado a cada persona
    const tarde = new Map<number, { h: string; min: number }[]>(), ids = [...r.keys()] as number[];
    if (ids.length) { const desde = [...r.values()].reduce((m: string, x: any) => x.ultimo < m ? x.ultimo : m, z);
      for (const x of (await asistencia(desde, z, { ids: ids.join(',') })).filas) { const d = x.dias.find(y => y.fecha === (r.get(x.persona.id) as any)?.ultimo); if (d) tarde.set(x.persona.id, ([[d.ingresoM, d.tardeM], [d.ingresoT, d.tardeT]] as [string | undefined, number][]).filter(([h, m]) => h && m > 0).map(([h, m]) => ({ h: h!.slice(0, 5), min: m }))); } }
    return { desde: a, hasta: z, filas: ps.map(p => ({ persona: p, total: 0, dias: 0, ultimo: null, horas: [], tardes: tarde.get(p.id) ?? [], ...r.get(p.id) })).sort((x, y) => x.persona.nombre.localeCompare(y.persona.nombre)) };
  }
  @Get('marcaciones/excel') async marcacionesExcel(@Query() f: any, @Quien() u: Usuario, @Req() req: Request, @Res() res: Response) {
    const todo = u.rol === 'ADMIN', d = await this.buscarMarcas(f, 50_001, 0, todo), t = await describir(f);
    if (d.total > 50_000) throw new BadRequestException('Son más de 50 000 marcaciones. Reduce el rango de fechas.');
    const wb = new ExcelJS.Workbook(), dmy = (s: string) => s.split('-').reverse().join('/');
    const h = hoja(wb, 'Marcaciones', 'Marcaciones registradas', [`Periodo: ${dmy(d.desde)} al ${dmy(d.hasta)}   |   ${d.total} marcaciones`, `Filtros: ${t}`, `Generado por: ${u.nombre}`], ['Régimen', 'Apellidos y nombres', 'DNI', 'Área', 'Fecha', 'Hora', ...(todo ? ['Cómo marcó', 'Estado', 'Sustento'] : [])], [14, 40, 12, 28, 12, 11, ...(todo ? [16, 12, 44] : [])]);
    d.filas.forEach((m, i) => { h.addRow([m.persona.regimen, m.persona.nombre, m.persona.dni ?? m.codigo, m.persona.area, new Date(m.fecha_hora.slice(0, 10) + 'T00:00:00Z'), hora(m.fecha_hora.slice(11, 19)), ...(todo ? [m.metodo, m.anulada ? 'Anulada' : m.original ? 'Editada' : 'Válida', m.anulada ? m.motivo : m.original ? `Hora original ${m.original.slice(11, 19)}. ${m.edicion}`.trim() : m.sustento] : [])]); const r = h.getRow(8 + i); r.getCell(5).numFmt = 'dd/mm/yyyy'; r.getCell(6).numFmt = 'hh:mm:ss'; pintar(h, 8 + i, i); });
    h.autoFilter = { from: { row: 7, column: 1 }, to: { row: Math.max(8, 7 + d.filas.length), column: todo ? 9 : 6 } };
    await auditar(req, u.usuario, 'DESCARGAR MARCACIONES', { desde: d.desde, hasta: d.hasta, total: d.total, filtros: t });
    await mandar(res, wb, `marcaciones_${d.desde}_${d.hasta}`);
  }
  @Get('marcaciones/:id') detalle(@Param('id', ParseIntPipe) id: number, @Query() f: any, @Quien() u: Usuario) { return this.buscarMarcas({ desde: f.desde, hasta: f.hasta, ids: String(id) }, 1000, 0, u.rol === 'ADMIN'); }
  @Get('personas') personas() {
    return q(`select ${PERSONA}, (select max(fecha_hora) from marca_valida m join codigo k using(codigo) where k.persona_id=p.id) as ultima,
      (select json_agg(json_build_object('codigo', h.codigo, 'con_clave', h.con_clave, 'ultima', to_char(h.ultima,'YYYY-MM-DD HH24:MI:SS'), 'metodo', h.metodo)) from huellero_usuario h join codigo k using(codigo) where k.persona_id=p.id) as en_huellero
      from persona p where exists(select 1 from codigo k where k.persona_id=p.id) order by p.nombre`);
  }
  @Get('justificaciones') justificaciones(@Query() f: any, @Quien() u: Usuario) {
    const [a, z] = rango(f);
    return q(`select j.*, j.creado_por=$3 as mio, (select row_to_json(x) from (select ${PERSONA} from persona p where p.id=j.persona_id) x) as persona, c.nombre as creador, a.nombre as anulador from justificacion j
      join usuario c on c.id=j.creado_por left join usuario a on a.id=j.anulado_por where j.desde <= $2 and j.hasta >= $1 order by j.id desc`, [a, z, u.id]).then(r => r.filter(j => filtro(f)(j.persona)));
  }
  @Get('lecturas/avance') avance() { return { avance: this.huellero.avance() }; }
  @Get('lecturas') async lecturas() {
    const [m] = await q(`select count(*) as total, (select por_dia from sincronizacion where por_dia is not null order by id desc limit 1) as por_dia, exists(select 1 from sincronizacion where rapida and estado='OK') as continua from marcacion where id not in (select marcacion_id from marca_anulada where eliminada)`);
    return { huellero: process.env.HUELLERO_IP ?? '', horas: process.env.SYNC_HORAS ?? '', conClave: !!Number(process.env.HUELLERO_CLAVE), avance: this.huellero.avance(), porDia: Number(m.por_dia ?? 0), continua: m.continua && process.env.LECTURA_CONTINUA !== 'no', total: m.total, ajuste: (await q('select importar_desde, solo_registrados from ajuste'))[0], lista: await q('select * from sincronizacion order by id desc limit 15') };
  }
  @Get('reglas') async reglas() {
    const rs = await q(`${REGLAS} order by r.desde desc`), n = new Map((await q(`select x.horario_id, count(*) as n from (select ${PERSONA} from persona p where p.activo) x group by 1`)).map(x => [x.horario_id, x.n])), h = HOY();
    return { horarios: (await q('select id, nombre from horario order by id')).map(x => { const v = rs.filter(r => r.horario_id === x.id), a = v.find(r => r.desde <= h) ?? v[v.length - 1]; return { ...x, personas: n.get(x.id) ?? 0, vigente: a, otras: v.filter(r => r !== a) }; }),
      feriados: await q('select * from feriado order by extract(year from fecha) = extract(year from current_date) desc, fecha') };
  }

  /* ---------- Trabajadores (solo Informatica) ---------- */
  private async horarioValido(x: any) { const id = Number(x) || 1; if (!(await q('select 1 from horario where id=$1', [id])).length) throw new BadRequestException('Elige un horario'); return id; }
  private asignar(ids: number[], horario: number, desde: string) { return q('insert into asignacion(persona_id,desde,horario_id) select x,$2,$3 from unnest($1::int[]) x on conflict(persona_id,desde) do update set horario_id=excluded.horario_id', [ids, desde, horario]); }
  /** Crea la ficha y, si se pide, la envia al huellero con el DNI o codigo con el que va a marcar */
  @SoloAdmin() @Post('personas') async crear(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const dni = dniValido(b.dni)!, metodo = uno(b.metodo, FORMAS, 'Forma de marcar');
    const codigo = metodo === 'CODIGO' ? texto(b.codigo, 'Código', 9) : dni;
    if (!/^[1-9]\d{0,8}$|^\d{8}$/.test(codigo)) throw new BadRequestException('El código debe ser un número de 1 a 9 dígitos que no empiece con 0');
    if (metodo === 'CODIGO' && (await q('select 1 from huellero_usuario where codigo=$1 and not exists(select 1 from codigo where codigo=$1)', [codigo])).length) throw new ConflictException(`El código ${codigo} ya lo usa alguien en el huellero. Elige otro.`);
    const clave = clavePin(b.clave, metodo !== 'HUELLA' && !!b.enviar), horario = await this.horarioValido(b.horario_id);
    const v = [texto(b.nombre, 'Nombre', 120).toUpperCase(), dni, uno(b.regimen, REGIMENES, 'Régimen'), texto(b.area, 'Área', 120, false), texto(b.cargo, 'Cargo', 120, false), fecha(b.fecha_inicio, 'Controlar desde'), b.controla !== false, metodo, nacimiento(b.nacimiento, true)];
    let p: any;
    try {
      p = await tx(async c => {
        const p = (await c.query('insert into persona(nombre,dni,regimen,area,cargo,fecha_inicio,controla,metodo,nacimiento) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *', v)).rows[0];
        await c.query('insert into codigo values ($1,$2)', [codigo, p.id]); await c.query('delete from codigo_excluido where codigo=$1', [codigo]); return p;
      });
    } catch (e: any) { if (e.code === '23505') throw new ConflictException(e.table === 'codigo' ? 'Ese código ya lo usa otra persona' : 'Ya existe un trabajador con ese DNI'); throw e; }
    if (horario !== 1) await this.asignar([p.id], horario, p.fecha_inicio);
    await auditar(req, u.usuario, 'CREAR TRABAJADOR', { ...p, codigo, horario_id: horario });
    let aviso: string | undefined;
    if (b.enviar) try { this.huellero.usuario(metodo === 'HUELLA' ? { accion: 'huella', codigo, nombre: p.nombre, dedo: 6, solo_nuevo: true } : { accion: 'crear', codigo, nombre: p.nombre, clave }, p.nombre); await auditar(req, u.usuario, 'ENVIAR AL HUELLERO', { persona: p.nombre, codigo }); } catch (e: any) { aviso = e.message; }
    return { ...p, codigo, aviso };
  }
  @SoloAdmin() @Patch('personas/:id') async editar(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const [antes] = await q(`select ${PERSONA} from persona p where p.id=$1`, [id]);
    if (!antes) throw new NotFoundException('Trabajador no encontrado');
    const v = [texto(b.nombre, 'Nombre', 120).toUpperCase(), dniValido(b.dni, false), uno(b.regimen, REGIMENES, 'Régimen'), texto(b.area, 'Área', 120, false), !!b.controla, !!b.activo, fecha(b.fecha_inicio, 'Controlar desde'), b.fecha_cese ? fecha(b.fecha_cese, 'Fecha de cese') : null, texto(b.cargo, 'Cargo', 120, false), b.nacimiento === undefined ? antes.nacimiento : nacimiento(b.nacimiento, false)];
    const horario = await this.horarioValido(b.horario_id ?? antes.horario_id), cambia = horario !== antes.horario_id, hd = cambia ? fecha(b.horario_desde, 'Horario desde') : '';
    try {
      const [d] = await q('update persona set nombre=$2,dni=$3,regimen=$4,area=$5,controla=$6,activo=$7,fecha_inicio=$8,fecha_cese=$9,cargo=$10,nacimiento=$11 where id=$1 returning *', [id, ...v]);
      if (cambia) { await q('delete from asignacion where persona_id=$1 and desde > $2', [id, hd]); await this.asignar([id], horario, hd); }
      await auditar(req, u.usuario, 'EDITAR TRABAJADOR', { antes, despues: { ...d, horario_id: horario, horario_desde: hd || undefined } }); return d;
    } catch (e: any) { if (e.code === '23505') throw new ConflictException('Ese DNI ya lo tiene otra ficha. Usa «Unir» si es la misma persona.'); throw e; }
  }
  /** Asigna regimen, area o control a varias personas a la vez */
  @SoloAdmin() @Post('personas/lote') async lote(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const ids = Array.isArray(b?.ids) ? b.ids.map(Number).filter((n: number) => n > 0).slice(0, 2000) : [];
    if (!ids.length) throw new BadRequestException('Elige al menos una persona');
    const reg = b.regimen ? uno(b.regimen, REGIMENES, 'Régimen') : null, area = texto(b.area, 'Área', 120, false) || null, con = typeof b.controla === 'boolean' ? b.controla : null;
    const horario = b.horario_id ? await this.horarioValido(b.horario_id) : null, hd = horario ? fecha(b.horario_desde, 'Horario desde') : '';
    if (reg == null && area == null && con == null && horario == null) throw new BadRequestException('Elige qué dato vas a cambiar');
    const r = await q('update persona set regimen=coalesce($2,regimen), area=coalesce($3,area), controla=coalesce($4,controla) where id=any($1::int[]) returning id', [ids, reg, area, con]);
    if (horario) { await q('delete from asignacion where persona_id=any($1::int[]) and desde > $2', [ids, hd]); await this.asignar(r.map(x => x.id), horario, hd); }
    await auditar(req, u.usuario, 'EDITAR VARIOS TRABAJADORES', { cantidad: r.length, regimen: reg, area, controla: con, horario_id: horario, ids }); return { cambiadas: r.length };
  }
  /** Sin historial se elimina; con historial se da de baja, porque sus marcaciones son sustento */
  /** Dar de baja: ya no trabaja aqui, pero su historial se conserva */
  @SoloAdmin() @Post('personas/:id/baja') async baja(@Param('id', ParseIntPipe) id: number, @Quien() u: Usuario, @Req() req: Request) {
    const [p] = await q('update persona set activo=false, fecha_cese=coalesce(fecha_cese,current_date) where id=$1 returning id, nombre, dni', [id]);
    if (!p) throw new NotFoundException('Trabajador no encontrado');
    await auditar(req, u.usuario, 'DAR DE BAJA', p); return { ok: true };
  }
  /** Elimina la ficha, sus permisos y sus codigos. Lo que marco queda en la base sin dueño y no se muestra */
  @SoloAdmin() @Delete('personas/:id') async borrar(@Param('id', ParseIntPipe) id: number, @Quien() u: Usuario, @Req() req: Request) {
    const d = await tx(async c => {
      const p = (await c.query('select * from persona where id=$1 for update', [id])).rows[0]; if (!p) throw new NotFoundException('Trabajador no encontrado');
      const permisos = (await c.query('delete from justificacion where persona_id=$1 returning *', [id])).rows, codigos = (await c.query('delete from codigo where persona_id=$1 returning codigo', [id])).rows.map(k => k.codigo);
      await c.query('insert into codigo_excluido(codigo) select unnest($1::text[]) on conflict do nothing', [codigos]);
      await c.query('delete from persona where id=$1', [id]); return { ...p, codigos, permisos };
    });
    await auditar(req, u.usuario, 'ELIMINAR TRABAJADOR', d); return { ok: true };
  }
  @SoloAdmin() @Post('personas/:id/unir') async unir(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const destino = Number(b?.destino);
    if (!Number.isInteger(destino) || destino === id) throw new BadRequestException('Elige otra persona');
    const det = await tx(async c => {
      const ps = (await c.query('select * from persona where id = any($1) for update', [[id, destino]])).rows, o = ps.find(p => p.id === id), d = ps.find(p => p.id === destino);
      if (!o || !d) throw new NotFoundException('Trabajador no encontrado');
      const ks = (await c.query('update codigo set persona_id=$2 where persona_id=$1 returning codigo', [id, destino])).rows.map(r => r.codigo);
      await c.query('update justificacion set persona_id=$2 where persona_id=$1', [id, destino]);
      await c.query('update persona set activo=false, dni=null where id=$1', [id]);
      await c.query(`update persona set fecha_inicio=least(fecha_inicio,$2::date), dni=coalesce(dni,$3), activo=activo or $4, regimen=case when regimen='SIN ASIGNAR' then $5 else regimen end, area=coalesce(nullif(area,''),$6), cargo=coalesce(nullif(cargo,''),$7) where id=$1`, [destino, o.fecha_inicio, o.dni, o.activo, o.regimen, o.area, o.cargo]);
      return { origen: o, destino: d, codigos: ks };
    });
    await auditar(req, u.usuario, 'UNIR FICHAS', det); return { ok: true };
  }
  /** Codigos que usan el huellero y no estan en ninguna ficha, y el primer numero libre para asignar */
  @SoloAdmin() @Get('codigos') async codigos() {
    const usados = new Set((await q('select codigo from codigo union select codigo from huellero_usuario')).map(x => x.codigo)); let libre = 1; while (usados.has(String(libre))) libre++;
    return { libre: String(libre), sueltos: await q(`select h.codigo, h.nombre, to_char(h.ultima,'YYYY-MM-DD HH24:MI:SS') as ultima, h.metodo, coalesce(h.ultima > now()::timestamp - interval '60 days', false) as vigente
      from huellero_usuario h left join codigo k using(codigo) where k.codigo is null order by h.ultima desc nulls last, length(h.codigo), h.codigo`) };
  }
  private codigoValido(c: any) { const t = texto(c, 'Código', 9); if (!/^[1-9]\d{0,8}$|^\d{8}$/.test(t)) throw new BadRequestException('El código debe ser un número de 1 a 9 dígitos que no empiece con 0'); return t; }
  private async agregarCodigo(id: number, codigo: string) {
    const [o] = await q('select nombre from persona where id <> $2 and (dni=$1 or id=(select persona_id from codigo where codigo=$1))', [codigo, id]);
    if (o) throw new ConflictException(`El código ${codigo} es de ${o.nombre}`);
    await tx(async c => { await c.query('insert into codigo values ($1,$2) on conflict do nothing', [codigo, id]); await c.query('delete from codigo_excluido where codigo=$1', [codigo]); });
  }
  /** Un codigo con el que la persona ya marcaba. En la siguiente sincronizacion entran sus marcas */
  @SoloAdmin() @Post('personas/:id/codigos') async darCodigo(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const codigo = this.codigoValido(b?.codigo), [p] = await q('select nombre from persona where id=$1', [id]);
    if (!p) throw new NotFoundException('Trabajador no encontrado');
    await this.agregarCodigo(id, codigo); await auditar(req, u.usuario, 'ASIGNAR CÓDIGO', { persona: p.nombre, codigo }); return { ok: true };
  }
  @SoloAdmin() @Delete('personas/:id/codigos/:codigo') async soltarCodigo(@Param('id', ParseIntPipe) id: number, @Param('codigo') codigo: string, @Quien() u: Usuario, @Req() req: Request) {
    const r = await q('delete from codigo where codigo=$1 and persona_id=$2 and (select count(*) from codigo where persona_id=$2) > 1 returning codigo', [codigo, id]);
    if (!r.length) throw new BadRequestException('No se puede quitar: es el único código de esta persona');
    await auditar(req, u.usuario, 'SOLTAR CÓDIGO', { persona_id: id, codigo }); return { ok: true };
  }
  /** Claves para marcar de una persona. Solo INFORMATICA: ninguna otra ruta las entrega */
  @SoloAdmin() @Get('personas/:id/clave') async verClave(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return (await q('select h.codigo, h.clave_cifrada from huellero_usuario h join codigo k using(codigo) where k.persona_id=$1 and h.con_clave', [id])).map(h => ({ codigo: h.codigo, clave: descifrar(h.clave_cifrada, h.codigo) }));
  }
  /** crear = enviar o cambiar clave; huella = registrar un dedo; quitar = eliminarlo del equipo */
  @SoloAdmin() @Post('personas/:id/huellero') async equipo(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const accion = uno(b?.accion, ['crear', 'huella', 'quitar'] as const, 'Acción');
    const [p] = await q(`select ${PERSONA} from persona p where p.id=$1`, [id]);
    if (!p) throw new NotFoundException('Trabajador no encontrado');
    const codigo = limpio(b.codigo) || p.codigos[0], clave = clavePin(b.clave, false), nuevo = accion === 'crear' && b.nuevo === true && !p.codigos.includes(codigo);
    if (nuevo) {
      this.codigoValido(codigo); if (!clave) throw new BadRequestException('Escribe la clave para marcar');
      if ((await q('select 1 from huellero_usuario where codigo=$1 and not exists(select 1 from codigo where codigo=$1)', [codigo])).length) throw new ConflictException(`El código ${codigo} ya lo usa alguien en el huellero y no está en ninguna ficha. Si es de esta persona, asígnaselo primero en «Códigos sin dueño».`);
      await this.agregarCodigo(id, codigo); p.codigos.push(codigo);
    }
    if (!p.codigos.includes(codigo)) throw new BadRequestException('Ese código no es de esta persona');
    const dedo = Number(b.dedo ?? 6); if (!Number.isInteger(dedo) || dedo < 0 || dedo > 9) throw new BadRequestException('Dedo no válido');
    if (accion !== 'quitar' && /^Sin nombre/.test(p.nombre)) throw new BadRequestException('Primero escribe el nombre del trabajador');
    const r = this.huellero.usuario({ accion, codigo, nombre: p.nombre, clave, sin_clave: accion === 'crear' && b.sin_clave === true, quitar_clave_de: accion === 'crear' && clave ? p.codigos.filter((k: string) => k !== codigo) : undefined, dedo, reemplazar: !!b.reemplazar }, p.nombre);
    await auditar(req, u.usuario, accion === 'crear' ? 'ENVIAR AL HUELLERO' : accion === 'huella' ? 'REGISTRAR HUELLA' : 'QUITAR DEL HUELLERO', { persona: p.nombre, codigo, cambia_clave: accion === 'crear' && !!limpio(b.clave), quita_clave: accion === 'crear' && b.sin_clave === true }); return r;
  }
  @SoloAdmin() @Post('huellero/cancelar') cancelar(@Body() b: any) { this.huellero.cancelar(Number(b?.id)); return { ok: true }; }
  @SoloAdmin() @Get('huellero/tarea') tarea() { return this.huellero.tarea ?? {}; }

  @SoloAdmin() @Get('personal/plantilla') async plantilla(@Quien() u: Usuario, @Req() req: Request, @Res() res: Response) {
    const wb = new ExcelJS.Workbook(), h = wb.addWorksheet('Personal', { views: [{ state: 'frozen', ySplit: 1 }] });
    h.addRow(['Código huellero', 'DNI', 'Apellidos y nombres', 'Régimen', 'Área', 'Cargo', 'Fecha de nacimiento', 'Última marca']);
    const ps = await q(`select k.codigo, p.*, (select max(fecha_hora) from marcacion m where m.codigo=k.codigo) as ultima from persona p join codigo k on k.persona_id=p.id where p.activo order by p.dni nulls first, k.codigo`);
    for (const p of ps) h.addRow([p.codigo, p.dni, /^Sin nombre/.test(p.nombre) ? '' : p.nombre, p.regimen === 'SIN ASIGNAR' ? '' : p.regimen, p.area, p.cargo, p.nacimiento ? new Date(p.nacimiento + 'T00:00:00Z') : '', p.ultima?.slice(0, 16)]);
    h.getRow(1).eachCell(x => { x.font = { bold: true, color: { argb: 'FFFFFFFF' } }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B3035' } }; }); h.getColumn(7).numFmt = 'dd/mm/yyyy'; [16, 12, 42, 14, 32, 32, 20, 18].forEach((w, i) => { h.getColumn(i + 1).width = w; }); h.getColumn(1).numFmt = '@'; h.getColumn(2).numFmt = '@';
    for (let i = 2; i <= ps.length + 200; i++) h.getCell(i, 4).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${REGIMENES.slice(0, 3).join(',')}"`] };
    await auditar(req, u.usuario, 'DESCARGAR PLANTILLA DE PERSONAL', { personas: ps.length }); await mandar(res, wb, 'plantilla_personal');
  }
  /** Sin aplicar=si solo muestra lo que pasaria. Las celdas vacias no borran datos existentes. */
  @SoloAdmin() @Post('personal/importar') async importar(@Query('aplicar') aplicar: string, @Query('archivo') archivo: string, @Quien() u: Usuario, @Req() req: Request) {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new BadRequestException('Elige un archivo .xlsx');
    const { hoja, columnas, filas } = await leerExcel(req.body), si = aplicar === 'si';
    const r = await tx(async c => {
      if (si) await c.query('lock table persona, codigo in share row exclusive mode');
      const personas = new Map<number, any>((await c.query('select * from persona')).rows.map(p => [p.id, p]));
      const porDni = new Map<string, any>([...personas.values()].filter(p => p.dni).map(p => [p.dni, p]));
      const porCodigo = new Map<string, any>((await c.query('select * from codigo')).rows.map(k => [k.codigo, personas.get(k.persona_id)]));
      const tocados = new Set<number>(), salida: any[] = [];
      for (const f of filas) {
        let accion = 'ERROR', error = f.error;
        const a = f.dni ? porDni.get(f.dni) ?? porCodigo.get(f.dni) : undefined, b = f.codigo ? porCodigo.get(f.codigo) : undefined;
        if (!error && b?.dni && f.dni && b.dni !== f.dni) error = `El código ${f.codigo} ya es de ${b.nombre}`;
        let p = a ?? b;
        if (!error && p && tocados.has(p.id) && !(a && b)) error = 'Esta persona ya aparece en otra fila';
        if (!error && !p && !f.nombre) error = 'Falta el nombre';
        if (!error) {
          accion = p ? 'ACTUALIZAR' : 'CREAR';
          if (si) {
            if (p) {
              if (a && b && a.id !== b.id) { // el codigo corto y el DNI eran dos fichas de la misma persona
                await c.query('update codigo set persona_id=$2 where persona_id=$1', [b.id, a.id]);
                await c.query('update justificacion set persona_id=$2 where persona_id=$1', [b.id, a.id]);
                await c.query('update persona set activo=false where id=$1', [b.id]);
                await c.query('update persona set fecha_inicio=least(fecha_inicio,$2::date) where id=$1', [a.id, b.fecha_inicio]);
              }
              await c.query(`update persona set nombre=coalesce(nullif($2,''),nombre), dni=coalesce($3,dni), regimen=coalesce($4,regimen), area=coalesce(nullif($5,''),area),
                cargo=coalesce(nullif($6,''),cargo), fecha_inicio=coalesce($7::date,fecha_inicio), nacimiento=coalesce($8::date,nacimiento), activo=true, fecha_cese=null where id=$1`, [p.id, f.nombre, f.dni, f.regimen, f.area, f.cargo, f.inicio, f.nacimiento]);
            } else p = (await c.query(`insert into persona(nombre,dni,regimen,area,cargo,fecha_inicio,nacimiento) values ($1,$2,coalesce($3,'SIN ASIGNAR'),$4,$5,coalesce($6::date,current_date),$7) returning *`, [f.nombre, f.dni, f.regimen, f.area, f.cargo, f.inicio, f.nacimiento])).rows[0];
            const k = f.codigo ?? f.dni; if (k && !porCodigo.has(k)) { await c.query('insert into codigo values ($1,$2)', [k, p.id]); await c.query('delete from codigo_excluido where codigo=$1', [k]); porCodigo.set(k, p); }
          }
          if (a && b && a.id !== b.id) f.avisos.push(`Se une el código ${f.codigo} con su DNI`);
          if (p) tocados.add(p.id); if (b) tocados.add(b.id);
        }
        salida.push({ ...f, accion, error });
      }
      return { filas: salida, faltan: [...personas.values()].filter(p => p.activo && !tocados.has(p.id)).map(p => ({ id: p.id, nombre: p.nombre, dni: p.dni })) };
    });
    const n = (k: string) => r.filas.filter(f => f.accion === k).length, total = { crear: n('CREAR'), actualizar: n('ACTUALIZAR'), errores: n('ERROR') };
    if (si) await auditar(req, u.usuario, 'IMPORTAR PERSONAL', { archivo: limpio(archivo).slice(0, 100), ...total });
    return { hoja, columnas, aplicado: si, ...total, ...r };
  }

  /* ---------- Correcciones: la marca original siempre se conserva ---------- */
  private sentido(s: any) { return s ? uno(s, ['EM', 'SM', 'ET', 'ST'], 'Tipo') : null; }
  @SoloAdmin() @Post('marcaciones') async manual(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const dia = fecha(b.fecha, 'Fecha'), h = texto(b.hora, 'Hora', 5), sustento = texto(b.sustento, 'Sustento', 500, false), sentido = this.sentido(b.sentido);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) throw new BadRequestException('Hora no válida');
    if (dia > HOY() || (dia === HOY() && h > new Date().toTimeString().slice(0, 5))) throw new BadRequestException('No se puede registrar una marca futura');
    const [k] = await q('select k.codigo, p.nombre from codigo k join persona p on p.id=k.persona_id where persona_id=$1 order by length(codigo) desc limit 1', [Number(b.persona_id) || 0]);
    if (!k) throw new BadRequestException('Elige un trabajador');
    try {
      const id = await tx(async c => { const { id } = (await c.query("insert into marcacion(equipo,codigo,fecha_hora,metodo,tipo) values ('MANUAL',$1,$2,100,0) returning id", [k.codigo, `${dia} ${h}:00`])).rows[0]; await c.query('insert into marca_manual(marcacion_id,sustento,usuario,sentido) values ($1,$2,$3,$4)', [id, sustento, u.nombre, sentido]); return id; });
      await auditar(req, u.usuario, 'AGREGAR MARCA MANUAL', { id, persona: k.nombre, fecha: dia, hora: h, sentido, sustento }); return { id };
    } catch (e: any) { if (e.code === '23505') throw new ConflictException('Esa marca manual ya existe'); throw e; }
  }
  /** Corrige la hora o el tipo. Lo que envio el huellero queda intacto en marcacion */
  @SoloAdmin() @Post('marcaciones/:id/editar') async editarMarca(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const h = texto(b?.hora, 'Hora', 8), motivo = texto(b?.motivo, 'Motivo', 500, false), sentido = this.sentido(b?.sentido);
    if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(h)) throw new BadRequestException('Hora no válida');
    const [m] = await q('select m.*, coalesce(e.fecha_hora, m.fecha_hora) as actual, exists(select 1 from marca_anulada a where a.marcacion_id=m.id) as anulada from marcacion m left join marca_editada e on e.marcacion_id=m.id where m.id=$1', [id]);
    if (!m) throw new NotFoundException('Marcación no encontrada');
    if (m.anulada) throw new ConflictException('Está anulada. Restáurala antes de editarla');
    const dia = m.fecha_hora.slice(0, 10), igual = [m.actual, m.fecha_hora].find((x: string) => x.slice(11, 16) === h.slice(0, 5)); // si no cambia el minuto, conserva los segundos
    if (dia === HOY() && h.slice(0, 5) > new Date().toTimeString().slice(0, 5)) throw new BadRequestException('Esa hora todavía no llega');
    const nueva = igual ?? `${dia} ${h.slice(0, 5)}:00`;
    await q('insert into marca_editada(marcacion_id,fecha_hora,sentido,motivo,usuario) values ($1,$2,$3,$4,$5) on conflict(marcacion_id) do update set fecha_hora=excluded.fecha_hora, sentido=excluded.sentido, motivo=excluded.motivo, usuario=excluded.usuario, en=now()', [id, nueva, sentido, motivo, u.nombre]);
    await auditar(req, u.usuario, 'EDITAR MARCACIÓN', { id, codigo: m.codigo, original: m.fecha_hora, antes: m.actual, ahora: nueva, sentido, motivo }); return { ok: true };
  }
  @SoloAdmin() @Post('marcaciones/:id/original') async original(@Param('id', ParseIntPipe) id: number, @Quien() u: Usuario, @Req() req: Request) {
    const [m] = await q('delete from marca_editada where marcacion_id=$1 returning *', [id]);
    if (!m) throw new NotFoundException('Esa marcación no estaba editada');
    await auditar(req, u.usuario, 'VOLVER A LA MARCA ORIGINAL', m); return { ok: true };
  }
  @SoloAdmin() @Post('marcaciones/:id/anular') async anularMarca(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const motivo = texto(b?.motivo, 'Motivo', 500, false), [m] = await q('select * from marcacion where id=$1', [id]);
    if (!m) throw new NotFoundException('Marcación no encontrada');
    if (!(await q('insert into marca_anulada(marcacion_id,motivo,usuario) values ($1,$2,$3) on conflict do nothing returning 1', [id, motivo, u.nombre])).length) throw new ConflictException('Ya estaba anulada');
    await auditar(req, u.usuario, 'ANULAR MARCACIÓN', { ...m, motivo }); return { ok: true };
  }
  @SoloAdmin() @Post('marcaciones/:id/restaurar') async restaurar(@Param('id', ParseIntPipe) id: number, @Quien() u: Usuario, @Req() req: Request) {
    const [m] = await q('delete from marca_anulada where marcacion_id=$1 and not eliminada returning *', [id]);
    if (!m) throw new NotFoundException('Esa marcación no estaba anulada');
    await auditar(req, u.usuario, 'RESTAURAR MARCACIÓN', m); return { ok: true };
  }
  /** Como si no hubiera marcado. Solo una anulada; queda constancia en la auditoria */
  @SoloAdmin() @Post('marcaciones/:id/eliminar') async eliminarMarca(@Param('id', ParseIntPipe) id: number, @Quien() u: Usuario, @Req() req: Request) {
    const [m] = await q('update marca_anulada a set eliminada=true from marcacion m where m.id=a.marcacion_id and m.id=$1 and not a.eliminada returning m.id, m.codigo, m.fecha_hora, m.metodo', [id]);
    if (!m) throw new ConflictException('Primero anula la marcación');
    await auditar(req, u.usuario, 'ELIMINAR MARCACIÓN', m); return { ok: true };
  }
  private registro(b: any) {
    const desde = fecha(b?.desde, 'Desde'), hasta = fecha(b?.hasta, 'Hasta');
    if (hasta < desde || (Date.parse(hasta) - Date.parse(desde)) / 864e5 > 366) throw new BadRequestException('Revisa el rango de fechas');
    return [desde, hasta, uno(b.jornada, ['DIA', 'MANANA', 'TARDE'], 'Jornada'), uno(b.tipo, TIPOS, 'Tipo'), texto(b.sustento, 'Sustento', 500), texto(b.tramite, 'Trámite interno', 60), texto(b.expediente, 'Número de expediente', 60)];
  }
  /** Informatica corrige cualquiera; PERSONAL, solo lo que ingreso */
  private async suyo(id: number, u: Usuario) {
    if (u.rol === 'PERSONAL' && !(await q('select 1 from justificacion where id=$1 and creado_por=$2', [id, u.id])).length) throw new ForbiddenException('Solo puedes cambiar los registros que ingresaste tú');
  }
  /** Datos para imprimir el cargo de uno o varios registros */
  @Get('justificaciones/cargo') async cargo(@Query('ids') t: string) {
    const ids = limpio(t).split(',').map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 200);
    return q(`select j.id, j.desde, j.hasta, j.jornada, j.tipo, j.sustento, j.tramite, j.expediente, to_char(j.creado_en at time zone 'America/Lima', 'YYYY-MM-DD HH24:MI') as creado, c.nombre as creador, p.nombre, p.dni, p.regimen, p.area, p.cargo,
      (select min(codigo) from codigo k where k.persona_id=p.id) as codigo from justificacion j join persona p on p.id=j.persona_id join usuario c on c.id=j.creado_por where j.id=any($1::int[]) and j.anulado_en is null order by p.nombre, j.id`, [ids]);
  }
  @TambienPersonal() @Post('justificaciones') async justificar(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const v = this.registro(b), ids = (Array.isArray(b.personas) ? b.personas : [b.persona_id]).map(Number).filter((n: number) => n > 0);
    if (!ids.length || (await q('select id from persona where id=any($1::int[])', [ids])).length !== new Set(ids).size) throw new BadRequestException('Elige al menos un trabajador');
    const r = await q('insert into justificacion(persona_id,desde,hasta,jornada,tipo,sustento,tramite,expediente,creado_por) select x,$2,$3,$4,$5,$6,$7,$8,$9 from unnest($1::int[]) x returning *', [[...new Set(ids)], ...v, u.id]);
    await auditar(req, u.usuario, 'REGISTRAR PERMISO', { registros: r }); return { ids: r.map(x => x.id) };
  }
  @TambienPersonal() @Post('justificaciones/:id/editar') async editarRegistro(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const v = this.registro(b); await this.suyo(id, u);
    const [antes] = await q('select * from justificacion where id=$1 and anulado_en is null', [id]);
    if (!antes) throw new NotFoundException('No existe o está anulado');
    const [d] = await q('update justificacion set desde=$2, hasta=$3, jornada=$4, tipo=$5, sustento=$6, tramite=$7, expediente=$8 where id=$1 returning *', [id, ...v]);
    await auditar(req, u.usuario, 'EDITAR PERMISO', { antes, despues: d }); return { ids: [id] };
  }
  /** PERSONAL solo puede anular lo que registro */
  @TambienPersonal() @Post('justificaciones/:id/anular') async anular(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    await this.suyo(id, u);
    const [j] = await q('update justificacion set anulado_por=$2, anulado_en=now(), motivo_anulacion=$3 where id=$1 and anulado_en is null returning *', [id, u.id, texto(b?.motivo, 'Motivo', 500, false) || null]);
    if (!j) throw new NotFoundException('No existe o ya estaba anulado');
    await auditar(req, u.usuario, 'ANULAR PERMISO', j); return j;
  }

  /* ---------- Configuracion ---------- */
  @TambienPersonal() @Post('lecturas') async leer(@Quien() u: Usuario, @Req() req: Request) { const r = await this.huellero.iniciar(`MANUAL (${u.usuario})`, true); await auditar(req, u.usuario, 'LEER HUELLERO'); return r; }
  /** Cambiar la fecha hacia atras no borra nada: la siguiente lectura completa trae lo que falte */
  /** Enlace del personal: quienes tienen contraseña. INFORMATICA las asigna; PERSONAL solo mira quien tiene */
  @Get('enlace') async enlace() { return { encendido: (await q('select consulta from ajuste'))[0].consulta !== 'APAGADO', primero: await primerDia(), puerto: process.env.PUERTO || '3200', red: direcciones(), claves: await q('select persona_id, asignada_en, ultimo, clave_cifrada is not null as guardada from clave_personal') }; }
  @SoloAdmin() @Put('enlace') async encender(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const modo = b?.encendido === true ? 'CLAVE' : 'APAGADO'; await q('update ajuste set consulta=$1', [modo]);
    await auditar(req, u.usuario, modo === 'CLAVE' ? 'ENCENDER ENLACE DEL PERSONAL' : 'APAGAR ENLACE DEL PERSONAL'); return { ok: true };
  }
  @SoloAdmin() @Put('enlace/:id/clave') async claveDe(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const [p] = await q('select nombre, dni from persona where id=$1 and activo', [id]); if (!p) throw new NotFoundException('Ese trabajador no existe o está de baja');
    if (!p.dni) throw new BadRequestException('Primero registra su DNI: es su usuario para entrar');
    const clave = claveSimple(b?.clave, p.dni), hash = await bcrypt.hash(clave, 10);
    await q('insert into clave_personal(persona_id, clave_hash, clave_cifrada) values ($1,$2,$3) on conflict(persona_id) do update set clave_hash=excluded.clave_hash, clave_cifrada=excluded.clave_cifrada, sesion=clave_personal.sesion+1, asignada_en=now()', [id, hash, cifrar(clave, `enlace:${id}`)]);
    await auditar(req, u.usuario, 'ASIGNAR CONTRASEÑA DEL ENLACE', { persona: p.nombre }); return { ok: true };
  }
  /** Crea de una vez una contraseña distinta para cada uno. Se devuelven para imprimir las tiras */
  @SoloAdmin() @Post('enlace/crear') async crearClaves(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const ids = [...new Set((Array.isArray(b?.ids) ? b.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 1000); if (!ids.length) throw new BadRequestException('No hay trabajadores para crear contraseñas');
    const ps = await q(`select id, nombre, dni, regimen from persona p where id = any($1::int[]) and activo and dni is not null ${b?.reemplazar === true ? '' : 'and not exists (select 1 from clave_personal c where c.persona_id = p.id)'} order by nombre`, [ids]);
    const usadas = new Set<string>(); return { entregas: await this.guardarClaves(ps.map(p => { let c = claveNueva(); while (usadas.has(c)) c = claveNueva(); usadas.add(c); return { ...p, clave: c }; }), 'CREAR CONTRASEÑAS DEL ENLACE', u, req) };
  }
  /** Respaldo para volver a darle su contraseña a quien la olvido. Solo INFORMATICA */
  @SoloAdmin() @Post('enlace/ver') async verClaves(@Body() b: any, @Quien() u: Usuario, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const ids = (Array.isArray(b?.ids) ? b.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 1000);
    const l = (await q('select p.id, p.nombre, p.dni, p.regimen, c.clave_cifrada from clave_personal c join persona p on p.id=c.persona_id where p.id = any($1::int[]) and p.dni is not null order by p.nombre', [ids])).map(({ clave_cifrada, ...p }) => ({ ...p, clave: descifrar(clave_cifrada, `enlace:${p.id}`) }));
    await auditar(req, u.usuario, 'VER CONTRASEÑAS DEL ENLACE', l.length === 1 ? { persona: l[0].nombre } : { cantidad: l.length });
    return { entregas: l.filter(x => x.clave), sin: l.filter(x => !x.clave).length };
  }
  @SoloAdmin() @Post('enlace/importar') async importarClaves(@Query('aplicar') aplicar: string, @Quien() u: Usuario, @Req() req: Request) {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new BadRequestException('Elige un archivo .xlsx');
    const { hoja, filas } = await leerClaves(req.body), ps = new Map((await q('select p.id, p.nombre, p.dni, p.regimen, p.activo, c.persona_id is not null as tiene from persona p left join clave_personal c on c.persona_id=p.id where p.dni is not null')).map(p => [p.dni, p])), vistos = new Set<string>(), buenas: any[] = [], errores: any[] = [];
    for (const f of filas) { const p = ps.get(f.dni); let error = '', clave = '';
      if (!/^\d{8}$/.test(f.dni)) error = 'El DNI debe tener 8 números'; else if (!p) error = 'Ese DNI no está en Trabajadores'; else if (!p.activo) error = 'Está de baja'; else if (vistos.has(f.dni)) error = 'DNI repetido en el archivo'; else if (!f.clave) error = 'Falta la contraseña';
      else try { clave = claveSimple(f.clave, f.dni); } catch (e: any) { error = e.message; }
      if (error) errores.push({ fila: f.fila, quien: p?.nombre ?? f.dni, error }); else { vistos.add(f.dni); buenas.push({ id: p.id, nombre: p.nombre, dni: p.dni, regimen: p.regimen, tiene: p.tiene, clave }); } }
    const veces = new Map<string, number>(); buenas.forEach(x => veces.set(x.clave, (veces.get(x.clave) ?? 0) + 1));
    const r = { hoja, nuevas: buenas.filter(x => !x.tiene).length, cambian: buenas.filter(x => x.tiene).length, iguales: buenas.filter(x => veces.get(x.clave)! > 1).length, errores };
    return aplicar === 'si' ? { ...r, aplicado: true, entregas: await this.guardarClaves(buenas, 'IMPORTAR CONTRASEÑAS DEL ENLACE', u, req) } : r;
  }
  private async guardarClaves(l: { id: number; nombre: string; dni: string; regimen: string; clave: string }[], accion: string, u: Usuario, req: Request) {
    const hashes: string[] = []; for (const x of l) hashes.push(await bcrypt.hash(x.clave, 10));
    if (l.length) { await q('insert into clave_personal(persona_id, clave_hash, clave_cifrada) select * from unnest($1::int[], $2::text[], $3::text[]) on conflict(persona_id) do update set clave_hash=excluded.clave_hash, clave_cifrada=excluded.clave_cifrada, sesion=clave_personal.sesion+1, asignada_en=now()', [l.map(x => x.id), hashes, l.map(x => cifrar(x.clave, `enlace:${x.id}`))]); await auditar(req, u.usuario, accion, { cantidad: l.length }); }
    return l.map(({ nombre, dni, regimen, clave }) => ({ nombre, dni, regimen, clave }));
  }
  @SoloAdmin() @Delete('enlace/:id') async quitarClave(@Param('id', ParseIntPipe) id: number, @Quien() u: Usuario, @Req() req: Request) {
    const [r] = await q('delete from clave_personal c using persona p where p.id=c.persona_id and c.persona_id=$1 returning p.nombre', [id]);
    if (r) await auditar(req, u.usuario, 'QUITAR ACCESO AL ENLACE', { persona: r.nombre }); return { ok: true };
  }
  @SoloAdmin() @Put('ajustes') async ajustes(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const d = b?.importar_desde ? `${fecha(b.importar_desde, 'Desde')} 00:00:00` : null;
    const [r] = await q('update ajuste set importar_desde=$1, solo_registrados=$2, cambiado_en=now() returning importar_desde, solo_registrados', [d, !!b?.solo_registrados]);
    await auditar(req, u.usuario, 'CAMBIAR QUÉ SE TRAE DEL HUELLERO', r); await this.huellero.iniciar(`MANUAL (${u.usuario})`).catch(() => {}); return r;
  }
  /** Lee y valida un horario. Sin horas de tarde es jornada corrida */
  private horas(b: any) {
    const h = (k: string) => { const t = limpio(b?.[k]); if (!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(t)) throw new BadRequestException('Hora no válida'); return t.slice(0, 5); };
    const corrido = b?.tipo === 'CORRIDO', v = [h('m_ingreso'), h('m_salida'), corrido ? null : h('t_ingreso'), corrido ? null : h('t_salida')], hs = v.filter(Boolean) as string[];
    if (hs.some((x, i) => i && x <= hs[i - 1])) throw new BadRequestException('Las horas deben ir en orden. Los turnos que pasan de medianoche todavía no se pueden calcular.');
    const tol = Number(b.tolerancia_mes), dias = [...new Set(limpio(b.dias).replace(/[^0-6]/g, ''))].sort().join('');
    if (!Number.isInteger(tol) || tol < 0 || tol > 600) throw new BadRequestException('Tolerancia no válida');
    if (!dias) throw new BadRequestException('Elige al menos un día de trabajo');
    return [...v, tol, dias];
  }
  @SoloAdmin() @Post('horarios') async crearHorario(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const nombre = texto(b?.nombre, 'Nombre', 40), v = this.horas(b);
    try {
      const h = await tx(async c => { const h = (await c.query('insert into horario(nombre) values ($1) returning id, nombre', [nombre])).rows[0];
        await c.query("insert into regla(horario_id,desde,m_ingreso,m_salida,t_ingreso,t_salida,tolerancia_mes,dias) values ($1,'2024-12-01',$2,$3,$4,$5,$6,$7)", [h.id, ...v]); return h; });
      await auditar(req, u.usuario, 'CREAR HORARIO', { ...h, horas: v }); return h;
    } catch (e: any) { if (e.code === '23505') throw new ConflictException('Ya existe un horario con ese nombre'); throw e; }
  }
  @SoloAdmin() @Put('horarios/:id') async editarHorario(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const nombre = texto(b?.nombre, 'Nombre', 40), desde = fecha(b?.desde, 'Vigente desde'), v = this.horas(b);
    try {
      const r = await tx(async c => { if (!(await c.query('update horario set nombre=$2 where id=$1', [id, nombre])).rowCount) throw new NotFoundException('Horario no encontrado');
        return (await c.query(`insert into regla(horario_id,desde,m_ingreso,m_salida,t_ingreso,t_salida,tolerancia_mes,dias) values ($1,$2,$3,$4,$5,$6,$7,$8)
          on conflict(horario_id,desde) do update set m_ingreso=excluded.m_ingreso,m_salida=excluded.m_salida,t_ingreso=excluded.t_ingreso,t_salida=excluded.t_salida,tolerancia_mes=excluded.tolerancia_mes,dias=excluded.dias returning *`, [id, desde, ...v])).rows[0]; });
      await auditar(req, u.usuario, 'CAMBIAR HORARIO', { nombre, ...r }); return r;
    } catch (e: any) { if (e.code === '23505') throw new ConflictException('Ya existe un horario con ese nombre'); throw e; }
  }
  @SoloAdmin() @Delete('horarios/:id') async borrarHorario(@Param('id', ParseIntPipe) id: number, @Quien() u: Usuario, @Req() req: Request) {
    if (id === 1) throw new BadRequestException('El horario General no se puede eliminar');
    if ((await q('select 1 from asignacion where horario_id=$1 limit 1', [id])).length) throw new ConflictException('Hay trabajadores que usan o usaron este horario, y sus cálculos dependen de él. Asígnales otro y déjalo sin uso.');
    const [h] = await q('delete from horario where id=$1 returning *', [id]); if (h) await auditar(req, u.usuario, 'ELIMINAR HORARIO', h); return { ok: true };
  }
  @SoloAdmin() @Post('feriados') async feriado(@Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const v = [fecha(b?.fecha, 'Fecha'), texto(b?.nombre, 'Nombre', 100)];
    await q('insert into feriado values ($1,$2) on conflict(fecha) do update set nombre=excluded.nombre', v); await auditar(req, u.usuario, 'AGREGAR FERIADO', { fecha: v[0], nombre: v[1] }); return { ok: true };
  }
  @SoloAdmin() @Delete('feriados/:fecha') async quitarFeriado(@Param('fecha') f: string, @Quien() u: Usuario, @Req() req: Request) {
    const [r] = await q('delete from feriado where fecha=$1 returning *', [fecha(f, 'Fecha')]); if (r) await auditar(req, u.usuario, 'QUITAR FERIADO', r); return { ok: true };
  }
  @SoloAdmin() @Get('usuarios') usuarios() { return q(`select id,usuario,nombre,rol,debe_cambiar,(select max(en) from auditoria a where a.usuario=u.usuario and accion='INGRESO') as ultimo from usuario u where activo order by rol`); }
  /** Solo existen dos accesos: se puede corregir el nombre o restablecer la clave de PERSONAL, no crear mas */
  @SoloAdmin() @Patch('usuarios/:id') async editarUsuario(@Param('id', ParseIntPipe) id: number, @Body() b: any, @Quien() u: Usuario, @Req() req: Request) {
    const nombre = texto(b?.nombre, 'Nombre', 120);
    if (b.clave && id === u.id) throw new BadRequestException('Para tu propia contraseña usa «Cambiar contraseña»');
    const hash = b.clave ? await bcrypt.hash(validarClave(b.clave), 12) : null;
    const [n] = await q('update usuario set nombre=$2, clave_hash=coalesce($3,clave_hash), debe_cambiar=debe_cambiar or $3 is not null, sesion=sesion + case when $3 is null then 0 else 1 end where id=$1 and activo returning id,usuario,nombre,rol', [id, nombre, hash]);
    if (!n) throw new NotFoundException('Acceso no encontrado');
    await auditar(req, u.usuario, 'EDITAR ACCESO', { ...n, clave_restablecida: !!hash }); return n;
  }
}
