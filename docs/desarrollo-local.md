# Desarrollo local

Para desarrollar y probar las pantallas que escriben datos (altas, bajas,
desconfigurados, eventos) **sin tocar el Supabase real**. Todo corre en el
servidor de desarrollo:

| Pieza | Dónde | Puerto |
| --- | --- | --- |
| Supabase local (Postgres, Auth, Studio) | Docker | 54321 (API), 54323 (Studio) |
| Puente con simulador | Docker | 8765 |
| App (Vite) | Node | 5173 |

La base local se crea con las mismas migraciones de `supabase/migrations/` y se
siembra con `supabase/seed.sql`: los apartamentos 201–503, los aparatos del
simulador y dos cuentas de prueba (una por perfil). Nada de eso es real.

## Arrancar

En el servidor:
```bash
scripts/desarrollo.sh
```
La primera vez tarda unos minutos (descarga las imágenes de Supabase).

Desde el portátil, abrir un túnel SSH y dejarlo abierto:
```bash
ssh -L 5173:127.0.0.1:5173 -L 54321:127.0.0.1:54321 -L 54323:127.0.0.1:54323 -L 8765:127.0.0.1:8765 USUARIO@SERVIDOR
```
Luego, en el navegador del portátil:
- App: http://localhost:5173/balcones-accesos/ (entrar con una cuenta de `supabase/seed.sql`)
- Puente: en la app, **Puente → Conectar**; el código se ve con
  `docker logs balcones-puente-dev` en el servidor.
- Studio (ver y editar la base local): http://localhost:54323

## Otros comandos

```bash
scripts/desarrollo.sh reset   # base local a cero: migraciones + seed
scripts/desarrollo.sh parar   # detiene puente y Supabase local
```

## Migraciones nuevas

1. Crear el archivo en `supabase/migrations/` y probarlo con `scripts/desarrollo.sh reset`.
2. Cada tabla nueva necesita sus `GRANT` a `authenticated` (Supabase no los da solo).
3. Cuando funcione, aplicarlo a mano en el SQL Editor del proyecto real.
