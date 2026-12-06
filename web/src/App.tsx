import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProveedorSesion, useSesion } from './sesion'
import { Ingreso } from './paginas/Ingreso'
import { Inicio } from './paginas/Inicio'

// Rutas con # (HashRouter) porque GitHub Pages no reescribe rutas.
export function App() {
  return (
    <ProveedorSesion>
      <HashRouter>
        <Routes>
          <Route path="/ingreso" element={<Ingreso />} />
          <Route path="/" element={<Protegida />} />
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
  return <Inicio perfil={estado.perfil} />
}
