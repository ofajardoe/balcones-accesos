import { useCallback, useEffect, useState } from 'react'
import { usePuente } from '../contextoPuente'
import { nombreApartamento, useAccion, useDatos } from '../componentes/comunes'
import { descargarEventos } from '../servicios/flujos'

function resumen(r: { controladora: string; nuevos: number; error?: string }[]): string {
  return r.map((x) => (x.error ? `${x.controladora}: error (${x.error})` : `${x.controladora}: ${x.nuevos} nuevos`)).join(' · ')
}

interface FilaEvento {
  id: number
  ocurrido_el: string
  controladora_id: number
  puerta: number | null
  numero_recibido: number | null
  tipo: string
  persona_id: number | null
}

const LIMITE = 300
const TIPO: Record<string, string> = { acceso_concedido: 'Entró', acceso_denegado: 'Rechazado' }

export function Eventos() {
  const { env, inv, datos } = useDatos()
  const { estado } = usePuente()
  const accion = useAccion()
  const { setError } = accion
  const [eventos, setEventos] = useState<FilaEvento[] | null>(null)
  const [filtro, setFiltro] = useState('')
  const [mensaje, setMensaje] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    const { data, error } = await env.db
      .from('eventos')
      .select('id, ocurrido_el, controladora_id, puerta, numero_recibido, tipo, persona_id')
      .order('ocurrido_el', { ascending: false })
      .limit(LIMITE)
    if (error) setError(error.message)
    else setEventos(data as FilaEvento[])
  }, [env, setError])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function descargar() {
    if (!inv || !datos) return
    setMensaje(null)
    const r = await accion.correr(() => descargarEventos(env, inv, datos.personas))
    if (r) {
      setMensaje(resumen(r))
      await cargar()
    }
  }

  const personas = new Map((datos?.personas ?? []).map((p) => [p.id, p]))
  const serie = (id: number) => inv?.controladoras.find((c) => c.id === id)?.serie ?? '?'
  const puerta = (cid: number, n: number | null) =>
    n === null ? '—' : inv?.puertas.find((p) => p.controladora_id === cid && p.numero === n)?.nombre_fisico || `Puerta ${n}`

  const texto = filtro.trim().toLowerCase()
  const lista = (eventos ?? []).filter((e) => {
    if (!texto) return true
    const p = e.persona_id ? personas.get(e.persona_id) : undefined
    return (
      String(e.numero_recibido ?? '').includes(texto) ||
      (p && (p.nombre.toLowerCase().includes(texto) || nombreApartamento(inv, p.apartamento_id).includes(texto)))
    )
  })

  return (
    <section className="pila">
      <div className="fila-titulo">
        <h2>Eventos</h2>
        <button disabled={estado.tipo !== 'conectado' || !inv || !datos || accion.trabajando} onClick={() => void descargar()}
          title={estado.tipo !== 'conectado' ? 'Conecta el puente para descargar' : undefined}>
          {accion.trabajando ? 'Descargando…' : 'Descargar eventos nuevos'}
        </button>
      </div>
      {mensaje && <p className="aviso">{mensaje}</p>}
      {accion.error && <p className="error">{accion.error}</p>}
      <input placeholder="Filtrar por nombre, apartamento o número" value={filtro} onChange={(e) => setFiltro(e.target.value)} />

      {!eventos ? (
        <p className="sub">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="sub">{eventos.length ? 'Ningún evento coincide.' : 'Todavía no hay eventos. Se descargan de las controladoras con el puente conectado.'}</p>
      ) : (
        <>
          <p className="sub">Últimos {Math.min(LIMITE, eventos.length)} eventos.</p>
          <table>
            <thead>
              <tr>
                <th>Fecha y hora</th>
                <th>Persona</th>
                <th>Puerta</th>
                <th>Controladora</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((e) => {
                const p = e.persona_id ? personas.get(e.persona_id) : undefined
                return (
                  <tr key={e.id}>
                    <td>{new Date(e.ocurrido_el).toLocaleString('es-CO')}</td>
                    <td>
                      {p ? <>{p.nombre}<span className="sub"> · {nombreApartamento(inv, p.apartamento_id)}</span></>
                        : <span className="sub">Número {e.numero_recibido ?? '—'} (no registrado)</span>}
                    </td>
                    <td>{puerta(e.controladora_id, e.puerta)}</td>
                    <td>{serie(e.controladora_id)}</td>
                    <td className={e.tipo === 'acceso_concedido' ? 'exito' : 'error'}>{TIPO[e.tipo] ?? e.tipo}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
