'use client';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, CalendarX, Clock, Download, Fingerprint, LogOut, Volume2, VolumeX } from 'lucide-react';
import { Aviso, Campo, Formulario, nombrar, Pie } from '../../comp/base';
import { fechasDe, Segmentos } from '../../comp/filtros';
import type { Celda, Gesto, Tono } from '../../comp/mes3d';
import type { Animo } from '../../comp/marqui';
import './mi.css';
const Hola3D = dynamic(() => import('../../comp/hola3d'), { ssr: false }), Mes3D = dynamic(() => import('../../comp/mes3d'), { ssr: false, loading: () => <div className="mes3d" /> });
class Falla extends Error { constructor(m: string, public codigo: number) { super(m); } }
/** Pedidos de este enlace. No usa el de las otras pantallas porque aquel manda al ingreso con usuario y contraseña */
async function pedir(ruta: string, cuerpo?: unknown) {
  const r = await fetch('/api/consulta' + ruta, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : undefined).catch(() => { throw new Falla('No hay conexión con el sistema. Revise que esté en la red de la UGEL.', 0); });
  if (!r.ok) { const d = await r.json().catch(() => null); throw new Falla(r.status >= 500 ? 'Ocurrió un problema. Avise a Informática.' : d?.message ?? 'No se pudo completar', r.status); }
  return r;
}
const palabras = (m: number) => { const h = Math.floor(m / 60), r = m % 60; return [h ? `${h} ${h === 1 ? 'hora' : 'horas'}` : '', r || !h ? `${r} ${r === 1 ? 'minuto' : 'minutos'}` : ''].filter(Boolean).join(' y '); };
const cuantos = (n: number, a: string, b: string) => `${n} ${n === 1 ? a : b}`;
const dia = (f: string, o: Intl.DateTimeFormatOptions) => { const t = new Date(f + 'T12:00:00').toLocaleDateString('es-PE', o); return t.charAt(0).toUpperCase() + t.slice(1); };
const fechaLarga = (f: string) => dia(f, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''), bajo = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const lista = (x: string[]) => x.length > 1 ? `${x.slice(0, -1).join(', ')} y ${x[x.length - 1]}` : x[0] ?? '';
const VER: [string, string][] = [['todos', 'Todos los días'], ['tarde', 'Llegó tarde'], ['falta', 'No vino'], ['olvido', 'Olvidó marcar']];
const es = (x: any, ver: string) => ver === 'todos' || x.tono === ver || (ver === 'falta' && /no vino/i.test(x.resultado)) || (ver === 'olvido' && /no marcó/i.test(x.resultado));
const saludo = () => { const h = new Date().getHours(); return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'; };
/** Nombres sin apellidos: salta dos apellidos, con sus «de», «de la» y el de casada */
function pila(n: string) { const w = nombrar(n).split(' '), une = /^(de|del|la|las|los|y|vda)$/i; let i = 0; const ap = () => { while (i < w.length && une.test(w[i])) i++; i++; }; ap(); ap(); while (i < w.length - 1 && une.test(w[i])) ap(); return w[i] ?? ''; }

/** Lee en voz alta con una voz instalada en el equipo. No usa las que mandan el texto a internet */
function useVoz(): [boolean, boolean, () => void, (t: string) => void] {
  const [hay, setHay] = useState(false), [on, setOn] = useState(false), voz = useRef<SpeechSynthesisVoice | null>(null), act = useRef(false), ult = useRef('');
  useEffect(() => { if (!('speechSynthesis' in window)) return; const b = () => { const v = speechSynthesis.getVoices().filter(x => x.localService && /^es/i.test(x.lang)); voz.current = v.find(x => /PE|MX|US|419/i.test(x.lang)) ?? v[0] ?? null; setHay(!!voz.current); }; b(); speechSynthesis.addEventListener?.('voiceschanged', b); return () => { speechSynthesis.removeEventListener?.('voiceschanged', b); speechSynthesis.cancel(); }; }, []);
  const lee = () => { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(ult.current); u.voice = voz.current; u.lang = voz.current?.lang ?? 'es-PE'; u.rate = .95; speechSynthesis.speak(u); };
  return [hay, on, () => { act.current = !on; setOn(!on); if (!on) lee(); else speechSynthesis.cancel(); }, t => { ult.current = t; if (act.current) lee(); }];
}

function Entrada({ modo, aviso, listo }: { modo: string; aviso: string; listo: () => void }) {
  const [visible, setVisible] = useState(false), [foco, setFoco] = useState(''), [pasa, setPasa] = useState<Animo | ''>(''), animo: Animo = pasa || (foco === 'clave' ? visible ? 'espia' : 'tapado' : 'normal');
  const dice = pasa === 'celebra' ? '¡Listo! Ahora le muestro su asistencia.' : pasa === 'niega' ? 'Mmm, algo no coincide. Revise e intente otra vez.' : foco === 'clave' ? visible ? 'Solo miro de reojo, lo prometo.' : 'Escriba tranquilo, no estoy mirando.' : 'Hola, soy Marqui. Yo cuido sus marcaciones y se las explico.';
  const entrar = async (f: any) => { setPasa(''); try { await pedir('', f); setPasa('celebra'); setTimeout(listo, 1100); } catch (e) { setPasa('niega'); setTimeout(() => setPasa(''), 2600); throw e; } };
  return <main className="mi-login"><section><p className="mi-dice" role="status">{dice}</p><Hola3D animo={animo} foco={!!foco} /></section><div className="mi-entrada"><img src="/logo.png" alt="UGEL Chincha, Unidad de Gestión Educativa Local" width="210" height="99" /><h1>Mi asistencia</h1>
    {modo === 'APAGADO' ? <Aviso tipo="ojo">La consulta no está disponible por ahora. Pregunte en Informática.</Aviso> : <><p>Ingrese con su DNI y la contraseña que le dio Informática.</p>{aviso && <Aviso tipo="ojo">{aviso}</Aviso>}
      <div onFocus={e => { const n = (e.target as HTMLInputElement).name; if (n) setFoco(n); }} onBlur={() => setFoco('')}><Formulario boton="Ver mi asistencia" enviar={entrar}><Campo n="Número de DNI"><input name="dni" required inputMode="numeric" pattern="[0-9]{8}" maxLength={8} title="Solo números, sin puntos ni espacios" autoComplete="off" /></Campo><Campo n="Contraseña"><input type={visible ? 'text' : 'password'} name="clave" required maxLength={60} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" /></Campo><label className="mi-ver"><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} />Mostrar la contraseña</label></Formulario></div></>}<Pie /></div></main>;
}

/** Los dias del periodo, puestos por semanas. Si son muchos, las ultimas seis */
function celdasDe(a: string, z: string, dias: any[], corte: string): Celda[] {
  const M = 864e5, u = (f: string) => Date.parse(f + 'T00:00:00Z'), s = (n: number) => new Date(n).toISOString().slice(0, 10), col = (n: number) => (new Date(n).getUTCDay() + 6) % 7, por = new Map(dias.map(d => [d.fecha, d]));
  const mes = a.slice(8) === '01' && a.slice(0, 7) === z.slice(0, 7), fin = mes ? Date.UTC(+z.slice(0, 4), +z.slice(5, 7), 0) : u(z) + (6 - col(u(z))) * M, lunes = (n: number) => n - col(n) * M, ini = Math.max(mes ? u(a) : lunes(u(a)), lunes(fin) - 5 * 7 * M), r: Celda[] = [], hoy = new Date().toLocaleDateString('en-CA');
  for (let n = ini; n <= fin; n += M) { const f = s(n), d = por.get(f), c = col(n); r.push({ fecha: f, n: +f.slice(8), col: c, fila: Math.round((lunes(n) - lunes(ini)) / (7 * M)), tono: (d && d.resultado !== 'Todavía sin marcas' ? d.tono : f <= corte.slice(0, 10) && c > 4 ? 'libre' : 'nada') as Tono, min: d?.trabajado ?? 0, hoy: f === hoy }); }
  return r;
}
interface Dicho { t: string; ver?: string; animo: Animo }
/** Lo que Marqui sabe contestar. Todo sale de los datos del trabajador; no inventa ni usa inteligencia artificial */
function respuestas(d: any, periodo: string, faltas: string, racha: number) {
  const en = ({ semana: 'Esta semana', mes: 'Este mes', anterior: 'El mes pasado' } as any)[periodo] ?? 'En esas fechas', de = (v: string) => { const f: string[] = d.dias.filter((y: any) => es(y, v)).map((y: any) => y.fecha); if (f.length === 1) return `el ${bajo(fechaLarga(f[0]))}`; if (f.every(y => y.slice(0, 7) === f[0]?.slice(0, 7))) return `los días ${lista(f.map(y => String(+y.slice(8))))}`; const u = f.slice(-4).map(y => bajo(dia(y, { day: 'numeric', month: 'long' }))); return f.length > 4 ? `el ${u.join(', ')} y ${cuantos(f.length - 4, 'día más', 'días más')}` : `el ${lista(u)}`; }, limpio = !d.tardanza && !faltas && !d.olvidos;
  const tolera = !d.controla || !d.tolerancia ? '' : d.usados >= d.tolerancia ? `Ya usó sus ${d.tolerancia} minutos de tolerancia del mes. Desde ahora cuenta cada minuto.` : `Le quedan ${d.tolerancia - d.usados} de sus ${d.tolerancia} minutos de tolerancia del mes.`;
  const r: Record<string, [string, Dicho]> = {};
  r.voy = ['¿Cómo voy?', { ver: 'todos', animo: limpio ? 'celebra' : 'normal', t: !d.dias.length ? `${en} todavía no hay marcaciones.` : `${en} vino ${cuantos(d.vino, 'día', 'días')}. ${limpio ? `No tiene ${d.minutos ? "tardanza que cuente" : "tardanzas"}, faltas ni olvidos. ¡${racha > 4 ? `Lleva ${racha} días seguidos sin fallar` : 'Muy bien'}!` : `Tiene ${lista([d.tardanza && `${palabras(d.tardanza)} de tardanza`, faltas && `${faltas} sin venir`, d.olvidos && `${cuantos(d.olvidos, 'día', 'días')} con marcas olvidadas`].filter(Boolean) as string[])}. Pregúnteme y le muestro cuáles.`}` }];
  if (d.minutos) r.tarde = ['¿Qué días llegué tarde?', { ver: 'tarde', animo: 'senala', t: `Llegó tarde ${de('tarde')}. Son ${palabras(d.minutos)} en total${d.tardanza ? d.tolerancia ? ` y, sin los minutos que se perdonan, cuentan ${palabras(d.tardanza)}.` : ', y todos cuentan.' : ', y se le perdonan.'}` }];
  if (faltas) r.falta = ['¿Qué días no vine?', { ver: 'falta', animo: 'apena', t: `No hay marcas suyas ${de('falta')}. Si tenía permiso, lleve su documento a la Oficina de Personal para que lo registren.` }];
  if (d.olvidos) r.olvido = ['¿Cuándo olvidé marcar?', { ver: 'olvido', animo: 'piensa', t: `Le falta alguna marca ${de('olvido')}. Recuerde marcar al entrar y al salir${d.corrido ? '' : ', en la mañana y en la tarde'}.` }];
  if (tolera && periodo === 'mes') r.tolera = ['¿Cuánta tolerancia me queda?', { animo: d.usados >= d.tolerancia ? 'apena' : 'normal', t: tolera }];
  r.error = ['Hay un error, ¿qué hago?', { animo: 'piensa', t: 'Anote la fecha y la hora que no coinciden y avise a la Oficina de Personal. Si tiene un documento que lo sustente, llévelo.' }];
  return r;
}

function Vista({ nombre, salir }: { nombre: string; salir: (aviso?: string) => void }) {
  const [periodo, setPeriodo] = useState('mes'), [r, setR] = useState<[string, string]>(() => fechasDe('mes')), [ver, setVer] = useState('todos'), [d, setD] = useState<any>(null), [error, setError] = useState(''), [baja, setBaja] = useState(false), [dicho, setDicho] = useState(''), [elegido, setElegido] = useState(''), [gesto, setGesto] = useState<Gesto>({ id: 0, animo: 'normal', seg: 0 }), [hayVoz, voz, alternar, leer] = useVoz(), saludado = useRef(false), tabla = useRef<HTMLDivElement>(null);
  const [a, z] = r, ruta = `desde=${a}&hasta=${z}`;
  const falla = (e: any) => { if ([401, 403].includes(e.codigo)) salir(e.message); else setError(e.message); };
  useEffect(() => { let vivo = true; if (!a || !z) return; setError(''); pedir('/datos?' + ruta).then(x => x.json()).then(x => { if (vivo) setD({ ...x, a, z, periodo }); }).catch(e => { if (vivo) { setD(null); falla(e); setGesto(g => ({ id: g.id + 1, animo: 'piensa', seg: 5 })); } }); return () => { vivo = false; }; }, [ruta]);
  // PC compartida: si nadie la usa durante 5 minutos, se cierra sola
  useEffect(() => { let t: any; const otra = () => { clearTimeout(t); t = setTimeout(() => salir('Se cerró por inactividad. Ingrese otra vez.'), 5 * 60e3); }, ev = ['pointerdown', 'keydown', 'scroll'] as const; otra(); ev.forEach(e => addEventListener(e, otra)); return () => { clearTimeout(t); ev.forEach(e => removeEventListener(e, otra)); }; }, []);
  const bajar = async () => { setBaja(true); setError(''); try { const b = await (await pedir('/excel?' + ruta)).blob(), l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = `Mi asistencia ${a} al ${z}.xlsx`; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5000); } catch (e) { falla(e); } finally { setBaja(false); } };
  const faltas: string = d ? [d.faltas && cuantos(d.faltas, 'día', 'días'), d.medias && cuantos(d.medias, 'medio día', 'medios días')].filter(Boolean).join(' y ') : '', cols = d?.corrido ? ['Ingreso', 'Salida'] : ['Ingreso mañana', 'Salida mañana', 'Ingreso tarde', 'Salida tarde'];
  const celdas = useMemo(() => d ? celdasDe(d.a, d.z, d.dias, d.corte) : error ? celdasDe(a, z, [], '') : [], [d, error]), dias = (d?.dias ?? []).filter((x: any) => es(x, ver));
  const racha = useMemo(() => { let n = 0; for (const x of [...(d?.dias ?? [])].reverse()) { if (x.tono === 'bien') n++; else if (x.tono !== 'libre') break; } return n; }, [d]), sabe = d ? respuestas(d, d.periodo, faltas, racha) : {};
  const decir = (t: string, animo: Animo) => { setDicho(t); leer(t); setGesto(g => ({ id: g.id + 1, animo, seg: Math.max(2.6, Math.min(6, t.length / 24)) })); };
  const preguntar = (k: string) => { const x = sabe[k]?.[1]; if (!x) return; setElegido(''); if (x.ver) setVer(x.ver); decir(x.t, x.animo); };
  const filtrar = (v: string) => { const k = v === 'todos' ? 'voy' : v; if (sabe[k]) preguntar(k); else { setVer(v); setElegido(''); } };
  const elegir = (f: string) => { const x = d?.dias.find((y: any) => y.fecha === f); setElegido(f); setVer('todos'); if (!x) return decir(`El ${bajo(fechaLarga(f))} no era día de trabajo.`, 'normal');
    const h = (d.corrido ? [x.horas[0], x.horas[3]] : x.horas).map((y: string, i: number) => y && `${['Ingresó a las', 'salió a las', 'volvió a las', 'terminó a las'][d.corrido && i ? 1 : i]} ${y}`).filter(Boolean), m = lista(h); decir(`${fechaLarga(f)}: ${bajo(x.resultado === 'Bien' ? 'todo bien' : x.resultado.replace('Feriado: ', 'feriado por '))}.${m ? ` ${m.charAt(0).toUpperCase()}${m.slice(1)}.` : ''}`, x.tono === 'bien' ? 'celebra' : 'senala'); };
  // Al llegar los datos, Marqui da el resumen
  useEffect(() => { if (!d) return; setElegido(''); setVer('todos'); const x = sabe.voy[1], h = d.dias.find((y: any) => y.fecha === new Date().toLocaleDateString('en-CA')), hoy = !saludado.current && h?.horas.find(Boolean) ? ` Hoy marcó por primera vez a las ${h.horas.find(Boolean)}.` : ''; decir(x.t + hoy, saludado.current ? x.animo : 'saluda'); saludado.current = true; }, [d]);
  const cifras: [string, string, any, string, string, string][] = !d ? [] : [['todos', 'bien', CalendarCheck, 'Vino', cuantos(d.vino, 'día', 'días'), racha > 2 ? `${racha} días seguidos sin fallar` : ''], ['tarde', d.tardanza ? 'tarde' : d.minutos ? 'olvido' : 'bien', Clock, 'Tardanza que cuenta', d.tardanza ? palabras(d.tardanza) : 'Ninguna', d.minutos ? d.tardanza ? `De ${palabras(d.minutos)} en total` : `${palabras(d.minutos)}, perdonados` : ''], ['falta', faltas ? 'falta' : 'bien', CalendarX, 'No vino', faltas || 'Ninguna falta', ''], ['olvido', d.olvidos ? 'olvido' : 'bien', Fingerprint, 'Olvidó marcar', d.olvidos ? cuantos(d.olvidos, 'día', 'días') : 'Ninguna vez', '']];
  return <div className="mi">
    <section className="mi-escena"><header><img src="/logo.png" alt="UGEL Chincha" width="128" height="60" /><div>{hayVoz && <button className="mi-lib" aria-pressed={voz} onClick={alternar}>{voz ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}<span>{voz ? 'Voz activada' : 'Escuchar a Marqui'}</span></button>}<button className="mi-lib" onClick={() => salir()}><LogOut aria-hidden /><span>Salir</span></button></div></header>
      <div className="mi-dos"><div className="mi-habla"><h1>{saludo()},<br />{pila(nombre) || nombrar(nombre)}</h1>
        <p className="mi-dice" role="status" key={d ? gesto.id : error}>{d ? dicho : error || 'Un momento, estoy buscando sus marcaciones.'}</p>
        {d && <div className="mi-preg" role="group" aria-label="Preguntas para Marqui">{Object.entries(sabe).map(([k, [n]]: any) => <button key={k} onClick={() => preguntar(k)}>{n}</button>)}</div>}</div>
        <div className="mi-3d">{celdas.length > 0 && <Mes3D celdas={celdas} elegido={elegido} elegir={elegir} brilla={ver === 'todos' ? '' : ver} gesto={gesto} />}</div></div>
      <div className="mi-pie3d"><Segmentos n="Fechas" valor={periodo} cambiar={p => { setPeriodo(p); if (p !== 'rango') setR(fechasDe(p)); }} ops={[['semana', 'Esta semana'], ['mes', 'Este mes'], ['anterior', 'Mes pasado'], ['rango', 'Elegir fechas']]} />
        {periodo === 'rango' && <div className="mi-rango"><label>Desde<input type="date" value={a} max={z} onChange={e => e.target.value && setR([e.target.value, z])} /></label><label>Hasta<input type="date" value={z} min={a} onChange={e => e.target.value && setR([a, e.target.value])} /></label></div>}
        {d && <ul className="mi-ley">{[['bien', 'Bien'], ['tarde', 'Tarde'], ['falta', 'No vino'], ['olvido', 'Olvidó marcar'], ['libre', 'Libre o permiso']].map(([k, n]) => <li key={k} className={'l-' + k}>{n}</li>)}</ul>}</div></section>
    <main>{error && d && <Aviso tipo="ojo">{error}</Aviso>}
    {d && <>
      <section className="mi-cifras" aria-label="Resumen">{cifras.map(([k, c, I, n, v, x]) => <button key={k} className={'c-' + c} aria-pressed={ver === k} onClick={() => filtrar(k)}><I aria-hidden /><span>{n}<b>{v}</b>{x && <small>{x}</small>}</span></button>)}</section>
      {d.controla && d.tolerancia > 0 && d.periodo === 'mes' && <section className="mi-tol"><p>{d.usados >= d.tolerancia ? <>Ya usó sus <b>{d.tolerancia} minutos</b> de tolerancia del mes. Desde ahora, cada minuto tarde cuenta.</> : <>Le quedan <b>{d.tolerancia - d.usados} de {d.tolerancia} minutos</b> de tolerancia este mes.</>}</p>{d.tolerancia <= 20 ? <div className="mi-min" aria-hidden>{Array.from({ length: d.tolerancia }, (_, i) => <i key={i} className={i < d.usados ? 'usado' : ''} style={{ animationDelay: `${i * 45}ms` }} />)}</div> : <div className="mi-lin" aria-hidden><i style={{ width: `${Math.max(0, 100 - d.usados / d.tolerancia * 100)}%` }} /></div>}</section>}
      <div className="mi-quien"><p><b>{nombrar(d.nombre)}</b><br />DNI {d.dni}{d.cargo && <>, {bajo(nombrar(d.cargo))}</>}{d.area && <>, {d.area}</>}</p><p>{d.horarios.map((h: any, i: number) => <span key={h.desde}>{d.horarios.length > 1 && i ? `Desde el ${bajo(dia(h.desde, { day: 'numeric', month: 'long' }))}` : 'Su horario'}: <b>{h.texto}</b></span>)}</p></div>
      {d.primero && <Aviso>Se muestra desde el {bajo(dia(d.primero, { day: 'numeric', month: 'long' }))}, cuando el sistema empezó a guardar las marcaciones.</Aviso>}
      <div className="mi-barra" ref={tabla}><Segmentos n="Ver" valor={ver} cambiar={filtrar} ops={VER} /><button onClick={bajar} disabled={baja}><Download aria-hidden />{baja ? 'Preparando…' : 'Descargar en Excel'}</button></div>
      {dias.length ? <table className="mi-dias"><thead><tr><th>Día</th>{cols.map(c => <th key={c}>{c}</th>)}<th>¿Cómo le fue?</th></tr></thead><tbody>{dias.map((x: any) => <tr key={x.fecha} className={`r-${x.tono}${elegido === x.fecha ? ' este' : ''}`} onClick={() => elegir(x.fecha)}><th scope="row">{dia(x.fecha, { weekday: 'long', day: 'numeric', month: 'long' })}</th>{(d.corrido ? [x.horas[0], x.horas[3]] : x.horas).map((h: string, i: number) => <td key={i} data-n={cols[i]} className={(i === 0 && x.tarde[0]) || (i === 2 && x.tarde[1]) ? 'tarde' : ''}>{h || '–'}</td>)}<td className="res"><span>{x.resultado}</span></td></tr>)}</tbody></table> : <p className="mi-nada">{ver === 'todos' ? 'Todavía no hay marcaciones en estas fechas.' : 'No hay días así en estas fechas.'}</p>}
      <p className="suave">Actualizado hasta el {bajo(dia(d.corte.slice(0, 10), { day: 'numeric', month: 'long' }))}, {d.actualizado}. Si algo no está bien, avise a la Oficina de Personal.</p></>}
    <Pie /></main></div>;
}

export default function MiAsistencia() {
  const [e, setE] = useState<any>(null), [aviso, setAviso] = useState('');
  const cargar = () => pedir('/estado').then(r => r.json()).then(setE).catch(x => { setAviso(x.message); setE({ modo: 'CLAVE', nombre: null }); });
  useEffect(() => { document.title = 'Mi asistencia | UGEL Chincha'; cargar(); }, []);
  if (!e) return <main className="espera"><p role="status">Cargando…</p></main>;
  return e.nombre ? <Vista nombre={e.nombre} salir={async m => { await pedir('/salir', {}).catch(() => {}); setAviso(m ?? ''); cargar(); }} /> : <Entrada modo={e.modo} aviso={aviso} listo={() => { setAviso(''); cargar(); }} />;
}
