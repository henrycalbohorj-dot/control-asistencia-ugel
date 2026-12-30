'use client';
import { api, Campo, Formulario } from '../../comp/base';
export default function Clave() {
  return <main className="espera"><div className="placa suelta"><h1>Cambiar contraseña</h1><Formulario boton="Guardar contraseña" enviar={async f => { if (f.nueva !== f.otra) throw new Error('Las contraseñas nuevas no coinciden'); await api('auth/clave', 'POST', { actual: f.actual, nueva: f.nueva }); location.href = '/entrar'; }}><Campo n="Contraseña actual"><input type="password" name="actual" required autoComplete="current-password" /></Campo><Campo n="Contraseña nueva" ayuda="Mínimo 10 caracteres, con letras y números"><input type="password" name="nueva" required minLength={10} autoComplete="new-password" /></Campo><Campo n="Repite la nueva"><input type="password" name="otra" required autoComplete="new-password" /></Campo></Formulario></div></main>;
}
