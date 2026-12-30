"""Conexion con el huellero, comun a la lectura y al registro de usuarios.

El equipo atiende una conexion a la vez y rechaza a ratos la siguiente si llega
enseguida: por eso se abre una sola y se reintenta con pausas.
"""
import os
import time

from zk import ZK


def conectar(espera=30):
    ip, puerto = os.environ["HUELLERO_IP"], int(os.environ.get("HUELLERO_PUERTO") or 4370)
    clave = int(os.environ.get("HUELLERO_CLAVE") or 0)
    for pausa in (1, 2, 3, 4, None):
        zk = ZK(ip, port=puerto, timeout=8, password=clave, ommit_ping=True)
        zk.helper.test_tcp = lambda: 0  # la libreria abre otra conexion solo para probar
        try:
            zk.connect()
            zk._ZK__sock.settimeout(espera)
            return zk
        except Exception as e:
            try:
                zk._ZK__sock.close()
            except Exception:
                pass
            if "Unauthenticated" in str(e):
                raise
            if pausa is None:
                raise RuntimeError(f"El huellero no responde en {ip}. Revisa que esté encendido, en la misma red y que nadie esté usando su menú") from None
            time.sleep(pausa)


def soltar(conn):
    try:
        conn.disconnect()
    except Exception:
        try:
            conn._ZK__sock.close()
        except Exception:
            pass


def pedido(variable):
    """El sistema pide parar creando un archivo"""
    return bool(os.environ.get(variable)) and os.path.exists(os.environ[variable])
