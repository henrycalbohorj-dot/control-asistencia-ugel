'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { api, Aviso, Campo, Dialogo, plural, regimen, REGIMENES } from '../../../comp/base';
import './tiras.css';

export interface Entrega { nombre: string; dni: string; regimen: string; clave: string }
const POR_HOJA = 10;

/** Crea una contraseña distinta para cada uno de los que se ven en la lista */
export function CrearTodas({ sin, con, cerrar, listo }: { sin: any[]; con: any[]; cerrar: () => void; listo: (l: Entrega[]) => void }) {
  const [otra, setOtra] = useState(false), [ocupado, setOcupado] = useState(false), [error, setError] = useState(''), l = [...sin, ...(otra ? con : [])];
  const crear = async () => { setOcupado(true); setError(''); try { listo((await api('enlace/crear', 'POST', { ids: l.map(p => p.id), reemplazar: otra })).entregas); } catch (e: any) { setError(e.message); setOcupado(false); } };
  return <Dialogo titulo="Crear contraseñas" cerrar={cerrar}><p>Se creará una contraseña distinta, fácil de escribir, para <b>{plural(l.length, 'trabajador', 'trabajadores')}</b>{!otra && con.length > 0 && <>. Las {con.length} que ya existen no cambian</>}.</p>
    {con.length > 0 && <label className="marca"><input type="checkbox" checked={otra} onChange={e => setOtra(e.target.checked)} /><span>Crear también una nueva a quienes ya tienen. La anterior dejará de funcionar.</span></label>}
    <p className="suave">Al terminar verás las tiras para imprimir y entregar. Quedan guardadas: podrás verlas o imprimirlas otra vez cuando alguien la olvide.</p>{error && <Aviso tipo="mal">{error}</Aviso>}
    <div className="botones"><button className="sec" onClick={cerrar}>Cancelar</button><button disabled={ocupado || !l.length} onClick={crear}>{ocupado ? 'Creando, unos segundos…' : `Crear ${plural(l.length, 'contraseña', 'contraseñas')}`}</button></div></Dialogo>;
}

export function ImportarClaves({ cerrar, listo }: { cerrar: () => void; listo: (l: Entrega[]) => void }) {
  const [archivo, setArchivo] = useState<File | null>(null), [v, setV] = useState<any>(null), [error, setError] = useState(''), [ocupado, setOcupado] = useState(false);
  const enviar = async (a: File, aplicar: boolean) => { setOcupado(true); setError(''); try {
    if (!/\.xlsx$/i.test(a.name)) throw new Error('El archivo debe ser .xlsx. En Excel usa Guardar como > Libro de Excel.'); if (a.size > 5e6) throw new Error('El archivo supera los 5 MB');
    const r = await fetch(`/api/enlace/importar${aplicar ? '?aplicar=si' : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: await a.arrayBuffer() }), d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.message ?? 'No se pudo leer el archivo'); if (aplicar) listo(d.entregas); else setV(d);
  } catch (e: any) { setError(e.message === 'Failed to fetch' ? 'No se pudo leer el archivo. Si lo cambiaste, elígelo de nuevo.' : e.message); if (!aplicar) setV(null); } finally { setOcupado(false); } };
  const n = v ? v.nuevas + v.cambian : 0;
  return <Dialogo titulo="Subir contraseñas desde Excel" cerrar={cerrar}><p>El archivo necesita una fila de títulos con <b>DNI</b> y <b>Contraseña</b>. Las demás columnas no se usan.</p><Campo n="Archivo de Excel"><input type="file" accept=".xlsx" onChange={e => { const a = e.target.files?.[0] ?? null; setArchivo(a); setV(null); if (a) void enviar(a, false); }} /></Campo>
    {error && <Aviso tipo="mal">{error}</Aviso>}{ocupado && <p className="suave">Un momento…</p>}
    {v && <><Aviso tipo={v.errores.length ? 'ojo' : 'info'}>Hoja «{v.hoja}»: <b>{v.nuevas}</b> nuevas, <b>{v.cambian}</b> que reemplazan a la anterior{v.errores.length > 0 && <>, <b>{v.errores.length}</b> con error que no se guardarán</>}.</Aviso>
      {v.iguales > 0 && <Aviso tipo="ojo">{plural(v.iguales, 'persona comparte', 'personas comparten')} la misma contraseña con otra. Podrían ver la asistencia de un compañero; conviene que sean distintas.</Aviso>}
      {v.errores.length > 0 && <div className="tabla alta"><table><thead><tr><th>Fila</th><th>Persona</th><th>Revisar</th></tr></thead><tbody>{v.errores.map((f: any) => <tr key={f.fila}><td>{f.fila}</td><td>{f.quien}</td><td className="mal">{f.error}</td></tr>)}</tbody></table></div>}</>}
    <div className="botones"><button className="sec" onClick={cerrar}>Cancelar</button>{n > 0 && <button disabled={ocupado} onClick={() => archivo && enviar(archivo, true)}>Guardar {plural(n, 'contraseña', 'contraseñas')}</button>}</div></Dialogo>;
}

/** Hojas A4 con una tira por trabajador, para recortar. Se pueden volver a abrir desde la lista */
export function Tiras({ l, enlace, cerrar }: { l: Entrega[]; enlace: string; cerrar: () => void }) {
  const orden = [...l].sort((a, b) => (REGIMENES as readonly string[]).indexOf(a.regimen) - (REGIMENES as readonly string[]).indexOf(b.regimen) || a.nombre.localeCompare(b.nombre, 'es')), hojas = Array.from({ length: Math.ceil(orden.length / POR_HOJA) }, (_, i) => orden.slice(i * POR_HOJA, (i + 1) * POR_HOJA));
  const qr = (() => { if (!enlace) return ''; const q = qrcode(0, 'M'); q.addData(enlace); q.make(); return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); })();
  useEffect(() => { document.body.classList.add('con-tiras'); return () => { document.body.classList.remove('con-tiras'); }; }, []);
  return createPortal(<div className="tiras" role="dialog" aria-label="Tiras para entregar"><div className="tiras-barra"><p><b>{plural(l.length, 'tira lista', 'tiras listas')}</b> en {plural(hojas.length, 'hoja A4', 'hojas A4')}.</p><button className="sec" onClick={cerrar}>Cerrar</button><button autoFocus onClick={() => print()}><Printer size={17} aria-hidden />Imprimir</button></div>
    {hojas.map((h, i) => <section className="tiras-hoja" key={i}>{h.map(e => <article key={e.dni}><header><img src="/logo.png" alt="" /><span>Mi asistencia</span></header><h3>{e.nombre}</h3><small>{regimen(e.regimen)}</small><div><dl><dt>Usuario (su DNI)</dt><dd>{e.dni}</dd><dt>Contraseña</dt><dd className="cl">{e.clave}</dd></dl>{qr && <i dangerouslySetInnerHTML={{ __html: qr }} />}</div><p>Escanee el código o abra <b>{enlace.replace(/^https?:\/\//, '').replace(/\/$/, '')}</b> en la red de la UGEL. No comparta su contraseña.</p></article>)}</section>)}</div>, document.body);
}
