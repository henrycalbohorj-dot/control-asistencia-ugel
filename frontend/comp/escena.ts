import * as THREE from 'three';
/** Lienzo, luces y camara comunes a las escenas del trabajador. Devuelve null si el equipo no puede dibujar en 3D */
export function escena(el: HTMLElement, lado = 9) {
  let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); } catch { return null; }
  r.setPixelRatio(Math.min(devicePixelRatio, 1.75)); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; el.appendChild(r.domElement);
  const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(27, 1, .1, 120); s.add(new THREE.HemisphereLight(0xf3fff8, 0x1b3f2f, 2));
  const sol = new THREE.DirectionalLight(0xfff6e6, 2.7); sol.position.set(-6, 13, 9); sol.castShadow = true; sol.shadow.mapSize.set(1024, 1024); sol.shadow.radius = 5; sol.shadow.bias = -.0006; Object.assign(sol.shadow.camera, { left: -lado, right: lado, top: lado, bottom: -lado, near: 1, far: 40 }); s.add(sol);
  const borde = new THREE.DirectionalLight(0x6dffb8, 1.5); borde.position.set(7, 4, -9); s.add(borde);
  return { r, s, cam };
}
/** Aleja la camara lo justo para que esos puntos quepan */
export function encuadrar(cam: THREE.PerspectiveCamera, puntos: THREE.Vector3[], mira: THREE.Vector3, dir: THREE.Vector3, margen = .94) {
  const v = new THREE.Vector3(); let a = 3, z = 70; const cabe = (d: number) => { cam.position.copy(mira).addScaledVector(dir, d); cam.lookAt(mira); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); return puntos.every(p => { v.copy(p).project(cam); return Math.abs(v.x) < margen && Math.abs(v.y) < margen; }); };
  for (let i = 0; i < 16; i++) { const m = (a + z) / 2; if (cabe(m)) z = m; else a = m; } cabe(z);
}
export const sinAnimar = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
