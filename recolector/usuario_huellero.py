"""Crea o quita usuarios en el huellero y registra huellas. Lo ejecuta el sistema web.

Recibe la orden en JSON por la entrada estandar. No lee ni guarda huellas:
la huella se captura y se queda en el equipo. Nunca borra marcaciones.
"""
import json
import socket
import sys
import time
import unicodedata
from struct import pack, unpack

from zk import const

from equipo import conectar, pedido, soltar


def enviar(**d):
    sys.stdout.write(json.dumps(d) + "\n")
    sys.stdout.flush()


def ascii_(t):
    return unicodedata.normalize("NFD", t).encode("ascii", "ignore").decode()[:23]


def buscar(conn, codigo):
    return next((u for u in conn.get_users() if u.user_id == codigo), None)


def crear(conn, o):
    usuarios = conn.get_users()
    previo = next((u for u in usuarios if u.user_id == o["codigo"]), None)
    # Si ya existe se conserva su numero interno, privilegio y tarjeta: asi no pierde sus huellas
    uid = previo.uid if previo else max([u.uid for u in usuarios] + [0]) + 1
    if uid > 65000:
        raise RuntimeError("El huellero no admite mas usuarios")
    clave = "" if o.get("sin_clave") else o.get("clave") or (previo.password if previo else "")
    conn.set_user(uid=uid, name=ascii_(o["nombre"]), privilege=previo.privilege if previo else 0,
                  password=clave, group_id=previo.group_id if previo else "", user_id=o["codigo"], card=previo.card if previo else 0)
    despues = conn.get_users()
    if len(despues) != len(usuarios) + (0 if previo else 1) or not any(u.user_id == o["codigo"] and u.uid == uid for u in despues):
        raise RuntimeError("El huellero no confirmo el registro. Revisa el usuario en el equipo")
    if bool(next(u for u in despues if u.uid == uid).password) != bool(clave):
        raise RuntimeError("El huellero no guardo el cambio de clave. Intentalo de nuevo")
    enviar(t="usuario", uid=uid, con_clave=bool(clave), existia=bool(previo))
    # La clave queda en un solo codigo. A los demas se les quita, pero conservan sus huellas
    for u in despues:
        if u.user_id in (o.get("quitar_clave_de") or []) and u.user_id != o["codigo"] and u.password:
            conn.set_user(uid=u.uid, name=u.name, privilege=u.privilege, password="", group_id=u.group_id, user_id=u.user_id, card=u.card)
            if any(x.uid == u.uid and x.password for x in conn.get_users()):
                raise RuntimeError(f"La clave ya funciona con el codigo {o['codigo']}, pero no se pudo quitar la del codigo {u.user_id}")
            enviar(t="sin_clave", codigo=u.user_id)


def sin_error(f, *a):
    try:
        return f(*a)
    except Exception:
        return None


def capturar(conn, u, dedo):
    """Pide el dedo y sigue los avisos del equipo uno por uno, aunque lleguen juntos o partidos"""
    for _ in range(3):
        sin_error(conn.cancel_capture)
        if conn._ZK__send_command(const.CMD_STARTENROLL, pack("<24sbb", u.user_id.encode(), dedo, 1)).get("status"):
            break
        time.sleep(1)
    else:
        return "RECHAZADO"
    enviar(t="esperando")
    s, buf, tomas, fin = conn._ZK__sock, b"", 0, None
    s.settimeout(1)
    limite = time.time() + 60
    while fin is None:
        if pedido("ARCHIVO_CANCELAR"):
            fin = "CANCELADO"
        elif time.time() > limite:
            fin = "TIEMPO"
        else:
            try:
                nuevo = s.recv(2048)
            except socket.timeout:
                continue
            if not nuevo:
                raise ConnectionError("Se cortó la conexión con el huellero")
            buf += nuevo
        while fin is None and len(buf) >= 8:
            if buf[:4] != b"\x50\x50\x82\x7d":
                buf = buf[1:]
                continue
            largo = unpack("<I", buf[4:8])[0]
            if len(buf) < 8 + largo:
                break
            paquete, buf = buf[8:8 + largo], buf[8 + largo:]
            orden, _, aviso, _ = unpack("<4H", paquete[:8])
            if orden != const.CMD_REG_EVENT:
                continue
            conn._ZK__ack_ok()
            v = unpack("<H", paquete[8:10].ljust(2, b"\0"))[0]
            if v == 0x64:  # una lectura buena del dedo
                tomas += 1
                limite = time.time() + 40
                enviar(t="toma", n=min(tomas, 3))
            elif v in (4, 6):
                fin = "FALLO"
            elif v == 5 and tomas >= 3:
                fin = "REPETIDA"
            elif v == 0 and (tomas >= 3 or aviso == const.EF_ENROLLFINGER):
                fin = "OK" if tomas >= 3 else "FALLO"
    s.settimeout(3)
    for f, a in ((conn.reg_event, (0,)), (conn.cancel_capture, ()), (conn.verify_user, ())):  # deja el equipo listo para marcar
        sin_error(f, *a)
    s.settimeout(30)
    return fin


MOTIVOS = {
    "RECHAZADO": "El huellero no abrió la pantalla para poner el dedo. Lo más probable es que ese dedo ya esté registrado: pídele que marque para comprobarlo",
    "REPETIDA": "Esa huella ya está registrada en el huellero, con esta u otra persona. Prueba con otro dedo",
    "TIEMPO": "Se acabó el tiempo sin que se completaran las 3 lecturas. Inténtalo de nuevo",
    "FALLO": "Las lecturas del dedo no coincidieron. Limpia el dedo y el lector, e inténtalo de nuevo",
    "CANCELADO": "CANCELADO",
}


def huella(conn, o):
    u = buscar(conn, o["codigo"])
    if u and o.get("solo_nuevo"):  # recien se crea su ficha, pero ya usaba el equipo: no se toca su huella
        return enviar(t="usuario", uid=u.uid, con_clave=bool(u.password), existia=True)
    if not u:  # si aun no esta en el equipo, se envia en el mismo paso
        crear(conn, o)
        u = buscar(conn, o["codigo"])
    dedo = int(o["dedo"])
    if o.get("reemplazar"):
        sin_error(lambda: conn.delete_user_template(uid=u.uid, temp_id=dedo))
        sin_error(conn.refresh_data)
    conn.read_sizes()
    antes, fin = conn.fingers, capturar(conn, u, dedo)
    if fin == "RECHAZADO":
        enviar(t="rechazado")
        raise RuntimeError(MOTIVOS[fin])
    if fin != "OK" and fin != "CANCELADO":
        # Se comprueba contando huellas, sin descargar ninguna: a veces se guardo aunque el aviso final no llegue
        soltar(conn)
        time.sleep(1)
        otra = conectar()
        try:
            otra.read_sizes()
            if otra.fingers > antes:
                fin = "OK"
        finally:
            soltar(otra)
    if fin != "OK":
        raise RuntimeError(MOTIVOS[fin])
    enviar(t="huella")


def quitar(conn, o):
    u = buscar(conn, o["codigo"])
    if u:
        conn.delete_user(uid=u.uid)
        if buscar(conn, o["codigo"]):
            raise RuntimeError("El huellero no confirmo la eliminacion")
    enviar(t="quitado")


def main():
    o = json.loads(sys.stdin.read())
    conn = conectar()
    try:
        {"crear": crear, "huella": huella, "quitar": quitar}[o["accion"]](conn, o)
    finally:
        soltar(conn)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("Clave de comunicacion incorrecta" if "Unauthenticated" in str(error) else error, file=sys.stderr)
        sys.exit(1)
