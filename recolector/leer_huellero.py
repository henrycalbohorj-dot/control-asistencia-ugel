"""Lee el huellero ZKTeco y entrega los datos en JSON (una linea por bloque) al sistema web.

SOLO LECTURA: no borra marcaciones, no cambia la hora y no toca usuarios.
No entrega huellas ni rostros. La clave numerica de cada usuario va solo al sistema, que la guarda cifrada.
Lo ejecuta el sistema; no hace falta correrlo a mano.
"""
import json
import os

import sys
from datetime import timedelta
from struct import pack, unpack

from zk import const

from equipo import conectar, pedido, soltar


def enviar(tipo, **datos):
    sys.stdout.write(json.dumps({"t": tipo, **datos}) + "\n")
    sys.stdout.flush()


BLOQUE = 0xFFC0  # el mismo tamano y las mismas posiciones que usa la lectura completa


def tamano(total, cuantas):
    """Segun el modelo, cada marcacion ocupa 40, 16 u 8 bytes"""
    return next((r for r in (40, 16, 8) if (total - 4) % r == 0 and abs((total - 4) // r - cuantas) <= 50), None)


def registro(conn, b, tam, por_uid):
    if tam == 40:
        _, codigo, estado, hora, tipo, _ = unpack("<H24sB4sB8s", b)
        codigo = codigo.split(b"\x00")[0].decode("ascii", "replace")
    elif tam == 16:
        codigo, hora, estado, tipo, _, _ = unpack("<I4sBB2sI", b)
    else:
        uid, estado, hora, tipo = unpack("<HB4sB", b)
        codigo = por_uid.get(uid, uid)
    return [str(codigo), str(conn._ZK__decode_time(hora)), estado, tipo]


def ultimas(conn, desde, ahora, por_uid):
    """Lee solo los ultimos bloques del registro. Devuelve (filas, None) o (None, motivo)."""
    try:
        conn._ZK__sock.settimeout(8)  # si el equipo no la admite, no esperar de mas
        r = conn._ZK__send_command(1503, pack("<bhii", 1, const.CMD_ATTLOG_RRQ, 0, 0), 1024)
        if not r.get("status"):
            return None, "el equipo no acepto la consulta"
        if r["code"] == const.CMD_DATA:
            return None, "el registro es muy corto"
        total = unpack("I", conn._ZK__data[1:5])[0]
        tam = tamano(total, conn.records)
        if not tam:
            return None, f"tamano inesperado ({total} bytes para {conn.records} marcas)"
        ini, datos = ((total - 1) // BLOQUE) * BLOQUE, b""
        while True:
            revisar()
            pedir = min(BLOQUE, total - ini)
            b = conn._ZK__read_chunk(ini, pedir)
            if b is None or len(b) != pedir:
                return None, f"bloque {ini} incompleto ({0 if b is None else len(b)} de {pedir})"
            if ini and len(b) >= 4 and unpack("<I", b[:4])[0] == total - 4:
                return None, "el equipo siempre entrega el inicio del registro"
            datos = b + datos
            salto = (4 - ini) % tam if ini else 4
            filas = [registro(conn, datos[k:k + tam], tam, por_uid) for k in range(salto, len(datos) - tam + 1, tam)]
            malo = next((f for f in filas if not f[0].isdigit()), None)
            if malo:
                return None, f"registro ilegible en el bloque {ini}"
            if filas and filas[-1][1] < str(ahora - timedelta(days=20)):
                return None, f"el final del registro es antiguo ({filas[-1][1][:10]})"
            if ini == 0 or (filas and filas[0][1] < desde):
                return [f for f in filas if f[1] >= desde], None
            ini -= BLOQUE
    except Exception as e:
        return None, f"{type(e).__name__}: {e}"
    finally:
        conn._ZK__sock.settimeout(30)
        try:
            conn.free_data()
        except Exception:
            pass


class Parar(BaseException):
    """El sistema necesita el equipo para registrar a alguien: se suelta y luego se vuelve a leer"""


def revisar():
    if pedido("ARCHIVO_PARAR"):
        raise Parar()


def con_avance(conn):
    """Informa cuanto falta mientras se lee el registro completo"""
    leer, e = conn._ZK__read_chunk, {"total": 0}

    def bloque(ini, tam):
        revisar()
        if ini == 0:
            e["total"] = unpack("I", conn._ZK__data[1:5])[0]
        b = leer(ini, tam)
        if e["total"] >= conn.records * 8:  # la lista de usuarios tambien pasa por aqui, y no cuenta
            enviar("avance", hecho=ini + tam, total=e["total"])
        return b

    conn._ZK__read_chunk = bloque
    return conn


def main():
    desde = os.environ.get("LEER_DESDE")
    conn = conectar()
    try:
        hora = conn.get_time()
        conn.read_sizes()
        enviar("equipo", hora=str(hora), reportadas=conn.records, capacidad=conn.rec_cap)
        revisar()
        usuarios = conn.get_users()
        enviar("usuarios", filas=[[u.user_id, u.name.strip(), u.uid, bool(u.password), u.password if u.password.isdigit() else None] for u in usuarios])
        filas, motivo = ultimas(conn, desde, hora, {u.uid: u.user_id for u in usuarios}) if desde else (None, None)
        parcial = filas is not None
        if not parcial and os.environ.get("SOLO_RAPIDA"):
            raise RuntimeError(f"Lectura rapida no disponible: {motivo}")
        if not parcial:
            if desde:  # la lectura rapida no fue posible: conexion limpia y lectura completa
                soltar(conn)
                conn = conectar()
                conn.read_sizes()
            filas = [[m.user_id, str(m.timestamp), m.status, m.punch] for m in con_avance(conn).get_attendance()]
    finally:
        soltar(conn)
    for i in range(0, len(filas), 2000):
        enviar("marcas", filas=filas[i:i + 2000])
    enviar("fin", leidas=len(filas), parcial=parcial, motivo=motivo)


if __name__ == "__main__":
    try:
        main()
    except Parar:
        print("INTERRUMPIDA", file=sys.stderr)
        sys.exit(3)
    except Exception as error:
        print("Clave de comunicacion incorrecta" if "Unauthenticated" in str(error) else error, file=sys.stderr)
        sys.exit(1)
