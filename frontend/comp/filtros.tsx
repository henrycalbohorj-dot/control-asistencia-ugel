'use client';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, FilterX, Users } from 'lucide-react';
import { consulta, hoy, nombrar, plano, REGIMENES, regimen, sumar, useDatos } from './base';

export interface F { periodo: string; desde: string; hasta: string; ids: number[]; dni: string; regimen: string; area: string; horario: string }
export const PERIODOS: [string, string][] = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['anterior', 'Mes pasado'], ['anio', 'Este año'], ['rango', 'Elegir fechas']];
export function fechasDe(p: string): [string, string] {
  const h = hoy(), m = h.slice(0, 8) + '01';
  if (p === 'hoy') return [h, h]; if (p === 'ayer') return [sumar(h, -1), sumar(h, -1)];
  if (p === 'semana') return [sumar(h, -((new Date(h + 'T12:00:00').getDay() + 6) % 7)), h];
  if (p === 'anterior') { const z = sumar(m, -1); return [z.slice(0, 8) + '01', z]; }
  if (p === 'anio') return [h.slice(0, 5) + '01-01', h];
  return [m, h];
}
const inicial = (): F => { const [desde, hasta] = fechasDe('mes'); return { periodo: 'mes', desde, hasta, ids: [], dni: '', regimen: '', area: '', horario: '' }; };
const Ctx = createContext<{ f: F; set: (c: Partial<F>) => void; limpiar: () => void; personas: any[]; areas: string[]; horarios: any[]; recargar: () => void }>(null as any);
export const useFiltro = () => useContext(Ctx);

export function ProveedorFiltro({ children }: { children: React.ReactNode }) {
  const [f, setF] = useState<F | null>(null), { datos, cargar } = useDatos('opciones');
  useEffect(() => { let g: any = null; try { g = JSON.parse(sessionStorage.getItem('filtro') || 'null'); } catch {} const b = { ...inicial(), ...g }; if (b.periodo !== 'rango') [b.desde, b.hasta] = fechasDe(b.periodo); setF(b); }, []);
  const v = useMemo(() => f && ({ f, personas: datos?.personas ?? [], areas: datos?.areas ?? [], horarios: datos?.horarios ?? [], recargar: cargar,
    set: (c: Partial<F>) => setF(a => { const n = { ...a!, ...c }; if (c.periodo && c.periodo !== 'rango') [n.desde, n.hasta] = fechasDe(c.periodo); if (n.hasta < n.desde) n.hasta = n.desde; try { sessionStorage.setItem('filtro', JSON.stringify(n)); } catch {} return n; }),
    limpiar: () => setF(a => { const n = { ...a!, ids: [], dni: '', regimen: '', area: '', horario: '' }; try { sessionStorage.setItem('filtro', JSON.stringify(n)); } catch {} return n; }) }), [f, datos, cargar]);
  return v && <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
/** Texto de consulta para la API. El DNI espera un instante a que se termine de escribir */
export function useConsulta(fechas = true) {
  const { f } = useFiltro(), [dni, setDni] = useState(f.dni);
  useEffect(() => { const t = setTimeout(() => setDni(f.dni), 350); return () => clearTimeout(t); }, [f.dni]);
  return consulta({ ...(fechas ? { desde: f.desde, hasta: f.hasta } : {}), ids: f.ids.join(','), dni: dni.trim(), regimen: f.regimen, area: f.area, horario: f.horario });
}
export const usePasa = () => { const { f } = useFiltro(); return (p: any) => (!f.ids.length || f.ids.includes(p.id)) && (!f.dni.trim() || f.dni.trim().split(/[\s,;]+/).some(d => [p.dni, ...(p.codigos ?? [])].some((k: any) => k?.startsWith(d)))) && (!f.regimen || p.regimen === f.regimen) && (!f.area || p.area === f.area) && (!f.horario || p.horario_id === +f.horario); };

/** Lista con busqueda para elegir una o varias personas */
export function Personas({ valor, cambiar, soloActivos, etiqueta = 'Todas las personas' }: { valor: number[]; cambiar: (ids: number[]) => void; soloActivos?: boolean; etiqueta?: string }) {
  const { personas } = useFiltro(), [abierto, setAbierto] = useState(false), [b, setB] = useState(''), caja = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!abierto) return; const c = (e: any) => { if (!caja.current?.contains(e.target)) setAbierto(false); }, k = (e: any) => { if (e.key === 'Escape') { e.preventDefault(); setAbierto(false); } }; document.addEventListener('pointerdown', c); document.addEventListener('keydown', k); return () => { document.removeEventListener('pointerdown', c); document.removeEventListener('keydown', k); }; }, [abierto]);
  const ps = personas.filter(p => !soloActivos || p.activo), elegidas = ps.filter(p => valor.includes(p.id));
  const vis = ps.filter(p => plano(b).split(/\s+/).every(w => plano(`${p.nombre} ${p.dni ?? ''} ${p.codigos.join(' ')}`).includes(w))).sort((x, y) => +valor.includes(y.id) - +valor.includes(x.id)).slice(0, 120);
  const alternar = (id: number) => cambiar(valor.includes(id) ? valor.filter(v => v !== id) : [...valor, id]);
  return <div className="multi" ref={caja}><button type="button" className="caja" aria-expanded={abierto} onClick={() => { setAbierto(!abierto); setB(''); }}><Users size={16} aria-hidden /><span>{!elegidas.length ? etiqueta : elegidas.length === 1 ? nombrar(elegidas[0].nombre) : `${elegidas.length} personas elegidas`}</span><ChevronDown size={16} aria-hidden /></button>
    {abierto && <div className="lista"><input type="search" autoFocus placeholder="Escribe un nombre, DNI o código" aria-label="Buscar persona" value={b} onChange={e => setB(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (vis[0]) { alternar(vis[0].id); setB(''); } } }} />
      <div role="listbox" aria-multiselectable>{vis.map(p => <button type="button" role="option" aria-selected={valor.includes(p.id)} key={p.id} onClick={() => alternar(p.id)}><i>{valor.includes(p.id) && <Check size={13} strokeWidth={3} />}</i><span>{nombrar(p.nombre)}<small>{p.dni ?? `Código ${p.codigos[0]}`}, {regimen(p.regimen)}{!p.activo && ', inactivo'}</small></span></button>)}{!vis.length && <p className="suave">Nadie coincide con esa búsqueda.</p>}</div>
      <footer><button type="button" className="texto" disabled={!valor.length} onClick={() => cambiar([])}>Quitar selección</button><button type="button" className="chico" onClick={() => setAbierto(false)}>Listo</button></footer></div>}</div>;
}
export const Segmentos = ({ valor, cambiar, ops, n }: { valor: string; cambiar: (v: string) => void; ops: [string, string][]; n: string }) => <div className="seg" role="group" aria-label={n}>{ops.map(([k, t]) => <button type="button" key={k} aria-pressed={valor === k} onClick={() => cambiar(k)}>{t}</button>)}</div>;

export function Filtros({ periodo = true, children }: { periodo?: boolean; children?: React.ReactNode }) {
  const { f, set, limpiar, areas, horarios } = useFiltro(), activo = f.ids.length || f.dni || f.regimen || f.area || f.horario;
  return <section className="filtros" aria-label="Filtros">
    {periodo && <><label><span>Periodo</span><select value={f.periodo} onChange={e => set({ periodo: e.target.value })}>{PERIODOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label><span>Desde</span><input type="date" value={f.desde} max={hoy()} onChange={e => e.target.value && set({ periodo: 'rango', desde: e.target.value })} /></label><label><span>Hasta</span><input type="date" value={f.hasta} min={f.desde} max={hoy()} onChange={e => e.target.value && set({ periodo: 'rango', hasta: e.target.value })} /></label></>}
    {children}
    <div className="grupo"><span>Personas</span><Personas valor={f.ids} cambiar={ids => set({ ids })} /></div>
    <label><span>DNI o códigos</span><input type="search" value={f.dni} onChange={e => set({ dni: e.target.value })} placeholder="Uno o varios" style={{ width: 128 }} /></label>
    <div className="grupo"><span>Régimen</span><Segmentos n="Régimen" valor={f.regimen} cambiar={r => set({ regimen: r })} ops={[['', 'Todos'], ['D.L. 276', '276'], ['LEY 29944', '29944'], ['D.L. 1057', '1057'], ['SIN ASIGNAR', 'Sin asignar']]} /></div>
    {areas.length > 0 && <label><span>Área</span><select value={f.area} onChange={e => set({ area: e.target.value })} style={{ maxWidth: 170 }}><option value="">Todas</option>{areas.map(a => <option key={a}>{a}</option>)}</select></label>}
    {horarios.length > 1 && <label><span>Horario</span><select value={f.horario} onChange={e => set({ horario: e.target.value })} style={{ maxWidth: 170 }}><option value="">Todos</option>{horarios.map(h => <option key={h.id} value={h.id}>{h.nombre}</option>)}</select></label>}
    {activo ? <button type="button" className="sec limpiar" onClick={limpiar}><FilterX size={16} aria-hidden />Quitar filtros</button> : null}</section>;
}
export { REGIMENES };
