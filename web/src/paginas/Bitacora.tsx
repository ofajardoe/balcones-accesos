import { useEffect, useState } from 'react'
import { useDatos } from '../componentes/comunes'

interface Operacion {
  id: number
  creado_en: string
  perfil_id: string
  orden: string
  aparato: string | null
  persona_id: number | null
  resultado: 'ok' | 'error' | 'pendiente'
  detalle: unknown
}

const LIMITE = 300

// Bitácora: cada orden que la app envió al puente, quién y con qué resultado.
export function Bitacora() {
  const { env, datos } = useDatos()
  const [ops, setOps] = useState<Operacion[] | null>(null)
  const [perfiles, setPerfiles] = useState<Map<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [soloErrores, setSoloErrores] = useState(false)
  const [abierta, setAbierta] = useState<number | null>(null)

  useEffect(() => {
    void (async () => {
      const [o, p] = await Promise.all([
        env.db.from('operaciones').select('id, creado_en, perfil_id, orden, aparato, persona_id, resultado, detalle')
          .order('creado_en', { ascending: false }).limit(LIMITE),
        env.db.from('perfiles').select('id, nombre'),
      ])
      if (o.error || p.error) return setError((o.error ?? p.error)!.message)
      setOps(o.data as Operacion[])
      setPerfiles(new Map((p.data as { id: string; nombre: string }[]).map((x) => [x.id, x.nombre])))
    })()
  }, [env])

  const personas = new Map((datos?.personas ?? []).map((p) => [p.id, p]))
  const lista = (ops ?? []).filter((o) => !soloErrores || o.resultado === 'error')

  return (
    <section className="pila">
      <h2>Bitácora</h2>
      <label className="casilla">
        <input type="checkbox" checked={soloErrores} onChange={(e) => setSoloErrores(e.target.checked)} /> Solo errores
      </label>
      {error && <p className="error">{error}</p>}
      {!ops ? (
        <p className="sub">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="sub">No hay operaciones registradas.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Cuándo</th>
              <th>Quién</th>
              <th>Orden</th>
              <th>Aparato</th>
              <th>Persona</th>
              <th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((o) => {
              const p = o.persona_id ? personas.get(o.persona_id) : undefined
              return (
                <tr key={o.id} onClick={() => setAbierta(abierta === o.id ? null : o.id)} className="clicable">
                  <td>{new Date(o.creado_en).toLocaleString('es-CO')}</td>
                  <td>{perfiles.get(o.perfil_id) ?? '—'}</td>
                  <td><code>{o.orden}</code></td>
                  <td>{o.aparato ?? '—'}</td>
                  <td>{p ? `${p.nombre} (${p.user_id})` : '—'}</td>
                  <td className={o.resultado === 'ok' ? 'exito' : 'error'}>
                    {o.resultado === 'ok' ? 'Bien' : o.resultado === 'error' ? 'Error' : 'Pendiente'}
                    {abierta === o.id && <pre className="detalle">{JSON.stringify(o.detalle, null, 2)}</pre>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
