// Reglas puras (sin red): se prueban sin Supabase ni puente.

import type { Autoridad, Controladora, Inventario, Lectura, Persona, Puerta } from './tipos'

/** User ID = 3 dígitos del apartamento + 1 del usuario (ej. 402 → 4021…4029). */
export function proponerUserId(apartamento: string, usados: Set<number>): number | null {
  const base = Number(apartamento)
  if (!Number.isInteger(base) || base < 100 || base > 999) return null
  for (let n = 1; n <= 9; n++) {
    const candidato = base * 10 + n
    if (!usados.has(candidato)) return candidato
  }
  return null
}

/** Apartamento que corresponde a un User ID según el patrón (4022 → "402"). */
export function apartamentoDeUserId(userId: number): string | null {
  return userId >= 1000 && userId <= 9999 ? String(Math.floor(userId / 10)) : null
}

/** Números de puerta (1–4) que una autoridad da en cada controladora. */
export function puertasPorControladora(
  autoridad: Autoridad | null | undefined,
  controladoras: Controladora[],
  puertas: Puerta[],
): Map<string, number[]> {
  const mapa = new Map<string, number[]>()
  for (const c of controladoras) {
    const nums = autoridad
      ? puertas
          .filter((p) => p.controladora_id === c.id && autoridad.puertas.includes(p.id))
          .map((p) => p.numero)
          .sort((a, b) => a - b)
      : []
    mapa.set(c.serie, nums)
  }
  return mapa
}

export type Situacion =
  | 'completo' // está donde debe
  | 'incompleto' // falta en algún aparato
  | 'desconocido' // está en aparatos pero no en Supabase
  | 'retirada_presente' // retirada en Supabase pero sigue en algún aparato
  | 'sin_aparatos' // activa en Supabase y en ningún aparato

export interface FilaEstado {
  user_id: number
  persona: Persona | null
  /** device_id → true/false; null si el lector no respondió */
  lectores: Record<number, boolean | null>
  /** serie → true/false; null si la controladora no respondió o no aplica */
  controladoras: Record<string, boolean | null>
  /** controladoras donde debería estar (según su autoridad) */
  esperadas: string[]
  faltaEnLectores: number[]
  faltaEnControladoras: string[]
  situacion: Situacion
}

/**
 * Cruza lo que hay en Supabase con lo que el puente leyó de cada aparato.
 * Una persona activa debe estar en todos los lectores y en las controladoras
 * donde su autoridad tiene puertas (en todas, si aún no tiene autoridad).
 */
export function compararEstado(
  personas: Persona[],
  autoridadDe: Map<number, Autoridad | undefined>, // persona_id → autoridad
  inv: Pick<Inventario, 'lectores' | 'controladoras' | 'puertas'>,
  lectura: Lectura,
): FilaEstado[] {
  const porUserId = new Map(personas.map((p) => [p.user_id, p]))
  const ids = new Set<number>(personas.map((p) => p.user_id))
  for (const m of Object.values(lectura.lectores)) m?.forEach((_, id) => ids.add(id))
  for (const m of Object.values(lectura.controladoras)) m?.forEach((_, id) => ids.add(id))

  const filas: FilaEstado[] = []
  for (const userId of [...ids].sort((a, b) => a - b)) {
    const persona = porUserId.get(userId) ?? null
    const lectores: Record<number, boolean | null> = {}
    for (const l of inv.lectores) {
      const m = lectura.lectores[l.device_id]
      lectores[l.device_id] = m ? m.has(userId) : null
    }
    const controladoras: Record<string, boolean | null> = {}
    for (const c of inv.controladoras) {
      const m = lectura.controladoras[c.serie]
      controladoras[c.serie] = m ? m.has(userId) : null
    }

    let esperadas: string[] = inv.controladoras.map((c) => c.serie)
    const autoridad = persona ? autoridadDe.get(persona.id) : undefined
    if (autoridad) {
      const mapa = puertasPorControladora(autoridad, inv.controladoras, inv.puertas)
      esperadas = esperadas.filter((s) => (mapa.get(s) ?? []).length > 0)
    }

    const activa = persona?.estado === 'activa'
    const faltaEnLectores = activa
      ? inv.lectores.filter((l) => lectores[l.device_id] === false).map((l) => l.device_id)
      : []
    const faltaEnControladoras = activa ? esperadas.filter((s) => controladoras[s] === false) : []
    const enAlguno =
      Object.values(lectores).some((v) => v === true) || Object.values(controladoras).some((v) => v === true)

    let situacion: Situacion
    if (!persona) situacion = 'desconocido'
    else if (!activa) situacion = enAlguno ? 'retirada_presente' : 'completo'
    else if (!enAlguno) situacion = 'sin_aparatos'
    else if (faltaEnLectores.length || faltaEnControladoras.length) situacion = 'incompleto'
    else situacion = 'completo'

    // Las retiradas que ya no están en ningún aparato no interesan en la tabla.
    if (persona && !activa && !enAlguno) continue
    filas.push({ user_id: userId, persona, lectores, controladoras, esperadas, faltaEnLectores, faltaEnControladoras, situacion })
  }
  return filas
}
