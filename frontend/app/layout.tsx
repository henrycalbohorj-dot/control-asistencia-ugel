import '@fontsource-variable/archivo/wdth.css';
import './estilo.css';
export const metadata = { title: 'Asistencia | UGEL Chincha', icons: { icon: '/escudo.png' } };
const tema = `try{var t=localStorage.getItem('tema');if(t)document.documentElement.dataset.tema=t}catch(e){}`;
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="es-PE" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: tema }} /></head><body>{children}</body></html>;
}
