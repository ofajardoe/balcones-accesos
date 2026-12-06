// Flujos del diseño (alta, baja, reparar, importar, eventos) sobre Supabase + puente.
// Cada orden al puente queda en la bitácora (operaciones).

import { comprobarEscritura, ejecutar, ErrorOperacion, sinError, type Entorno } from './entorno'
import { apartamentoDeUserId, proponerUserId, puertasPorControladora, type FilaEstado } from './logica'
import type {
  Autoridad, Credencial, EventoPuente, Inventario, Lectura, Persona, Titular, UsuarioLector,
} from './tipos'

// ------------------------------------------------------------------ lecturas

export async function cargarInventario(env: Entorno): Promise<Inventario> {
  const [a, l, c, p, au, ap] = await Promise.all([
    env.db.from('apartamentos').select('id, numero, piso').order('numero'),
    env.db.from('lectores').select('id, device_id, nombre').order('device_id'),
    env.db.from('controladoras').select('id, serie').order('serie'),
    env.db.from('puertas').select('id, controladora_id, numero, nombre_fisico, uso').order('controladora_id').order('numero'),
    env.db.from('autoridades').select('id, nombre, descripcion').order('nombre'),
    env.db.from('autoridad_puertas').select('autoridad_id, puerta_id'),
  ])
  const relaciones = sinError(ap, 'autoridad_puertas') as { autoridad_id: number; puerta_id: number }[]
  return {
    apartamentos: sinError(a, 'apartamentos'),
    lectores: sinError(l, 'lectores'),
    controladoras: sinError(c, 'controladoras'),
    puertas: sinError(p, 'puertas'),
    autoridades: (sinError(au, 'autoridades') as Omit<Autoridad, 'puertas'>[]).map((x) => ({
      ...x,
      puertas: relaciones.filter((r) => r.autoridad_id === x.id).map((r) => r.puerta_id),
    })),
  }
}

export interface DatosPersonas {
  personas: Persona[]
  credenciales: Map<number, Credencial>
  autoridadDe: Map<number, Autoridad | undefined>
}

export async function cargarPersonas(env: Entorno, inv: Inventario): Promise<DatosPersonas> {
  const [p, c, pa] = await Promise.all([
    env.db.from('personas').select('id, user_id, nombre, codigo, apartamento_id, estado, fecha_alta, fecha_retiro').order('user_id'),
    env.db.from('credenciales').select('persona_id, tarjeta_em, huellas'),
    env.db.from('persona_autoridad').select('persona_id, autoridad_id'),
  ])
  const autoridades = new Map(inv.autoridades.map((a) => [a.id, a]))
  return {
    personas: sinError(p, 'personas'),
    credenciales: new Map((sinError(c, 'credenciales') as Credencial[]).map((x) => [x.persona_id, x])),
    autoridadDe: new Map(
      (sinError(pa, 'persona_autoridad') as { persona_id: number; autoridad_id: number }[]).map((x) => [
        x.persona_id,
        autoridades.get(x.autoridad_id),
      ]),
    ),
  }
}

/** Lee la lista de usuarios de cada lector y de titulares de cada controladora. */
export async function leerAparatos(env: Entorno, inv: Inventario): Promise<Lectura> {
  const lectura: Lectura = { lectores: {}, controladoras: {}, errores: [], leido_el: new Date().toISOString() }
  for (const l of inv.lectores) {
    try {
      const r = await env.puente.pedir<{ usuarios: UsuarioLector[] }>('lector.usuarios', { lector: l.device_id })
      lectura.lectores[l.device_id] = new Map(r.usuarios.map((u) => [u.user_id, u]))
    } catch (e) {
      lectura.lectores[l.device_id] = null
      lectura.errores.push(`${l.nombre}: ${(e as Error).message}`)
    }
  }
  for (const c of inv.controladoras) {
    try {
      const r = await env.puente.pedir<{ titulares: Titular[] }>('control.titulares', { controladora: c.serie })
      lectura.controladoras[c.serie] = new Map(r.titulares.map((t) => [t.user_id, t]))
    } catch (e) {
      lectura.controladoras[c.serie] = null
      lectura.errores.push(`Controladora ${c.serie}: ${(e as Error).message}`)
    }
  }
  return lectura
}

/** Guarda en Supabase qué aparatos tienen a cada persona (solo aparatos que respondieron). */
export async function guardarEstado(env: Entorno, inv: Inventario, personas: Persona[], lectura: Lectura): Promise<void> {
  comprobarEscritura(env)
  const filasLector = []
  const filasControl = []
  for (const p of personas) {
    for (const l of inv.lectores) {
      const m = lectura.lectores[l.device_id]
      if (m) filasLector.push({ persona_id: p.id, lector_id: l.id, presente: m.has(p.user_id), leido_el: lectura.leido_el })
    }
    for (const c of inv.controladoras) {
      const m = lectura.controladoras[c.serie]
      if (m) {
        filasControl.push({
          persona_id: p.id, controladora_id: c.id, presente: m.has(p.user_id),
          puertas: m.get(p.user_id)?.puertas ?? [], leido_el: lectura.leido_el,
        })
      }
    }
  }
  if (filasLector.length) sinError(await env.db.from('estado_lector').upsert(filasLector), 'estado_lector')
  if (filasControl.length) sinError(await env.db.from('estado_controladora').upsert(filasControl), 'estado_controladora')
}

async function marcarLector(env: Entorno, inv: Inventario, personaId: number, deviceIds: number[], presente: boolean) {
  const filas = inv.lectores
    .filter((l) => deviceIds.includes(l.device_id))
    .map((l) => ({ persona_id: personaId, lector_id: l.id, presente, leido_el: new Date().toISOString() }))
  if (filas.length) sinError(await env.db.from('estado_lector').upsert(filas), 'estado_lector')
}

async function marcarControladora(
  env: Entorno, inv: Inventario, personaId: number, serie: string, presente: boolean, puertas: number[],
) {
  const c = inv.controladoras.find((x) => x.serie === serie)!
  sinError(
    await env.db.from('estado_controladora').upsert({
      persona_id: personaId, controladora_id: c.id, presente, puertas, leido_el: new Date().toISOString(),
    }),
    'estado_controladora',
  )
}

// ------------------------------------------------------------------ personas

export interface NuevaPersona {
  user_id: number
  nombre: string
  codigo?: string | null
  apartamento_id: number | null
  autoridad_id: number | null
  huellas?: number
  tarjeta_em?: string | null
}

export async function crearPersona(env: Entorno, d: NuevaPersona): Promise<Persona> {
  comprobarEscritura(env)
  const persona = sinError(
    await env.db
      .from('personas')
      .insert({ user_id: d.user_id, nombre: d.nombre.trim(), codigo: d.codigo?.trim() || null, apartamento_id: d.apartamento_id })
      .select('id, user_id, nombre, codigo, apartamento_id, estado, fecha_alta, fecha_retiro')
      .single(),
    'Crear persona',
  ) as Persona
  sinError(
    await env.db.from('credenciales').insert({ persona_id: persona.id, huellas: d.huellas ?? 0, tarjeta_em: d.tarjeta_em ?? null }),
    'Credenciales',
  )
  if (d.autoridad_id) {
    sinError(await env.db.from('persona_autoridad').insert({ persona_id: persona.id, autoridad_id: d.autoridad_id }), 'Autoridad')
  }
  return persona
}

/** Un User ID está libre si no está en Supabase ni en ningún aparato que respondió. */
export async function userIdLibre(env: Entorno, inv: Inventario, userId: number): Promise<{ libre: boolean; motivo?: string }> {
  const r = sinError(await env.db.from('personas').select('nombre, estado').eq('user_id', userId), 'Buscar User ID') as {
    nombre: string; estado: string
  }[]
  if (r.length) return { libre: false, motivo: `Ya es de ${r[0].nombre} (${r[0].estado}) en Supabase` }
  const lectura = await leerAparatos(env, inv)
  for (const [d, m] of Object.entries(lectura.lectores)) {
    if (m?.has(userId)) return { libre: false, motivo: `Ya está en el lector ${d}` }
  }
  for (const [s, m] of Object.entries(lectura.controladoras)) {
    if (m?.has(userId)) return { libre: false, motivo: `Ya está en la controladora ${s}` }
  }
  if (lectura.errores.length) return { libre: false, motivo: `No se pudieron revisar todos los aparatos: ${lectura.errores.join('; ')}` }
  return { libre: true }
}

/**
 * Revisa el User ID elegido contra Supabase y TODOS los aparatos (una sola lectura).
 * Si está ocupado, propone el siguiente libre del apartamento.
 */
export async function verificarUserId(
  env: Entorno, inv: Inventario, apartamento: string, userId: number,
): Promise<{ userId: number | null; mensaje: string }> {
  const r = sinError(await env.db.from('personas').select('user_id'), 'Personas') as { user_id: number }[]
  const lectura = await leerAparatos(env, inv)
  if (lectura.errores.length) {
    throw new ErrorOperacion(`No se pudieron revisar todos los aparatos: ${lectura.errores.join('; ')}`)
  }
  const usados = new Set(r.map((x) => x.user_id))
  for (const m of [...Object.values(lectura.lectores), ...Object.values(lectura.controladoras)]) {
    m?.forEach((_, id) => usados.add(id))
  }
  if (!usados.has(userId)) return { userId, mensaje: `El User ID ${userId} está libre en Supabase y en todos los aparatos.` }
  const otro = proponerUserId(apartamento, usados)
  return otro
    ? { userId: otro, mensaje: `El ${userId} ya está en uso; el siguiente libre es ${otro} y está libre en todos lados.` }
    : { userId: null, mensaje: `El apartamento ${apartamento} ya usa todos sus User ID (1 a 9).` }
}

/** Importa a Supabase un User ID encontrado en los aparatos (apartamento por el patrón). */
export async function importarDesdeAparatos(
  env: Entorno, inv: Inventario, userId: number, nombre: string, autoridadId: number | null, lectura: Lectura,
): Promise<Persona> {
  const apto = apartamentoDeUserId(userId)
  const apartamento = inv.apartamentos.find((a) => a.numero === apto) ?? null
  const enLector = Object.values(lectura.lectores).map((m) => m?.get(userId)).find(Boolean)
  const persona = await crearPersona(env, {
    user_id: userId, nombre, apartamento_id: apartamento?.id ?? null, autoridad_id: autoridadId,
    huellas: enLector?.huellas ?? 0, tarjeta_em: enLector?.tarjeta ?? null,
  })
  await guardarEstado(env, inv, [persona], lectura)
  return persona
}

// ------------------------------------------------------------------ alta

export async function enrolar(
  env: Entorno, inv: Inventario, persona: Persona, deviceId: number, huellas: number, tarjeta: boolean,
): Promise<UsuarioLector> {
  comprobarEscritura(env)
  const r = await ejecutar<UsuarioLector>(
    env, 'lector.enrolar', { lector: deviceId, user_id: persona.user_id, huellas, tarjeta },
    { aparato: `lector ${deviceId}`, persona_id: persona.id },
  )
  sinError(
    await env.db.from('credenciales').update({ huellas: r.huellas, tarjeta_em: r.tarjeta }).eq('persona_id', persona.id),
    'Credenciales',
  )
  await marcarLector(env, inv, persona.id, [deviceId], true)
  return r
}

export interface ResultadoAparato {
  aparato: string
  ok: boolean
  mensaje?: string
}

export async function copiarALectores(
  env: Entorno, inv: Inventario, persona: Persona, origen: number, destinos?: number[],
): Promise<ResultadoAparato[]> {
  comprobarEscritura(env)
  const lista = destinos ?? inv.lectores.map((l) => l.device_id).filter((d) => d !== origen)
  if (!lista.length) return []
  const r = await ejecutar<{ resultados: { lector: number; ok: boolean; error?: { mensaje: string } }[] }>(
    env, 'lector.copiar', { origen, destinos: lista, user_id: persona.user_id },
    { aparato: `lector ${origen} → ${lista.join(', ')}`, persona_id: persona.id },
  )
  await marcarLector(env, inv, persona.id, r.resultados.filter((x) => x.ok).map((x) => x.lector), true)
  return r.resultados.map((x) => ({ aparato: `Lector ${x.lector}`, ok: x.ok, mensaje: x.error?.mensaje }))
}

export async function altaEnControladoras(
  env: Entorno, inv: Inventario, persona: Persona, autoridad: Autoridad | undefined, series?: string[],
): Promise<ResultadoAparato[]> {
  comprobarEscritura(env)
  if (!autoridad) throw new ErrorOperacion('La persona no tiene autoridad: no se sabe qué puertas darle.')
  const mapa = puertasPorControladora(autoridad, inv.controladoras, inv.puertas)
  const resultados: ResultadoAparato[] = []
  for (const c of inv.controladoras) {
    if (series && !series.includes(c.serie)) continue
    const puertas = mapa.get(c.serie) ?? []
    if (!puertas.length) continue // su autoridad no tiene puertas en esta controladora
    try {
      await ejecutar(env, 'control.agregar_titular', { controladora: c.serie, user_id: persona.user_id, puertas },
        { aparato: `controladora ${c.serie}`, persona_id: persona.id })
      await marcarControladora(env, inv, persona.id, c.serie, true, puertas)
      resultados.push({ aparato: `Controladora ${c.serie}`, ok: true, mensaje: `puertas ${puertas.join(', ')}` })
    } catch (e) {
      resultados.push({ aparato: `Controladora ${c.serie}`, ok: false, mensaje: (e as Error).message })
    }
  }
  return resultados
}

// ------------------------------------------------------------------ reparar

/** Copia al lector que le falta (desde uno que lo tenga) y da de alta en la controladora que le falte. */
export async function reparar(
  env: Entorno, inv: Inventario, fila: FilaEstado, autoridad: Autoridad | undefined,
): Promise<ResultadoAparato[]> {
  if (!fila.persona) throw new ErrorOperacion('Primero hay que importar a esta persona a Supabase.')
  const resultados: ResultadoAparato[] = []
  if (fila.faltaEnLectores.length) {
    const origen = Object.entries(fila.lectores).find(([, v]) => v === true)?.[0]
    if (!origen) {
      resultados.push({ aparato: 'Lectores', ok: false, mensaje: 'No está en ningún lector: hay que enrolarla de nuevo.' })
    } else {
      resultados.push(...(await copiarALectores(env, inv, fila.persona, Number(origen), fila.faltaEnLectores)))
    }
  }
  if (fila.faltaEnControladoras.length) {
    try {
      resultados.push(...(await altaEnControladoras(env, inv, fila.persona, autoridad, fila.faltaEnControladoras)))
    } catch (e) {
      resultados.push({ aparato: 'Controladoras', ok: false, mensaje: (e as Error).message })
    }
  }
  return resultados
}

// ------------------------------------------------------------------ baja

/** Marca retirada y la borra: primero de las controladoras (ya no abre), luego de los lectores. */
export async function darDeBaja(env: Entorno, inv: Inventario, persona: Persona): Promise<ResultadoAparato[]> {
  comprobarEscritura(env)
  sinError(
    await env.db.from('personas')
      .update({ estado: 'retirada', fecha_retiro: new Date().toISOString().slice(0, 10) })
      .eq('id', persona.id),
    'Marcar retirada',
  )
  const resultados: ResultadoAparato[] = []
  for (const c of inv.controladoras) {
    try {
      await ejecutar(env, 'control.borrar_titular', { controladora: c.serie, user_id: persona.user_id },
        { aparato: `controladora ${c.serie}`, persona_id: persona.id })
      await marcarControladora(env, inv, persona.id, c.serie, false, [])
      resultados.push({ aparato: `Controladora ${c.serie}`, ok: true })
    } catch (e) {
      resultados.push({ aparato: `Controladora ${c.serie}`, ok: false, mensaje: (e as Error).message })
    }
  }
  for (const l of inv.lectores) {
    try {
      await ejecutar(env, 'lector.borrar', { lector: l.device_id, user_id: persona.user_id },
        { aparato: `lector ${l.device_id}`, persona_id: persona.id })
      await marcarLector(env, inv, persona.id, [l.device_id], false)
      resultados.push({ aparato: l.nombre, ok: true })
    } catch (e) {
      resultados.push({ aparato: l.nombre, ok: false, mensaje: (e as Error).message })
    }
  }
  return resultados
}

// ------------------------------------------------------------------ eventos

/** Descarga los eventos nuevos de cada controladora y los sube sin duplicar. */
export async function descargarEventos(
  env: Entorno, inv: Inventario, personas: Persona[],
): Promise<{ controladora: string; nuevos: number; error?: string }[]> {
  comprobarEscritura(env)
  const personaDe = new Map(personas.map((p) => [p.user_id, p.id]))
  const salida = []
  for (const c of inv.controladoras) {
    try {
      const ultimo = sinError(
        await env.db.from('eventos').select('ocurrido_el').eq('controladora_id', c.id)
          .order('ocurrido_el', { ascending: false }).limit(1),
        'Último evento',
      ) as { ocurrido_el: string }[]
      const r = await env.puente.pedir<{ eventos: EventoPuente[] }>('control.eventos', {
        controladora: c.serie, ...(ultimo[0] ? { desde: ultimo[0].ocurrido_el } : {}),
      })
      const filas = r.eventos.map((e) => ({
        ocurrido_el: e.ocurrido_el, controladora_id: c.id, puerta: e.puerta,
        numero_recibido: e.numero_recibido, tipo: e.tipo,
        persona_id: e.numero_recibido !== null ? personaDe.get(e.numero_recibido) ?? null : null,
      }))
      let nuevos = 0
      if (filas.length) {
        const ins = sinError(
          await env.db.from('eventos')
            .upsert(filas, { onConflict: 'controladora_id,ocurrido_el,puerta,numero_recibido,tipo', ignoreDuplicates: true })
            .select('id'),
          'Guardar eventos',
        ) as { id: number }[]
        nuevos = ins.length
      }
      salida.push({ controladora: c.serie, nuevos })
    } catch (e) {
      salida.push({ controladora: c.serie, nuevos: 0, error: (e as Error).message })
    }
  }
  return salida
}
