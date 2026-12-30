'use client';
import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Minus } from 'lucide-react';
import { Aviso, Cabecera, Cargando, dur, fechaCorta, fechaLarga, hoy, momento, num, Placa, plural, regimen, REGIMENES, Tolerancia, Trabajador, useAdmin, useDatos } from '../../comp/base';
import { Filtros, Segmentos, useConsulta, useFiltro } from '../../comp/filtros';
import type { Barra } from '../../comp/campo3d';
import { BotonMover, Cuenta, useMover } from '../../comp/mover';
import type { Como, Ficha } from '../../comp/plaza3d';
const Campo3D = dynamic(() => import('../../comp/campo3d'), { ssr: false, loading: () => <div className="campo3d" /> }), Plaza3D = dynamic(() => import('../../comp/plaza3d'), { ssr: false, loading: () => <div className="plaza3d" /> });

/** Linea de los dias del periodo: solo da la forma, el valor esta escrito en la placa */
function Linea({ v, c }: { v: (number | null)[]; c: string }) {
  const p = v.map((y, i) => [i, y] as const).filter(x => x[1] != null) as [number, number][]; if (p.length < 3) return <span className="linea" />;
  const a = Math.min(...p.map(x => x[1])), z = Math.max(...p.map(x => x[1])), pt = p.map(([i, y]) => `${(i / (v.length - 1) * 100).toFixed(1)},${(26 - (z === a ? .5 : (y - a) / (z - a)) * 22).toFixed(1)}`);
  return <svg className="linea" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden><polyline points={pt.join(' ')} fill="none" stroke={`var(${c})`} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
}
function Kpi({ t, n, dec = 0, u, u2, ayuda, dif, mejorSube, uDif, linea, c }: any) {
  const plano = dif == null || Math.abs(dif) < .05, bien = plano ? null : (dif > 0) === mejorSube, I = plano ? Minus : dif > 0 ? ArrowUpRight : ArrowDownRight;
  return <Placa className="kpi"><span className="t">{t}</span><strong className="z">{n == null ? '–' : <Cuenta n={n} dec={dec} />}{n != null && u && <small>{u}</small>}{u2}</strong><Linea v={linea} c={c} />
    <span className={`dif ${bien == null ? '' : bien ? 'bien' : 'mal'}`}>{dif == null ? ayuda : <><I size={15} aria-hidden />{plano ? 'Igual que antes' : `${uDif === ' min' ? dur(Math.abs(dif)) : num(Math.abs(dif), uDif === ' pts' || dif % 1 ? 1 : 0) + uDif} ${dif > 0 ? 'más' : 'menos'}`}</>}</span></Placa>;
}
const mi = (h: string) => +h.slice(0, 2) * 60 + +h.slice(3, 5);
/** Hora que avanza sola */
function Reloj() { const [t, setT] = useState<Date | null>(null); useEffect(() => { setT(new Date()); const r = setInterval(() => setT(new Date()), 1000); return () => clearInterval(r); }, []); return <time className="reloj">{t ? t.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false }) : '--:--'}<small>{t ? String(t.getSeconds()).padStart(2, '0') : '--'}</small></time>; }
const ESTADOS: [Como, string][] = [['tiempo', 'A tiempo'], ['tarde', 'Llegaron tarde'], ['sin', 'Sin marcar'], ['permiso', 'Con permiso']];
/** Lo de hoy: la plaza con una ficha por trabajador */
function Hoy({ d, titulo, children }: { d: any; titulo: string; children: React.ReactNode }) {
  const ir = useRouter(), dia = d.desde, esHoy = dia === hoy(), libre = !d.calendario[0].laborable, regs = REGIMENES as readonly string[];
  const fichas: Ficha[] = useMemo(() => d.filas.filter((x: any) => x.persona.controla).map((x: any) => { const y = x.dias[0], min = y.tardeM + y.tardeT, como: Como = y.justM && y.justT ? 'permiso' : min ? 'tarde' : y.marcas.length ? 'tiempo' : y.feriado || y.justM ? 'permiso' : 'sin'; return { id: x.persona.id, nombre: x.persona.nombre, reg: x.persona.regimen, como, hora: y.tardeM || !y.tardeT ? y.ingresoM ?? y.marcas[0] : y.ingresoT, min }; }), [d]);
  const n = (c: Como) => fichas.filter(x => x.como === c).length, vino = n('tiempo') + n('tarde');
  return <section className="hoy"><div className="hoy-in"><div className="hoy-t"><h1>{titulo}</h1><Reloj /><p className="fecha">{fechaLarga(dia).replace(/^./, c => c.toUpperCase())}{!esHoy && ', último día leído'}</p>
      <p className="frase">{libre ? <>No es día laborable. <b><Cuenta n={vino} /></b> marcaron.</> : <><b><Cuenta n={vino} /></b> de {num(fichas.length)} {esHoy ? 'ya marcaron hoy' : 'marcaron ese día'}</>}</p>
      <ul>{ESTADOS.map(([c, t]) => <li key={c} className={'e-' + c}><b><Cuenta n={n(c)} /></b>{t}</li>)}</ul><div className="hoy-b"><button onClick={() => ir.push(`/diario?fecha=${dia}`)}>Ver control del día</button><BotonMover /></div></div>
    <Plaza3D fichas={fichas} regs={[...regs]} abrir={id => ir.push(`/persona?id=${id}`)} /></div>{children}</section>;
}
/** Cuanto antes o despues de su hora de entrada llego cada uno */
function Llegadas({ d }: { d: any }) {
  const P = 5, T = 60, b = Array(T * 2 / P).fill(0) as number[]; let total = 0;
  for (const x of d.filas) { const y = x.dias[0]; if (!x.persona.controla || !y.ingresoM) continue; const dif = mi(y.ingresoM) - mi(x.regla.m_ingreso), k = dif > 0 ? T / P + Math.floor((dif - 1) / P) : T / P - 1 - Math.floor(-dif / P); b[Math.max(0, Math.min(b.length - 1, k))]++; total++; }
  const max = Math.max(1, ...b), medio = T / P;
  return <section className="placa llegadas"><header><div><h2>A qué hora llegaron</h2><p>{d.desde === hoy() ? 'Hoy' : fechaLarga(d.desde).replace(/^./, c => c.toUpperCase())}, comparado con la hora de entrada de cada uno. Cada barra son 5 minutos.</p></div></header>
    {!total ? <p className="vacio">Nadie ha marcado su ingreso ese día.</p> : <div className="histo" role="img" aria-label={`${b.slice(0, medio).reduce((a, c) => a + c, 0)} llegaron a su hora o antes y ${b.slice(medio).reduce((a, c) => a + c, 0)} después`}>{b.map((v, i) => <span key={i} className={i < medio ? '' : 'r'} data-t={`${plural(v, 'persona', 'personas')}: ${i === 0 ? 'más de 55 min antes' : i === b.length - 1 ? 'más de 55 min tarde' : i < medio ? `${(medio - i - 1) * P} a ${(medio - i) * P} min antes` : `${(i - medio) * P + 1} a ${(i - medio + 1) * P} min tarde`}`}><b>{v || ''}</b><i style={{ height: `${v / max * 100}%`, animationDelay: `${i * 35}ms` }} /></span>)}<em style={{ left: '50%' }}>Hora de entrada</em><em className="iz">1 h antes</em><em className="de">1 h tarde</em></div>}</section>;
}
/** Anillo con el estado de la tolerancia de cada persona */
function Anillo({ filas }: { filas: any[] }) {
  const f = filas.filter(x => x.persona.controla), a = f.filter(x => x.exceso > 0 || x.usados > x.tolerancia).length, u = f.filter(x => x.usados > 0).length - f.filter(x => x.usados > 0 && (x.exceso > 0 || x.usados > x.tolerancia)).length, c = f.length - a - u, tot = Math.max(1, f.length); let ini = 0;
  const S: [string, number, string][] = [['Completa', c, '--v-a'], ['Usaron una parte', u, '--v-t'], ['La agotaron', a, '--v-T']];
  return <section className="placa anillo"><header><div><h2>Tolerancia del mes</h2><p>Cuántos la conservan y cuántos ya no tienen.</p></div></header><div><svg viewBox="0 0 120 120" aria-hidden><circle cx="60" cy="60" r="47" className="pista" />{S.map(([t, n, k], i) => { const l = n / tot * 100, x = <circle key={t} cx="60" cy="60" r="47" pathLength="100" stroke={`var(${k})`} strokeDasharray={`${Math.max(0, l - (l > 2 ? 1 : 0))} 100`} strokeDashoffset={-ini} style={{ animationDelay: `${i * 250}ms` }} />; ini += l; return n > 0 && x; })}</svg><p><b><Cuenta n={a} /></b>sin tolerancia</p></div><ul>{S.map(([t, n, k]) => <li key={t}><i style={{ background: `var(${k})` }} />{t}<b><Cuenta n={n} /></b></li>)}</ul></section>;
}
/** Lista que pasa sola de pagina */
function Atencion({ l }: { l: any[] }) {
  const N = 7, pags = Math.max(1, Math.ceil(l.length / N)), [p, setP] = useState(0), [mover] = useMover(), [quieto, setQuieto] = useState(false), k = Math.min(p, pags - 1);
  useEffect(() => { if (!mover || quieto || pags < 2) return; const t = setInterval(() => setP(x => (x + 1) % pags), 6000); return () => clearInterval(t); }, [mover, quieto, pags]);
  return <section className="placa atencion" onPointerEnter={() => setQuieto(true)} onPointerLeave={() => setQuieto(false)} onFocus={() => setQuieto(true)} onBlur={() => setQuieto(false)}><header><h2>Requieren atención</h2>{pags > 1 && <div className="pasa"><button className="sec ico" aria-label="Anteriores" onClick={() => setP((k + pags - 1) % pags)}><ChevronLeft size={16} /></button><span>{k * N + 1} a {Math.min(l.length, (k + 1) * N)} de {l.length}</span><button className="sec ico" aria-label="Siguientes" onClick={() => setP((k + 1) % pags)}><ChevronRight size={16} /></button></div>}</header>
    {l.length ? <ul key={k}>{l.slice(k * N, (k + 1) * N).map((x: any, i: number) => <li key={x.persona.id} style={{ animationDelay: `${i * 45}ms` }}><Trabajador p={x.persona} area={false} /><div>{x.faltas > 0 && <b className="falta">{plural(x.faltas, 'falta', 'faltas')}</b>}{x.exceso > 0 && <b className="mal">+{dur(x.exceso)}</b>}</div></li>)}</ul> : <p className="vacio">Nadie agotó su tolerancia ni faltó en este periodo.</p>}<Link href="/reporte" className="ver">Ver a todo el personal</Link></section>;
}
const Medida = ({ n, v }: { n: string; v: number | null }) => <div className="medida"><span>{n}<b>{v == null ? 'Sin datos' : `${num(v, 1)} %`}</b></span><i><em style={{ width: `${v ?? 0}%` }} /></i></div>;

export default function Panel() {
  const admin = useAdmin(), { f, set } = useFiltro(), q = useConsulta(), { datos: d, error, ocupado } = useDatos(`asistencia?${q}&comparar=si`), ir = useRouter(), qh = useConsulta(false), dia = d && d.corte > '2001' ? (d.corte.slice(0, 10) < hoy() ? d.corte.slice(0, 10) : hoy()) : null, { datos: h } = useDatos(dia ? `asistencia?desde=${dia}&hasta=${dia}&detalle=si&${qh}` : null), [vista, setVista] = useState('3d'), [tema, setTema] = useState(0);
  useEffect(() => { const t = () => setTema(x => x + 1); addEventListener('tema', t); return () => removeEventListener('tema', t); }, []);
  const v = useMemo(() => {
    if (!d) return null; const con = REGIMENES.filter(r => d.regimenes.find((x: any) => x.regimen === r)?.personas), regs = con.length > 1 && con.some(r => r !== 'SIN ASIGNAR' && d.regimenes.find((x: any) => x.regimen === r).personas > 4) && d.regimenes[3].personas < 5 ? con.filter(r => r !== 'SIN ASIGNAR') : con, hayDias = d.filas.some((x: any) => x.dias), idx: number[] = d.calendario.map((x: any, i: number) => x.laborable && x.f <= d.corte.slice(0, 10) ? i : -1).filter((i: number) => i >= 0), barras: Barra[] = [];
    const porDia = idx.map(i => { let vino = 0, tarde = 0, falto = 0, min = 0; for (const r of regs) { const b: Barra = { f: d.calendario[i].f, reg: r, vino: 0, tarde: 0, falto: 0 }; if (hayDias) for (const x of d.filas) { if (x.persona.regimen !== r || !x.persona.controla) continue; const c = x.dias[i]; if ('AtTIM'.includes(c.e)) b.vino++; if (c.m) b.tarde++; if (c.e === 'F') b.falto++; min += c.m; } barras.push(b); vino += b.vino; tarde += b.tarde; falto += b.falto; } return { f: d.calendario[i].f, vino, tarde, falto, min }; });
    return { regs, barras, porDia, hayDias, dias: porDia.map(x => x.f) };
  }, [d]);
  if (!d || !v) return <><Cabecera titulo="Panel de asistencia" /><Filtros /><Cargando error={error} /></>;
  if (!d.filas.length && !f.ids.length && !f.dni && !f.regimen && !f.area && !f.horario) return <><Cabecera titulo="Panel de asistencia" /><section className="placa inicio"><h2>Todavía no hay trabajadores</h2><p>{admin ? 'Agrega al primero y registra su huella. Cuando marque, presiona «SINCRONIZAR» y su asistencia aparecerá aquí.' : 'Informática debe registrar primero al personal.'}</p>{admin && <Link className="boton" href="/trabajadores">Ir a Trabajadores</Link>}</section></>;
  const k = d.indicadores, p = d.previo?.personas && d.previo.asistencia != null ? d.previo : null, dif = (c: string) => p && k[c] != null && p[c] != null ? k[c] - p[c] : null, S = (g: (x: any) => number | null) => v.hayDias ? v.porDia.map(g) : [];
  const alertas = d.filas.filter((x: any) => x.persona.controla && (x.exceso > 0 || x.faltas > 0)).sort((a: any, b: any) => b.faltas - a.faltas || b.exceso - a.exceso), sin = d.regimenes.find((r: any) => r.regimen === 'SIN ASIGNAR')?.personas ?? 0;
  const sub = `${f.desde === f.hasta ? fechaCorta(f.desde) : `Del ${fechaCorta(f.desde)} al ${fechaCorta(f.hasta)}`}, con marcaciones leídas hasta el ${momento(d.corte)}`;
  const kpis = <div className="kpis">
        <Kpi t="Asistencia" ayuda="de las jornadas esperadas" n={k.asistencia} dec={1} u=" %" dif={dif('asistencia')} uDif=" pts" mejorSube linea={S(x => x.vino + x.falto ? x.vino / (x.vino + x.falto) : null)} c="--k-a" />
        <Kpi t="Puntualidad" ayuda="de los ingresos, a tiempo" n={k.puntualidad} dec={1} u=" %" dif={dif('puntualidad')} uDif=" pts" mejorSube linea={S(x => x.vino ? 1 - x.tarde / x.vino : null)} c="--k-a" />
        <Kpi t="Tiempo de tardanza" ayuda="sumando a todo el personal" n={k.minutos >= 60 ? Math.floor(k.minutos / 60) : k.minutos} u={k.minutos >= 60 ? ' h' : ' min'} u2={k.minutos >= 60 && <small> {k.minutos % 60} min</small>} dif={dif('minutos')} uDif=" min" linea={S(x => x.min)} c="--k-T" />
        <Kpi t="Días de falta" ayuda="sumando a todo el personal" n={k.faltas} dec={k.faltas % 1 ? 1 : 0} dif={dif('faltas')} uDif="" linea={S(x => x.falto)} c="--k-F" />
        <Kpi t="Agotaron la tolerancia" ayuda="usaron todos sus minutos del mes" n={k.conTardanza} u={` de ${k.personas}`} dif={dif('conTardanza')} uDif="" linea={[]} c="--k-T" />
      </div>;
  return <>
    {error && <Aviso tipo="mal">{error}</Aviso>}
    {d.corte < '2001' && <Aviso tipo="ojo">Todavía no se ha sincronizado con el huellero. {admin && <Link href="/configuracion?ver=huellero">Hacer la primera sincronización</Link>}</Aviso>}
    {admin && sin > 0 && !f.regimen && <Aviso tipo="ojo">{plural(sin, 'trabajador no tiene', 'trabajadores no tienen')} régimen asignado. <Link href="/trabajadores" onClick={() => set({ regimen: 'SIN ASIGNAR' })}>Asignar régimen</Link></Aviso>}
    <div className={ocupado ? 'contenido ocupado' : 'contenido'}>
      {h ? <Hoy d={h} titulo="Panel de asistencia">{kpis}</Hoy> : <section className="hoy"><div className="hoy-in"><div className="hoy-t"><h1>Panel de asistencia</h1><Reloj /></div><div className="plaza3d" /></div>{kpis}</section>}
      <Filtros />
      <div className="sub-panel"><p>{sub}</p><a className="boton" href={`/api/asistencia/excel?${q}`}>Descargar Excel</a></div>
      {p && <p className="nota">Comparado con el periodo del {fechaCorta(p.desde)} al {fechaCorta(p.hasta)}.</p>}
      <div className="dos-tercios">
        <section className="placa campo"><header><div><h2>Asistencia día por día</h2><p>{vista === '3d' ? 'La altura es el personal que vino. Recorre los días solo; arrástralo para girarlo o haz clic en una columna.' : 'Personas por día, sumando los regímenes elegidos.'}</p></div><Segmentos n="Vista" valor={vista} cambiar={setVista} ops={[['3d', 'Vista 3D'], ['tabla', 'Ver tabla']]} /></header>
          {!v.hayDias ? <p className="vacio">Elige un periodo de hasta 2 meses para ver cada día.</p> : !v.dias.length ? <p className="vacio">No hay días laborables con datos en este periodo.</p> : vista === '3d' ? <Campo3D key={tema} dias={v.dias} regs={v.regs} barras={v.barras} elegir={x => ir.push(`/diario?fecha=${x}`)} />
            : <div className="tabla alta"><table><thead><tr><th>Día</th><th className="num">Vinieron</th><th className="num">Llegaron tarde</th><th className="num">Faltaron</th><th className="num">Tardanza</th></tr></thead><tbody>{v.porDia.map(x => <tr key={x.f}><td><Link href={`/diario?fecha=${x.f}`}>{fechaCorta(x.f)}</Link></td><td className="num">{x.vino}</td><td className="num">{x.tarde}</td><td className="num">{x.falto}</td><td className="num">{x.min ? dur(x.min) : ''}</td></tr>)}</tbody></table></div>}
          <ul className="leyenda clara"><li><i className="cA" />Llegaron a tiempo</li><li><i className="ct" />Llegaron tarde</li><li><i className="cF" />Faltaron</li></ul></section>
        <Atencion l={alertas} />
      </div>
      <div className="dos-tercios">{h && <Llegadas key={h.desde + h.corte} d={h} />}<Anillo filas={d.filas} />      </div>
      <h2 className="sep">Por régimen laboral</h2>
      <div className="regimenes">{d.regimenes.filter((r: any) => r.regimen !== 'SIN ASIGNAR').map((r: any) => <Placa key={r.regimen} className="reg" activa={f.regimen === r.regimen} onClick={() => set({ regimen: f.regimen === r.regimen ? '' : r.regimen })}>
        <span className="z cab"><strong>{r.regimen.replace('D.L. ', '')}</strong><span>{regimen(r.regimen)}<b>{plural(r.personas, 'trabajador', 'trabajadores')}</b></span></span>
        {r.personas ? <><Medida n="Asistencia" v={r.asistencia} /><Medida n="Puntualidad" v={r.puntualidad} /><span className="pie"><span><b>{num(r.faltas, r.faltas % 1 ? 1 : 0)}</b>días de falta</span><span><b>{dur(r.minutos)}</b>de tardanza</span><span><b>{r.conTardanza}</b>sin tolerancia</span></span></> : <span className="vacio">Nadie asignado a este régimen.</span>}</Placa>)}</div>
    </div></>;
}
