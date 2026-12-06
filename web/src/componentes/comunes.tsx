import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { usePuente } from '../contextoPuente'
import type { Entorno } from '../servicios/entorno'
import { cargarInventario, cargarPersonas, type DatosPersonas, type ResultadoAparato } from '../servicios/flujos'
import type { Inventario } from '../servicios/tipos'

export function useEntorno(): Entorno {
  const { cliente } = usePuente()
  return useMemo(() => ({ db: supabase, puente: cliente, urlSupabase: import.meta.env.VITE_SUPABASE_URL }), [cliente])
}

/** Inventario + personas de Supabase, con recarga. */
export function useDatos() {
  const env = useEntorno()
  const [inv, setInv] = useState<Inventario | null>(null)
  const [datos, setDatos] = useState<DatosPersonas | null>(null)
  const [error, setError] = useState<string | null>(null)

  const recargar = useCallback(async () => {
    try {
      const i = await cargarInventario(env)
      setInv(i)
      setDatos(await cargarPersonas(env, i))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [env])

  useEffect(() => {
    void recargar()
  }, [recargar])

  return { env, inv, datos, error, recargar }
}

/** Muestra el contenido solo con el puente conectado. */
export function RequierePuente({ children, para }: { children: ReactNode; para: string }) {
  const { estado } = usePuente()
  if (estado.tipo === 'conectado') return <>{children}</>
  return (
    <p className="aviso">
      Para {para} hay que conectar el puente. <Link to="/puente">Ir a Puente</Link>
    </p>
  )
}

export function Resultados({ lista }: { lista: ResultadoAparato[] }) {
  if (!lista.length) return null
  return (
    <ul className="resultados">
      {lista.map((r, i) => (
        <li key={i} className={r.ok ? 'exito' : 'error'}>
          {r.ok ? '✓' : '✗'} {r.aparato}
          {r.mensaje && <span className="sub"> · {r.mensaje}</span>}
        </li>
      ))}
    </ul>
  )
}

/** Ejecuta una acción asíncrona mostrando "trabajando" y el error si falla. */
export function useAccion() {
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const correr = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setTrabajando(true)
    setError(null)
    try {
      return await fn()
    } catch (e) {
      setError((e as Error).message)
      return undefined
    } finally {
      setTrabajando(false)
    }
  }, [])
  return { trabajando, error, setError, correr }
}

export function nombreApartamento(inv: Inventario | null, id: number | null): string {
  return (id !== null && inv?.apartamentos.find((a) => a.id === id)?.numero) || '—'
}
