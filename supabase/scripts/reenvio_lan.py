#!/usr/bin/env python3
"""DR-35 · Reenvío TEMPORAL de un puerto de Staging (127.0.0.1) a la interfaz de red local, para probar con un dispositivo
físico. Solo biblioteca estándar. Lo arranca y lo detiene staging_dispositivo.sh; no usar directamente.

  reenvio_lan.py --escucha 192.168.1.20 --puerto 55321 [--destino-puerto 55321] [--cliente 192.168.1.35] [--minutos 120]

- Escucha SOLO en la IP indicada (nunca 0.0.0.0) y reenvía a 127.0.0.1:<destino-puerto>.
- --cliente: si se indica, rechaza cualquier conexión que no venga de esa IP (el teléfono autorizado).
- --minutos: caducidad; al vencer se cierra solo (por defecto 120, máximo 480).
"""
import argparse
import asyncio
import ipaddress
import signal
import sys
import time


def args():
    p = argparse.ArgumentParser()
    p.add_argument("--escucha", required=True)
    p.add_argument("--puerto", type=int, required=True)
    p.add_argument("--destino-puerto", type=int)
    p.add_argument("--cliente")
    p.add_argument("--minutos", type=int, default=120)
    a = p.parse_args()
    ip = ipaddress.ip_address(a.escucha)
    if ip.is_unspecified or ip.is_loopback or not ip.is_private:
        sys.exit("ABORTADO: --escucha debe ser una IP privada concreta de la red local (no 0.0.0.0, no 127.0.0.1, no pública)")
    if a.cliente and not ipaddress.ip_address(a.cliente).is_private:
        sys.exit("ABORTADO: --cliente debe ser una IP privada")
    if not 1 <= a.minutos <= 480:
        sys.exit("ABORTADO: --minutos entre 1 y 480")
    a.destino_puerto = a.destino_puerto or a.puerto
    return a


async def tubo(r, w):
    try:
        while data := await r.read(65536):
            w.write(data)
            await w.drain()
    except (ConnectionError, asyncio.CancelledError):
        pass
    finally:
        try:
            w.close()
        except Exception:
            pass


async def main():
    a = args()

    async def atender(r, w):
        origen = w.get_extra_info("peername")[0]
        if a.cliente and origen != a.cliente:
            print(f"{time.strftime('%H:%M:%S')} rechazada {origen}", flush=True)
            w.close()
            return
        try:
            dr, dw = await asyncio.open_connection("127.0.0.1", a.destino_puerto)
        except OSError:
            w.close()
            return
        await asyncio.gather(tubo(r, dw), tubo(dr, w))

    srv = await asyncio.start_server(atender, a.escucha, a.puerto)
    print(f"Reenvío activo {a.escucha}:{a.puerto} → 127.0.0.1:{a.destino_puerto}"
          f"{' solo desde ' + a.cliente if a.cliente else ''} · caduca en {a.minutos} min", flush=True)
    fin = asyncio.get_running_loop().create_future()
    for s in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(s, lambda: fin.done() or fin.set_result(None))
    try:
        await asyncio.wait_for(fin, timeout=a.minutos * 60)
    except asyncio.TimeoutError:
        print("Caducado: reenvío cerrado", flush=True)
    srv.close()
    await srv.wait_closed()


if __name__ == "__main__":
    asyncio.run(main())
