import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Perfil } from './supabase'

type EstadoSesion =
  | { tipo: 'cargando' }
  | { tipo: 'sin_sesion'; aviso?: string }
  | { tipo: 'con_perfil'; sesion: Session; perfil: Perfil }

const ContextoSesion = createContext<EstadoSesion>({ tipo: 'cargando' })

export function useSesion() {
  return useContext(ContextoSesion)
}

// Solo deja entrar a usuarios con fila en `perfiles`. Si alguien tiene cuenta
// en Supabase pero no perfil, se cierra su sesión.
export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion>({ tipo: 'cargando' })

  useEffect(() => {
    let activo = true

    async function revisar(sesion: Session | null) {
      if (!sesion) {
        if (activo) {
          setEstado((previo) =>
            previo.tipo === 'sin_sesion' ? previo : { tipo: 'sin_sesion' },
          )
        }
        return
      }
      const { data, error } = await supabase
        .from('perfiles')
        .select('id, nombre, rol')
        .eq('id', sesion.user.id)
        .maybeSingle()
      if (!activo) return
      if (error || !data) {
        await supabase.auth.signOut()
        setEstado({
          tipo: 'sin_sesion',
          aviso: error
            ? 'No se pudo verificar el perfil. Intenta de nuevo.'
            : 'Tu usuario no tiene acceso a esta app.',
        })
        return
      }
      setEstado({ tipo: 'con_perfil', sesion, perfil: data as Perfil })
    }

    const { data } = supabase.auth.onAuthStateChange((evento, sesion) => {
      // No llamar a Supabase dentro del callback (puede bloquearse); se difiere.
      if (evento === 'TOKEN_REFRESHED') return
      setTimeout(() => void revisar(sesion), 0)
    })

    return () => {
      activo = false
      data.subscription.unsubscribe()
    }
  }, [])

  return <ContextoSesion.Provider value={estado}>{children}</ContextoSesion.Provider>
}
