import { supabase, type Perfil } from '../supabase'
import { Inventario } from './Inventario'

const NOMBRE_ROL: Record<Perfil['rol'], string> = {
  admin_sistema: 'Administrador del sistema',
  admin_edificio: 'Administrador del edificio',
}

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
        <Inventario perfil={perfil} />
      </main>
    </>
  )
}
