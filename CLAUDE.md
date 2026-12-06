# Balcones – App de accesos
App web para gestionar usuarios de lectores SIERA SAC 3601 y controladoras SAC 3000
del Edificio Balcones de Andalucía. Diseño completo: docs-privados/diseno-completo.md

## Arquitectura
React + Vite + TypeScript (HashRouter) en GitHub Pages · Supabase (Postgres, Auth, RLS)
· programa puente en Python (bridge/) en el portátil del edificio · GitHub Actions.

## Reglas
- El repositorio es PÚBLICO: nunca subir datos de residentes, huellas, .db/.mdb,
  claves, contraseñas, service_role key, nombre del Wi-Fi, seriales ni IPs.
- Sin registro público. Dos perfiles: admin_sistema y admin_edificio.
- Toda tabla con RLS activado. Sin órdenes de "borrar todo" hacia lectores o controladoras.
- Pruebas de hardware solo con el usuario TEST3.
- Responder y comentar en español.

## Fase actual: 1 (descifrar protocolos)
Capturar el tráfico de red (Wireshark) mientras SAC 3000 consulta estado, envía y
borra TEST3 y descarga eventos; capturar el tráfico serial mientras SAC 3601 hace
Get Information, Upload y Download de TEST3; documentar cada comando.
Se hace en el edificio con el portátil Toshiba. Solo lecturas y TEST3; respaldar
la carpeta sac3601 antes de cada prueba. Las capturas nunca se suben (van en datos/).
Criterio para pasar: un script repite una lectura (estado, lista de usuarios) y da
la misma respuesta que el programa original.
Guía y escenarios: docs/fase1-capturas.md · herramientas: tools/fase1/
(capturar_serial.py solo escucha, nunca escribe en el puerto).

## Fase 0 (terminada el 2026-12-06)
- Migraciones en supabase/migrations: se aplican a mano en el SQL Editor (la
  integración GitHub de Supabase tiene "Deploy to production" apagado).
- Supabase no da permisos automáticos a tablas nuevas: cada tabla nueva necesita
  sus GRANT a authenticated (ver 20261206000004_permisos.sql).
- Inventario (apartamentos 201–503, lectores, controladoras, puertas) cargado solo
  en Supabase, nunca en el repo. Personas vacías hasta la fase 3.
- Variables de GitHub: VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (legacy anon;
  cambiar a clave publishable antes de 2027).
