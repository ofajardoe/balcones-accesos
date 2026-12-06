import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProveedorSesion, useSesion } from './sesion'
import { ProveedorPuente } from './contextoPuente'
import { Ingreso } from './paginas/Ingreso'
import { Inicio } from './paginas/Inicio'
import { Inventario } from './paginas/Inventario'
import { Puente } from './paginas/Puente'
import { Residentes } from './paginas/Residentes'
import { Alta } from './paginas/Alta'
import { Estado } from './paginas/Estado'
import { Eventos } from './paginas/Eventos'
import { Bitacora } from './paginas/Bitacora'

// Rutas con # (HashRouter) porque GitHub Pages no reescribe rutas.
export function App() {
  return (
    <ProveedorSesion>
      <HashRouter>
        <Routes>
          <Route path="/ingreso" element={<Ingreso />} />
          <Route element={<Protegida />}>
            <Route path="/" element={<ConPerfil pagina={Inventario} />} />
            <Route path="/residentes" element={<ConPerfil pagina={Residentes} />} />
            <Route path="/alta" element={<ConPerfil pagina={Alta} />} />
            <Route path="/estado" element={<ConPerfil pagina={Estado} />} />
            <Route path="/eventos" element={<ConPerfil pagina={Eventos} />} />
            <Route path="/bitacora" element={<ConPerfil pagina={Bitacora} />} />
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
