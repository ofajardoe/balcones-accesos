# Programa puente

Corre en el portátil del edificio. Recibe órdenes de la app web por WebSocket
en `ws://127.0.0.1:8765` y habla con los lectores (serial RS485) y las
controladoras (TCP en el Wi-Fi).

**Hoy solo existe el modo simulador.** Los drivers reales se escriben en las
fases 2 y 3, después de capturar el tráfico de los programas originales.

## Seguridad

- Escucha solo en `127.0.0.1`: ningún otro equipo de la red puede conectarse.
- Solo acepta conexiones desde la app en `https://ofajardoe.github.io`
  (con `--desarrollo`, también desde `localhost:5173`).
- La primera vez pide un **código de emparejamiento** de 6 dígitos que muestra
  su ventana. Tras 5 códigos incorrectos genera uno nuevo.
- Lista cerrada de órdenes, **sin ninguna de "borrar todo"**. Las bajas son de un
  User ID a la vez.
- En modo real solo escribe en los User ID de `escrituras_permitidas`
  (en las fases 1 a 3, solo TEST3).
- Guarda una bitácora local de cada orden (JSONL por día).

## Usarlo con el simulador

Requiere Python 3.12 o más reciente.

```bash
cd bridge
python -m venv .venv
.venv/bin/pip install -e .          # en Windows: .venv\Scripts\pip install -e .
.venv/bin/python -m puente --simulador
```

Luego en la app: **Puente → Conectar**, y escribir el código que muestra la
ventana. Chrome y Edge piden la primera vez permiso para "acceder a
dispositivos de la red local": hay que permitirlo.

Opciones del simulador: `--retardo 0.4` (segundos por operación) y
`--fallos 0.1` (probabilidad de fallo, para probar cómo responde la app).
`python -m puente --olvidar` desempareja todas las apps.

## Configuración

`config.local.json` (junto a este README, **nunca se sube**) tiene los datos
reales: device_id de los lectores, serie e IP de las controladoras, puerto
serial y `escrituras_permitidas`. Tiene la misma forma que
`config.ejemplo.json`. Si no existe, se usa el de ejemplo.

## Órdenes

| Orden | Parámetros |
| --- | --- |
| `puente.estado` | — |
| `lector.info` / `lector.usuarios` | `lector` |
| `lector.enrolar` | `lector`, `user_id`, `huellas` (0–2), `tarjeta` |
| `lector.copiar` | `origen`, `destinos` (lista), `user_id` |
| `lector.borrar` | `lector`, `user_id` |
| `control.estado` / `control.titulares` | `controladora` (serie) |
| `control.agregar_titular` | `controladora`, `user_id`, `puertas` (1–4), `horario` |
| `control.borrar_titular` | `controladora`, `user_id` |
| `control.eventos` | `controladora`, `desde` (ISO, opcional) |
| `control.hora` | `controladora` (pone la hora del portátil) |

## Pruebas

```bash
.venv/bin/pip install -e ".[pruebas]"
.venv/bin/python -m pytest
```
