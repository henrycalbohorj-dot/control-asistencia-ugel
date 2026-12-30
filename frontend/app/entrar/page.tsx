'use client';
import dynamic from 'next/dynamic';
import { api, Campo, Formulario, Pie } from '../../comp/base';
const Terminal3D = dynamic(() => import('../../comp/terminal3d'), { ssr: false });
export default function Entrar() {
  return <main className="entrar"><section><Terminal3D /></section><div><img src="/logo.png" alt="UGEL Chincha, Unidad de Gestión Educativa Local" width="250" height="118" /><h1>Sistema de asistencia</h1><Formulario boton="Ingresar" enviar={async f => { await api('auth/entrar', 'POST', f); location.href = '/'; }}><Campo n="Usuario"><input name="usuario" required autoFocus autoComplete="username" autoCapitalize="none" /></Campo><Campo n="Contraseña"><input type="password" name="clave" required autoComplete="current-password" /></Campo></Formulario><Pie /></div></main>;
}
