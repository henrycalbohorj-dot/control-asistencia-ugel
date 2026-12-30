'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CalendarClock, ClipboardList, FileCheck2, Fingerprint, Gauge, KeyRound, LogOut, RefreshCw, Settings2, SunMoon, UserRound, Users } from 'lucide-react';
import { api, Aviso, espera, Globo, Pie, Sesion } from '../../comp/base';
import { ProveedorFiltro } from '../../comp/filtros';

const MODULOS: [string, string, any][] = [['/', 'Panel', Gauge], ['/diario', 'Control diario', CalendarClock], ['/reporte', 'Reporte', ClipboardList], ['/marcaciones', 'Marcaciones', Fingerprint], ['/trabajadores', 'Trabajadores', Users], ['/permisos', 'Permisos', FileCheck2], ['/contrasenas', 'Contraseñas', KeyRound], ['/configuracion', 'Configuración', Settings2]];
/** Estado de los datos y boton para traer lo ultimo. Cuando llegan marcas nuevas, avisa a la pantalla abierta */
function Lectura() {
  const [d, setD] = useState<any>(null), [e, setE] = useState(''), previo = useRef(''), u = d?.lista[0], curso = u?.estado === 'EN CURSO', av = d?.avance;
  const ver = async () => { try { const x = await api('lecturas'), ok = x.lista.find((l: any) => l.estado === 'OK'), k = `${x.total}|${ok && !ok.rapida ? ok.id : ''}|${ok?.fin}`; if (previo.current && previo.current !== k) dispatchEvent(new Event('datos')); previo.current = k; setD(x); } catch {} };
  useEffect(() => { void ver(); const t = setInterval(ver, curso ? 1000 : 15000); addEventListener('sinc', ver); return () => { clearInterval(t); removeEventListener('sinc', ver); }; }, [curso]);
  if (!d) return null; const ok = d.lista.find((x: any) => x.estado === 'OK'), min = ok ? Math.max(0, Math.floor((Date.now() - +new Date(ok.fin)) / 60e3)) : 0;
  const [c, t] = curso ? ['curso', 'Sincronizando con el huellero'] : u?.estado === 'ERROR' ? ['mal', 'Falló la última sincronización'] : !ok ? ['mal', 'Sin sincronizar'] : ['bien', min < 1 ? 'Datos al momento' : `Datos de hace ${min < 60 ? min + ' min' : min < 1440 ? Math.floor(min / 60) + ' h' : Math.floor(min / 1440) + ' días'}`];
  return <div className="lee"><Link href="/configuracion?ver=huellero" className={`lectura ${c}`} title={e}><i />{e || t}</Link>{curso ? <div className="sinc" role="progressbar" aria-label="Sincronización" aria-valuemin={0} aria-valuemax={100} aria-valuenow={av?.porcentaje ?? 0} data-t={av?.paso}><i style={{ width: `${av?.porcentaje ?? 0}%` }} /><b>{av?.porcentaje ?? 0} %</b><span>Faltan {espera(av?.faltan ?? 0)}</span></div>
    : <button className="act" onClick={async () => { setE(''); try { await api('lecturas', 'POST'); } catch (x: any) { setE(x.message); } await ver(); dispatchEvent(new Event('datos')); }}><RefreshCw size={16} aria-hidden />SINCRONIZAR</button>}</div>;
}
export default function Erp({ children }: { children: React.ReactNode }) {
  const ruta = usePathname().replace(/\/$/, '') || '/', [yo, setYo] = useState<any>(null), [error, setError] = useState(''), menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => { api('auth/yo').then(u => { if (u.debe_cambiar) location.href = '/clave'; else setYo(u); }).catch(e => setError(e.message)); }, []);
  useEffect(() => { menu.current?.removeAttribute('open'); const c = (e: any) => { if (!menu.current?.contains(e.target)) menu.current?.removeAttribute('open'); }; document.addEventListener('pointerdown', c); return () => document.removeEventListener('pointerdown', c); }, [ruta]);
  const tema = () => { const h = document.documentElement; h.dataset.tema = h.dataset.tema === 'oscuro' ? 'claro' : 'oscuro'; try { localStorage.setItem('tema', h.dataset.tema); } catch {} dispatchEvent(new Event('tema')); };
  if (!yo) return <main className="espera">{error ? <Aviso tipo="mal">{error}</Aviso> : <p>Cargando…</p>}</main>;
  return <Sesion.Provider value={yo}><ProveedorFiltro>
    <div className="tope"><Link href="/" className="marca"><img src="/escudo.png" alt="" width="36" height="46" /><span><b>Asistencia</b>UGEL Chincha</span></Link>
      <nav aria-label="Módulos">{MODULOS.map(([r, n, I]) => <Link key={r} href={r} aria-current={ruta === r || (r === '/reporte' && ruta === '/persona') ? 'page' : undefined}><I size={18} strokeWidth={1.9} aria-hidden /><span>{n}</span></Link>)}</nav>
      <Lectura />
      <details className="cuenta" ref={menu}><summary><UserRound size={18} aria-hidden /><span><b>{yo.rol === 'ADMIN' ? 'INFORMÁTICA' : 'PERSONAL'}</b>{yo.rol === 'ADMIN' ? 'Administrador' : 'Consulta y permisos'}</span></summary><div><p>{yo.nombre}</p><button onClick={tema}><SunMoon size={17} />Claro u oscuro</button><Link href="/clave"><KeyRound size={17} />Cambiar contraseña</Link><button onClick={async () => { await api('auth/salir', 'POST'); location.href = '/entrar'; }}><LogOut size={17} />Salir</button></div></details></div>
    <main className="mesa">{children}<Pie /></main><Globo /></ProveedorFiltro></Sesion.Provider>;
}
