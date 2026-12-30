'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CircleHelp, X } from 'lucide-react';

export async function api(ruta: string, metodo = 'GET', cuerpo?: unknown) {
  const r = await fetch('/api/' + ruta, { method: metodo, headers: cuerpo ? { 'Content-Type': 'application/json' } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined })
    .catch(() => { throw new Error('No hay conexión con el sistema'); });
  const d = await r.json().catch(() => null);
  if (r.status === 401 && ruta !== 'auth/entrar') { location.href = '/entrar'; throw new Error('Tu sesión terminó'); }
  if (!r.ok) throw new Error(r.status >= 500 ? 'Error del sistema. Revisa la ventana del servidor.' : d?.message ?? 'No se pudo completar');
  return d;
}
/** Conserva los datos anteriores mientras llegan los nuevos, para que la pantalla no parpadee */
export function useDatos<T = any>(ruta: string | null) {
  const [datos, setDatos] = useState<T | null>(null), [error, setError] = useState(''), [ocupado, setOcupado] = useState(false), turno = useRef(0);
  const cargar = useCallback(async () => { if (!ruta) return; const n = ++turno.current; setOcupado(true); try { const d = await api(ruta); if (n === turno.current) { setDatos(d); setError(''); } } catch (e: any) { if (n === turno.current) setError(e.message); } finally { if (n === turno.current) setOcupado(false); } }, [ruta]);
  useEffect(() => { void cargar(); addEventListener('datos', cargar); return () => removeEventListener('datos', cargar); }, [cargar]);
  return { datos, error, ocupado, cargar };
}
export const Sesion = createContext<any>(null);
export const useYo = () => useContext(Sesion);
export const useAdmin = () => useContext(Sesion)?.rol === 'ADMIN';

export const REGIMENES = ['D.L. 276', 'LEY 29944', 'D.L. 1057', 'SIN ASIGNAR'];
export const regimen = (r: string) => r === 'SIN ASIGNAR' ? 'Sin asignar' : r === 'D.L. 1057' ? 'D.L. 1057 CAS' : r === 'LEY 29944' ? 'Ley 29944' : r;
export const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const sumar = (f: string, n: number) => new Date(Date.parse(f) + n * 864e5).toISOString().slice(0, 10);
export const diaSem = (f: string) => new Date(f + 'T12:00:00').getDay();
export const fechaLarga = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
export const fechaCorta = (f?: string | null) => f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '';
export const momento = (f?: string | null) => f ? `${fechaCorta(f)} ${f.slice(11, 16)}` : '';
export const instante = (f?: string | null) => f ? new Date(f).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Lima' }) : '';
export const hm = (h?: string) => h?.slice(0, 5) ?? '';
export const num = (n: number, d = 0) => n.toLocaleString('es-PE', { maximumFractionDigits: d, minimumFractionDigits: d });
export const dur = (m: number) => m < 60 ? `${m} min` : `${num(Math.floor(m / 60))} h${m % 60 ? ` ${m % 60} min` : ''}`;
/** Lo que falta de una sincronizacion: «1 min 20 s» */
export const espera = (s: number) => s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`;
export const plural = (n: number, a: string, b: string) => `${num(n, n % 1 ? 1 : 0)} ${n === 1 ? a : b}`;
const sinNombre = (n: string) => /^Sin nombre/.test(n);
export const nombrar = (n: string) => sinNombre(n) ? 'Nombre pendiente' : n.replace(/\./g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|[\s'-])\p{L}/gu, c => c.toUpperCase());
export const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const consulta = (o: any) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null) as any).toString();

export function Trabajador({ p, area = true, enlace = true, horario }: { p: any; area?: boolean; enlace?: boolean; horario?: string }) {
  const falta = sinNombre(p.nombre), n = nombrar(p.nombre);
  return <div className="trab">{enlace ? <Link href={`/persona?id=${p.id}`} className={falta ? 'pend' : ''}>{n}</Link> : <b className={falta ? 'pend' : ''}>{n}</b>}
    <span><span>{p.dni || (p.codigos?.length ? `Código ${p.codigos[0]}` : 'Sin DNI')}</span>{area && p.area && <span>{p.area}</span>}{horario && <span className="hor">{horario}</span>}</span></div>;
}
export const LETRAS: Record<string, [string, string]> = { A: ['', 'A tiempo'], t: ['', 'Tarde, con tolerancia'], T: ['', 'Tarde, sin tolerancia'], M: ['½', 'Faltó media jornada'], F: ['×', 'Faltó'], I: ['?', 'Olvidó una marca'], P: ['P', 'Con permiso'], N: ['', 'No laborable'], X: ['', 'Sin datos aún'] };
export const Celda = ({ e, t }: { e: string; t?: string }) => <span className={`celda c-${e}`} data-t={t}>{LETRAS[e][0]}</span>;
export const Leyenda = () => <ul className="leyenda">{['A', 't', 'T', 'I', 'M', 'F', 'P'].map(e => <li key={e}><Celda e={e} />{LETRAS[e][1]}</li>)}</ul>;

export function Tolerancia({ f }: { f: any }) {
  if (!f.persona.controla) return <span className="suave">Otro turno</span>;
  const paso = f.exceso > 0 || f.usados > f.tolerancia, ojo = !paso && f.usados > 0 && f.restante <= Math.ceil(f.tolerancia * .3);
  return <div className={`tol ${paso ? 'mal' : ojo ? 'ojo' : ''}`}><b>{paso ? `Se pasó por ${dur(f.exceso)}` : f.usados ? (f.restante ? `Le quedan ${dur(f.restante)}` : 'Ya no le queda') : 'Completa'}</b>
    {!paso && <span className="barra" data-t={`Usó ${dur(f.usados)} de ${dur(f.tolerancia)}`}><i style={{ width: `${f.tolerancia ? f.usados / f.tolerancia * 100 : 0}%` }} /></span>}
    {f.atipicos > 0 && <span className="rev" data-t="Llegó más de una hora tarde. Suele ser un permiso sin registrar, otro turno o una marca olvidada."><CircleHelp size={13} aria-hidden />Por revisar</span>}</div>;
}
export function situacion(d: any, corte: string): [string, string] {
  if (d.feriado === 'Cumpleaños') return ['Cumpleaños', 'bien'];
  if (d.feriado) return ['Feriado', 'neutro'];
  if (d.justM && d.justT) return [d.justM, 'neutro'];
  if (d.faltaM && d.faltaT) return ['Faltó', 'falta'];
  const t = d.tardeM + d.tardeT;
  if (t) return [`${dur(t)} tarde`, 'mal'];
  if (d.faltaM) return ['Faltó en la mañana', 'falta'];
  if (d.faltaT) return ['Faltó en la tarde', 'falta'];
  if (d.justTarde) return ['Tardanza justificada', 'bien'];
  if (d.sinMarcar.length) return ['Olvidó marcar', 'ojo'];
  if (!d.marcas.length) return [!d.laborable ? 'No laborable' : corte.slice(0, 10) < d.fecha ? 'Sin leer aún' : 'Sin marcar', 'neutro'];
  return ['A tiempo', 'bien'];
}
export const Etiqueta = ({ e }: { e: [string, string] }) => <span className={`etq ${e[1]}`}>{e[0]}</span>;
const mi = (h: string) => +h.slice(0, 2) * 60 + +h.slice(3, 5);
/** Rango de horas de la franja: 7:00 a 19:00, y se amplia si algun horario lo necesita */
export const escala = (reglas: any[]): [number, number] => [Math.max(0, Math.min(420, ...reglas.map(r => mi(r.m_ingreso) - 60))), Math.min(1439, Math.max(1140, ...reglas.map(r => mi(r.t_salida ?? r.m_salida) + 60)))];
const en = ([a, z]: [number, number], v: number) => (Math.min(z, Math.max(a, v)) - a) / (z - a) * 100;
export function Franja({ dia, regla, esc }: { dia: any; regla: any; esc: [number, number] }) {
  const tarde = new Set([dia.tardeM > 0 && dia.ingresoM, dia.tardeT > 0 && dia.ingresoT].filter(Boolean)), x = (v: number) => en(esc, v);
  return <div className="franja" role="img" aria-label={dia.marcas.length ? 'Marcó a las ' + dia.marcas.map(hm).join(', ') : 'Sin marcaciones'}>
    {[[regla.m_ingreso, regla.m_salida], [regla.t_ingreso, regla.t_salida]].filter(t => t[0]).map(([a, b]) => <span key={a} className="turno" style={{ left: x(mi(a)) + '%', width: x(mi(b)) - x(mi(a)) + '%' }} data-t={`${regla.nombre}: ${hm(a)} a ${hm(b)}`} />)}
    {dia.marcas.map((h: string, i: number) => <span key={i} className={tarde.has(h) ? 'raya mal' : 'raya'} style={{ left: x(mi(h)) + '%' }} data-t={`Marcó a las ${hm(h)}`} />)}</div>;
}
export const Horas = ({ regla, esc }: { regla: any; esc: [number, number] }) => <div className="horas" aria-hidden>{[regla.m_ingreso, regla.m_salida, regla.t_ingreso, regla.t_salida].filter(Boolean).map((h: string) => <span key={h} style={{ left: en(esc, mi(h)) + '%' }}>{hm(h).replace(/^0/, '')}</span>)}</div>;
export const DIAS: [string, string][] = [['1', 'Lun'], ['2', 'Mar'], ['3', 'Mié'], ['4', 'Jue'], ['5', 'Vie'], ['6', 'Sáb'], ['0', 'Dom']];
export const diasTexto = (d: string) => d === '12345' ? 'Lunes a viernes' : d === '123456' ? 'Lunes a sábado' : d.length === 7 ? 'Todos los días' : DIAS.filter(([k]) => d.includes(k)).map(x => x[1]).join(', ');
export const horasTexto = (r: any) => `${hm(r.m_ingreso)} a ${hm(r.m_salida)}${r.t_ingreso ? ` y ${hm(r.t_ingreso)} a ${hm(r.t_salida)}` : ''}`;

/** Placa que se inclina hacia el puntero. El contenido con clase "z" flota sobre ella */
export function Placa({ className = '', children, onClick, activa }: { className?: string; children: React.ReactNode; onClick?: () => void; activa?: boolean }) {
  const r = useRef<any>(null), C: any = onClick ? 'button' : 'div';
  return <C ref={r} className={`placa incl ${className}`} aria-pressed={onClick ? !!activa : undefined} onClick={onClick}
    onPointerMove={(e: any) => { if (e.pointerType !== 'mouse') return; const b = r.current.getBoundingClientRect(); r.current.style.setProperty('--ry', ((e.clientX - b.left) / b.width - .5) * 9 + 'deg'); r.current.style.setProperty('--rx', (.5 - (e.clientY - b.top) / b.height) * 9 + 'deg'); }}
    onPointerLeave={() => { r.current.style.setProperty('--ry', '0deg'); r.current.style.setProperty('--rx', '0deg'); }}>{children}</C>;
}
export function Globo() {
  const [g, setG] = useState<any>(null);
  useEffect(() => {
    const m = (e: Event) => { const el = (e.target as Element)?.closest?.('[data-t]'); if (!el) return setG(null); const r = el.getBoundingClientRect(); setG({ t: el.getAttribute('data-t'), x: Math.min(innerWidth - 135, Math.max(135, r.left + r.width / 2)), y: r.top < 100 ? r.bottom + 8 : r.top - 8, abajo: r.top < 100 }); }, q = () => setG(null);
    document.addEventListener('pointerover', m); addEventListener('scroll', q, true);
    return () => { document.removeEventListener('pointerover', m); removeEventListener('scroll', q, true); };
  }, []);
  return g && <div className={`globo${g.abajo ? ' abajo' : ''}`} style={{ left: g.x, top: g.y }} aria-hidden>{g.t}</div>;
}
export const Aviso = ({ tipo = 'info', children }: { tipo?: 'info' | 'mal' | 'ojo' | 'bien'; children: React.ReactNode }) => <div className={`aviso ${tipo}`} role={tipo === 'mal' ? 'alert' : 'status'}>{children}</div>;
export const Cargando = ({ error }: { error?: string }) => error ? <Aviso tipo="mal">{error}</Aviso> : <div className="cargando" role="status"><i /><i /><i /><span>Cargando datos</span></div>;
export function Dialogo({ titulo, cerrar, children, lateral, ancho }: { titulo: string; cerrar: () => void; children: React.ReactNode; lateral?: boolean; ancho?: boolean }) {
  return <dialog className={lateral ? 'lateral' : ancho ? 'ancho' : ''} ref={d => { if (d && !d.open) d.showModal(); }} onClose={e => { if (e.target === e.currentTarget) cerrar(); }}><header><h2>{titulo}</h2><button type="button" className="ico" aria-label="Cerrar" onClick={cerrar}><X size={19} /></button></header><div className="cuerpo">{children}</div></dialog>;
}
export function Formulario({ enviar, boton, cancelar, peligro, children }: { enviar: (d: any) => Promise<any>; boton: string; cancelar?: () => void; peligro?: boolean; children?: React.ReactNode }) {
  const [error, setError] = useState(''), [ocupado, setOcupado] = useState(false);
  return <form onSubmit={async e => { e.preventDefault(); const f = e.currentTarget, d: any = Object.fromEntries(new FormData(f)); f.querySelectorAll<HTMLInputElement>('input[type=checkbox][name]').forEach(c => { d[c.name] = c.checked; });
    setOcupado(true); setError(''); try { await enviar(d); } catch (x: any) { setError(x.message); } finally { setOcupado(false); } }}>
    {children}{error && <Aviso tipo="mal">{error}</Aviso>}
    <div className="botones">{cancelar && <button type="button" className="sec" onClick={cancelar}>Cancelar</button>}<button className={peligro ? 'peligro' : ''} disabled={ocupado}>{ocupado ? 'Un momento…' : boton}</button></div></form>;
}
export const Campo = ({ n, children, ayuda }: { n: string; children: React.ReactNode; ayuda?: string }) => <label className="campo"><span>{n}</span>{children}{ayuda && <small>{ayuda}</small>}</label>;
export const Cabecera = ({ titulo, sub, children }: { titulo: string; sub?: React.ReactNode; children?: React.ReactNode }) => <header className="cabecera"><div><h1>{titulo}</h1>{sub && <p>{sub}</p>}</div><div className="acciones">{children}</div></header>;
export const Pie = () => <footer>Desarrollado por el Equipo de Informática – UGEL Chincha<br /><i>El soporte invisible que mueve toda la gestión educativa</i></footer>;
