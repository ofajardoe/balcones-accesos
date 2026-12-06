import { NavLink, Outlet } from 'react-router-dom'
import { supabase, type Perfil } from '../supabase'
import { usePuente } from '../contextoPuente'

const NOMBRE_ROL: Record<Perfil['rol'], string> = {
  admin_sistema: 'Administrador del sistema',
  admin_edificio: 'Administrador del edificio',
}

// Marco común de las pantallas con sesión: barra, menú y estado del puente.
export function Inicio({ perfil }: { perfil: Perfil }) {
  const { estado } = usePuente()
  const textoPuente =
    estado.tipo === 'conectado'
      ? estado.modo === 'simulador' ? 'Puente: simulador' : 'Puente: conectado'
      : estado.tipo === 'emparejar' ? 'Puente: falta emparejar'
      : estado.tipo === 'conectando' ? 'Puente: conectando…'
      : 'Puente: desconectado'

  return (
    <>
      <header className="barra">
        <strong>Balcones – Accesos</strong>
        <nav className="menu">
          <NavLink to="/residentes">Residentes</NavLink>
          <NavLink to="/alta">Nuevo</NavLink>
          <NavLink to="/estado">Estado</NavLink>
          <NavLink to="/eventos">Eventos</NavLink>
          <NavLink to="/bitacora">Bitácora</NavLink>
          <NavLink to="/" end>Inventario</NavLink>
          <NavLink to="/puente">
            <span className={`punto ${estado.tipo === 'conectado' ? 'encendido' : ''}`} aria-hidden="true" />
            {textoPuente}
          </NavLink>
        </nav>
        <span>
          {perfil.nombre} · {NOMBRE_ROL[perfil.rol]}
          <button className="secundario" onClick={() => void supabase.auth.signOut()}>
            Salir
          </button>
        </span>
      </header>
      <main className="contenido">
        <Outlet />
      </main>
    </>
  )
}
