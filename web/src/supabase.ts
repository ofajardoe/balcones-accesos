import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  throw new Error(
    'Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY (ver web/.env.example).',
  )
}

export const supabase = createClient(url, anonKey)

export type Rol = 'admin_sistema' | 'admin_edificio'

export interface Perfil {
  id: string
  nombre: string
  rol: Rol
}
