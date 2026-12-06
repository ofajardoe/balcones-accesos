import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientePuente } from '../puente'

export interface Entorno {
  db: SupabaseClient
  puente: ClientePuente
  urlSupabase: string
}

export class ErrorOperacion extends Error {}

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/

export function esBaseLocal(url: string): boolean {
  return LOCAL.test(url)
}

/**
 * Con el puente en modo simulador solo se permite escribir en la base LOCAL.
 * Así nunca entran residentes, estados ni eventos de mentira al proyecto real.
 */
export function comprobarEscritura(env: Entorno): void {
  const modo = env.puente.modo
  if (modo === null) throw new ErrorOperacion('El puente no está conectado.')
  if (modo === 'simulador' && !esBaseLocal(env.urlSupabase)) {
    throw new ErrorOperacion(
      'El puente está en modo simulador y la app apunta al Supabase real: no se guarda nada. ' +
        'Usa el entorno de desarrollo local (scripts/desarrollo.sh) para probar.',
    )
  }
}

interface Registro {
  orden: string
  aparato?: string | null
  persona_id?: number | null
  resultado: 'ok' | 'error' | 'pendiente'
  detalle?: unknown
}

/** Agrega una fila a la bitácora (operaciones). Un fallo aquí no tumba la operación. */
export async function registrar(env: Entorno, r: Registro): Promise<void> {
  const { error } = await env.db.from('operaciones').insert({
    orden: r.orden,
    aparato: r.aparato ?? null,
    persona_id: r.persona_id ?? null,
    resultado: r.resultado,
    detalle: r.detalle ?? null,
  })
  if (error) console.error('No se pudo registrar en la bitácora', error)
}

/** Pide una orden al puente y deja el resultado en la bitácora. */
export async function ejecutar<T>(
  env: Entorno,
  orden: string,
  params: Record<string, unknown>,
  contexto: { aparato: string; persona_id?: number | null },
): Promise<T> {
  try {
    const resultado = await env.puente.pedir<T>(orden, params)
    await registrar(env, { orden, ...contexto, resultado: 'ok', detalle: { params, resultado } })
    return resultado
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e)
    await registrar(env, { orden, ...contexto, resultado: 'error', detalle: { params, error: mensaje } })
    throw new ErrorOperacion(`${contexto.aparato}: ${mensaje}`)
  }
}

/** Lanza el error de Supabase con un mensaje claro. */
export function sinError<T>(r: { data: T | null; error: { message: string } | null }, que: string): T {
  if (r.error) throw new ErrorOperacion(`${que}: ${r.error.message}`)
  return r.data as T
}
