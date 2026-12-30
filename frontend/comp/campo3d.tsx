'use client';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { fechaLarga, plural, regimen } from './base';
import { bucle, useMover } from './mover';

export interface Barra { f: string; reg: string; vino: number; tarde: number; falto: number; feriado?: string | null }
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/** Una columna por dia y regimen. Altura: personas que vinieron. Parte superior: llegaron tarde. Contorno vacio: faltaron.
 *  Se mece solo y va recorriendo los dias; se detiene mientras alguien lo usa */
export default function Campo3D({ dias, regs, barras, elegir }: { dias: string[]; regs: string[]; barras: Barra[]; elegir: (f: string) => void }) {
  const caja = useRef<HTMLDivElement>(null), [g, setG] = useState<any>(null), [falla, setFalla] = useState(false), ir = useRef(elegir), [guia, setGuia] = useState(''), [mover] = useMover(), mv = useRef(mover); ir.current = elegir; mv.current = mover;
  useEffect(() => {
    const el = caja.current!; let r: THREE.WebGLRenderer;
    try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setFalla(true); return; }
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; el.appendChild(r.domElement);
    const escena = new THREE.Scene(), s = new THREE.Group(), raiz = new THREE.Group(), cam = new THREE.OrthographicCamera(), quieto = !mv.current; raiz.add(s); escena.add(raiz);
    const px = 1.12, pz = 3.1, W = Math.max(8, dias.length * px), D = regs.length * pz, H = 3.1, max = Math.max(1, ...barras.map(b => b.vino + b.falto)), basura: { dispose(): void }[] = [];
    const mat = (c: string, o: any = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: .55, metalness: .08, ...o }); basura.push(m); return m; };
    const caj = (w: number, h: number, d: number) => { const b = new THREE.BoxGeometry(w, h, d); basura.push(b); return b; };
    escena.add(new THREE.HemisphereLight(0xffffff, 0x8a949b, 1.9)); const sol = new THREE.DirectionalLight(0xffffff, 2.4); sol.position.set(-W * .4, 18, D * 1.6); sol.castShadow = true; sol.shadow.mapSize.set(2048, 2048); sol.shadow.radius = 5; sol.shadow.bias = -.0006;
    Object.assign(sol.shadow.camera, { left: -W, right: W, top: W, bottom: -W, near: 1, far: 70 }); escena.add(sol);
    const oscuro = mat(css('--campo2'), { roughness: .9 }); regs.forEach((_, z) => { const c = new THREE.Mesh(caj(W + .5, .03, pz - .55), oscuro); c.position.set(0, .0, (z - (regs.length - 1) / 2) * pz); c.receiveShadow = true; s.add(c); });
    const texto = (t: string, alto: number, color: string, peso = 600) => { const c = document.createElement('canvas'), k = c.getContext('2d')!, f = `${peso} 64px "Archivo Variable", sans-serif`; k.font = f; c.width = Math.ceil(k.measureText(t).width) + 12; c.height = 84; k.font = f; k.fillStyle = color; k.textBaseline = 'middle'; k.fillText(t, 6, 44); const tx = new THREE.CanvasTexture(c); tx.anisotropy = 8; tx.colorSpace = THREE.SRGBColorSpace; const m = new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false }), geo = new THREE.PlaneGeometry(alto * c.width / 84, alto); basura.push(tx, m, geo); const me = new THREE.Mesh(geo, m); me.rotation.x = -Math.PI / 2; me.userData.w = alto * c.width / 84; return me; };
    const claro = css('--campo-t');
    const rotulos = regs.map(x => texto(regimen(x).replace('D.L. ', '').replace(' CAS', ''), 1.05, claro, 750)), LT = Math.max(2, ...rotulos.map(t => t.userData.w)) + 1, cx = -LT / 2;
    const base = new THREE.Mesh(caj(W + 1.2 + LT, .5, D + 1.9), mat(css('--campo'), { roughness: .8 })); base.position.set(cx, -.27, .55); base.receiveShadow = true; s.add(base);
    rotulos.forEach((t, z) => { t.position.set(-W / 2 - .45 - t.userData.w / 2, .02, (z - (regs.length - 1) / 2) * pz); s.add(t); });
    const paso = dias.length > 40 ? 5 : 1; dias.forEach((d, i) => { if (i % paso) return; const t = texto(String(+d.slice(8)), .74, claro, 600); t.position.set((i - (dias.length - 1) / 2) * px, .02, D / 2 + .62); s.add(t); });
    const verde = mat(css('--v-a')), ambar = mat(css('--v-T')), hueco = new THREE.LineBasicMaterial({ color: css('--v-F'), transparent: true, opacity: .75 }); basura.push(hueco);
    const grupos: THREE.Group[] = [], zonas: THREE.Mesh[] = [], invis = new THREE.MeshBasicMaterial({ visible: false }); basura.push(invis);
    for (const b of barras) {
      const i = dias.indexOf(b.f), z = regs.indexOf(b.reg), gr = new THREE.Group(), a = (b.vino - b.tarde) / max * H, t = b.tarde / max * H, f = b.falto / max * H; if (i < 0 || z < 0) continue;
      gr.position.set((i - (dias.length - 1) / 2) * px, .02, (z - (regs.length - 1) / 2) * pz);
      if (a > 0) { const m = new THREE.Mesh(caj(.74, a, 1.25), verde); m.position.y = a / 2; m.castShadow = m.receiveShadow = true; gr.add(m); }
      if (t > 0) { const m = new THREE.Mesh(caj(.74, t, 1.25), ambar); m.position.y = a + t / 2 + .03; m.castShadow = m.receiveShadow = true; gr.add(m); }
      if (f > 0) { const e = new THREE.EdgesGeometry(caj(.74, f, 1.25)); basura.push(e); const l = new THREE.LineSegments(e, hueco); l.position.y = a + t + f / 2 + .06; gr.add(l); }
      const zo = new THREE.Mesh(caj(px, H * .3 + a + t + f, pz * .8), invis); zo.position.set(gr.position.x, (H * .3 + a + t + f) / 2, gr.position.z); zo.userData = { b, gr }; gr.userData.f = b.f; s.add(gr, zo); grupos.push(gr); zonas.push(zo);
    }
    const o = new OrbitControls(cam, r.domElement); o.enableZoom = o.enablePan = false; o.minPolarAngle = .3; o.maxPolarAngle = 1.25; o.minAzimuthAngle = -.95; o.maxAzimuthAngle = .95; o.enableDamping = !quieto;
    s.position.x = -cx; cam.position.set(0, 19, 23); cam.near = -100; cam.far = 200; o.target.set(0, .5, .4); o.update();
    let actual: any = null;
    // Encuadre: proyecta las esquinas en todo el vaiven, para que nada quede cortado
    const VAIVEN = .2, esquinas = [-1, 1].flatMap(a => [-1, 1].flatMap(b => [0, 1].map(c => new THREE.Vector3(a * (W + 1.4 + LT) / 2, c ? H + .3 : -.5, .55 + b * (D + 2.1) / 2))));
    const medir = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.updateMatrixWorld(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const p = new THREE.Vector3(), eje = new THREE.Vector3(0, 1, 0);
      for (const g of [-VAIVEN, 0, VAIVEN]) for (const c of esquinas) { p.copy(c).applyAxisAngle(eje, g).applyMatrix4(cam.matrixWorldInverse); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const an = Math.max((x1 - x0) / 2, (y1 - y0) / 2 * w / h) * 1.03, cy = (y0 + y1) / 2 + an * h / w * .03, cxx = (x0 + x1) / 2; cam.left = cxx - an; cam.right = cxx + an; cam.top = cy + an * h / w; cam.bottom = cy - an * h / w; cam.updateProjectionMatrix(); };
    const t0 = performance.now(); let fase = 0, usado = -1e9, turno = -1, ultimo = t0 + 1400, sobre = false, primero = '';
    const senalar = (f: string) => { primero = f; setGuia(f); };
    const parar = bucle(el, (dt, t) => { const solo = mv.current && !sobre && t - usado > 5000; if (solo) { fase += dt * .42; if (t - ultimo > 2600 && dias.length > 1) { ultimo = t; turno = (turno + 1) % dias.length; senalar(dias[turno]); } } else if (primero && (sobre || !mv.current)) senalar('');
      raiz.rotation.y = Math.sin(fase) * VAIVEN;
      grupos.forEach((x, k) => { const p = quieto ? 1 : Math.min(1, Math.max(0, (t - t0 - (k % dias.length) * 22) / 620)), q = x === actual ? 1.14 : x.userData.f === primero ? 1.2 : 1; x.scale.y = Math.max(.001, 1 - Math.pow(1 - p, 3)) * (x.userData.f === primero ? 1.06 : 1); x.scale.x += (q - x.scale.x) * .3; x.scale.z = x.scale.x; }); o.update(); r.render(escena, cam); });
    o.addEventListener('start', () => { usado = Infinity; }); o.addEventListener('end', () => { usado = performance.now(); }); const ob = new ResizeObserver(medir); ob.observe(el); medir();
    const ray = new THREE.Raycaster(), v = new THREE.Vector2(); let abajo = [0, 0];
    const apuntar = (e: PointerEvent) => { const c = r.domElement.getBoundingClientRect(); v.set((e.clientX - c.left) / c.width * 2 - 1, 1 - (e.clientY - c.top) / c.height * 2); ray.setFromCamera(v, cam); const h = ray.intersectObjects(zonas)[0]?.object.userData as any; actual = h?.gr ?? null; sobre = !!h; r.domElement.style.cursor = h ? 'pointer' : 'grab'; setG(h ? { b: h.b, x: Math.min(c.width - 120, Math.max(120, e.clientX - c.left)), y: Math.max(96, e.clientY - c.top) } : null); return h; };
    const mueve = (e: PointerEvent) => { apuntar(e); }, lv = () => { setG(null); actual = null; sobre = false; }, dn = (e: PointerEvent) => { abajo = [e.clientX, e.clientY]; }, up = (e: PointerEvent) => { if (Math.hypot(e.clientX - abajo[0], e.clientY - abajo[1]) < 5) { const h = apuntar(e); if (h) ir.current(h.b.f); } };
    r.domElement.addEventListener('pointermove', mueve); r.domElement.addEventListener('pointerleave', lv); r.domElement.addEventListener('pointerdown', dn); r.domElement.addEventListener('pointerup', up);
    return () => { parar(); ob.disconnect(); o.dispose(); basura.forEach(b => b.dispose()); r.dispose(); r.domElement.remove(); };
  }, [dias, regs, barras]);
  if (falla) return <p className="suave">Este navegador no puede mostrar gráficos 3D. Usa «Ver tabla».</p>;
  const suma = (c: 'vino' | 'tarde' | 'falto') => barras.reduce((n, b) => n + (b.f === guia ? b[c] : 0), 0);
  return <div className="campo3d" ref={caja} role="img" aria-label="Personas que vinieron cada día, por régimen. Los mismos datos están en «Ver tabla».">{guia && !g && <button className="guia" key={guia} onClick={() => elegir(guia)}><b>{fechaLarga(guia).replace(/^./, c => c.toUpperCase())}</b><span>Vinieron <b>{suma('vino')}</b></span><span className="t">Tarde <b>{suma('tarde')}</b></span><span className="f">Faltaron <b>{suma('falto')}</b></span></button>}{g && <div className="globo en" style={{ left: g.x, top: g.y - 12 }}><b>{fechaLarga(g.b.f)}</b>{'\n'}{regimen(g.b.reg)}: vinieron {g.b.vino}{'\n'}{plural(g.b.tarde, 'llegó tarde', 'llegaron tarde')}, {plural(g.b.falto, 'faltó', 'faltaron')}</div>}</div>;
}
