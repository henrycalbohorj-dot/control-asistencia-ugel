'use client';
import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { num } from './base';

/** Movimiento automatico del panel. Se puede pausar y se recuerda en este navegador */
const leer = () => { try { const g = localStorage.getItem('movimiento'); if (g) return g === 'si'; } catch {} return !matchMedia('(prefers-reduced-motion: reduce)').matches; };
export function useMover(): [boolean, () => void] {
  const [m, setM] = useState(true); useEffect(() => { const f = () => setM(leer()); f(); addEventListener('mover', f); return () => removeEventListener('mover', f); }, []);
  return [m, () => { try { localStorage.setItem('movimiento', m ? 'no' : 'si'); } catch {} setM(!m); dispatchEvent(new Event('mover')); }];
}
export function BotonMover() { const [m, alternar] = useMover(); return <button className="mover" onClick={alternar} aria-pressed={!m}>{m ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}{m ? 'Pausar movimiento' : 'Activar movimiento'}</button>; }
/** Numero que sube hasta su valor cada vez que cambia */
export function Cuenta({ n, dec = 0 }: { n: number; dec?: number }) {
  const [v, setV] = useState(n), de = useRef(0);
  useEffect(() => { if (!leer()) { de.current = n; setV(n); return; } const a = de.current, t0 = performance.now(); let id = requestAnimationFrame(function p(t) { const k = Math.min(1, (t - t0) / 1100), x = a + (n - a) * (1 - Math.pow(1 - k, 3)); de.current = x; setV(k < 1 ? x : n); if (k < 1) id = requestAnimationFrame(p); }); return () => cancelAnimationFrame(id); }, [n]);
  return <>{num(dec ? Math.round(v * 10 ** dec) / 10 ** dec : Math.round(v), dec)}</>;
}
/** Dibuja como mucho 30 veces por segundo y solo mientras se ve en pantalla */
export function bucle(el: HTMLElement, paso: (seg: number, ahora: number) => void) {
  let id = 0, ult = 0, visible = true, fin = false; const f = (t: number) => { id = 0; if (fin) return; if (visible && !document.hidden) { if (t - ult >= 30) { paso(Math.min(.1, (t - ult) / 1000), t); ult = t; } id = requestAnimationFrame(f); } }, seguir = () => { if (!id && !fin) id = requestAnimationFrame(f); };
  const io = new IntersectionObserver(x => { visible = x[0].isIntersecting; seguir(); }); io.observe(el); document.addEventListener('visibilitychange', seguir); seguir();
  return () => { fin = true; cancelAnimationFrame(id); io.disconnect(); document.removeEventListener('visibilitychange', seguir); };
}
