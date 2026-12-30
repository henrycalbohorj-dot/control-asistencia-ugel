// Lectura del Excel de personal: reconoce las columnas por su titulo, en cualquier orden
import ExcelJS from 'exceljs';
import { BadRequestException } from '@nestjs/common';

export const REGIMENES = ['D.L. 276', 'LEY 29944', 'D.L. 1057', 'SIN ASIGNAR'] as const;
export interface Fila { fila: number; dni: string | null; codigo: string | null; nombre: string; regimen: string | null; area: string; cargo: string; inicio: string | null; nacimiento: string | null; error?: string; avisos: string[] }
export const plano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const nombreLegible = (s: string) => /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ .,'-]{2,}$/.test(s);

function valor(c: ExcelJS.Cell): string {
  let v: any = c.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) v = v.richText ? v.richText.map((r: any) => r.text).join('') : v.result ?? v.text ?? '';
  if (v && typeof v === 'object' && v.richText) v = v.richText.map((r: any) => r.text).join('');
  if (v instanceof Date) return isNaN(+v) ? '' : v.toISOString().slice(0, 10);
  return typeof v === 'object' ? '' : String(v ?? '').replace(/\s+/g, ' ').trim();
}
function columna(t: string): string | null {
  const s = plano(t).replace(/[.°º]/g, '');
  if (!s || s.length > 60) return null;
  if (/tipo de doc/.test(s)) return null;
  if (/\bdni\b|documento|doc de ident/.test(s)) return 'dni';
  if (/paterno/.test(s)) return /materno/.test(s) ? 'apellidos' : 'paterno';
  if (/materno/.test(s)) return 'materno';
  if (/apellidos?.*nombres?|nombres?.*apellidos?|nombre completo|^trabajador(es)?$|^servidor|^personal$/.test(s)) return 'nombre';
  if (/^apellidos?$/.test(s)) return 'apellidos';
  if (/^nombres?$/.test(s)) return 'nombres';
  if (/regimen|condicion|tipo de (trabajador|contrato|personal)|^d ?l\b|decreto|^ley\b/.test(s)) return 'regimen';
  if (/^cod(igo)?$|(cod|codigo).*(huell|biometr|reloj|marca|asisten)/.test(s)) return 'codigo';
  if (/cargo|puesto/.test(s)) return 'cargo';
  if (/area|oficina|dependencia|unidad/.test(s)) return 'area';
  if (/nacimiento|cumplean|fecha.*\bnac/.test(s)) return 'nacimiento';
  if (/fecha.*(ingreso|inicio)|controlar desde/.test(s)) return 'inicio';
  return null;
}
function aFecha(t: string): string | null {
  const dmy = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/), iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : t;
  return /^(19|20)\d{2}-\d{2}-\d{2}$/.test(iso) && !isNaN(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso) ? iso : null;
}
/** Entre 15 y 95 años: evita que se guarde por error la fecha de hoy */
export const nacimientoValido = (f: string | null) => { if (!f) return false; const e = (Date.now() - Date.parse(f)) / 31557600e3; return e >= 15 && e <= 95; };
function regimen(t: string): string | null | undefined {
  const s = plano(t);
  if (!s || s === 'sin asignar' || s === 'sin definir') return null;
  if (/276/.test(s)) return 'D.L. 276';
  if (/29944|29\.944|magist|docente/.test(s)) return 'LEY 29944';
  if (/1057|\bcas\b/.test(s)) return 'D.L. 1057';
  return undefined;
}

export async function leerExcel(datos: Buffer): Promise<{ hoja: string; columnas: string[]; filas: Fila[] }> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(datos as any); } catch { throw new BadRequestException('No se pudo abrir el archivo. Guárdalo en Excel como .xlsx, sin contraseña, y vuelve a intentar.'); }
  for (const ws of wb.worksheets) {
    for (let n = 1; n <= Math.min(20, ws.rowCount); n++) {
      const cols = new Map<string, number>();
      ws.getRow(n).eachCell((c, i) => { const k = columna(valor(c)); if (k && !cols.has(k)) cols.set(k, i); });
      const conNombre = cols.has('nombre') || cols.has('nombres') || cols.has('apellidos') || cols.has('paterno');
      if (!conNombre || !(cols.has('dni') || cols.has('codigo'))) continue;
      if (ws.rowCount - n > 3000) throw new BadRequestException('El archivo tiene más de 3000 filas');
      const filas: Fila[] = [], dnis = new Map<string, number>(), codigos = new Map<string, number>();
      for (let r = n + 1; r <= ws.rowCount; r++) {
        const row = ws.getRow(r), v = (k: string) => cols.has(k) ? valor(row.getCell(cols.get(k)!)) : '';
        const nombre = (v('nombre') || [v('apellidos') || [v('paterno'), v('materno')].filter(Boolean).join(' '), v('nombres')].filter(Boolean).join(' ')).toUpperCase().slice(0, 120);
        let dni = v('dni').replace(/[\s.-]/g, ''); const codigo = v('codigo').replace(/\s/g, '');
        if (!nombre && !dni && !codigo) continue;
        const f: Fila = { fila: r, dni: null, codigo: codigo || null, nombre, regimen: null, area: v('area').slice(0, 120), cargo: v('cargo').slice(0, 120), inicio: null, nacimiento: null, avisos: [] };
        if (/^\d{7}$/.test(dni)) { dni = '0' + dni; f.avisos.push('Se agregó el 0 inicial al DNI'); }
        const reg = regimen(v('regimen'));
        if (reg === undefined) f.avisos.push(`Régimen no reconocido: ${v('regimen').slice(0, 40)}`); else f.regimen = reg;
        f.inicio = aFecha(v('inicio')); f.nacimiento = aFecha(v('nacimiento'));
        if (v('nacimiento') && !nacimientoValido(f.nacimiento)) { f.avisos.push(`Fecha de nacimiento no válida: ${v('nacimiento').slice(0, 20)}`); f.nacimiento = null; }
        if (dni && !/^\d{8}$/.test(dni)) f.error = 'El DNI debe tener 8 dígitos'; else f.dni = dni || null;
        if (!f.error && !f.dni && !f.codigo) f.error = 'Falta el DNI';
        if (!f.error && f.codigo && !/^\d{1,9}$/.test(f.codigo)) f.error = 'El código del huellero debe ser un número';
        if (!f.error && f.dni && dnis.has(f.dni)) f.error = `DNI repetido en la fila ${dnis.get(f.dni)}`;
        if (!f.error && f.codigo && codigos.has(f.codigo)) f.error = `Código repetido en la fila ${codigos.get(f.codigo)}`;
        if (!f.error) { if (f.dni) dnis.set(f.dni, r); if (f.codigo) codigos.set(f.codigo, r); }
        filas.push(f);
      }
      if (!filas.length) throw new BadRequestException(`La hoja «${ws.name}» no tiene personas`);
      return { hoja: ws.name, columnas: [...cols.keys()], filas };
    }
  }
  throw new BadRequestException('No encontré los títulos de las columnas. Debe haber una fila con «DNI» y «Apellidos y nombres».');
}

/** Excel con DNI y contraseña para el enlace del personal. Solo devuelve lo leido: las reglas se revisan al aplicar */
export async function leerClaves(datos: Buffer): Promise<{ hoja: string; filas: { fila: number; dni: string; clave: string }[] }> {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(datos as any); } catch { throw new BadRequestException('No se pudo abrir el archivo. Guárdalo en Excel como .xlsx, sin contraseña, y vuelve a intentar.'); }
  for (const ws of wb.worksheets) for (let n = 1; n <= Math.min(20, ws.rowCount); n++) {
    let cd = 0, cc = 0; ws.getRow(n).eachCell((c, i) => { const t = valor(c), s = plano(t); if (s.length > 60) return; if (!cc && /contrasena|password|^clave/.test(s)) cc = i; else if (!cd && (columna(t) === 'dni' || s === 'usuario')) cd = i; });
    if (!cd || !cc) continue;
    if (ws.rowCount - n > 3000) throw new BadRequestException('El archivo tiene más de 3000 filas');
    const filas = []; for (let r = n + 1; r <= ws.rowCount; r++) { let dni = valor(ws.getRow(r).getCell(cd)).replace(/[\s.-]/g, ''); const clave = valor(ws.getRow(r).getCell(cc)); if (!dni && !clave) continue; if (/^\d{7}$/.test(dni)) dni = '0' + dni; filas.push({ fila: r, dni, clave }); }
    if (!filas.length) throw new BadRequestException(`La hoja «${ws.name}» no tiene datos debajo de los títulos`); return { hoja: ws.name, filas };
  }
  throw new BadRequestException('No encontré los títulos. Debe haber una fila con «DNI» y «Contraseña».');
}
