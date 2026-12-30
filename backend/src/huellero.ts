import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { existsSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { Injectable, OnModuleDestroy, OnModuleInit, ConflictException } from '@nestjs/common';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { q, tx } from './db';
import { nombreLegible } from './importar';

const RAIZ = join(__dirname, '..', '..');
const hhmm = (d: Date) => d.toTimeString().slice(0, 5);

/** Si este archivo existe, la lectura en curso se detiene y suelta el huellero */
const PARAR = join(tmpdir(), `asistencia_parar_${process.pid}`);
/** Lo mismo para un registro de huella que quedo a medias */
const CANCELAR = join(tmpdir(), `asistencia_cancelar_${process.pid}`);
/** Clave para marcar: AES-256-GCM, atada a su codigo para que no sirva copiada a otra persona */
const llave = () => createHash('sha256').update(`${process.env.JWT_SECRETO}|clave-huellero`).digest();
export function cifrar(clave: string, codigo: string) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', llave(), iv).setAAD(Buffer.from(codigo)); return Buffer.concat([iv, c.update(clave, 'utf8'), c.final(), c.getAuthTag()]).toString('base64'); }
export function descifrar(t: string | null, codigo: string): string | null { if (!t) return null; try { const b = Buffer.from(t, 'base64'), d = createDecipheriv('aes-256-gcm', llave(), b.subarray(0, 12)).setAAD(Buffer.from(codigo)); d.setAuthTag(b.subarray(-16)); return d.update(b.subarray(12, -16)).toString('utf8') + d.final('utf8'); } catch { return null; } }
const marcar = (f: string) => { try { writeFileSync(f, ''); } catch {} };
@Injectable()
export class Huellero implements OnModuleInit, OnModuleDestroy {
  private reloj?: NodeJS.Timeout;
  private fila: Promise<unknown> = Promise.resolve();
  private leyendo = false;
  private av: { inicio: number; previsto: number; paso: string; marcas: number; hecho: number; total: number; ultimo: number; pct: number } | null = null;
  /** Porcentaje y segundos que faltan. Al comienzo se estima con lo que tardaron las anteriores; luego, con la velocidad real */
  avance() {
    const a = this.av; if (!a) return null;
    const ya = Date.now(), van = ya - a.inicio;
    const faltan = a.paso === 'Guardando' ? 1500 : a.hecho > a.total * .04 ? (a.total - a.hecho) * (a.ultimo - a.marcas) / a.hecho - (ya - a.ultimo) + Math.max(3000, (a.ultimo - a.marcas) / a.hecho * a.total * .05) : a.previsto - van;
    const f = Math.max(1000, faltan); a.pct = Math.min(a.paso === 'Guardando' || a.hecho > a.total * .04 ? 99 : 10, Math.max(a.pct, Math.round(van / (van + f) * 100)));
    return { paso: a.paso, porcentaje: a.pct, faltan: Math.ceil(f / 1000), leidas: a.total ? a.hecho / a.total : null };
  }
  private auto = { corriendo: false, ultima: 0, fallos: 0 };

  /** El huellero atiende una cosa a la vez: cada tarea espera su turno */
  private enTurno<T>(f: () => Promise<T>): Promise<T> { const r = this.fila.then(f, f); this.fila = r.catch(() => {}); return r; }

  async onModuleInit() {
    await q("update sincronizacion set estado='ERROR', fin=now(), mensaje='El sistema se reinició durante la lectura' where estado='EN CURSO'");
    this.reloj = setInterval(() => { this.revisar().then(() => this.continua()).catch(e => console.error('Programador:', e.message)); }, 15_000);
  }
  onModuleDestroy() { clearInterval(this.reloj); }
  private enPico(h = hhmm(new Date())) { return [['07:30', '08:30'], ['12:45', '14:50'], ['17:20', '18:00']].some(([a, b]) => h >= a && h < b); }

  /** Lectura completa a las horas programadas; si la PC estaba apagada, recupera la pendiente. Evita las horas de marcación. */
  private async revisar() {
    const horas = (process.env.SYNC_HORAS ?? '').split(',').map(h => h.trim()).filter(h => /^\d\d:\d\d$/.test(h)).sort();
    if (!horas.length || this.leyendo || this.enPico()) return;
    const ahora = new Date(), turno = [...horas].reverse().find(x => x <= hhmm(ahora));
    if (!turno) return;
    const desde = new Date(ahora); desde.setHours(+turno.slice(0, 2), +turno.slice(3), 0, 0);
    const previas = await q('select estado, inicio from sincronizacion where inicio >= $1 and not rapida order by inicio desc', [desde]);
    if (previas.some(p => p.estado === 'OK') || previas.length >= 3) return;
    if (previas[0] && ahora.getTime() - new Date(previas[0].inicio).getTime() < 10 * 60e3) return;
    await this.iniciar('PROGRAMADA');
  }

  /** Cada minuto (5 en horas de marcación) trae lo último, solo si este equipo ya demostró que admite la lectura rápida */
  private async continua() {
    const espera = this.auto.fallos >= 3 ? 30 * 60e3 : this.enPico() ? 5 * 60e3 : 60e3;
    if (process.env.LECTURA_CONTINUA === 'no' || this.leyendo || this.auto.corriendo || Date.now() - this.auto.ultima < espera) return;
    if (!(await q("select 1 from sincronizacion where rapida and estado='OK' limit 1")).length || !(await q('select 1 from codigo limit 1')).length) return;
    this.auto.corriendo = true;
    try {
      await this.enTurno(async () => {
        const desde = await this.desde(true); if (!desde) return;
        const inicio = new Date(), d = await this.leer(desde, true);
        // Se reutiliza la fila si la anterior tampoco trajo nada, para no llenar el historial
        const [u] = await q("select id, origen, estado, nuevas from sincronizacion order by id desc limit 1");
        const id = u?.origen === 'CONTINUA' && u.estado === 'OK' && !u.nuevas ? u.id : (await q("insert into sincronizacion(origen, estado) values ('CONTINUA','OK') returning id"))[0].id;
        await this.guardar(id, d); await q('update sincronizacion set inicio=$2 where id=$1', [id, inicio]);
      });
      this.auto.fallos = 0;
    } catch (e: any) { if (e.message !== 'INTERRUMPIDA') { this.auto.fallos++; console.error('Lectura continua:', e.message); } }
    finally { this.auto.corriendo = false; this.auto.ultima = Date.now(); }
  }

  /** rapida: solo lo marcado desde la ultima lectura. Si se registro a alguien despues, vuelve a revisar desde el inicio permitido */
  async iniciar(origen: string, rapida = false) {
    if (this.leyendo) throw new ConflictException('Ya hay una lectura en curso');
    this.leyendo = true; this.av = { inicio: Date.now(), previsto: 120e3, paso: 'En espera', marcas: 0, hecho: 0, total: 0, ultimo: 0, pct: 0 };
    let id: number;
    try { [{ id }] = await q('insert into sincronizacion(origen) values ($1) returning id', [origen]); }
    catch (e) { this.leyendo = false; this.av = null; throw e; }
    this.correr(id, rapida);
    return { id };
  }

  private correr(id: number, rapida: boolean) {
    void this.enTurno(async () => {
      // Si hoy ya fallo dos veces, no se pierde tiempo intentando la lectura rapida
      if (rapida) rapida = (await q("select count(*)::int as n from sincronizacion where inicio > now() - interval '24 hours' and mensaje like 'Se leyó todo porque%'"))[0].n < 2;
      const [t] = await q(`select avg(s) as s from (select extract(epoch from fin - inicio) * 1000 as s from sincronizacion where estado='OK' and origen <> 'CONTINUA' and id < $1 order by id desc limit 3) x`, [id]);
      Object.assign(this.av!, { inicio: Date.now(), paso: 'Conectando', previsto: Math.max(4000, Number(t?.s) || 120e3) });
      const d = await this.leer(await this.desde(rapida)); this.av!.paso = 'Guardando'; await this.guardar(id, d);
    }).then(() => false, async e => {
      if (e.message === 'INTERRUMPIDA') { Object.assign(this.av!, { paso: 'En espera', hecho: 0, total: 0, pct: 0 }); this.correr(id, rapida); return true; } // sigue apenas termine el registro
      console.error('Huellero:', e.message);
      await q("update sincronizacion set estado='ERROR', fin=now(), mensaje=$2 where id=$1", [id, String(e.message).slice(0, 300)]).catch(() => {}); return false;
    }).then(sigue => { if (!sigue) { this.leyendo = false; this.av = null; } });
  }

  /** Ultima tarea sobre un usuario del equipo: crear, registrar huella o quitar */
  tarea: { id: number; accion: string; persona: string; paso: 'EN ESPERA' | 'ENVIANDO' | 'ESPERANDO DEDO' | 'LISTO' | 'ERROR'; mensaje?: string; existia?: boolean; toma?: number; hecha?: boolean; rechazado?: boolean } | null = null;
  private lector: ChildProcess | null = null;
  /** Deja libre el equipo si alguien cerro la ventana sin poner el dedo */
  cancelar(id: number) { if (this.tarea?.id === id && !['LISTO', 'ERROR'].includes(this.tarea.paso)) marcar(CANCELAR); }
  /** Registrar a alguien va primero: detiene la lectura en curso y reemplaza cualquier registro sin terminar */
  usuario(orden: { accion: 'crear' | 'huella' | 'quitar'; codigo: string; nombre?: string; clave?: string; sin_clave?: boolean; quitar_clave_de?: string[]; dedo?: number; reemplazar?: boolean; solo_nuevo?: boolean }, persona: string): { id: number } {
    const previa = this.tarea && !['LISTO', 'ERROR'].includes(this.tarea.paso) ? this.tarea : null, leyendo = this.leyendo || this.auto.corriendo;
    const t: NonNullable<Huellero['tarea']> = this.tarea = { id: Math.max(Date.now(), (this.tarea?.id ?? 0) + 1), accion: orden.accion, persona, paso: leyendo || previa ? 'EN ESPERA' : 'ENVIANDO' };
    if (previa?.accion === 'huella') marcar(CANCELAR);
    if (leyendo) { marcar(PARAR); setTimeout(() => { if (t.paso === 'EN ESPERA') this.lector?.kill(); }, 12e3).unref(); } // si no suelta el equipo a tiempo, se corta
    void this.enTurno(async () => {
      if (this.tarea !== t && orden.accion === 'huella') throw new Error('CANCELADO');
      for (const f of [PARAR, CANCELAR]) rmSync(f, { force: true });
      t.paso = 'ENVIANDO';
      await this.python('usuario_huellero.py', 4 * 60e3, async m => {
        if (m.t === 'esperando') t.paso = 'ESPERANDO DEDO';
        if (m.t === 'toma') t.toma = m.n;
        if (m.t === 'huella') t.hecha = true;
        if (m.t === 'rechazado') t.rechazado = true;
        if (m.t === 'usuario') t.existia = !!m.existia;
        if (m.t === 'usuario') await q('insert into huellero_usuario(codigo,uid,con_clave,clave_cifrada,nombre) values ($1,$2,$3,$4,$5) on conflict(codigo) do update set uid=excluded.uid, con_clave=excluded.con_clave, clave_cifrada=case when excluded.con_clave then coalesce(excluded.clave_cifrada, huellero_usuario.clave_cifrada) end, visto_en=now()', [orden.codigo, m.uid, m.con_clave, m.con_clave && orden.clave && orden.accion === 'crear' ? cifrar(orden.clave, orden.codigo) : null, orden.nombre ?? null]);
        if (m.t === 'sin_clave') await q('update huellero_usuario set con_clave=false, clave_cifrada=null where codigo=$1', [m.codigo]);
        if (m.t === 'quitado') await q('delete from huellero_usuario where codigo=$1', [orden.codigo]);
      }, orden, { ARCHIVO_CANCELAR: CANCELAR });
    }).then(() => { t.paso = 'LISTO'; }, e => { t.paso = 'ERROR'; t.mensaje = e.message === 'CANCELADO' ? 'Se canceló el registro de la huella.' : e.message; });
    return { id: t.id };
  }

  private python(archivo: string, tope: number, linea: (m: any) => unknown, entrada?: object, extra: Record<string, string> = {}): Promise<void> {
    return new Promise((ok, mal) => {
      const { TZ, ...env } = process.env; // en Windows, Python interpreta mal este valor y adelanta 5 horas
      const p = spawn(process.env.PYTHON || 'python3', [join(RAIZ, 'recolector', archivo)], {
        env: { ...env, ...extra, DATABASE_URL: '', JWT_SECRETO: '', PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
      if (archivo === 'leer_huellero.py') { this.lector = p; p.on('close', () => { if (this.lector === p) this.lector = null; }); }
      let resto = '', error = '', cola: Promise<unknown> = Promise.resolve();
      const limite = setTimeout(() => { p.kill(); error = 'El huellero tardó demasiado en responder'; }, tope);
      p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
      p.stdout.on('data', (t: string) => {
        const ls = (resto + t).split('\n'); resto = ls.pop()!;
        for (const l of ls) { let m: any; try { m = JSON.parse(l); } catch { continue; } cola = cola.then(() => linea(m)); }
      });
      p.stderr.on('data', (t: string) => { error = (error + t).slice(-600); });
      p.stdin.on('error', () => {}); p.stdin.end(entrada ? JSON.stringify(entrada) : '');
      p.on('error', e => { clearTimeout(limite); mal(new Error(`No se pudo ejecutar Python (${e.message}). Revisa PYTHON en .env`)); });
      p.on('close', c => { clearTimeout(limite); cola.then(() => c === 0 ? ok() : mal(new Error(error.trim().split('\n').pop() || 'El huellero no respondió')), mal); });
    });
  }

  private async desde(rapida: boolean): Promise<string | undefined> {
    if (!rapida) return undefined;
    const [r] = await q(`select to_char(case when u.hora_equipo is null or exists(select 1 from codigo where creado_en > u.inicio) or a.cambiado_en > u.inicio then a.importar_desde
      else greatest(u.hora_equipo - interval '2 hours', a.importar_desde) end, 'YYYY-MM-DD HH24:MI:SS') as d
      from ajuste a left join lateral (select inicio, hora_equipo from sincronizacion where estado='OK' order by id desc limit 1) u on true`);
    return r?.d ?? undefined;
  }
  private async leer(desde?: string, solo = false): Promise<any> {
    const d: any = { equipo: null, usuarios: [], marcas: [], fin: null };
    if (!this.tarea || ['LISTO', 'ERROR'].includes(this.tarea.paso)) rmSync(PARAR, { force: true });
    await this.python('leer_huellero.py', 15 * 60e3, m => {
      if (m.t === 'marcas') for (const f of m.filas) d.marcas.push(f);
      else if (m.t === 'avance') { if (this.av && !solo) Object.assign(this.av, { hecho: m.hecho, total: m.total, ultimo: Date.now() }); }
      else if (m.t === 'usuarios') { d.usuarios = m.filas; if (this.av && !solo) Object.assign(this.av, { paso: 'Leyendo marcaciones', marcas: Date.now() }); } else d[m.t] = m.t === 'equipo' ? { ...m, visto: Date.now() } : m;
    }, undefined, { ARCHIVO_PARAR: PARAR, ...(desde ? { LEER_DESDE: desde, ...(solo ? { SOLO_RAPIDA: '1' } : {}) } : {}) }).catch(e => { throw existsSync(PARAR) ? new Error('INTERRUMPIDA') : e; });
    if (!d.fin || !d.equipo) throw new Error('El huellero no entregó los datos completos');
    return d;
  }

  private async guardar(id: number, d: any) {
    const equipo = process.env.HUELLERO_NOMBRE || 'PRINCIPAL';
    await tx(async c => {
      let nuevas = 0;
      const desfase = Math.round((new Date(d.equipo.hora.replace(' ', 'T')).getTime() - d.equipo.visto) / 1000), hace90 = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
      const porDia = d.fin.parcial ? null : d.marcas.filter((f: any[]) => f[1] >= hace90).length / 90;
      const ult = new Map<string, [string, number]>((await c.query('select codigo, ultima, metodo from huellero_usuario where ultima is not null')).rows.map(u => [u.codigo, [u.ultima, u.metodo]]));
      for (const f of d.marcas) { const u = ult.get(f[0]); if (!u || f[1] > u[0]) ult.set(f[0], [f[1], f[2]]); }
      const a = (await c.query('select * from ajuste')).rows[0], conocidos = new Set<string>((await c.query('select codigo from codigo')).rows.map(r => r.codigo));
      if (a.importar_desde || a.solo_registrados) d.marcas = d.marcas.filter((f: any[]) => (!a.importar_desde || f[1] >= a.importar_desde) && (!a.solo_registrados || conocidos.has(f[0])));
      for (let i = 0; i < d.marcas.length; i += 5000) {
        const b = d.marcas.slice(i, i + 5000), col = (n: number) => b.map((f: any[]) => f[n]);
        nuevas += (await c.query(
          `insert into marcacion(equipo, codigo, fecha_hora, metodo, tipo)
           select $1, * from unnest($2::text[], $3::timestamp[], $4::smallint[], $5::smallint[]) on conflict do nothing`,
          [equipo, col(0), col(1), col(2), col(3)])).rowCount ?? 0;
      }
      // Personas nuevas: una por cada codigo que aun no se conoce
      const nombres = new Map<string, string>(d.usuarios.map((u: any[]) => [u[0], u[1]]));
      // La clave se guarda solo de quienes estan en Trabajadores. Si el equipo no la muestra, se conserva la que se asigno aqui
      const suyos = new Set((await c.query('select codigo from codigo')).rows.map(k => k.codigo)), antes = new Map<string, string>((await c.query('select codigo, clave_cifrada from huellero_usuario where clave_cifrada is not null')).rows.map(u => [u.codigo, u.clave_cifrada]));
      const secreta = (u: any[]) => { if (!u[3] || !suyos.has(u[0])) return null; const a = antes.get(u[0]) ?? null; return !u[4] || descifrar(a, u[0]) === u[4] ? a : cifrar(u[4], u[0]); };
      await c.query('delete from huellero_usuario');
      const un = [...new Map<string, any[]>(d.usuarios.filter((u: any[]) => u[0]).map((u: any[]) => [u[0], u])).values()];
      await c.query('insert into huellero_usuario(codigo,uid,con_clave,ultima,metodo,clave_cifrada,nombre) select * from unnest($1::text[],$2::int[],$3::bool[],$4::timestamp[],$5::smallint[],$6::text[],$7::text[])', [un.map(u => u[0]), un.map(u => u[2]), un.map(u => u[3]), un.map(u => ult.get(u[0])?.[0] ?? null), un.map(u => ult.get(u[0])?.[1] ?? null), un.map(secreta), un.map(u => nombreLegible(u[1] ?? '') ? u[1] : null)]);
      const vistos = await c.query(`select m.codigo, min(fecha_hora)::date as ini, max(fecha_hora) >= now()::timestamp - interval '45 days' as vigente
        from marcacion m left join codigo k using (codigo) where k.codigo is null group by 1`);
      const pendientes = new Map<string, { ini: string | null; vigente: boolean }>(vistos.rows.map(v => [v.codigo, v]));
      if (a.solo_registrados) pendientes.clear();
      else for (const k of nombres.keys()) if (k && !conocidos.has(k) && !pendientes.has(k)) pendientes.set(k, { ini: null, vigente: conocidos.size > 0 });
      for (const { codigo } of (await c.query('select codigo from codigo_excluido')).rows) pendientes.delete(codigo); // eliminados por Informatica
      for (const [k, v] of pendientes) {
        const dni = /^\d{7,8}$/.test(k) ? k.padStart(8, '0') : null;
        // Si el equipo no guarda un nombre legible, se deja un texto que se pueda ubicar y corregir
        const leido = nombres.get(k) ?? '', nombre = nombreLegible(leido) ? leido : `Sin nombre (código ${k})`;
        // 7 y 8 digitos del mismo DNI son la misma persona
        const ya = dni ? (await c.query('select id from persona where dni=$1', [dni])).rows[0] : null;
        const pid = ya?.id ?? (await c.query(`insert into persona(nombre, dni, activo, fecha_inicio) values ($1,$2,$3,coalesce($4::date, current_date)) returning id`,
          [nombre, dni, v.vigente, v.ini])).rows[0].id;
        if (ya) await c.query('update persona set fecha_inicio=least(fecha_inicio, coalesce($2::date, fecha_inicio)), activo=activo or $3 where id=$1', [pid, v.ini, v.vigente]);
        await c.query('insert into codigo values ($1,$2)', [k, pid]);
      }
      const completa = d.fin.parcial || d.fin.leidas >= d.equipo.reportadas;
      await c.query(`update sincronizacion set estado=$2, fin=now(), hora_equipo=$3, desfase_seg=$4, reportadas=$5, leidas=$6, nuevas=$7, capacidad=$8, mensaje=$9, rapida=$10, por_dia=$11 where id=$1`,
        [id, completa ? 'OK' : 'ERROR', d.equipo.hora, desfase, d.equipo.reportadas, d.fin.leidas, nuevas, d.equipo.capacidad,
          !completa ? 'Se leyeron menos marcaciones de las que reporta el equipo' : d.fin.motivo ? `Se leyó todo porque la lectura rápida no fue posible: ${d.fin.motivo}` : null, !!d.fin.parcial, porDia]);
    });
  }
}
