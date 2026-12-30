'use client';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Aviso, Cabecera, Cargando, diaSem, escala, Etiqueta, fechaLarga, Franja, Horas, hoy, momento, regimen, REGIMENES, situacion, sumar, Tolerancia, Trabajador, useDatos } from '../../../comp/base';
import { Filtros, useConsulta } from '../../../comp/filtros';
const D = (f: any) => f.dias[0], G: Record<string, (f: any) => boolean> = { todos: () => true, tiempo: f => D(f).marcas.length > 0 && !D(f).tardeM && !D(f).tardeT, tarde: f => D(f).tardeM + D(f).tardeT > 0, sin: f => !D(f).marcas.length && D(f).laborable && !(D(f).justM && D(f).justT) && f.persona.controla, permiso: f => !!(D(f).justM || D(f).justT) };
export default function Diario() {
  const [dia, setDia] = useState(''), [g, setG] = useState('todos'), q = useConsulta(false); useEffect(() => { const x = new URLSearchParams(location.search).get('fecha'); setDia(x && /^\d{4}-\d\d-\d\d$/.test(x) ? x : hoy()); }, []);
  const { datos: d, error, cargar, ocupado } = useDatos(dia ? `asistencia?desde=${dia}&hasta=${dia}&detalle=si&${q}` : null); useEffect(() => { const t = setInterval(cargar, 60e3); return () => clearInterval(t); }, [cargar]);
  const mover = (n: number) => { let x = sumar(dia, n); while (diaSem(x) % 6 === 0) x = sumar(x, n); if (x <= hoy()) setDia(x); }, listo = d && d.desde === dia, filas = listo ? d.filas.filter(G[g]) : [], esc = escala(listo ? [d.regla, ...d.filas.map((f: any) => f.regla)] : []);
  return <><Cabecera titulo={dia ? fechaLarga(dia).replace(/^./, c => c.toUpperCase()) : 'Control diario'} sub={listo && (d.corte < '2001' ? 'Todavía no se ha leído el huellero' : d.corte.slice(0, 10) <= dia ? `Incluye lo marcado hasta el ${momento(d.corte)}` : 'Día completo')}>
      <button className="sec ico" aria-label="Día anterior" onClick={() => mover(-1)}><ChevronLeft size={19} /></button><input type="date" aria-label="Fecha" value={dia} max={hoy()} onChange={e => e.target.value && setDia(e.target.value)} /><button className="sec ico" aria-label="Día siguiente" disabled={dia >= hoy()} onClick={() => mover(1)}><ChevronRight size={19} /></button>{listo && <a className="boton" href={`/api/asistencia/excel?desde=${dia}&hasta=${dia}&${q}`}>Descargar Excel</a>}</Cabecera>
    <Filtros periodo={false} />
    {!listo ? <Cargando error={error} /> : <div className={ocupado ? 'contenido ocupado' : 'contenido'}>
      {d.calendario[0].feriado ? <Aviso>Feriado: {d.calendario[0].feriado}. No se calculan tardanzas ni faltas.</Aviso> : !d.calendario[0].laborable && <Aviso>Día no laborable. No se calculan tardanzas ni faltas.</Aviso>}
      <div className="teclas">{([['todos', 'Todo el personal'], ['tiempo', 'A tiempo'], ['tarde', 'Llegaron tarde'], ['sin', 'Sin marcar'], ['permiso', 'Con permiso']] as const).map(([k, t]) => <button key={k} className={`tecla t-${k}`} aria-pressed={g === k} onClick={() => setG(k)}><b>{d.filas.filter(G[k]).length}</b>{t}</button>)}</div>
      <div className="placa tabla"><table><thead><tr><th>Trabajador</th><th style={{ width: '34%' }}><Horas regla={d.regla} esc={esc} /></th><th>Situación</th><th>Tolerancia del mes</th></tr></thead>
        {REGIMENES.map(r => { const fs = filas.filter((f: any) => f.persona.regimen === r); return fs.length > 0 && <tbody key={r}><tr className="corte"><th colSpan={4}>{regimen(r)}<span>{fs.length}</span></th></tr>{fs.map((f: any) => <tr key={f.persona.id}><td><Trabajador p={f.persona} horario={f.regla.horario_id !== 1 ? f.regla.nombre : ''} /></td><td><Franja dia={D(f)} regla={f.regla} esc={esc} /></td><td>{f.persona.controla ? <Etiqueta e={situacion(D(f), d.corte)} /> : <span className="suave">Otro turno</span>}</td><td><Tolerancia f={f} /></td></tr>)}</tbody>; })}
        {!filas.length && <tbody><tr><td colSpan={4} className="vacio">Nadie coincide con estos filtros.</td></tr></tbody>}</table></div></div>}</>;
}
