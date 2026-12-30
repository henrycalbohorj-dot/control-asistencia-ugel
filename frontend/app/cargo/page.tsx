'use client';
import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { api, fechaCorta, regimen } from '../../comp/base';
import './cargo.css';
const J: any = { DIA: 'Todo el día', MANANA: 'Solo la mañana', TARDE: 'Solo la tarde' };
const Dato = ({ n, children, a = 1 }: { n: string; children: React.ReactNode; a?: number }) => <div className="dato" style={{ gridColumn: `span ${a}` }}><span>{n}</span><b>{children || '–'}</b></div>;

function Cargo({ j }: { j: any }) {
  const dias = Math.round((Date.parse(j.hasta) - Date.parse(j.desde)) / 864e5) + 1;
  return <article className="hoja"><img className="agua" src="/escudo.png" alt="" /><div className="marco">
    <header><img src="/logo.png" alt="UGEL Chincha" /><div><h1>Cargo de registro</h1><p>Permisos y justificaciones de asistencia</p></div><div className="numero"><span>Registro N.°</span><b>{String(j.id).padStart(5, '0')}-{j.creado.slice(0, 4)}</b></div></header>
    <h2>Datos del trabajador</h2><section><Dato n="Apellidos y nombres" a={4}>{j.nombre}</Dato><Dato n={j.dni ? 'DNI' : 'Código'} a={2}>{j.dni ?? j.codigo}</Dato><Dato n="Régimen laboral" a={2}>{regimen(j.regimen)}</Dato><Dato n="Área" a={2}>{j.area}</Dato><Dato n="Cargo" a={2}>{j.cargo}</Dato></section>
    <h2>Datos del registro</h2><section><Dato n="Trámite interno N.°" a={3}>{j.tramite}</Dato><Dato n="Expediente N.°" a={3}>{j.expediente}</Dato><Dato n="Tipo" a={3}>{j.tipo}</Dato><Dato n="Jornada" a={3}>{J[j.jornada]}</Dato><Dato n="Desde" a={2}>{fechaCorta(j.desde)}</Dato><Dato n="Hasta" a={2}>{fechaCorta(j.hasta)}</Dato><Dato n="Duración" a={2}>{j.jornada !== 'DIA' && dias === 1 ? 'Media jornada' : dias === 1 ? '1 día' : `${dias} días calendario`}</Dato><div className="dato sus"><span>Sustento</span><p>{j.sustento}</p></div>
      <Dato n="Registrado por" a={4}>{j.creador}</Dato><Dato n="Fecha y hora" a={2}>{fechaCorta(j.creado.slice(0, 10))} {j.creado.slice(11)}</Dato></section>
    <footer><b>Desarrollado por el Equipo de Informática – UGEL Chincha</b><i>El soporte invisible que mueve toda la gestión educativa</i></footer></div></article>;
}
export default function Pagina() {
  const [d, setD] = useState<any[] | null>(null), [e, setE] = useState(''), [h, setH] = useState(false);
  useEffect(() => {
    try { setH(localStorage.getItem('cargo') === 'h'); } catch {}
    api(`justificaciones/cargo?ids=${new URLSearchParams(location.search).get('ids') ?? ''}`).then(setD, x => setE(x.message));
  }, []);
  // Se abre la impresion cuando ya cargaron la letra y las imagenes
  useEffect(() => { if (!d?.length) return; document.title = `Cargo ${d.length === 1 ? d[0].nombre : `${d.length} registros`}`; void Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode().catch(() => {}))]).then(() => setTimeout(() => window.print(), 250)); }, [d]);
  const girar = (x: boolean) => { setH(x); try { localStorage.setItem('cargo', x ? 'h' : 'v'); } catch {} };
  return <main className={h ? 'cargos h' : 'cargos'}><style>{`@page{size:A5 ${h ? 'landscape' : 'portrait'};margin:0}`}</style>
    <div className="barra"><b>Cargo en A5</b><div className="seg" role="group" aria-label="Orientación">{([[false, 'Vertical'], [true, 'Horizontal']] as const).map(([k, t]) => <button key={t} type="button" aria-pressed={h === k} onClick={() => girar(k)}>{t}</button>)}</div><button onClick={() => window.print()} disabled={!d?.length}><Printer size={17} aria-hidden />Imprimir</button></div>
    {e ? <p className="nohay">{e}</p> : !d ? <p className="nohay">Preparando el cargo…</p> : !d.length ? <p className="nohay">Ese registro no existe o está anulado.</p> : d.map(j => <Cargo key={j.id} j={j} />)}</main>;
}
