import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '../supabase'
import { useSesion } from '../sesion'

// Inicio de sesión con correo y contraseña. No hay registro: los usuarios
// los crea el administrador del sistema en Supabase.
export function Ingreso() {
  const estado = useSesion()
  const [correo, setCorreo] = useState('')
  const [clave, setClave] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (estado.tipo === 'con_perfil') return <Navigate to="/" replace />

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setEnviando(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({
      email: correo.trim(),
      password: clave,
    })
    setEnviando(false)
    if (error) setError('Correo o contraseña incorrectos.')
  }

  const aviso = estado.tipo === 'sin_sesion' ? estado.aviso : undefined

  return (
    <main className="centro">
      <form className="tarjeta" onSubmit={entrar}>
        <h1>Balcones de Andalucía</h1>
        <p className="sub">Gestión de accesos</p>

        <label>
          Correo
          <input
            type="email"
            autoComplete="username"
            required
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
          />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            autoComplete="current-password"
            required
            value={clave}
            onChange={(e) => setClave(e.target.value)}
          />
        </label>

        {(error ?? aviso) && <p className="error">{error ?? aviso}</p>}

        <button type="submit" disabled={enviando || estado.tipo === 'cargando'}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  )
}
