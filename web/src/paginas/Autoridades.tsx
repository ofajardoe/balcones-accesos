import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../supabase'
import { Texto } from './Inventario'

interface Autoridad {
  id: number
  nombre: string
  descripcion: string | null
}
interface Controladora {
  id: number
  serie: string
}
interface Puerta {
  id: number
  controladora_id: number
  numero: number
  nombre_fisico: string | null
  uso: 'peatonal' | 'garaje' | 'sin_uso'
}
interface Datos {
  autoridades: Autoridad[]
  controladoras: Controladora[]
  puertas: Puerta[]
  relaciones: { autoridad_id: number; puerta_id: number }[]
  usos: { autoridad_id: number }[]
}

// Deja constancia en la bitácora de cada cambio de configuración.
async function registrar(orden: string, detalle: unknown, ok: boolean) {
  const { error } = await supabase
    .from('operaciones')
    .insert({ orden, aparato: 'Supabase', resultado: ok ? 'ok' : 'error', detalle })
  if (error) console.error('No se pudo registrar en la bitácora', error)
}

// Autoridades: qué puertas abre cada grupo de personas. Las ven ambos perfiles;
// solo el administrador del sistema las crea, cambia o borra (RLS lo exige igual).
export function Autoridades({ puedeEditar }: { puedeEditar: boolean }) {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [porBorrar, setPorBorrar] = useState<number | null>(null)

  const cargar = useCallback(async () => {
    const [a, c, p, r, u] = await Promise.all([
      supabase.from('autoridades').select('id, nombre, descripcion').order('nombre'),
      supabase.from('controladoras').select('id, serie').order('serie'),
      supabase.from('puertas').select('id, controladora_id, numero, nombre_fisico, uso').order('numero'),
      supabase.from('autoridad_puertas').select('autoridad_id, puerta_id'),
      supabase.from('persona_autoridad').select('autoridad_id'),
    ])
    const fallo = [a, c, p, r, u].find((x) => x.error)
    if (fallo?.error) {
      setError('No se pudieron cargar las autoridades: ' + fallo.error.message)
      return
    }
    setDatos({
      autoridades: a.data as Autoridad[],
      controladoras: c.data as Controladora[],
      puertas: p.data as Puerta[],
      relaciones: r.data as Datos['relaciones'],
      usos: u.data as Datos['usos'],
    })
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  // Ejecuta un cambio, lo registra y recarga. Devuelve true si salió bien.
  async function cambiar(orden: string, detalle: unknown, fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setTrabajando(true)
    setError(null)
    const { error } = await fn()
    await registrar(orden, error ? { ...(detalle as object), error: error.message } : detalle, !error)
    if (error) setError('No se pudo guardar: ' + traducir(error.message))
    await cargar()
    setTrabajando(false)
    return !error
  }

  async function crear(e: FormEvent) {
    e.preventDefault()
    const n = nombre.trim()
    if (!n) return
    const ok = await cambiar('autoridad.crear', { nombre: n }, () =>
      supabase.from('autoridades').insert({ nombre: n, descripcion: descripcion.trim() || null }),
    )
    if (ok) {
      setNombre('')
      setDescripcion('')
    }
  }

  function alternarPuerta(a: Autoridad, p: Puerta, marcada: boolean) {
    const detalle = { autoridad: a.nombre, puerta_id: p.id }
    // Se marca de inmediato; si Supabase lo rechaza, la recarga lo deja como estaba.
    setDatos((d) => d && {
      ...d,
      relaciones: marcada
        ? d.relaciones.filter((r) => !(r.autoridad_id === a.id && r.puerta_id === p.id))
        : [...d.relaciones, { autoridad_id: a.id, puerta_id: p.id }],
    })
    void (marcada
      ? cambiar('autoridad.quitar_puerta', detalle, () =>
          supabase.from('autoridad_puertas').delete().eq('autoridad_id', a.id).eq('puerta_id', p.id),
        )
      : cambiar('autoridad.agregar_puerta', detalle, () =>
          supabase.from('autoridad_puertas').insert({ autoridad_id: a.id, puerta_id: p.id }),
        ))
  }

  async function borrar(a: Autoridad) {
    setPorBorrar(null)
    await cambiar('autoridad.borrar', { nombre: a.nombre }, () => supabase.from('autoridades').delete().eq('id', a.id))
  }

  if (!datos) return error ? <p className="error">{error}</p> : <p className="sub">Cargando…</p>

  const personasCon = (id: number) => datos.usos.filter((u) => u.autoridad_id === id).length
  const tiene = (a: number, p: number) => datos.relaciones.some((r) => r.autoridad_id === a && r.puerta_id === p)

  return (
    <div className="pila">
      <p className="sub">
        Una autoridad es el grupo de puertas que se le da a una persona en las controladoras. El asistente de alta pide
        elegir una.
      </p>
      {error && <p className="error">{error}</p>}

      {puedeEditar && (
        <form className="formulario" onSubmit={(e) => void crear(e)}>
          <label>
            Nombre de la autoridad nueva
            <input required placeholder="Ej. Residentes" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </label>
          <label>
            Descripción <span className="sub">(opcional)</span>
            <input placeholder="Ej. Puertas peatonales" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
          </label>
          <div className="acciones">
            <button type="submit" disabled={!nombre.trim() || trabajando}>Crear autoridad</button>
          </div>
        </form>
      )}

      {datos.autoridades.length === 0 && (
        <p className="aviso">
          Todavía no hay autoridades.{' '}
          {puedeEditar ? 'Crea al menos una para poder dar de alta residentes.' : 'El administrador del sistema debe crearlas.'}
        </p>
      )}

      {datos.autoridades.map((a) => {
        const personas = personasCon(a.id)
        const puertas = datos.relaciones.filter((r) => r.autoridad_id === a.id).length
        return (
          <div key={a.id} className="autoridad">
            <div className="fila-titulo">
              <h2>
                <Texto valor={a.nombre} editable={puedeEditar} obligatorio etiqueta={`Nombre de la autoridad ${a.nombre}`}
                  alGuardar={async (v) => { await cambiar('autoridad.renombrar', { antes: a.nombre, despues: v }, () =>
                    supabase.from('autoridades').update({ nombre: v }).eq('id', a.id)) }} />
              </h2>
              <span className="sub">{puertas} puerta(s) · {personas} persona(s)</span>
            </div>
            <Texto valor={a.descripcion} editable={puedeEditar} etiqueta={`Descripción de ${a.nombre}`}
              alGuardar={async (v) => { await cambiar('autoridad.describir', { autoridad: a.nombre }, () =>
                supabase.from('autoridades').update({ descripcion: v }).eq('id', a.id)) }} />

            {puedeEditar && personas > 0 && (
              <p className="aviso">
                Cambiar las puertas aquí no modifica las controladoras: las {personas} persona(s) que ya tienen esta
                autoridad conservan las puertas anteriores hasta que se les vuelva a dar de alta en las controladoras.
              </p>
            )}

            <div className="grupos-puertas">
              {datos.controladoras.map((c) => (
                <fieldset key={c.id}>
                  <legend>Controladora {c.serie}</legend>
                  {datos.puertas.filter((p) => p.controladora_id === c.id).map((p) => {
                    const marcada = tiene(a.id, p.id)
                    const texto = `Puerta ${p.numero}${p.nombre_fisico ? ` · ${p.nombre_fisico}` : ''}`
                    return (
                      <label key={p.id} className={`casilla${p.uso === 'sin_uso' ? ' tenue' : ''}`}>
                        <input type="checkbox" checked={marcada} disabled={!puedeEditar || trabajando}
                          onChange={() => alternarPuerta(a, p, marcada)} />
                        {texto}
                        {p.uso === 'sin_uso' && <span className="sub"> (sin uso)</span>}
                      </label>
                    )
                  })}
                </fieldset>
              ))}
            </div>

            {puedeEditar && (
              <div className="acciones">
                {porBorrar === a.id ? (
                  <>
                    <span>¿Borrar la autoridad {a.nombre}? No toca los aparatos.</span>
                    <button className="peligro" disabled={trabajando} onClick={() => void borrar(a)}>Sí, borrar</button>
                    <button className="secundario" onClick={() => setPorBorrar(null)}>Cancelar</button>
                  </>
                ) : (
                  <button className="secundario" disabled={personas > 0 || trabajando} onClick={() => setPorBorrar(a.id)}
                    title={personas > 0 ? 'Hay personas con esta autoridad: cámbiales la autoridad primero' : undefined}>
                    Borrar autoridad
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function traducir(mensaje: string): string {
  if (mensaje.includes('duplicate key')) return 'ya existe una autoridad con ese nombre.'
  if (mensaje.includes('foreign key')) return 'hay personas con esta autoridad.'
  if (mensaje.includes('row-level security')) return 'solo el administrador del sistema puede cambiar autoridades.'
  return mensaje
}
