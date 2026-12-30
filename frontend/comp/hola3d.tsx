'use client';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { encuadrar, escena, sinAnimar } from './escena';
import { Animo, crearMarqui, Marqui } from './marqui';
import { bucle } from './mover';

/** Marqui en la entrada. Sigue el puntero y se tapa los ojos mientras se escribe la contraseña */
export default function Hola3D({ animo, foco }: { animo: Animo; foco: boolean }) {
  const caja = useRef<HTMLDivElement>(null), m = useRef<Marqui | null>(null), fo = useRef(foco); fo.current = foco;
  useEffect(() => {
    const el = caja.current!, e = escena(el, 5); if (!e) return; const { r, s, cam } = e, a = crearMarqui(), quieto = sinAnimar(); m.current = a; s.add(a.grupo); a.grupo.rotation.y = .12;
    const geo = new THREE.CylinderGeometry(2.1, 2.2, .3, 64), mat = new THREE.MeshStandardMaterial({ color: '#17794c', roughness: .7 }), p = new THREE.Mesh(geo, mat); p.position.y = -1.6; p.receiveShadow = true; s.add(p);
    const ondas = [0, 1, 2].map(i => { const o = new THREE.Mesh(new THREE.TorusGeometry(1, .018, 8, 90), new THREE.MeshBasicMaterial({ color: '#7dffc0', transparent: true })); o.rotation.x = Math.PI / 2; o.position.y = -1.43; s.add(o); return { o, i }; });
    const pts = [[-2.2, -1.75, 0], [2.2, -1.75, 0], [-1.6, 1.45, 0], [1.6, 1.45, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z)), medir = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; encuadrar(cam, pts, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, .2, 1).normalize(), .9); r.render(s, cam); }, ob = new ResizeObserver(medir); ob.observe(el); medir();
    const mueve = (x: PointerEvent) => { if (fo.current) return; const b = el.getBoundingClientRect(); a.mira((x.clientX - b.left - b.width / 2) / innerWidth * 2.2, (x.clientY - b.top - b.height / 2) / innerHeight * 2); }; addEventListener('pointermove', mueve);
    a.animo('normal'); a.animo('saluda', 3.2);
    const parar = bucle(el, (dt, t) => { if (fo.current) a.mira(innerWidth > 900 ? 1 : 0, innerWidth > 900 ? .25 : 1); a.paso(dt, !quieto); ondas.forEach(({ o, i }) => { const q = quieto ? i / 3 : (t / 3600 + i / 3) % 1; o.scale.setScalar(.9 + q * 1.15); (o.material as THREE.MeshBasicMaterial).opacity = (1 - q) * .7; }); r.render(s, cam); });
    return () => { parar(); ob.disconnect(); removeEventListener('pointermove', mueve); a.fin(); geo.dispose(); mat.dispose(); ondas.forEach(({ o }) => { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }); r.dispose(); r.domElement.remove(); m.current = null; };
  }, []);
  const primera = useRef(true); useEffect(() => { if (primera.current) { primera.current = false; return; } if (animo === 'niega') { m.current?.animo('normal'); m.current?.animo('niega', 1); } else m.current?.animo(animo); }, [animo]);
  return <div className="hola3d" ref={caja} aria-hidden />;
}
