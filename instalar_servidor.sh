#!/usr/bin/env bash
# Instala o actualiza el Sistema de Asistencia en Ubuntu. Uso: sudo bash sistema/instalar_servidor.sh
# No modifica las demás aplicaciones, ni la configuración de PostgreSQL, ni borra bases de datos.
set -Eeuo pipefail
umask 022; export LC_ALL=C.UTF-8 # respuestas de los comandos siempre en el mismo idioma
APP=/opt/asistencia; USUARIO=asistencia; SERVICIO=asistencia; COPIAS=/var/backups/asistencia
ORIGEN="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
paso() { printf '\n== %s\n' "$*"; }
falla() { printf '\nNo se pudo completar: %s\n' "$*" >&2; exit 1; }
trap 'printf "\nSe detuvo en la línea %s. Copia este mensaje y pide ayuda.\n" "$LINENO" >&2' ERR

[ "$(id -u)" = 0 ] || falla "ejecútalo con sudo: sudo bash $0"
[ "$ORIGEN" != "$APP" ] || falla "ejecútalo desde la carpeta descomprimida, no desde $APP"
[ -f "$ORIGEN/backend/dist/main.js" ] || falla "falta compilar. Ejecuta antes, sin sudo: bash compilar.sh"

paso "Revisando el servidor"
export DEBIAN_FRONTEND=noninteractive
FALTAN=()
python3 -c 'import ensurepip, venv' 2>/dev/null || FALTAN+=(python3-venv)
command -v openssl >/dev/null || FALTAN+=(openssl)
command -v curl >/dev/null || FALTAN+=(curl)
buscar_node() { local n; for n in /usr/bin/node /usr/local/bin/node; do [ -x "$n" ] && [ "$("$n" -p 'process.versions.node.split(".")[0]')" -ge 22 ] && { echo "$n"; return 0; }; done; return 1; }
NODE="$(buscar_node || true)"
if [ -z "$NODE" ]; then
  for n in /usr/bin/node /usr/local/bin/node; do [ ! -x "$n" ] || falla "este servidor tiene Node.js $("$n" -v) y se necesita 22 o superior. No lo cambio porque otras apps pueden usarlo"; done
  FALTAN+=(nodejs npm)
fi
if [ ${#FALTAN[@]} -gt 0 ]; then echo "Instalando: ${FALTAN[*]}"; apt-get update -qq; apt-get install -y -qq "${FALTAN[@]}" >/dev/null; fi
[ -n "$NODE" ] || NODE="$(buscar_node)" || falla "Ubuntu no ofrece Node.js 22 o superior"
command -v npm >/dev/null || falla "falta npm. Instálalo con: sudo apt install npm"
echo "Node.js $("$NODE" -v)"
id postgres >/dev/null 2>&1 && command -v psql >/dev/null || falla "PostgreSQL no está instalado directamente en este servidor"
PGPUERTO="$(cd / && runuser -u postgres -- psql -XAtc 'show port' 2>/dev/null)" || falla "PostgreSQL no responde. Revisa: systemctl status postgresql"
echo "PostgreSQL en el puerto $PGPUERTO"
command -v pg_dump >/dev/null || falla "falta pg_dump (paquete postgresql-client)"

NUEVA=si; [ ! -f "$APP/.env" ] || NUEVA=no
if [ "$NUEVA" = si ]; then
  # .instalando: una instalacion que quedo a medias se puede repetir
  if [ ! -f "$APP/.instalando" ] && [ "$(cd / && runuser -u postgres -- psql -XAtc "select count(*) from pg_database where datname='asistencia'")" != 0 ]; then
    falla "ya existe una base «asistencia» en este servidor, pero no la instalación en $APP. No la toco: revisa de quién es"
  fi
  read -rp "IP del huellero [192.168.1.201]: " HUELLERO; HUELLERO="${HUELLERO:-192.168.1.201}"
  [[ "$HUELLERO" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || falla "esa IP no es válida"
  PRIMERO="$(TZ=America/Lima date +%Y-%m-01)"
  read -rp "Traer marcaciones desde (AAAA-MM-DD) [$PRIMERO]: " DESDE; DESDE="${DESDE:-$PRIMERO}"
  [[ "$DESDE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && date -d "$DESDE" >/dev/null 2>&1 || falla "esa fecha no es válida"
  read -rp "Puerto de la página [3200]: " PUERTO; PUERTO="${PUERTO:-3200}"
  [[ "$PUERTO" =~ ^[0-9]{4,5}$ ]] || falla "ese puerto no es válido"
  [ -z "$(ss -Hltn "sport = :$PUERTO")" ] || falla "el puerto $PUERTO ya lo usa otra aplicación. Repite y elige otro, por ejemplo 3210"
  CLAVE_APP="$(openssl rand -hex 24)"
else
  echo "Ya está instalado: se actualiza y se conservan los datos."
  PUERTO="$(sed -n 's/^PUERTO=//p' "$APP/.env")"; HUELLERO="$(sed -n 's/^HUELLERO_IP=//p' "$APP/.env")"; CLAVE_APP=""; DESDE=""
  install -d -m 700 -o postgres -g postgres "$COPIAS"
  (cd / && runuser -u postgres -- pg_dump -p "$PGPUERTO" -Fc -Z 9 -f "$COPIAS/antes_de_actualizar_$(date +%Y%m%d_%H%M%S).dump" asistencia); echo "Respaldo previo hecho en $COPIAS"
  systemctl stop "$SERVICIO" 2>/dev/null || true
fi

paso "Copiando el sistema a $APP"
id "$USUARIO" >/dev/null 2>&1 || useradd --system --home-dir "$APP" --no-create-home --shell /usr/sbin/nologin "$USUARIO"
install -d -m 755 "$APP"; [ "$NUEVA" = no ] || touch "$APP/.instalando"
for d in backend recolector sql; do rm -rf "${APP:?}/$d.nuevo"; cp -a --no-preserve=ownership "$ORIGEN/$d" "$APP/$d.nuevo"; done
rm -rf "$APP/backend.nuevo/node_modules"
(cd "$APP/backend.nuevo" && PATH="$(dirname "$NODE"):$PATH" npm ci --omit=dev --no-audit --no-fund --loglevel=error)
for d in backend recolector sql; do rm -rf "${APP:?}/$d"; mv "$APP/$d.nuevo" "$APP/$d"; done
cp "$ORIGEN/README.md" "$APP/"
chown -R root:root "$APP/backend" "$APP/recolector" "$APP/sql"; chmod -R u=rwX,go=rX "$APP/backend" "$APP/recolector" "$APP/sql"
[ -x "$APP/venv/bin/python" ] && "$APP/venv/bin/python" -c '' 2>/dev/null || { rm -rf "$APP/venv"; python3 -m venv "$APP/venv"; }
"$APP/venv/bin/python" -m pip install -q --disable-pip-version-check -r "$APP/recolector/requirements.txt"
"$APP/venv/bin/python" -c 'import zk' || falla "no se pudo cargar la librería del huellero"

paso "Base de datos y accesos"
(cd "$APP/backend" && runuser -u postgres -- env PGPUERTO="$PGPUERTO" CLAVE_APP="$CLAVE_APP" DESDE="$DESDE" "$NODE" scripts/servidor.js)
if [ "$NUEVA" = si ]; then
  install -m 640 -o root -g "$USUARIO" /dev/null "$APP/.env"
  cat > "$APP/.env" <<FIN
# Contiene claves: no lo compartas ni lo subas a GitHub
DATABASE_URL=postgresql://asistencia_app:$CLAVE_APP@127.0.0.1:$PGPUERTO/asistencia
JWT_SECRETO=$(openssl rand -hex 48)

HOST=0.0.0.0
PUERTO=$PUERTO
HTTPS=no
DETRAS_DE_PROXY=no

HUELLERO_IP=$HUELLERO
HUELLERO_PUERTO=4370
HUELLERO_CLAVE=0
HUELLERO_NOMBRE=PRINCIPAL
# Horas de lectura automatica, fuera de las horas de marcacion
SYNC_HORAS=09:30,15:30,19:00
PYTHON=$APP/venv/bin/python
FIN
  rm -f "$APP/.instalando"
fi

paso "Servicio y respaldo diario"
cat > "/etc/systemd/system/$SERVICIO.service" <<FIN
[Unit]
Description=Sistema de Asistencia - UGEL Chincha
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=$USUARIO
Group=$USUARIO
WorkingDirectory=$APP/backend
ExecStart=$NODE dist/main.js
Environment=NODE_ENV=production PYTHONDONTWRITEBYTECODE=1
Restart=always
RestartSec=5
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
CapabilityBoundingSet=

[Install]
WantedBy=multi-user.target
FIN
install -d -m 700 -o postgres -g postgres "$COPIAS"
cat > "/etc/systemd/system/$SERVICIO-respaldo.service" <<FIN
[Unit]
Description=Respaldo diario del Sistema de Asistencia
After=postgresql.service

[Service]
Type=oneshot
User=postgres
WorkingDirectory=/
ExecStart=/bin/sh -c 'f=$COPIAS/asistencia_\$\$(date +%%Y%%m%%d).dump; pg_dump -p $PGPUERTO -Fc -Z 9 -f "\$\$f.tmp" asistencia && mv "\$\$f.tmp" "\$\$f" && find $COPIAS -name "*.dump" -mtime +30 -delete'
FIN
cat > "/etc/systemd/system/$SERVICIO-respaldo.timer" <<FIN
[Unit]
Description=Respaldo diario del Sistema de Asistencia a las 20:00

[Timer]
OnCalendar=*-*-* 20:00:00 America/Lima
Persistent=true

[Install]
WantedBy=timers.target
FIN
systemctl daemon-reload
systemctl enable -q "$SERVICIO.service" "$SERVICIO-respaldo.timer"
systemctl restart "$SERVICIO.service"; systemctl start "$SERVICIO-respaldo.timer"

LISTO=no; for _ in $(seq 20); do curl -fsS -o /dev/null "http://127.0.0.1:$PUERTO/api/consulta/estado" 2>/dev/null && { LISTO=si; break; }; sleep 1; done
[ "$LISTO" = si ] || { journalctl -u "$SERVICIO" -n 20 --no-pager; falla "el sistema no arrancó. Arriba está el motivo"; }

# Direccion de este servidor en la red del huellero
IP="$(ip -4 route get "$HUELLERO" 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
DEV="$(ip -4 route get "$HUELLERO" 2>/dev/null | sed -n 's/.* dev \([^ ]*\).*/\1/p')"
RED="$( [ -z "$DEV" ] || ip -4 route show dev "$DEV" scope link proto kernel 2>/dev/null | awk 'NR==1{print $1}')"
CORTAFUEGOS="$(ufw status 2>/dev/null || true)"
if [[ "$CORTAFUEGOS" == "Status: active"* ]] && [ -n "$RED" ]; then
  ufw allow from "$RED" to any port "$PUERTO" proto tcp comment 'Asistencia' >/dev/null; echo "Cortafuegos: puerto $PUERTO abierto solo para la red $RED"
fi
paso "Huellero"
if timeout 5 bash -c "exec 3<>/dev/tcp/$HUELLERO/4370" 2>/dev/null; then echo "El huellero $HUELLERO responde."; else echo "AVISO: el huellero $HUELLERO no responde desde este servidor. Revisa la red antes de sincronizar."; fi

cat <<FIN

LISTO. El sistema ya está encendido y arrancará solo con el servidor.
  Sistema:               http://${IP:-IP-DEL-SERVIDOR}:$PUERTO/
  Enlace del personal:   http://${IP:-IP-DEL-SERVIDOR}:$PUERTO/mi-asistencia/
FIN
