'use client';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Reloj de marcacion en 3D, con la hora real en su pantalla. Sigue suavemente al puntero */
export default function Terminal3D() {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = caja.current!; let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return; }
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; el.appendChild(r.domElement);
    const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, .1, 60), quieto = matchMedia('(prefers-reduced-motion: reduce)').matches, g = new THREE.Group(); s.add(g);
    const M = (c: number, o: any = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .45, metalness: .25, ...o }), caj = (w: number, h: number, d: number, rd: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 5, rd), m); k.position.set(x, y, z); k.castShadow = k.receiveShadow = true; g.add(k); return k; };
    caj(5.4, 3.7, .75, .26, M(0x3a4147)); caj(5.02, 3.32, .1, .05, M(0x171a1d, { roughness: .18, metalness: .5 }), 0, 0, .37);
    const c = document.createElement('canvas'); c.width = 512; c.height = 640; const k = c.getContext('2d')!, tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
    const pantalla = () => { const d = new Date(); k.fillStyle = '#0c2218'; k.fillRect(0, 0, 512, 640); k.fillStyle = '#3aa56f'; k.fillRect(0, 0, 512, 12); k.textAlign = 'center'; k.fillStyle = '#eafff4'; k.font = '700 156px "Archivo Variable", sans-serif'; k.fillText(d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false }), 256, 300); k.font = '500 44px "Archivo Variable", sans-serif'; k.fillStyle = '#8fd8b2'; k.fillText(d.toLocaleDateString('es-PE', { weekday: 'long' }), 256, 380); k.fillText(d.toLocaleDateString('es-PE', { day: 'numeric', month: 'long' }), 256, 436); k.font = '500 36px "Archivo Variable", sans-serif'; k.fillText('Coloque su dedo', 256, 566); tx.needsUpdate = true; };
    pantalla(); void document.fonts?.ready.then(pantalla); const reloj = setInterval(pantalla, 5000);
    const pa = new THREE.Mesh(new THREE.PlaneGeometry(1.76, 2.2), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })); pa.position.set(-1.25, .22, .425); g.add(pa);
    const tecla = M(0x4a5259, { roughness: .6 }); for (let f = 0; f < 4; f++) for (let q = 0; q < 3; q++) caj(.5, .22, .12, .05, tecla, .75 + q * .64, 1.22 - f * .38, .45);
    const luz = new THREE.MeshStandardMaterial({ color: 0x0c3d26, emissive: 0x2fe08a, emissiveIntensity: 1.6, roughness: .2 }); caj(1.25, 1.12, .16, .12, M(0x23282c), 1.38, -.92, .42); caj(.86, .74, .12, .1, luz, 1.38, -.92, .48);
    const pl = new THREE.PointLight(0x3dff9e, 7, 5); pl.position.set(1.38, -.92, 1.3); g.add(pl);
    s.add(new THREE.HemisphereLight(0xe8fff4, 0x20262b, 1.5)); const sol = new THREE.DirectionalLight(0xffffff, 3); sol.position.set(-4, 5, 7); sol.castShadow = true; sol.shadow.mapSize.set(1024, 1024); s.add(sol); const borde = new THREE.DirectionalLight(0x67e3a6, 2.2); borde.position.set(5, -2, -3); s.add(borde);
    let mx = -.35, my = .12, id = 0, t0 = performance.now(); const mover = (e: PointerEvent) => { mx = (e.clientX / innerWidth - .5) * 1.1; my = (e.clientY / innerHeight - .5) * .5; };
    const medir = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; cam.position.z = Math.max(11.5, 14 / cam.aspect); cam.updateProjectionMatrix(); r.render(s, cam); }, ob = new ResizeObserver(medir); ob.observe(el);
    g.rotation.set(.12, -.42, 0);
    const cuadro = (t: number) => { id = requestAnimationFrame(cuadro); if (document.hidden) return; const q = (t - t0) / 1000; g.rotation.y += (mx + Math.sin(q * .5) * .08 - g.rotation.y) * .05; g.rotation.x += (my + .06 - g.rotation.x) * .05; g.position.y = Math.sin(q * .9) * .06; luz.emissiveIntensity = 1.5 + Math.sin(q * 2.2) * .5; r.render(s, cam); };
    if (!quieto) { addEventListener('pointermove', mover); id = requestAnimationFrame(cuadro); }
    return () => { cancelAnimationFrame(id); clearInterval(reloj); ob.disconnect(); removeEventListener('pointermove', mover); s.traverse((x: any) => { x.geometry?.dispose(); x.material?.dispose?.(); }); tx.dispose(); r.dispose(); r.domElement.remove(); };
  }, []);
  return <div className="terminal" ref={caja} aria-hidden />;
}
