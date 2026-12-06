import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProveedorSesion, useSesion } from './sesion'
import { ProveedorPuente } from './contextoPuente'
import { Ingreso } from './paginas/Ingreso'
import { Inicio } from './paginas/Inicio'
import { Inventario } from './paginas/Inventario'
import { Puente } from './paginas/Puente'

// Rutas con # (HashRouter) porque GitHub Pages no reescribe rutas.
export function App() {
  return (
    <ProveedorSesion>
      <HashRouter>
        <Routes>
          <Route path="/ingreso" element={<Ingreso />} />
          <Route element={<Protegida />}>
            <Route path="/" element={<ConPerfil pagina={Inventario} />} />
            <Route path="/puente" element={<ConPerfil pagina={Puente} />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </ProveedorSesion>
  )
}

function Protegida() {
  const estado = useSesion()
  if (estado.tipo === 'cargando') return <main className="centro">Cargando…</main>
  if (estado.tipo === 'sin_sesion') return <Navigate to="/ingreso" replace />
  return (
    <ProveedorPuente>
      <Inicio perfil={estado.perfil} />
    </ProveedorPuente>
  )
}

function ConPerfil({ pagina: Pagina }: { pagina: typeof Inventario }) {
  const estado = useSesion()
  return estado.tipo === 'con_perfil' ? <Pagina perfil={estado.perfil} /> : null
}
