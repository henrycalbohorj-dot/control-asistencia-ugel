'use client';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { encuadrar, escena, sinAnimar } from './escena';
import { Animo, crearMarqui, Marqui } from './marqui';
import { bucle } from './mover';

export type Tono = 'bien' | 'tarde' | 'falta' | 'olvido' | 'libre' | 'nada';
export interface Celda { fecha: string; n: number; col: number; fila: number; tono: Tono; min: number; hoy: boolean }
export const COLOR: Record<Tono, string> = { bien: '#2fc77f', tarde: '#ff5b3a', falta: '#b45ad0', olvido: '#ffc23d', libre: '#8fa89c', nada: '#2c6a4e' };
export interface Gesto { id: number; animo: Animo; seg: number }

/** El mes en 3D: un bloque por dia, mas alto cuantas mas horas estuvo. Marqui señala el que se elige */
export default function Mes3D({ celdas, elegido, elegir, brilla, gesto }: { celdas: Celda[]; elegido: string; elegir: (f: string) => void; brilla: string; gesto: Gesto }) {
  const caja = useRef<HTMLDivElement>(null), mq = useRef<Marqui | null>(null), ir = useRef(elegir), sel = useRef(elegido), bri = useRef(brilla), [plano, setPlano] = useState(false); ir.current = elegir; sel.current = elegido; bri.current = brilla;
  const firma = celdas.map(c => c.fecha + c.tono + c.min).join();
  useEffect(() => {
    const el = caja.current!, e = escena(el); if (!e) { setPlano(true); return; }
    const { r, s, cam } = e, quieto = sinAnimar(), basura: { dispose(): void }[] = [], B = <T extends { dispose(): void }>(x: T) => { basura.push(x); return x; }, P = 1.13, filas = Math.max(1, ...celdas.map(c => c.fila + 1)), PZ = 1.3, W = 7 * P, H = filas * PZ;
    const tabla = new THREE.Group(); s.add(tabla);
    const piso = new THREE.Mesh(B(new RoundedBoxGeometry(W + .5, .42, H + 1.15, 5, .2)), B(new THREE.MeshStandardMaterial({ color: '#14593a', roughness: .85 }))); piso.position.set(0, -.21, -.32); piso.receiveShadow = true; tabla.add(piso);
    const letra = (t: string, tam: number, color: string) => { const c = document.createElement('canvas'); c.width = c.height = 128; const k = c.getContext('2d')!; k.font = `750 ${tam}px "Archivo Variable", sans-serif`; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillStyle = color; k.fillText(t, 64, 70); const x = B(new THREE.CanvasTexture(c)); x.colorSpace = THREE.SRGBColorSpace; x.anisotropy = 8; return B(new THREE.MeshBasicMaterial({ map: x, transparent: true })); }, hoja = B(new THREE.PlaneGeometry(.86, .86));
    ['L', 'M', 'M', 'J', 'V', 'S', 'D'].forEach((d, i) => { const m = new THREE.Mesh(hoja, letra(d, 78, '#a9dcc2')); m.rotation.x = -Math.PI / 2; m.position.set((i - 3) * P, .02, -H / 2 - .36); tabla.add(m); });
    const blq = celdas.map((c, i) => {
      const alto = c.tono === 'nada' ? .1 : c.tono === 'libre' && !c.min ? .16 : c.tono === 'falta' && !c.min ? .22 : .3 + Math.min(10, c.min / 60) * .075, g = new THREE.Group(), color = new THREE.Color(COLOR[c.tono]), mat = B(new THREE.MeshStandardMaterial({ color, roughness: .36, metalness: .04, emissive: color, emissiveIntensity: .06 }));
      const m = new THREE.Mesh(B(new RoundedBoxGeometry(.96, alto, .96, 4, Math.min(.13, alto / 2.1))), mat); m.position.y = alto / 2; m.castShadow = m.receiveShadow = true; g.add(m);
      const t = new THREE.Mesh(hoja, letra(String(c.n), 62, c.tono === 'nada' ? '#7db79b' : c.tono === 'olvido' || c.tono === 'libre' || c.tono === 'bien' ? '#0b2418' : '#ffffff')); t.rotation.x = -Math.PI / 2; t.position.y = alto + .012; g.add(t);
      if (c.hoy) { const a = new THREE.Mesh(B(new THREE.TorusGeometry(.66, .045, 8, 4)), B(new THREE.MeshBasicMaterial({ color: '#ffffff' }))); a.rotation.set(-Math.PI / 2, 0, Math.PI / 4); a.scale.setScalar(1.13); a.position.y = .05; g.add(a); }
      g.position.set((c.col - 3) * P, 0, (c.fila - (filas - 1) / 2) * PZ); tabla.add(g); return { c, g, m, mat, alto, i, y: 0, k: quieto ? 1 : 0 };
    });
    const a = crearMarqui(); mq.current = a; s.add(a.grupo);
    const base = B(new THREE.CylinderGeometry(1.25, 1.32, .3, 56)), zoc = new THREE.Mesh(base, B(new THREE.MeshStandardMaterial({ color: '#1b8a57', roughness: .7 }))); zoc.receiveShadow = true; s.add(zoc);
    const mira = new THREE.Vector3(), dir = new THREE.Vector3(0, 1.12, 1).normalize();
    const medir = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; const largo = w / h > 1.25, E = largo ? 1.3 : 1.75, x = largo ? -W / 2 - 2 : -W / 2 + 1.9, z = largo ? H / 2 - 1.5 : -H / 2 - 2.6;
      a.grupo.scale.setScalar(E); a.grupo.position.set(x, 1.37 * E, z); zoc.position.set(x, -.15, z); zoc.scale.set(E / 1.18, 1, E / 1.18); mira.set(largo ? -1.45 : 0, .3, largo ? 0 : -1.5);
      const R = W / 2 + .7, p = (X: number, Y: number, Z: number) => new THREE.Vector3(X, Y, Z); encuadrar(cam, [p(x - 1.5 * E, 0, z + 1), p(x + (largo ? 0 : 1.7), 2.7 * E, z), p(x - 1.4, 2.7 * E, z), p(R, 0, H / 2), p(R, .8, -H / 2 - .6), p(-W / 2 - .4, 0, H / 2 + .5), p(W / 2, 0, H / 2 + .7)], mira, dir, .96); };
    const ob = new ResizeObserver(medir); ob.observe(el); medir();
    let sobre = '', arrastra = false, movio = 0, px = 0, extra = 0, cx = 0, cy = 0; const t0 = performance.now(), w3 = new THREE.Vector3(), c2 = new THREE.Vector3();
    a.animo('normal'); a.animo('saluda', 3);
    const parar = bucle(el, (dt, t) => {
      const q = Math.min(1, dt * 8), s1 = sobre || sel.current; if (!arrastra) extra *= 1 - Math.min(1, dt * .8); tabla.rotation.y = -.16 + (quieto ? 0 : Math.sin((t - t0) / 3400) * .07) + extra;
      for (const b of blq) { const k = quieto ? 1 : Math.min(1, Math.max(0, (t - t0 - 250 - (b.c.col + b.c.fila * 1.6) * 75) / 650)), sube = k <= 0 ? .001 : 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2), es = b.c.fecha === s1, apaga = bri.current && b.c.tono !== bri.current; b.g.scale.y = Math.max(.001, sube); b.y += ((es ? .34 : 0) - b.y) * q; b.g.position.y = b.y; const luz = es ? .5 : apaga ? 0 : bri.current ? .32 : .06; b.mat.emissiveIntensity += (luz - b.mat.emissiveIntensity) * q; b.k += ((apaga && !es ? .28 : 1) - b.k) * q; b.mat.color.set(COLOR[b.c.tono]).multiplyScalar(b.k); }
      const obj = blq.find(b => b.c.fecha === s1); if (obj) { obj.g.getWorldPosition(w3); c2.copy(a.grupo.position); a.mira((w3.x - c2.x) / 5, .55); } else a.mira(cx, cy);
      a.paso(dt, !quieto); r.render(s, cam); });
    const ray = new THREE.Raycaster(), v = new THREE.Vector2(), tela = r.domElement, mallas = blq.map(b => b.m);
    const cual = (x: PointerEvent) => { const b = tela.getBoundingClientRect(); v.set((x.clientX - b.left) / b.width * 2 - 1, 1 - (x.clientY - b.top) / b.height * 2); ray.setFromCamera(v, cam); const h = ray.intersectObjects(mallas)[0], z = h && blq.find(k => k.m === h.object); return z && z.c.tono !== 'nada' ? z.c.fecha : ''; };
    const mueve = (x: PointerEvent) => { if (arrastra) { extra = Math.max(-.7, Math.min(.7, extra + (x.clientX - px) * .006)); movio += Math.abs(x.clientX - px); px = x.clientX; return; } sobre = x.pointerType === 'mouse' ? cual(x) : ''; tela.style.cursor = sobre ? 'pointer' : 'grab'; }, baja = (x: PointerEvent) => { arrastra = true; movio = 0; px = x.clientX; }, sube = (x: PointerEvent) => { if (arrastra && movio < 7) { const f = cual(x); if (f) ir.current(f); } arrastra = false; }, sale = () => { sobre = ''; arrastra = false; }, ojos = (x: PointerEvent) => { const b = el.getBoundingClientRect(); cx = (x.clientX - b.left - b.width * .15) / innerWidth * 2; cy = (x.clientY - b.top - b.height * .5) / innerHeight * 1.8; };
    tela.addEventListener('pointermove', mueve); tela.addEventListener('pointerdown', baja); addEventListener('pointerup', sube); tela.addEventListener('pointerleave', sale); addEventListener('pointermove', ojos);
    return () => { parar(); ob.disconnect(); removeEventListener('pointerup', sube); removeEventListener('pointermove', ojos); a.fin(); basura.forEach(b => b.dispose()); r.dispose(); tela.remove(); mq.current = null; };
  }, [firma]);
  useEffect(() => { if (!gesto.id) return; mq.current?.animo(gesto.animo, gesto.seg); mq.current?.habla(Math.min(gesto.seg, 4)); }, [gesto.id]);
  return <div className="mes3d" ref={caja} role={plano ? undefined : 'img'} aria-label={plano ? undefined : 'Calendario del periodo: un bloque por día, con el color de cómo le fue. El detalle está en la tabla.'}>{plano && <div className="mes-plano">{celdas.map(c => <button key={c.fecha} className={'p-' + c.tono} style={{ gridColumn: c.col + 1, gridRow: c.fila + 1 }} aria-pressed={elegido === c.fecha} disabled={c.tono === 'nada'} onClick={() => elegir(c.fecha)}>{c.n}</button>)}</div>}</div>;
}
