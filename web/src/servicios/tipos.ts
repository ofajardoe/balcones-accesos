// Tipos de las tablas de Supabase y de las respuestas del puente.

export interface Apartamento {
  id: number
  numero: string
  piso: number | null
}

export interface Persona {
  id: number
  user_id: number
  nombre: string
  codigo: string | null
  apartamento_id: number | null
  estado: 'activa' | 'retirada'
  fecha_alta: string
  fecha_retiro: string | null
}

export interface Credencial {
  persona_id: number
  tarjeta_em: string | null
  huellas: number
}

export interface Lector {
  id: number
  device_id: number
  nombre: string
}

export interface Controladora {
  id: number
  serie: string
}

export interface Puerta {
  id: number
  controladora_id: number
  numero: number
  nombre_fisico: string | null
  uso: 'peatonal' | 'garaje' | 'sin_uso'
}

export interface Autoridad {
  id: number
  nombre: string
  descripcion: string | null
  puertas: number[] // ids de puertas
}

export interface Inventario {
  apartamentos: Apartamento[]
  lectores: Lector[]
  controladoras: Controladora[]
  puertas: Puerta[]
  autoridades: Autoridad[]
}

// --- puente ---

export interface UsuarioLector {
  user_id: number
  huellas: number
  tarjeta: string | null
}

export interface Titular {
  user_id: number
  puertas: number[]
  horario: string
}

export interface EventoPuente {
  ocurrido_el: string
  puerta: number | null
  numero_recibido: number | null
  tipo: string
}

/** Lo que el puente leyó de cada aparato (null = el aparato no respondió). */
export interface Lectura {
  lectores: Record<number, Map<number, UsuarioLector> | null> // por device_id
  controladoras: Record<string, Map<number, Titular> | null> // por serie
  errores: string[]
  leido_el: string
}
