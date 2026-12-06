import { supabase, type Perfil } from '../supabase'

const NOMBRE_ROL: Record<Perfil['rol'], string> = {
  admin_sistema: 'Administrador del sistema',
  admin_edificio: 'Administrador del edificio',
}

// Pantalla vacía de la fase 0. Aquí irán residentes, altas, eventos, etc.
export function Inicio({ perfil }: { perfil: Perfil }) {
  return (
    <>
      <header className="barra">
        <strong>Balcones – Accesos</strong>
        <span>
          {perfil.nombre} · {NOMBRE_ROL[perfil.rol]}
          <button className="secundario" onClick={() => void supabase.auth.signOut()}>
            Salir
          </button>
        </span>
      </header>
      <main className="contenido">
        <p className="sub">Fase 0: todavía no hay pantallas.</p>
      </main>
    </>
  )
}
