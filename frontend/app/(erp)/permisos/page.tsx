'use client';
import { useState } from 'react';
import { Printer } from 'lucide-react';
import { api, Aviso, Cabecera, Campo, Cargando, Dialogo, Etiqueta, fechaCorta, Formulario, hoy, nombrar, plural, regimen, Trabajador, useAdmin, useDatos } from '../../../comp/base';
import { Filtros, Personas, useConsulta } from '../../../comp/filtros';
const TIPOS = ['Permiso', 'Justificación', 'Licencia', 'Vacaciones', 'Comisión de servicio', 'Descanso médico', 'Compensación', 'Otro'], J: any = { DIA: 'Todo el día', MANANA: 'Solo la mañana', TARDE: 'Solo la tarde' };

/** Sirve para registrar y para corregir. Al guardar ofrece el cargo */
function Registro({ j, cerrar, listo }: { j: any; cerrar: () => void; listo: () => void }) {
  const [ps, setPs] = useState<number[]>([]), [ids, setIds] = useState<number[] | null>(null);
  if (ids) return <Dialogo titulo="REGISTRO" cerrar={cerrar}><Aviso tipo="bien">{j.id ? 'Cambios guardados.' : ids.length === 1 ? 'Registro guardado.' : `${ids.length} registros guardados, uno por trabajador.`}</Aviso><p>Imprime el cargo para que quede como sustento.</p><div className="botones"><button className="sec" onClick={cerrar}>Cerrar</button><a className="boton" href={`/cargo/?ids=${ids.join()}`} target="_blank" rel="noopener"><Printer size={17} aria-hidden />{ids.length === 1 ? 'Imprimir cargo' : `Imprimir ${ids.length} cargos`}</a></div></Dialogo>;
  return <Dialogo titulo="REGISTRO" cerrar={cerrar}><Formulario boton={j.id ? 'Guardar cambios' : 'Registrar'} cancelar={cerrar} enviar={async f => { if (!j.id && !ps.length) throw new Error('Elige al menos un trabajador'); const r = await api(j.id ? `justificaciones/${j.id}/editar` : 'justificaciones', 'POST', { ...f, personas: ps }); listo(); setIds(r.ids); }}>
    {j.id ? <p><b>{nombrar(j.persona.nombre)}</b></p> : <Campo n="Trabajadores" ayuda="Puedes elegir a varios a la vez"><Personas valor={ps} cambiar={setPs} soloActivos etiqueta="Elegir trabajadores" /></Campo>}
    <div className="dos"><Campo n="Trámite interno N.°"><input name="tramite" required maxLength={60} defaultValue={j.tramite} /></Campo><Campo n="Expediente N.°"><input name="expediente" required maxLength={60} defaultValue={j.expediente} /></Campo></div>
    <div className="dos"><Campo n="Desde"><input type="date" name="desde" required defaultValue={j.desde ?? hoy()} /></Campo><Campo n="Hasta"><input type="date" name="hasta" required defaultValue={j.hasta ?? hoy()} /></Campo></div>
    <div className="dos"><Campo n="Jornada"><select name="jornada" defaultValue={j.jornada}>{Object.entries(J).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}</select></Campo><Campo n="Tipo"><select name="tipo" defaultValue={j.tipo}>{TIPOS.map(t => <option key={t}>{t}</option>)}</select></Campo></div>
    <Campo n="Sustento" ayuda="Saldrá en el cargo y en la observación del reporte. No escribas diagnósticos médicos."><textarea name="sustento" rows={3} required maxLength={500} defaultValue={j.sustento} /></Campo></Formulario></Dialogo>;
}
export default function Permisos() {
  const admin = useAdmin(), { datos: d, error, cargar } = useDatos(`justificaciones?${useConsulta()}`), [ed, setEd] = useState<any>(null), [anula, setAnula] = useState<any>(null);
  return <><Cabecera titulo="Permisos y justificaciones" sub={d && plural(d.length, 'registro en el periodo', 'registros en el periodo')}><button onClick={() => setEd({})}>Registrar permiso o justificación</button></Cabecera><Filtros />
    {!d ? <Cargando error={error} /> : <div className="placa tabla"><table><thead><tr><th>Trabajador</th><th>Régimen</th><th>Fechas</th><th>Tipo</th><th>Trámite y expediente</th><th>Sustento</th><th>Estado</th><th></th></tr></thead><tbody>{d.map((j: any) => <tr key={j.id} className={j.anulado_en ? 'anulada' : ''}><td><Trabajador p={j.persona} /></td><td className="nada">{regimen(j.persona.regimen)}</td><td className="nada">{fechaCorta(j.desde)}{j.hasta !== j.desde && <> al {fechaCorta(j.hasta)}</>}<small>{J[j.jornada]}</small></td><td>{j.tipo}</td>
      <td className="nums">{j.tramite || j.expediente ? <>T.I. {j.tramite || 'sin número'}<small>Exp. {j.expediente || 'sin número'}</small></> : <span className="suave">Falta completar</span>}</td><td className="sust">{j.sustento}<small>Registró {j.creador}</small>{j.anulado_en && <small>Anulado por {j.anulador}{j.motivo_anulacion && `: ${j.motivo_anulacion}`}</small>}</td><td><Etiqueta e={j.anulado_en ? ['Anulado', 'mal'] : ['Vigente', 'bien']} /></td>
      <td className="num">{!j.anulado_en && <div className="acc3"><a className="boton sec chico" href={`/cargo/?ids=${j.id}`} target="_blank" rel="noopener"><Printer size={15} aria-hidden />Cargo</a>{(admin || j.mio) && <><button className="sec chico" onClick={() => setEd(j)}>Editar</button><button className="sec chico" onClick={() => setAnula(j)}>Anular</button></>}</div>}</td></tr>)}
      {!d.length && <tr><td colSpan={8} className="vacio">No hay permisos ni justificaciones en este periodo.</td></tr>}</tbody></table></div>}
    {ed && <Registro j={ed} cerrar={() => setEd(null)} listo={cargar} />}
    {anula && <Dialogo titulo="Anular registro" cerrar={() => setAnula(null)}><p>{anula.tipo} de {nombrar(anula.persona.nombre)}. El registro se conserva como anulado.</p><Formulario boton="Anular registro" peligro cancelar={() => setAnula(null)} enviar={async f => { await api(`justificaciones/${anula.id}/anular`, 'POST', f); setAnula(null); await cargar(); }}><Campo n="Motivo (opcional)"><textarea name="motivo" rows={2} maxLength={500} /></Campo></Formulario></Dialogo>}</>;
}
