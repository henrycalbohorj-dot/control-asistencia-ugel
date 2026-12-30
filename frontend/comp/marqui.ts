import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Marqui: un huellero con cara y brazos. Diseño propio del Equipo de Informatica de la UGEL Chincha */
export type Animo = 'normal' | 'saluda' | 'celebra' | 'piensa' | 'apena' | 'tapado' | 'espia' | 'senala' | 'niega';
type V3 = [number, number, number];
/** Donde va cada mano [derecha, izquierda], vistas desde el propio Marqui de frente a la camara */
const MANOS: Record<Animo, (t: number) => [V3, V3]> = {
  normal: t => [[1.12, -.5 + Math.sin(t * 1.7) * .04, .2], [-1.12, -.5 + Math.sin(t * 1.7 + 1) * .04, .2]],
  saluda: t => [[1.36 + Math.sin(t * 9) * .2, 1.02, .25], [-1.12, -.5, .2]],
  celebra: t => [[1.12, 1.32 + Math.abs(Math.sin(t * 6)) * .18, .15], [-1.12, 1.32 + Math.abs(Math.sin(t * 6)) * .18, .15]],
  piensa: () => [[.42, -.14, .72], [-1.05, -.5, .3]],
  apena: () => [[.3, -.55, .66], [-.3, -.55, .66]],
  tapado: () => [[.28, .41, .86], [-.28, .41, .86]],
  espia: () => [[.4, -.02, .86], [-.28, .41, .86]],
  senala: t => [[1.62 + Math.sin(t * 4) * .06, .2, .45], [-1.05, -.5, .3]],
  niega: () => [[1.12, -.4, .3], [-1.12, -.4, .3]],
};
export function crearMarqui() {
  const g = new THREE.Group(), cuerpo = new THREE.Group(), basura: { dispose(): void }[] = []; g.add(cuerpo);
  const B = <T extends { dispose(): void }>(x: T) => { basura.push(x); return x; }, M = (c: string, o: any = {}) => B(new THREE.MeshStandardMaterial({ color: c, roughness: .42, metalness: .08, ...o }));
  const caja = (w: number, h: number, d: number, r: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(B(new RoundedBoxGeometry(w, h, d, 6, r)), m); k.position.set(x, y, z); k.castShadow = k.receiveShadow = true; cuerpo.add(k); return k; };
  const blanco = M('#f4f7f5'), gris = M('#c9d3ce', { roughness: .5 }), verde = M('#1f9d63', { roughness: .35 });
  caja(1.72, 2.16, .86, .36, blanco); caja(1.78, .3, .9, .15, verde, 0, -.88); caja(1.46, 1.08, .14, .07, M('#0d1a14', { roughness: .2, metalness: .3 }), 0, .36, .4);
  // Sensor de huella: respira en verde
  const luz = M('#0c3d26', { emissive: '#35e795', emissiveIntensity: 1.3, roughness: .25 }), aro = new THREE.Mesh(B(new THREE.CylinderGeometry(.25, .25, .08, 40)), gris), lente = new THREE.Mesh(B(new THREE.CylinderGeometry(.19, .19, .1, 40)), luz);
  for (const [k, z] of [[aro, .43], [lente, .445]] as const) { k.rotation.x = Math.PI / 2; k.position.set(0, -.46, z); cuerpo.add(k); }
  for (const x of [-.42, .42]) { const p = new THREE.Mesh(B(new THREE.CapsuleGeometry(.17, .16, 6, 16)), gris); p.position.set(x, -1.2, .04); p.castShadow = true; g.add(p); }
  // Cara dibujada en su pantalla
  const lz = document.createElement('canvas'); lz.width = 420; lz.height = 300; const k = lz.getContext('2d')!, tx = B(new THREE.CanvasTexture(lz)); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
  const cara = new THREE.Mesh(B(new THREE.PlaneGeometry(1.36, .97)), B(new THREE.MeshBasicMaterial({ map: tx, transparent: true }))); cara.position.set(0, .36, .476); cuerpo.add(cara);
  // Brazos que se estiran hasta donde este la mano
  const palo = B(new THREE.CylinderGeometry(.085, .085, 1, 14)), junta = B(new THREE.SphereGeometry(.12, 18, 14)), bola = B(new THREE.SphereGeometry(.23, 24, 18));
  const brazos = [1, -1].map(s => { const b = new THREE.Mesh(palo, gris), m = new THREE.Mesh(bola, verde); const h = new THREE.Vector3(s * .88, -.04, .3), o = new THREE.Mesh(junta, gris); o.position.copy(h); b.castShadow = m.castShadow = true; cuerpo.add(b, m, o); return { s, b, m, hombro: h, pos: new THREE.Vector3(s * 1.12, -.5, .2) }; });
  let animo: Animo = 'normal', hasta = 0, habla = 0, base: Animo = 'normal', ox = 0, oy = 0, mx = 0, my = 0, parpadeo = 2, ultima = '', sal = 0, giro = 0; const v = new THREE.Vector3(), arriba = new THREE.Vector3(0, 1, 0);
  const pinta = (t: number) => {
    const cerrado = t > parpadeo && t < parpadeo + .13; if (t > parpadeo + .13) parpadeo = t + 2 + Math.random() * 3.5;
    const boca = t < habla ? Math.round((Math.sin(t * 17) * .5 + Math.sin(t * 11) * .5 + 1) * 4) : -1, ex = Math.round(ox * 26), ey = Math.round(oy * 16), firma = [animo, cerrado, boca, ex, ey].join(); if (firma === ultima) return; ultima = firma;
    k.clearRect(0, 0, 420, 300); k.save(); k.translate(210 + ex, 128 + ey); k.strokeStyle = k.fillStyle = '#7dffc0'; k.lineCap = 'round'; k.lineWidth = 15; k.shadowColor = '#35e795'; k.shadowBlur = 16;
    for (const s of [-1, 1]) { k.beginPath();
      if (animo === 'celebra' || animo === 'saluda' && boca < 0) { k.arc(s * 82, 14, 32, Math.PI * 1.12, Math.PI * 1.88); k.stroke(); }
      else if (cerrado || animo === 'tapado') { k.moveTo(s * 82 - 28, 0); k.lineTo(s * 82 + 28, 0); k.stroke(); }
      else { const alto = animo === 'apena' ? 58 : animo === 'piensa' && s < 0 ? 46 : 74; k.roundRect(s * 82 - 23, -alto / 2, 46, alto, 23); k.fill(); if (animo === 'apena') { k.lineWidth = 10; k.beginPath(); k.moveTo(s * 118, -44); k.lineTo(s * 56, -62); k.stroke(); k.lineWidth = 15; } } }
    k.beginPath(); if (boca >= 0) { k.ellipse(0, 92, 30, 6 + boca * 3, 0, 0, 7); k.fill(); } else if (animo === 'apena') { k.arc(0, 118, 34, Math.PI * 1.2, Math.PI * 1.8); k.stroke(); } else if (animo === 'piensa' || animo === 'niega') { k.moveTo(-22, 92); k.lineTo(22, 92); k.stroke(); } else { const r = animo === 'celebra' ? 48 : 38; k.arc(0, 66, r, Math.PI * .16, Math.PI * .84); k.stroke(); }
    k.restore(); tx.needsUpdate = true;
  };
  return {
    grupo: g,
    /** Pone un animo. Con segundos vuelve solo al de base; sin ellos, queda como base */
    animo(a: Animo, seg?: number) { animo = a; if (seg) hasta = performance.now() / 1000 + seg; else { base = a; hasta = 0; } },
    habla(seg: number) { habla = performance.now() / 1000 + seg; },
    mira(x: number, y: number) { mx = Math.max(-1, Math.min(1, x)); my = Math.max(-1, Math.min(1, y)); },
    paso(dt: number, mueve = true) {
      const t = performance.now() / 1000, q = Math.min(1, dt * 9); if (hasta && t > hasta) { hasta = 0; animo = base; }
      ox += (mx - ox) * q * .7; oy += (my - oy) * q * .7; giro += ((animo === 'niega' ? Math.sin(t * 13) * .32 : ox * .3) - giro) * q; cuerpo.rotation.set(oy * .1 + (animo === 'apena' ? .1 : 0), giro, animo === 'piensa' ? -.07 : animo === 'saluda' ? Math.sin(t * 4) * .035 : 0);
      sal += ((animo === 'celebra' ? Math.abs(Math.sin(t * 6)) * .3 : 0) - sal) * q; cuerpo.position.y = (mueve ? Math.sin(t * 1.7) * .035 : 0) + sal; luz.emissiveIntensity = 1.2 + (mueve ? Math.sin(t * 2.1) * .5 : 0);
      const ms = MANOS[animo](mueve ? t : 0); brazos.forEach((b, i) => { b.pos.lerp(v.set(...ms[i]), q); b.m.position.copy(b.pos); v.copy(b.pos).sub(b.hombro); const l = v.length(); b.b.position.copy(b.hombro).addScaledVector(v, .5); b.b.scale.y = l; b.b.quaternion.setFromUnitVectors(arriba, v.normalize()); });
      pinta(t);
    },
    fin() { basura.forEach(b => b.dispose()); },
  };
}
export type Marqui = ReturnType<typeof crearMarqui>;
