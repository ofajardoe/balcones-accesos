import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ClientePuente, type EstadoPuente } from './puente'

interface ValorPuente {
  estado: EstadoPuente
  cliente: ClientePuente
}

const Contexto = createContext<ValorPuente | null>(null)

export function usePuente(): ValorPuente {
  const v = useContext(Contexto)
  if (!v) throw new Error('usePuente fuera de ProveedorPuente')
  return v
}

// Una sola conexión al puente para toda la app (mientras haya sesión).
export function ProveedorPuente({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoPuente>({ tipo: 'desconectado' })
  const cliente = useMemo(() => new ClientePuente(setEstado), [])
  useEffect(() => () => cliente.desconectar(), [cliente])
  return <Contexto.Provider value={{ estado, cliente }}>{children}</Contexto.Provider>
}
