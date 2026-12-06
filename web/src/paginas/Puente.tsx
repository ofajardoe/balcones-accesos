import { useState, type FormEvent } from 'react'
import { supabase, type Perfil } from '../supabase'
import { usePuente } from '../contextoPuente'
import { URL_PUENTE } from '../puente'

interface EstadoDelPuente {
  version: string
  modo: 'simulador' | 'real'
  lectores: number[]
  controladoras: string[]
}
interface InfoLector {
  usuarios: number
  huellas: number
  tarjetas: number
}
interface EstadoControladora {
  en_linea: boolean
  hora: string
}

type Fila =
  | { clase: 'lector'; id: string; nombre: string; ok: true; detalle: string }
  | { clase: 'controladora'; id: string; nombre: string; ok: true; detalle: string; desfaseMin: number }
  | { clase: 'lector' | 'controladora'; id: string; nombre: string; ok: false; detalle: string }

// Conexión con el puente y verificación de que se ven todos los aparatos
// antes de operar (flujo común del diseño).
export function Puente({ perfil }: { perfil: Perfil }) {
  const { estado, cliente } = usePuente()
  const [codigo, setCodigo] = useState('')
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [verificando, setVerificando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function emparejar(e: FormEvent) {
    e.preventDefault()
    void cliente.emparejar(codigo)
    setCodigo('')
  }

  async function verificar() {
    setVerificando(true)
    setError(null)
    try {
      const [l, c, delPuente] = await Promise.all([
        supabase.from('lectores').select('device_id, nombre').order('device_id'),
        supabase.from('controladoras').select('serie').order('serie'),
        cliente.pedir<EstadoDelPuente>('puente.estado'),
      ])
      if (l.error || c.error) throw new Error((l.error ?? c.error)!.message)

      const resultado: Fila[] = []
      for (const lector of l.data) {
        const id = String(lector.device_id)
        if (!delPuente.lectores.includes(lector.device_id)) {
          resultado.push({ clase: 'lector', id, nombre: lector.nombre, ok: false, detalle: 'No está en la configuración del puente' })
          continue
        }
        try {
          const info = await cliente.pedir<InfoLector>('lector.info', { lector: lector.device_id })
          resultado.push({
            clase: 'lector', id, nombre: lector.nombre, ok: true,
            detalle: `${info.usuarios} usuarios · ${info.huellas} huellas · ${info.tarjetas} tarjetas`,
          })
        } catch (e) {
          resultado.push({ clase: 'lector', id, nombre: lector.nombre, ok: false, detalle: (e as Error).message })
        }
      }
      for (const { serie } of c.data) {
        const nombre = `Controladora ${serie}`
        if (!delPuente.controladoras.includes(serie)) {
          resultado.push({ clase: 'controladora', id: serie, nombre, ok: false, detalle: 'No está en la configuración del puente' })
          continue
        }
        try {
          const est = await cliente.pedir<EstadoControladora>('control.estado', { controladora: serie })
          const desfaseMin = Math.round((new Date(est.hora).getTime() - Date.now()) / 60_000)
          resultado.push({
            clase: 'controladora', id: serie, nombre, ok: est.en_linea, desfaseMin,
            detalle: est.en_linea ? `En línea · hora ${new Date(est.hora).toLocaleTimeString('es-CO')}` : 'Fuera de línea',
          } as Fila)
        } catch (e) {
          resultado.push({ clase: 'controladora', id: serie, nombre, ok: false, detalle: (e as Error).message })
        }
      }
      setFilas(resultado)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setVerificando(false)
    }
  }

  async function ponerHora(serie: string) {
    try {
      await cliente.pedir('control.hora', { controladora: serie })
      await verificar()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const todoBien = filas !== null && filas.length > 0 && filas.every((f) => f.ok)

  return (
    <section className="pila">
      <h2>Conexión con el puente</h2>

      {estado.tipo === 'desconectado' && (
        <div className="aviso">
          <p>
            Abre el programa puente en este portátil y pulsa Conectar.
            {estado.motivo && <><br /><span className="error">{estado.motivo}</span></>}
          </p>
          <p className="sub">
            La primera vez, Chrome o Edge pedirá permiso para acceder a dispositivos de la red local: hay que permitirlo.
          </p>
          <button onClick={() => cliente.conectar()}>Conectar</button>
        </div>
      )}

      {estado.tipo === 'conectando' && <p className="sub">Conectando con {URL_PUENTE}…</p>}

      {estado.tipo === 'emparejar' && (
        <form className="aviso" onSubmit={emparejar}>
          <p>Escribe el código de 6 dígitos que muestra la ventana del puente.</p>
          <label>
            Código
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              required
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
            />
          </label>
          {estado.error && <p className="error">{estado.error}</p>}
          <button type="submit">Emparejar</button>
        </form>
      )}

      {estado.tipo === 'conectado' && (
        <>
          <p>
            Conectado · puente {estado.version} ·{' '}
            <strong>{estado.modo === 'simulador' ? 'modo simulador' : 'aparatos reales'}</strong>
            <button className="secundario" onClick={() => cliente.desconectar()}>Desconectar</button>
          </p>
          {estado.modo === 'simulador' && (
            <p className="aviso">
              Modo simulador: los lectores y controladoras son de prueba. Nada de lo que muestren corresponde al edificio.
            </p>
          )}
          <div>
            <button onClick={() => void verificar()} disabled={verificando}>
              {verificando ? 'Verificando…' : 'Verificar aparatos'}
            </button>
          </div>
        </>
      )}

      {error && <p className="error">{error}</p>}

      {filas && estado.tipo === 'conectado' && (
        <>
          <p className={todoBien ? 'exito' : 'error'}>
            {todoBien
              ? `Se ven los ${filas.length} aparatos. Se puede operar.`
              : 'Hay aparatos que no responden: revisa el cable serial y el Wi-Fi antes de operar.'}
          </p>
          <table>
            <thead>
              <tr>
                <th>Aparato</th>
                <th>Estado</th>
                <th>Detalle</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.clase + f.id}>
                  <td>{f.nombre}</td>
                  <td className={f.ok ? 'exito' : 'error'}>{f.ok ? 'Responde' : 'Falla'}</td>
                  <td>
                    {f.detalle}
                    {'desfaseMin' in f && f.desfaseMin !== 0 && (
                      <span className="sub"> · desfase {f.desfaseMin > 0 ? '+' : ''}{f.desfaseMin} min</span>
                    )}
                  </td>
                  <td>
                    {'desfaseMin' in f && f.desfaseMin !== 0 && perfil.rol === 'admin_sistema' && (
                      <button className="secundario" onClick={() => void ponerHora(f.id)}>Poner hora</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  )
}
