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

## Fase actual: 0 (preparación)
Tablas y RLS en supabase/migrations, app con login vacía, despliegue a Pages,
tarea diaria que mantiene activo Supabase.
