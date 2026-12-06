// Prueba de punta a punta contra la base LOCAL y el puente con simulador.
// Se salta si no está el entorno de desarrollo. Para correrla:
//   scripts/desarrollo.sh reset
//   PUENTE_CODIGO=123456 npx vitest run src/servicios/flujos.e2e.test.ts
// (el código lo muestra: docker logs balcones-puente-dev)

import { readFileSync, existsSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { ClientePuente } from '../puente'
import { comprobarEscritura, esBaseLocal, ErrorOperacion, type Entorno } from './entorno'
import {
  altaEnControladoras, cargarInventario, cargarPersonas, copiarALectores, crearPersona, darDeBaja,
  descargarEventos, enrolar, importarDesdeAparatos, leerAparatos, reparar, userIdLibre,
} from './flujos'
import { compararEstado, proponerUserId } from './logica'
import type { Inventario } from './tipos'

const ARCHIVO_ENV = new URL('../../.env.development.local', import.meta.url)
const SEED = new URL('../../../supabase/seed.sql', import.meta.url)
const CODIGO = process.env.PUENTE_CODIGO
const hayEntorno = existsSync(ARCHIVO_ENV) && !!CODIGO
// Un mismo "navegador": el token del emparejamiento se comparte entre sesiones
// (el código de 6 dígitos solo sirve una vez).
const memoria = new Map<string, string>()

function leerEnv(): Record<string, string> {
  return Object.fromEntries(
    readFileSync(ARCHIVO_ENV, 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
}

async function entorno(email: string): Promise<Entorno> {
  const env = leerEnv()
  const url = env.VITE_SUPABASE_URL
  if (!esBaseLocal(url)) throw new Error('Esta prueba solo corre contra la base local')
  const clave = readFileSync(SEED, 'utf8').match(/\/ (local-desarrollo-\d+)/)![1]
  const db = createClient(url, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email, password: clave })
  if (error) throw error
  const puente = new ClientePuente(() => {}, {
    crearSocket: (u) => new WebSocket(u, { headers: { Origin: 'http://localhost:5173' } } as unknown as string[]),
    almacen: { getItem: (k) => memoria.get(k) ?? null, setItem: (k, v) => void memoria.set(k, v), removeItem: (k) => void memoria.delete(k) },
  })
  puente.conectar()
  await esperar(() => puente.estado.tipo === 'emparejar' || puente.estado.tipo === 'conectado')
  if (puente.estado.tipo === 'emparejar') await puente.emparejar(CODIGO!)
  expect(puente.estado.tipo).toBe('conectado')
  return { db, puente, urlSupabase: url }
}

async function esperar(cond: () => boolean) {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 50))
}

describe.skipIf(!hayEntorno)('flujos completos (base local + simulador)', { timeout: 300_000 }, () => {
  let env: Entorno
  let inv: Inventario

  beforeAll(async () => {
    env = await entorno('admin.sistema@local.test')
    inv = await cargarInventario(env)
  })

  it('no escribe en el Supabase real si el puente es un simulador', () => {
    expect(() => comprobarEscritura({ ...env, urlSupabase: 'https://ejemplo.supabase.co' })).toThrow(ErrorOperacion)
  })

  it('importa desde los aparatos y repara desconfigurados', async () => {
    const residentes = inv.autoridades.find((a) => a.nombre === 'Residentes')!
    let lectura = await leerAparatos(env, inv)
    let filas = compararEstado([], new Map(), inv, lectura)
    expect(filas.length).toBeGreaterThan(10)
    expect(filas.every((f) => f.situacion === 'desconocido')).toBe(true)

    for (const f of filas) {
      await importarDesdeAparatos(env, inv, f.user_id, `Residente ${f.user_id}`, residentes.id, lectura)
    }
    let datos = await cargarPersonas(env, inv)
    filas = compararEstado(datos.personas, datos.autoridadDe, inv, lectura)
    const incompletas = filas.filter((f) => f.situacion === 'incompleto')
    expect(incompletas.length).toBeGreaterThan(0) // el simulador siembra desconfigurados

    for (const f of incompletas) {
      const r = await reparar(env, inv, f, datos.autoridadDe.get(f.persona!.id))
      expect(r.every((x) => x.ok), JSON.stringify(r)).toBe(true)
    }
    lectura = await leerAparatos(env, inv)
    datos = await cargarPersonas(env, inv)
    filas = compararEstado(datos.personas, datos.autoridadDe, inv, lectura)
    expect(filas.filter((f) => f.situacion !== 'completo')).toEqual([])
  })

  it('alta completa y baja de un residente nuevo', async () => {
    const datos = await cargarPersonas(env, inv)
    const residentes = inv.autoridades.find((a) => a.nombre === 'Residentes')!
    const apto = inv.apartamentos.find((a) => a.numero === '402')!
    const userId = proponerUserId('402', new Set(datos.personas.map((p) => p.user_id)))!
    expect(await userIdLibre(env, inv, userId)).toEqual({ libre: true })

    const persona = await crearPersona(env, { user_id: userId, nombre: 'Prueba Alta', apartamento_id: apto.id, autoridad_id: residentes.id })
    expect((await userIdLibre(env, inv, userId)).libre).toBe(false)
    const enrolado = await enrolar(env, inv, persona, 1, 2, true)
    expect(enrolado.huellas).toBe(2)
    expect((await copiarALectores(env, inv, persona, 1)).every((r) => r.ok)).toBe(true)
    const ctrl = await altaEnControladoras(env, inv, persona, residentes)
    expect(ctrl.length).toBeGreaterThan(0)
    expect(ctrl.every((r) => r.ok)).toBe(true)

    let lectura = await leerAparatos(env, inv)
    let d = await cargarPersonas(env, inv)
    let fila = compararEstado(d.personas, d.autoridadDe, inv, lectura).find((f) => f.user_id === userId)!
    expect(fila.situacion).toBe('completo')

    // El administrador del edificio no puede dar de baja (decisión de fase 0).
    const envEdificio = await entorno('admin.edificio@local.test')
    await expect(darDeBaja(envEdificio, inv, persona)).rejects.toThrow(/administrador del sistema/)
    envEdificio.puente.desconectar()

    const baja = await darDeBaja(env, inv, persona)
    expect(baja.every((r) => r.ok)).toBe(true)
    lectura = await leerAparatos(env, inv)
    d = await cargarPersonas(env, inv)
    fila = compararEstado(d.personas, d.autoridadDe, inv, lectura).find((f) => f.user_id === userId)!
    expect(fila).toBeUndefined() // retirada y fuera de todos los aparatos
    expect(d.personas.find((p) => p.id === persona.id)!.estado).toBe('retirada')

    const bitacora = await env.db.from('operaciones').select('orden').eq('persona_id', persona.id)
    const ordenes = new Set(bitacora.data!.map((x) => x.orden))
    for (const o of ['lector.enrolar', 'lector.copiar', 'control.agregar_titular', 'control.borrar_titular', 'lector.borrar']) {
      expect(ordenes.has(o), o).toBe(true)
    }
  })

  it('descarga eventos sin duplicar y los liga a las personas', async () => {
    const datos = await cargarPersonas(env, inv)
    const primera = await descargarEventos(env, inv, datos.personas)
    expect(primera.every((r) => !r.error), JSON.stringify(primera)).toBe(true)
    const segunda = await descargarEventos(env, inv, datos.personas)
    const { count } = await env.db.from('eventos').select('id', { count: 'exact', head: true })
    const subidos = [...primera, ...segunda].reduce((s, r) => s + r.nuevos, 0)
    expect(count).toBe(subidos)
    const ligados = await env.db.from('eventos').select('id').not('persona_id', 'is', null).limit(1)
    expect(ligados.data!.length).toBe(1)
  })
})
