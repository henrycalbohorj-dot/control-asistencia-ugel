import { BadRequestException } from '@nestjs/common';
import { q } from './db';
import { plano } from './importar';
import { CUMPLE, cumpleEn, calcularMes, Dia, Justificacion, letraDia, Regla, reglaDe, toca } from './calculo';

export const esFecha = (s: any): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const fecha = (s: any, n: string) => { if (!esFecha(s)) throw new BadRequestException(`${n}: fecha no válida`); return s; };
export const texto = (s: any, n: string, max = 200, oblig = true) => {
  const t = typeof s === 'string' ? s.trim() : '';
  if ((oblig && !t) || t.length > max) throw new BadRequestException(`${n}: ${t ? `máximo ${max} caracteres` : 'es obligatorio'}`);
  return t;
};
export const uno = <T extends string>(s: any, ops: readonly T[], n: string): T => { if (!ops.includes(s)) throw new BadRequestException(`${n}: valor no válido`); return s; };
export const limpio = (s: any) => typeof s === 'string' ? s.trim().slice(0, 2000) : '';
export const sumar = (f: string, n: number) => new Date(Date.parse(f) + n * 864e5).toISOString().slice(0, 10);
export const HOY = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function rango(f: any): [string, string] {
  const a = fecha(f.desde, 'Desde'), z = fecha(f.hasta, 'Hasta');
  if (z < a || (Date.parse(z) - Date.parse(a)) / 864e5 > 366) throw new BadRequestException('Elige un rango de hasta un año');
  return [a, z];
}

/** Filtros comunes: una o varias personas (ids), uno o varios DNI o codigos, regimen y area */
export function filtro(f: any) {
  const ids = new Set(limpio(f.ids).split(',').map(Number).filter(n => n > 0)), dnis = limpio(f.dni).split(/[\s,;]+/).filter(Boolean), reg = limpio(f.regimen), area = plano(limpio(f.area)), hor = Number(f.horario) || 0;
  return (p: any) => (!ids.size || ids.has(p.id)) && (!dnis.length || dnis.some(d => [p.dni, ...p.codigos].some((k: string | null) => k?.startsWith(d)))) && (!reg || p.regimen === reg) && (!area || plano(p.area) === area) && (!hor || p.horario_id === hor);
}
export const PERSONA = `p.id, p.nombre, p.dni, p.regimen, p.area, p.cargo, p.metodo, p.controla, p.activo, p.fecha_inicio, p.fecha_cese, p.nacimiento, array(select codigo from codigo k where k.persona_id=p.id order by length(codigo) desc, codigo) as codigos,
  coalesce((select horario_id from asignacion s where s.persona_id=p.id and s.desde <= greatest(current_date, p.fecha_inicio) order by s.desde desc limit 1), 1) as horario_id`;

export async function describir(f: any): Promise<string> {
  const ids = limpio(f.ids).split(',').map(Number).filter(n => n > 0);
  const n = ids.length ? (await q('select nombre from persona where id = any($1::int[]) order by nombre', [ids])).map(x => x.nombre) : [];
  return [n.length && `Personas: ${n.length > 6 ? n.slice(0, 6).join('; ') + ` y ${n.length - 6} más` : n.join('; ')}`, limpio(f.dni) && `DNI o código: ${limpio(f.dni)}`, limpio(f.regimen) && `Régimen: ${limpio(f.regimen)}`, limpio(f.area) && `Área: ${limpio(f.area)}`, Number(f.horario) && `Horario: ${(await q('select nombre from horario where id=$1', [Number(f.horario)]))[0]?.nombre ?? ''}`].filter(Boolean).join(' | ') || 'Todo el personal';
}

export const REGLAS = 'select r.*, h.nombre from regla r join horario h on h.id=r.horario_id';
export interface FilaAsistencia { persona: any; regla: Regla; horarios: { desde: string; regla: Regla }[]; dias: Dia[]; letras: string[]; minutos: number; usados: number; tolerancia: number; restante: number; exceso: number; estado: string; tardanzas: number; faltas: number; medias: number; incompletos: number; atipicos: number; asistidos: number; esperadas: number; ingresos: number; puntuales: number; trabajado: number; justificados: number }

/** La tolerancia es mensual: cada mes se calcula desde el dia 1 aunque el rango empiece despues */
export async function asistencia(a: string, z: string, f: any = {}) {
  const ini = a.slice(0, 8) + '01', corte: string = (await q("select hora_equipo from sincronizacion where estado='OK' order by id desc limit 1"))[0]?.hora_equipo ?? '2000-01-01 00:00:00';
  const [personas, marcas, reglas, feriados, justs, asig] = await Promise.all([
    q(`select ${PERSONA} from persona p where exists(select 1 from codigo k where k.persona_id=p.id) and p.fecha_inicio <= $2 and (p.fecha_cese is null or p.fecha_cese >= $1)
       and (p.activo or exists(select 1 from marca_valida m join codigo k using(codigo) where k.persona_id=p.id and m.fecha_hora >= $1::date and m.fecha_hora < $2::date + 1)) order by p.nombre`, [a, z]),
    q(`select k.persona_id as p, m.fecha_hora as f, m.sentido as s from marca_valida m join codigo k using(codigo) where m.fecha_hora >= $1::date and m.fecha_hora < $2::date + 1 order by 2`, [ini, z]),
    q<Regla>(REGLAS), q('select * from feriado where fecha between $1 and $2', [ini, z]),
    q('select * from justificacion where anulado_en is null and desde <= $2 and hasta >= $1', [ini, z]),
    q('select * from asignacion order by desde desc'),
  ]);
  const porHorario = new Map<number, Regla[]>(), asigs = new Map<number, any[]>();
  for (const r of reglas) (porHorario.get(r.horario_id) ?? porHorario.set(r.horario_id, []).get(r.horario_id)!).push(r);
  for (const s of asig) (asigs.get(s.persona_id) ?? asigs.set(s.persona_id, []).get(s.persona_id)!).push(s);
  const reglaPara = (p: number) => { const s = asigs.get(p) ?? []; return (f: string) => reglaDe(porHorario.get(s.find(x => x.desde <= f)?.horario_id ?? 1)!, f); }, general = (f: string) => reglaDe(porHorario.get(1)!, f);
  const pp = new Map<number, Map<string, string[]>>(), jp = new Map<number, Justificacion[]>(), fer = new Map<string, string>(feriados.map(x => [x.fecha, x.nombre]));
  for (const { p, f: t, s } of marcas) { const m = pp.get(p) ?? pp.set(p, new Map()).get(p)!, d = t.slice(0, 10); (m.get(d) ?? m.set(d, []).get(d)!).push(t.slice(11, 19) + (s ? '|' + s : '')); }
  for (const j of justs) (jp.get(j.persona_id) ?? jp.set(j.persona_id, []).get(j.persona_id)!).push(j);
  const meses: string[][] = [];
  for (let d = ini; d <= z; d = sumar(d, 1)) { if (d.endsWith('-01')) meses.push([]); meses[meses.length - 1].push(d); }
  const filas: FilaAsistencia[] = personas.filter(filtro(f)).map(persona => {
    const regla = reglaPara(persona.id), libres = new Map(fer);
    // Su cumpleaños es feriado solo para esa persona, si cae en un dia que le toca trabajar
    if (persona.nacimiento) for (let y = +ini.slice(0, 4); y <= +z.slice(0, 4); y++) { const c = cumpleEn(persona.nacimiento, y); if (!libres.has(c) && toca(regla(c), c)) libres.set(c, CUMPLE); }
    const rs = meses.map(fechas => calcularMes({ fechas, marcas: pp.get(persona.id) ?? new Map(), regla, feriados: libres, justificaciones: jp.get(persona.id) ?? [], corte, inicio: persona.fecha_inicio, cese: persona.fecha_cese, controla: persona.controla }));
    const dias = rs.flatMap(r => r.dias).filter(d => d.fecha >= a), u = rs[rs.length - 1], s = (g: (d: Dia) => number) => dias.reduce((n, d) => n + g(d), 0);
    const letras = dias.map(d => letraDia(d, corte));
    return { persona, regla: regla(z), horarios: dias.reduce((h, d) => { const r = regla(d.fecha), u = h[h.length - 1]?.regla; if (!u || u.horario_id !== r.horario_id || u.desde !== r.desde) h.push({ desde: d.fecha, regla: r }); return h; }, [] as { desde: string; regla: Regla }[]), dias, letras, minutos: s(d => d.tardeM + d.tardeT), usados: u.minutos, tolerancia: u.tolerancia, restante: u.restante, exceso: rs.reduce((n, r) => n + Math.max(0, r.minutos - r.tolerancia), 0),
      estado: rs.some(r => r.estado === 'TARDANZA') ? 'TARDANZA' : u.estado, tardanzas: s(d => +(d.tardeM > 0) + +(d.tardeT > 0)), faltas: s(d => +(d.faltaM && d.faltaT)), medias: s(d => +(d.faltaM !== d.faltaT)),
      incompletos: s(d => +(d.sinMarcar.length > 0)), atipicos: s(d => +(d.tardeM > 60) + +(d.tardeT > 60)), asistidos: s(d => +(d.marcas.length > 0)), esperadas: s(d => d.esperadas), ingresos: s(d => d.ingresos), puntuales: s(d => d.puntuales), trabajado: s(d => d.trabajado), justificados: letras.filter(l => l === 'P').length };
  });
  const calendario = meses.flat().filter(d => d >= a).map((d, i) => ({ f: d, laborable: !fer.has(d) && (toca(general(d), d) || filas.some(x => x.persona.controla && x.dias[i].laborable)), feriado: fer.get(d) ?? null }));
  return { corte, regla: general(z), calendario, filas };
}

export function indicadores(filas: FilaAsistencia[]) {
  const c = filas.filter(f => f.persona.controla), s = (g: (f: FilaAsistencia) => number) => c.reduce((n, f) => n + g(f), 0), esp = s(f => f.esperadas), ing = s(f => f.ingresos), aus = s(f => f.faltas * 2 + f.medias);
  return { personas: c.length, asistencia: esp ? (esp - aus) / esp * 100 : null, puntualidad: ing ? s(f => f.puntuales) / ing * 100 : null, minutos: s(f => f.minutos), faltas: s(f => f.faltas) + s(f => f.medias) / 2,
    conTardanza: c.filter(f => f.estado === 'TARDANZA').length, incompletos: s(f => f.incompletos), revisar: c.filter(f => f.atipicos > 0).length };
}
