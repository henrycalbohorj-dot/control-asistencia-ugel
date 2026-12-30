# Control de Asistencia – UGEL Chincha

Sistema web que lee un huellero ZKTeco MB360, calcula tardanzas y faltas según el horario de cada trabajador y entrega los reportes en Excel. El huellero solo recibe las marcas: el cálculo, los permisos y la gestión se hacen aquí.

![Pantalla del trabajador, con datos inventados](docs/mi-asistencia.png)

> Este repositorio no contiene claves, direcciones internas ni datos de trabajadores. Las capturas usan personal inventado.

## Qué hace
- Lee las marcas del huellero por la red, con un botón o a horas programadas, sin duplicarlas.
- Calcula tardanzas, faltas, medias faltas y marcas olvidadas, con tolerancia mensual.
- Maneja varios horarios, partidos o corridos, cada uno con fecha de vigencia.
- Registra trabajadores uno por uno o desde Excel, y su huella o clave en el equipo desde la web.
- Junta en una sola ficha los distintos códigos con los que marca una persona.
- Lleva permisos y justificaciones, con cargo imprimible en A5.
- Da a cada trabajador un enlace para ver solo su asistencia, con su mes en 3D y Marqui, un asistente que explica los datos con respuestas ya preparadas. No usa inteligencia artificial.

## Tecnología
| Carpeta | Contenido |
|---|---|
| `backend` | API y cálculo: NestJS, TypeScript, ExcelJS |
| `frontend` | Pantallas: Next.js, React, Three.js |
| `recolector` | Comunicación con el huellero: Python y [pyzk](https://pypi.org/project/pyzk/) |
| `sql` | Estructura de PostgreSQL, en migraciones numeradas |

```mermaid
flowchart LR
  N[Navegador] -->|HTTP| A[API NestJS]
  A <--> B[(PostgreSQL)]
  A <-->|JSON por líneas| R[Recolector Python]
  R <-->|TCP 4370| H[Huellero ZKTeco]
```

## Accesos
| Acceso | Puede |
|---|---|
| INFORMÁTICA | Administrar todo |
| PERSONAL | Consultar, sincronizar, descargar reportes y registrar permisos |
| Trabajador | Ver y descargar solo su asistencia, con su DNI y una contraseña |

El servidor revisa el permiso en cada pedido, no solo la pantalla.

## Instalar
Necesita Node.js 22 o superior, Python 3 y PostgreSQL.

**Ubuntu**
```bash
bash compilar.sh
sudo bash instalar_servidor.sh
```
Instala en `/opt/asistencia` y crea la base `asistencia`, el servicio del sistema y un respaldo diario a las 20:00. Para actualizar se repiten los mismos pasos: conserva los datos y las claves.

**Windows (para probar)**
1. `compilar.bat`
2. `instalar.bat`
3. `iniciar.bat`, que abre http://localhost:3200

Los instaladores piden la IP del huellero, generan las claves al azar y las guardan en `.env`. Ese archivo no se sube al repositorio; `.env.ejemplo` muestra qué lleva.

## Base de datos
```mermaid
erDiagram
  persona ||--o{ codigo : "marca con"
  persona ||--o{ asignacion : tiene
  horario ||--o{ asignacion : "se asigna"
  horario ||--o{ regla : "rige desde"
  persona ||--o{ justificacion : presenta
  persona ||--o| clave_personal : "entra con"
  usuario ||--o{ justificacion : registra
  codigo ||..o{ marcacion : "por código"
  marcacion ||--o| marca_editada : corrige
  marcacion ||--o| marca_anulada : anula
  marcacion ||--o| marca_manual : agrega
```
- `marcacion` y `auditoria` no se pueden modificar ni borrar desde la aplicación. Cada corrección va en otra tabla y conserva la hora original, quién la hizo y cuándo.
- La vista `marca_valida` junta las marcas con sus correcciones; de ella parten todos los cálculos.
- La aplicación usa una cuenta de PostgreSQL con permisos limitados.
- No se guardan huellas ni rostros: se quedan en el huellero.

## Reglas de cálculo
- Horario General: lunes a viernes, de 08:00 a 13:00 y de 14:30 a 17:30, con 10 minutos de tolerancia sumados en todo el mes.
- Los segundos no cuentan, y dos marcas en menos de 5 minutos valen como una.
- Un permiso anula la tardanza y la falta de la jornada que cubre. El cumpleaños es día libre.
- No se marca falta por algo posterior a la última lectura del huellero.
- No calcula turnos que pasan de medianoche ni turnos rotativos.

La regla está en `backend/src/calculo.ts`, separada de la base de datos. Para probarla: `cd backend && npm test`.

## Seguridad
- Contraseñas de los accesos con bcrypt. Las que Informática debe poder consultar se cifran con AES-256-GCM, con una llave derivada del `.env`.
- Bloqueo tras 5 intentos fallidos.
- Pensado para una red interna. Para publicarlo en internet hace falta HTTPS.

## Créditos
Desarrollado por el Equipo de Informática – UGEL Chincha.
*El soporte invisible que mueve toda la gestión educativa.*
