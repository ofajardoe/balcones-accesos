# Fase 1 · Guía de capturas en el edificio

Objetivo: grabar lo que SAC 3000 y SAC 3601 envían y reciben, una acción a la
vez, para después descifrar los comandos. **Solo se hacen lecturas y pruebas
con TEST3.** SAC 3000 y SAC 3601 siguen siendo el plan B para cualquier alta
urgente.

> Esta guía es pública. Las IPs, series, nombre del Wi-Fi y User ID reales están
> en `bridge/config.local.json` y en tus notas privadas, no aquí.

## Antes de ir

**Llevar**
- [ ] Portátil Toshiba con SAC 3000 y SAC 3601 funcionando.
- [ ] **Wireshark** instalado en el Toshiba, con **Npcap**. Durante la instalación,
      marcar "Support raw 802.11 traffic" no hace falta; sí "Install Npcap".
- [ ] **Un adaptador USB‑RS485** (los de chip CH340 o FTDI sirven) y dos cables
      cortos con punta. Es para "escuchar" la línea de los lectores sin cortarla.
- [ ] Una memoria USB para sacar las capturas.
- [ ] Python en el Toshiba para `capturar_serial.py`
      (Python 3.8 o más reciente; en Windows 7 la última que instala es la 3.8).
      Instalar antes: `pip install pyserial`.
- [ ] Una copia de la carpeta `tools/fase1/` del repositorio.
- [ ] El User ID de TEST3 anotado.

**Respaldo (obligatorio antes de cada sesión de pruebas)**
1. Copiar la carpeta completa de `sac3601` a la memoria USB, con la fecha en el nombre.
2. En SAC 3601, anotar los conteos de cada lector (Get Information).
3. En SAC 3000, anotar cuántos titulares tiene cada controladora.

## Cómo escuchar la línea de los lectores

Los 8 lectores comparten una línea RS485 (dos hilos, A y B) que llega a la placa
serial de la recepción. RS485 permite que varios equipos escuchen la misma
línea, así que basta con **conectar el adaptador USB‑RS485 en paralelo**:

1. Identificar los bornes A (+) y B (−) de la línea en la placa de la recepción.
2. Conectar A del adaptador a A de la línea y B a B. **No desconectar nada.**
3. Enchufar el adaptador al portátil y mirar qué COM le asignó Windows
   (Administrador de dispositivos → Puertos).
4. Abrir una consola en la carpeta `tools/fase1` y ejecutar:
   ```
   python capturar_serial.py --puerto COM5 --salida ..\..\datos\capturas\prueba.jsonl
   ```
   Hacer Get Information en SAC 3601: deben aparecer líneas con bytes en
   hexadecimal. Si no aparece nada, invertir A y B. Si salen bytes sin sentido
   siempre distintos, revisar que los baudios sean 9600.

> El adaptador **solo escucha**: `capturar_serial.py` nunca escribe en el puerto.

### Si el PC ya usa un adaptador USB‑RS232 con conversor a RS485

Es el caso real del edificio: SAC 3601 habla con los lectores por un adaptador
USB‑serie (RS232) más un conversor RS485, y **no hay un segundo adaptador** para
escuchar en paralelo. Además RS485 es maestro‑esclavos: los lectores solo hablan
cuando SAC 3601 pregunta, así que un adaptador que solo escucha ve silencio si
SAC 3601 no está corriendo. En ese caso se captura el USB del propio adaptador:

1. Instalar **USBPcap** (usbpcap.desowin.org) y reiniciar. En Windows 7 hace falta
   la actualización KB4474419 (firmas SHA‑2) si el controlador no arranca.
   Comprobar con `sc query USBPcap` (debe decir `RUNNING`).
2. Abrir cmd **como administrador**: `cd "C:\Program Files\USBPcap"` y
   `USBPcapCMD.exe`. Elegir el filtro donde cuelga el adaptador (aparece como
   "USB‑to‑Serial Comm Port"), escribir el nombre del `.pcap` y hacer la acción.
   Parar con Ctrl+C.
3. Analizar con `python analizar.py usb captura.pcap`: muestra las tramas que
   envía el PC y las que contestan los lectores, y comprueba la suma de control.

Solo graba lo que pasa por ese puerto USB: no escribas contraseñas con un teclado
USB en el mismo concentrador mientras captura.

Alternativa sin adaptador: un monitor de puerto serial por software en el
Toshiba (por ejemplo, el par com0com + hub4com en modo "tee"). Es más
complicado de montar; usarlo solo si no hay cómo conectar el adaptador.

## Cómo capturar el tráfico de las controladoras

1. Conectar el Toshiba al Wi-Fi de las controladoras.
2. Abrir Wireshark, elegir la interfaz Wi-Fi y en **Capture filter** escribir
   (con la IP de la controladora que se va a probar):
   ```
   host 192.0.2.10 and tcp port 8000
   ```
3. Iniciar la captura **antes** de hacer la acción en SAC 3000, y detenerla
   cuando SAC 3000 muestre el resultado.
4. **File → Save As**, formato `pcapng`, en `datos\capturas\` con el nombre de la
   tabla de abajo.

## Escenarios: una acción por captura

Para cada escenario: iniciar captura → anotar la hora → hacer **solo esa
acción** → anotar lo que mostró el programa → detener → guardar con el nombre
indicado. Repetir los marcados con ★ dos veces (con unos minutos de diferencia):
comparar dos capturas de la misma acción muestra qué bytes cambian solos
(hora, contadores) y cuáles son el comando.

### Controladoras (SAC 3000, Wireshark)

| Archivo | Acción en SAC 3000 | ¿Cambia algo? |
| --- | --- | --- |
| `C1-estado.pcapng` ★ | Conectar y consultar estado de la controladora | No |
| `C2-titulares.pcapng` | Leer la lista de titulares | No |
| `C3-eventos.pcapng` ★ | Descargar eventos (**sin** borrarlos de la controladora) | No |
| `C4-hora-leer.pcapng` | Leer la hora | No |
| `C5-alta-TEST3.pcapng` | Dar de alta TEST3 con puertas 1 y 2 | Sí, solo TEST3 |
| `C6-alta-TEST3-puerta3.pcapng` | Cambiar TEST3 a solo la puerta 3 | Sí, solo TEST3 |
| `C7-baja-TEST3.pcapng` | Dar de baja TEST3 | Sí, solo TEST3 |
| `C8-hora-poner.pcapng` | Poner la hora del PC | Sí, la hora |

Después de C5 y antes de C7: probar que TEST3 abre la puerta 1 y que la 4 no.

### Lectores (SAC 3601, `capturar_serial.py`)

| Archivo | Acción en SAC 3601 | ¿Cambia algo? |
| --- | --- | --- |
| `L1-info-lector1.jsonl` ★ | Get Information del lector 1 | No |
| `L2-info-lector2.jsonl` | Get Information del lector 2 (para ver cómo cambia la dirección) | No |
| `L3-lista-lector1.jsonl` | Listar los usuarios del lector 1 | No |
| `L4-upload-TEST3.jsonl` ★ | Upload de TEST3 desde el lector 1 al PC | No |
| `L5-download-TEST3.jsonl` | Download de TEST3 del PC al lector 2 | Sí, solo TEST3 |
| `L6-borrar-TEST3-lector2.jsonl` | Borrar TEST3 del lector 2 | Sí, solo TEST3 |

Para L4 y L5, anotar si TEST3 tiene 1 o 2 huellas y tarjeta.

### Prohibido durante las pruebas

- Nada que diga **Clear All**, **Init**, **Format**, **Delete All** o "borrar
  eventos" en ningún programa.
- No tocar a ningún usuario que no sea TEST3.
- No cambiar la configuración de red ni la clave de las controladoras.

## Al terminar

1. Comprobar que los residentes siguen entrando (probar con 2 o 3 personas o mirar los eventos).
2. Repetir Get Information y comparar con los conteos anotados al inicio.
3. Copiar `datos\capturas\` a la memoria USB y luego al servidor, en
   `~/balcones-accesos/datos/capturas/`. **Nunca al repositorio.**

## Analizar las capturas (en el servidor)

```bash
cd tools/fase1
python analizar.py pcap ../../datos/capturas/C1-estado.pcapng --puerto 8000
python analizar.py serial ../../datos/capturas/L1-info-lector1.jsonl
python analizar.py buscar ../../datos/capturas/ --valor 1234      # User ID de TEST3
python analizar.py comparar ../../datos/capturas/C1-estado.pcapng ../../datos/capturas/C1-estado-2.pcapng
```

- `pcap`: mensajes TCP en orden, con dirección (PC → controladora o al revés) y bytes en hexadecimal.
- `serial`: tramas de la línea RS485 separadas por silencios.
- `buscar`: dónde aparece un número (como el User ID de TEST3) en cualquier
  codificación habitual: binario de 2 o 4 bytes en los dos órdenes, BCD y texto.
- `comparar`: mensaje por mensaje, qué posiciones de bytes cambian entre dos capturas.

Criterio para pasar a la fase 2: un script repite una lectura (estado o lista
de usuarios) y obtiene la misma respuesta que el programa original.
