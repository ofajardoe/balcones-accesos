# Balcones – App de accesos

App web para gestionar los usuarios de los lectores y controladoras de acceso
de un edificio residencial. Publicada en GitHub Pages, con datos en Supabase.

> Este repositorio es público y **no contiene datos de residentes, claves ni
> configuración del edificio**. Esos datos viven solo en Supabase y en archivos
> locales excluidos por `.gitignore`.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `web/` | App React + Vite + TypeScript |
| `bridge/` | Programa puente en Python (hoy, con simulador) — ver [bridge/README.md](bridge/README.md) |
| `supabase/migrations/` | Tablas, seguridad por fila (RLS) y `ping()` |
| `.github/workflows/` | Despliegue a Pages y keep-alive diario de Supabase |

## Puesta en marcha (fase 0)

### 1. Supabase
1. Crear el proyecto en [supabase.com](https://supabase.com) (plan Free).
2. En **SQL Editor**, ejecutar en orden los archivos de `supabase/migrations/`.
3. En **Authentication → Sign In / Providers**, desactivar *Allow new users to sign up*.
4. En **Authentication → Users → Add user**, crear los dos usuarios (correo y contraseña).
5. Darles perfil desde el **SQL Editor** (cambiar los correos):
   ```sql
   insert into public.perfiles (id, nombre, rol)
   select id, 'Nombre', 'admin_sistema' from auth.users where email = 'correo-1';
   insert into public.perfiles (id, nombre, rol)
   select id, 'Nombre', 'admin_edificio' from auth.users where email = 'correo-2';
   ```
   Un usuario sin fila en `perfiles` no puede entrar a la app.

### 2. GitHub
1. **Settings → Pages → Source:** GitHub Actions.
2. **Settings → Secrets and variables → Actions → Variables**, crear:
   - `VITE_SUPABASE_URL`: la *Project URL* de Supabase.
   - `VITE_SUPABASE_ANON_KEY`: la clave *anon / publishable*.

   La clave anon es pública por diseño (la protegen las políticas RLS).
   La clave `service_role` **nunca** va en este repositorio.
3. En **Actions**, ejecutar a mano *Mantener Supabase activo* para probarlo.

GitHub desactiva las tareas programadas de un repositorio público tras 60 días
sin actividad; si pasa, se reactivan desde la pestaña Actions.

### 3. Desarrollo local
```bash
cd web
cp .env.example .env.local   # y llenar los valores
npm install
npm run dev
```

## Permisos

| Acción | admin_sistema | admin_edificio |
| --- | --- | --- |
| Ver todo | Sí | Sí |
| Crear apartamentos, personas, credenciales | Sí | Sí |
| Dar de baja personas | Sí | No (por ahora) |
| Configurar lectores, controladoras, puertas, autoridades | Sí | No |
| Crear perfiles | Sí | No |

Las personas nunca se borran: se marcan como retiradas. La bitácora
(`operaciones`) solo admite agregar filas.
