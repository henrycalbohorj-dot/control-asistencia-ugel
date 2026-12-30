'use client';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { hm, nombrar, regimen } from './base';
import { bucle, useMover } from './mover';

export type Como = 'tiempo' | 'tarde' | 'sin' | 'permiso';
export interface Ficha { id: number; nombre: string; reg: string; como: Como; hora?: string; min: number }
export const COMO: Record<Como, [string, string]> = { tiempo: ['A tiempo', '#35b27d'], tarde: ['Llegaron tarde', '#ee4f30'], sin: ['Sin marcar', '#a34a78'], permiso: ['Con permiso', '#aab6bd'] };

/** La plaza: un reloj con la hora real y una ficha por trabajador alrededor, un anillo por regimen. El color dice como llego */
export default function Plaza3D({ fichas, regs, abrir }: { fichas: Ficha[]; regs: string[]; abrir: (id: number) => void }) {
  const caja = useRef<HTMLDivElement>(null), [g, setG] = useState<any>(null), [mover] = useMover(), mv = useRef(mover), ir = useRef(abrir); mv.current = mover; ir.current = abrir;
  const firma = fichas.map(f => f.id + f.como).join();
  useEffect(() => {
    const el = caja.current!; let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return; }
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; el.appendChild(r.domElement);
    const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, .1, 120), plaza = new THREE.Group(), basura: { dispose(): void }[] = []; s.add(plaza);
    const B = <T extends { dispose(): void }>(x: T) => { basura.push(x); return x; }, M = (c: string, o: any = {}) => B(new THREE.MeshStandardMaterial({ color: c, roughness: .5, metalness: .12, ...o }));
    s.add(new THREE.HemisphereLight(0xe9f2ee, 0x20262a, 1.7)); const sol = new THREE.DirectionalLight(0xffffff, 2.9); sol.position.set(-9, 17, 9); sol.castShadow = true; sol.shadow.mapSize.set(2048, 2048); sol.shadow.radius = 4; sol.shadow.bias = -.0005; Object.assign(sol.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 45 }); s.add(sol);
    const contra = new THREE.PointLight(0x4fe0a0, 60, 26); contra.position.set(7, 5, -8); s.add(contra);
    // Gradas: el regimen con menos gente va al centro, en lo mas alto
    const anillos = regs.map(x => fichas.filter(f => f.reg === x)).filter(x => x.length).sort((a, b) => a.length - b.length), n = Math.max(1, anillos.length), RADIO: number[] = []; let rad = 2.3;
    anillos.forEach(a => { rad = Math.max(rad + 1.25, a.length * .84 / (2 * Math.PI)); RADIO.push(rad); }); if (!RADIO.length) RADIO.push(3.4);
    const fuera = RADIO[RADIO.length - 1] + .95, alto = (k: number) => (n - 1 - k) * .5;
    for (let k = n - 1; k >= 0; k--) { const R = k === n - 1 ? fuera : (RADIO[k] + RADIO[k + 1]) / 2, h = alto(k) + .6, c = new THREE.Mesh(B(new THREE.CylinderGeometry(R, R + .06, h, 96)), M(k % 2 ? '#3a434a' : '#424c54', { roughness: .8 })); c.position.y = alto(k) - h / 2; c.receiveShadow = c.castShadow = true; plaza.add(c);
      const f = new THREE.Mesh(B(new THREE.TorusGeometry(R, .035, 8, 120)), M('#2f9a6b', { emissive: '#1c7a50', emissiveIntensity: .7 })); f.rotation.x = Math.PI / 2; f.position.y = alto(k); plaza.add(f); }
    // Fichas
    const cuerpo = B(new THREE.LatheGeometry([[0, 0], [.3, 0], [.3, .08], [.2, .17], [.13, .46], [.21, .6], [.1, .66], [0, .66]].map(([x, y]) => new THREE.Vector2(x, y)), 20)), cabeza = B(new THREE.SphereGeometry(.185, 20, 14)), mt = M('#ffffff', { roughness: .38 });
    const C = new THREE.InstancedMesh(cuerpo, mt, Math.max(1, fichas.length)), Z = new THREE.InstancedMesh(cabeza, mt, Math.max(1, fichas.length)); C.count = Z.count = fichas.length; C.castShadow = Z.castShadow = C.receiveShadow = true; C.frustumCulled = Z.frustumCulled = false; plaza.add(C, Z);
    const lugar: { f: Ficha; x: number; y: number; z: number; a: number }[] = []; anillos.forEach((a, k) => a.forEach((f, i) => { const g = i / a.length * Math.PI * 2 + k * .3; lugar.push({ f, a: g, x: Math.cos(g) * RADIO[k], y: alto(k), z: Math.sin(g) * RADIO[k] }); }));
    const color = new THREE.Color(); lugar.forEach((l, i) => { color.set(COMO[l.f.como][1]); C.setColorAt(i, color); Z.setColorAt(i, color); });
    // Reloj de dos caras con la hora de verdad
    const reloj = new THREE.Group(), base = alto(0), acero = M('#cfd8dc', { metalness: .6, roughness: .3 }), aro = M('#1f8f5c', { metalness: .3, roughness: .35 }); plaza.add(reloj); reloj.position.y = base;
    const pie = new THREE.Mesh(B(new THREE.CylinderGeometry(.13, .24, 2.1, 20)), acero); pie.position.y = 1.05; pie.castShadow = true; const zoc = new THREE.Mesh(B(new THREE.CylinderGeometry(.62, .74, .24, 32)), aro); zoc.position.y = .12; zoc.castShadow = true; const caj = new THREE.Mesh(B(new THREE.CylinderGeometry(1.36, 1.36, .42, 56)), aro); caj.rotation.x = Math.PI / 2; caj.position.y = 3.35; caj.castShadow = true; reloj.add(pie, zoc, caj);
    const lz = document.createElement('canvas'); lz.width = lz.height = 512; const q = lz.getContext('2d')!; q.fillStyle = '#f7faf9'; q.beginPath(); q.arc(256, 256, 256, 0, 7); q.fill(); q.translate(256, 256); for (let i = 0; i < 60; i++) { q.save(); q.rotate(i * Math.PI / 30); q.fillStyle = i % 5 ? '#9fabb1' : '#23292d'; q.fillRect(i % 5 ? -2 : -6, -238, i % 5 ? 4 : 12, i % 5 ? 16 : 40); q.restore(); }
    const tx = B(new THREE.CanvasTexture(lz)); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; const cara = B(new THREE.CircleGeometry(1.2, 56)), mc = B(new THREE.MeshBasicMaterial({ map: tx })), aguja = (w: number, l: number, c: string, z: number) => { const ge = B(new THREE.BoxGeometry(w, l, .03)); ge.translate(0, l / 2 - .12, 0); const m = new THREE.Mesh(ge, M(c)); m.position.z = z; return m; };
    const caras = [0, Math.PI].map(giro => { const k = new THREE.Group(); k.rotation.y = giro; k.position.y = 3.35; const p = new THREE.Mesh(cara, mc); p.position.z = .215; const h = aguja(.12, .8, '#23292d', .24), m = aguja(.08, 1.08, '#23292d', .27), sg = aguja(.035, 1.16, '#d4472a', .3); k.add(p, h, m, sg); reloj.add(k); return { h, m, sg }; });
    const anillo = new THREE.Mesh(B(new THREE.TorusGeometry(.36, .035, 8, 32)), B(new THREE.MeshBasicMaterial({ color: '#ffffff' }))); anillo.rotation.x = Math.PI / 2; anillo.visible = false; plaza.add(anillo);
    const medir = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; const t = Math.tan(cam.fov / 2 * Math.PI / 180), d = Math.max((fuera + .3) / (t * cam.aspect), (fuera * .52 + 1.6) / t) + fuera * .33; cam.position.set(0, d * .5, d * .87); cam.lookAt(0, .5, 0); cam.updateProjectionMatrix(); };
    const ob = new ResizeObserver(medir); ob.observe(el); medir();
    const o = new THREE.Object3D(), t0 = performance.now(); let giro = -.5, vel = 0, sobre = -1, arrastra = false, px = 0, movio = 0, primera = true;
    const poner = (t: number) => { lugar.forEach((l, i) => { const e = mv.current ? Math.min(1, Math.max(0, (t - t0 - i * 9) / 700)) : 1, cae = 1 - Math.pow(1 - e, 3), salto = l.f.como === 'tarde' && mv.current && e === 1 ? Math.max(0, Math.sin(t / 420 + l.a * 5)) * .16 : 0, y = l.y + (1 - cae) * 5 + salto + (i === sobre ? .22 : 0), k = (i === sobre ? 1.3 : 1) * Math.max(.001, Math.min(1, e * 3));
        o.position.set(l.x, y, l.z); o.scale.setScalar(k); o.rotation.y = -l.a; o.updateMatrix(); C.setMatrixAt(i, o.matrix); o.position.y = y + .8 * k; o.updateMatrix(); Z.setMatrixAt(i, o.matrix); }); C.instanceMatrix.needsUpdate = Z.instanceMatrix.needsUpdate = true; };
    const parar = bucle(el, (dt, t) => { if (!arrastra) { vel += ((mv.current && sobre < 0 ? .2 : 0) - vel) * Math.min(1, dt * 3); giro += vel * dt; } plaza.rotation.y = giro; const a = new Date(), sg = a.getSeconds(), mi = a.getMinutes() + sg / 60, ho = a.getHours() % 12 + mi / 60; caras.forEach(c => { c.sg.rotation.z = -sg * Math.PI / 30; c.m.rotation.z = -mi * Math.PI / 30; c.h.rotation.z = -ho * Math.PI / 6; }); poner(t); if (primera) { C.computeBoundingSphere(); primera = false; } r.render(s, cam); });
    const ray = new THREE.Raycaster(), v = new THREE.Vector2(), w3 = new THREE.Vector3(), tela = r.domElement;
    const apuntar = (e: PointerEvent) => { const b = tela.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top; let mejor = -1, dist = 24; lugar.forEach((l, i) => { w3.set(l.x, l.y + .5, l.z); plaza.localToWorld(w3); w3.project(cam); const d = Math.hypot((w3.x + 1) / 2 * b.width - mx, (1 - w3.y) / 2 * b.height - my); if (d < dist) { dist = d; mejor = i; } }); sobre = mejor; const l = lugar[mejor]; anillo.visible = !!l; if (l) anillo.position.set(l.x, l.y + .04, l.z); tela.style.cursor = l ? 'pointer' : 'grab'; setG(l ? { f: l.f, x: Math.min(b.width - 130, Math.max(130, mx)), y: Math.max(84, my) } : null); return l; };
    const mueve = (e: PointerEvent) => { if (arrastra) { giro += (e.clientX - px) * .008; movio += Math.abs(e.clientX - px); px = e.clientX; setG(null); } else apuntar(e); }, baja = (e: PointerEvent) => { arrastra = true; movio = 0; px = e.clientX; vel = 0; tela.setPointerCapture(e.pointerId); }, sube = (e: PointerEvent) => { arrastra = false; if (movio < 5) { const l = apuntar(e); if (l) ir.current(l.f.id); } }, sale = () => { sobre = -1; anillo.visible = false; setG(null); };
    tela.addEventListener('pointermove', mueve); tela.addEventListener('pointerdown', baja); tela.addEventListener('pointerup', sube); tela.addEventListener('pointerleave', sale); tela.addEventListener('pointercancel', () => { arrastra = false; });
    return () => { parar(); ob.disconnect(); C.dispose(); Z.dispose(); basura.forEach(b => b.dispose()); r.dispose(); tela.remove(); };
  }, [firma, regs.join()]);
  return <div className="plaza3d" ref={caja} role="img" aria-label="Una ficha por trabajador alrededor de un reloj. El color indica cómo llegó; los totales están al lado.">{g && <div className="globo en" style={{ left: g.x, top: g.y - 14 }}><b>{nombrar(g.f.nombre)}</b>{'\n'}{regimen(g.f.reg)}{'\n'}{g.f.como === 'sin' ? 'Sin marcar' : g.f.como === 'permiso' ? 'Con permiso' : `Llegó a las ${hm(g.f.hora ?? '')}${g.f.min ? `, ${g.f.min} min tarde` : ''}`}</div>}</div>;
}
