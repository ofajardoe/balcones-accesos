"""Pruebas del puente con el simulador, a través del WebSocket real."""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus

from puente import simulador
from puente.bitacora import Bitacora
from puente.emparejamiento import INTENTOS_MAX, Emparejamiento
from puente.ordenes import Contexto, Ordenes
from puente.servidor import Puente

ORIGEN = "https://ofajardoe.github.io"
LECTORES = [1, 2, 3, 4, 5, 9, 10, 11]
SERIES = ["SIM-A", "SIM-B"]


@asynccontextmanager
async def puente_de_prueba(tmp_path: Path, modo: str = "simulador", permitidos: tuple[int, ...] = ()):
    ls, cs = simulador.crear(LECTORES, SERIES, retardo=0, sembrar=False)
    codigos: list[str] = []
    emp = Emparejamiento(tmp_path / "tokens.json", codigos.append)
    ordenes = Ordenes(Contexto(ls, cs, modo, lambda u: u in permitidos))
    puente = Puente(ordenes, emp, Bitacora(tmp_path / "bitacora"), [ORIGEN], modo)
    servidor = await puente.iniciar(0)
    puerto = next(iter(servidor.sockets)).getsockname()[1]
    try:
        yield f"ws://127.0.0.1:{puerto}", emp, ls, cs
    finally:
        servidor.close()
        await servidor.wait_closed()


class Cliente:
    def __init__(self, ws):
        self.ws = ws
        self.n = 0

    async def pedir(self, orden: str, **params) -> dict:
        self.n += 1
        await self.ws.send(json.dumps({"id": self.n, "orden": orden, "params": params}))
        while True:
            r = json.loads(await self.ws.recv())
            if r.get("id") == self.n:
                return r


@asynccontextmanager
async def cliente(url: str, emp: Emparejamiento | None = None):
    async with connect(url, origin=ORIGEN) as ws:
        hola = json.loads(await ws.recv())
        assert hola["tipo"] == "hola"
        c = Cliente(ws)
        if emp is not None:
            r = await c.pedir("emparejar", codigo=emp.codigo)
            assert r["ok"], r
        yield c


def correr(coro):
    return asyncio.run(coro)


# ---------- seguridad ----------

def test_rechaza_otro_origen(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, *_):
            with pytest.raises(InvalidStatus):
                async with connect(url, origin="https://sitio-malo.example"):
                    pass
            with pytest.raises(InvalidStatus):
                async with connect(url):  # sin Origin (no es un navegador en la app)
                    pass
    correr(prueba())


def test_exige_emparejar(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, *_):
            async with cliente(url) as c:
                r = await c.pedir("puente.estado")
                assert not r["ok"] and r["error"]["codigo"] == "no_autenticado"
    correr(prueba())


def test_emparejar_y_reconectar_con_token(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, *_):
            primer_codigo = emp.codigo
            async with cliente(url) as c:
                r = await c.pedir("emparejar", codigo=primer_codigo)
                token = r["resultado"]["token"]
            assert emp.codigo != primer_codigo  # el código se usa una sola vez
            async with cliente(url) as c:
                assert (await c.pedir("autenticar", token=token))["ok"]
                assert (await c.pedir("puente.estado"))["ok"]
            async with cliente(url) as c:
                r = await c.pedir("autenticar", token="inventado")
                assert r["error"]["codigo"] == "token_invalido"
    correr(prueba())


def test_codigo_cambia_tras_intentos_fallidos(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, *_):
            original = emp.codigo
            async with cliente(url) as c:
                for _ in range(INTENTOS_MAX):
                    r = await c.pedir("emparejar", codigo="no-es")
                    assert r["error"]["codigo"] == "codigo_incorrecto"
            assert emp.codigo != original
    correr(prueba())


def test_no_existen_ordenes_de_borrar_todo(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, *_):
            async with cliente(url, emp) as c:
                estado = (await c.pedir("puente.estado"))["resultado"]
                prohibidas = ("borrar_todo", "clear", "init", "formatear")
                assert not any(p in o.lower() for o in estado["ordenes"] for p in prohibidas)
                for orden in ("lector.borrar_todo", "control.ClearAllCard", "lector.init"):
                    r = await c.pedir(orden)
                    assert r["error"]["codigo"] == "orden_desconocida"
    correr(prueba())


def test_valida_parametros(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, *_):
            async with cliente(url, emp) as c:
                casos = [
                    ("lector.info", {"lector": 7}, "aparato_desconocido"),
                    ("lector.info", {"lector": "1"}, "parametros"),
                    ("lector.borrar", {"lector": 1}, "parametros"),
                    ("lector.borrar", {"lector": 1, "user_id": 0}, "parametros"),
                    ("lector.info", {"lector": 1, "extra": True}, "parametros"),
                    ("control.agregar_titular", {"controladora": "SIM-A", "user_id": 2011, "puertas": [5]}, "parametros"),
                    ("control.estado", {"controladora": "otra"}, "aparato_desconocido"),
                    ("lector.copiar", {"origen": 1, "destinos": [1], "user_id": 2011}, "parametros"),
                ]
                for orden, params, codigo in casos:
                    r = await c.pedir(orden, **params)
                    assert not r["ok"] and r["error"]["codigo"] == codigo, (orden, params, r)
    correr(prueba())


def test_modo_real_solo_escribe_user_ids_permitidos(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path, modo="real", permitidos=(9993,)) as (url, emp, *_):
            async with cliente(url, emp) as c:
                r = await c.pedir("control.agregar_titular", controladora="SIM-A", user_id=2011, puertas=[1])
                assert r["error"]["codigo"] == "escritura_bloqueada"
                r = await c.pedir("control.agregar_titular", controladora="SIM-A", user_id=9993, puertas=[1])
                assert r["ok"], r
                assert (await c.pedir("lector.info", lector=1))["ok"]  # leer siempre se permite
    correr(prueba())


# ---------- flujos con el simulador ----------

def test_alta_completa(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, *_):
            async with cliente(url, emp) as c:
                r = await c.pedir("lector.enrolar", lector=1, user_id=4022, huellas=2, tarjeta=True)
                assert r["ok"] and r["resultado"]["huellas"] == 2 and r["resultado"]["tarjeta"]
                r = await c.pedir("lector.copiar", origen=1, destinos=[2, 3, 4, 5, 9, 10, 11], user_id=4022)
                assert all(x["ok"] for x in r["resultado"]["resultados"])
                for d in LECTORES:
                    usuarios = (await c.pedir("lector.usuarios", lector=d))["resultado"]["usuarios"]
                    assert [u["user_id"] for u in usuarios] == [4022]
                for s in SERIES:
                    assert (await c.pedir("control.agregar_titular", controladora=s, user_id=4022, puertas=[2, 1]))["ok"]
                    titulares = (await c.pedir("control.titulares", controladora=s))["resultado"]["titulares"]
                    assert titulares == [{"user_id": 4022, "puertas": [1, 2], "horario": "siempre"}]
                r = await c.pedir("lector.enrolar", lector=1, user_id=4022)
                assert r["error"]["codigo"] == "ya_existe"
    correr(prueba())


def test_baja_y_copia_de_quien_no_existe(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, ls, cs):
            ls.sembrar({"user_id": 3011, "huellas": 1, "tarjeta": None}, [1, 2])
            cs.sembrar(3011, [1], ["SIM-A"])
            async with cliente(url, emp) as c:
                r = await c.pedir("control.borrar_titular", controladora="SIM-A", user_id=3011)
                assert r["resultado"]["existia"] is True
                r = await c.pedir("control.borrar_titular", controladora="SIM-B", user_id=3011)
                assert r["resultado"]["existia"] is False
                r = await c.pedir("lector.borrar", lector=1, user_id=3011)
                assert r["resultado"]["existia"] is True
                r = await c.pedir("lector.copiar", origen=1, destinos=[3], user_id=3011)
                assert r["ok"] and r["resultado"]["resultados"][0]["error"]["codigo"] == "no_encontrado"
                assert (await c.pedir("lector.info", lector=2))["resultado"]["usuarios"] == 1
    correr(prueba())


def test_eventos_y_hora(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, ls, cs):
            cs.sembrar(2011, [1, 2], SERIES)
            async with cliente(url, emp) as c:
                todos = (await c.pedir("control.eventos", controladora="SIM-A"))["resultado"]["eventos"]
                assert todos, "el simulador debe generar eventos de los últimos días"
                ultimo = todos[-1]["ocurrido_el"]
                nuevos = (await c.pedir("control.eventos", controladora="SIM-A", desde=ultimo))["resultado"]["eventos"]
                assert all(e["ocurrido_el"] > ultimo for e in nuevos)
                r = await c.pedir("control.hora", controladora="SIM-A")
                assert r["ok"]
                estado = (await c.pedir("control.estado", controladora="SIM-A"))["resultado"]
                assert estado["en_linea"] and len(estado["puertas"]) == 4
    correr(prueba())


def test_bitacora_registra_sin_secretos(tmp_path):
    async def prueba():
        async with puente_de_prueba(tmp_path) as (url, emp, *_):
            codigo = emp.codigo
            async with cliente(url) as c:
                token = (await c.pedir("emparejar", codigo=codigo))["resultado"]["token"]
                await c.pedir("lector.info", lector=1)
        texto = "".join(p.read_text() for p in (tmp_path / "bitacora").glob("*.jsonl"))
        assert '"orden": "lector.info"' in texto
        assert token not in texto and codigo not in texto
    correr(prueba())


def test_simulador_sembrado_tiene_desconfigurados():
    ls, cs = simulador.crear(LECTORES, SERIES, retardo=0)

    async def prueba():
        por_lector = [{u["user_id"] for u in await ls.usuarios(d)} for d in LECTORES]
        todos = set().union(*por_lector)
        incompletos = [u for u in todos if not all(u in s for s in por_lector)]
        assert len(todos) >= 12 and incompletos
    correr(prueba())
