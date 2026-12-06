import { useCallback, useEffect, useState } from 'react'
import { supabase, type Perfil } from '../supabase'
import { Autoridades } from './Autoridades'

interface Apartamento {
  id: number
  numero: string
  piso: number | null
}
interface PersonaResumen {
  apartamento_id: number | null
  estado: 'activa' | 'retirada'
}
interface Lector {
  id: number
  device_id: number
  nombre: string
  puerta_fisica: string | null
  conteo_usuarios: number | null
  conteo_huellas: number | null
  conteo_tarjetas: number | null
}
interface Controladora {
  id: number
  serie: string
  ip: string | null
  puerto: number | null
  tipo: string | null
}
type Uso = 'peatonal' | 'garaje' | 'sin_uso'
interface Puerta {
  id: number
  controladora_id: number
  numero: number
  nombre_fisico: string | null
  uso: Uso
}

interface Datos {
  apartamentos: Apartamento[]
  personas: PersonaResumen[]
  lectores: Lector[]
  controladoras: Controladora[]
  puertas: Puerta[]
}

const PESTANAS = [
  { id: 'apartamentos', titulo: 'Apartamentos y personas' },
  { id: 'lectores', titulo: 'Lectores' },
  { id: 'controladoras', titulo: 'Controladoras y puertas' },
  { id: 'autoridades', titulo: 'Autoridades' },
] as const
type Pestana = (typeof PESTANAS)[number]['id']

const NOMBRE_USO: Record<Uso, string> = {
  peatonal: 'Peatonal',
  garaje: 'Garaje',
  sin_uso: 'Sin uso',
}

// Inventario de solo lectura para ambos perfiles. El administrador del sistema
// puede nombrar puertas y lectores (para armar el mapa de puertas en el edificio).
export function Inventario({ perfil }: { perfil: Perfil }) {
  const [pestana, setPestana] = useState<Pestana>('apartamentos')
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const puedeEditar = perfil.rol === 'admin_sistema'

  const cargar = useCallback(async () => {
    const [a, p, l, c, pu] = await Promise.all([
      supabase.from('apartamentos').select('id, numero, piso').order('numero'),
      supabase.from('personas').select('apartamento_id, estado'),
      supabase
        .from('lectores')
        .select('id, device_id, nombre, puerta_fisica, conteo_usuarios, conteo_huellas, conteo_tarjetas')
        .order('device_id'),
      supabase.from('controladoras').select('id, serie, ip, puerto, tipo').order('serie'),
      supabase
        .from('puertas')
        .select('id, controladora_id, numero, nombre_fisico, uso')
        .order('controladora_id')
        .order('numero'),
    ])
    const fallo = [a, p, l, c, pu].find((r) => r.error)
    if (fallo?.error) {
      setError('No se pudo cargar el inventario: ' + fallo.error.message)
      return
    }
    setError(null)
    setDatos({
      apartamentos: a.data as Apartamento[],
      personas: p.data as PersonaResumen[],
      lectores: l.data as Lector[],
      controladoras: c.data as Controladora[],
      puertas: pu.data as Puerta[],
    })
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function guardar(tabla: 'lectores' | 'puertas', id: number, cambios: Record<string, unknown>) {
    const { error } = await supabase.from(tabla).update(cambios).eq('id', id)
    if (error) {
      setError('No se pudo guardar: ' + error.message)
      return
    }
    await cargar()
  }

  return (
    <section>
      <nav className="pestanas" role="tablist">
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={pestana === p.id}
            className={pestana === p.id ? 'activa' : ''}
            onClick={() => setPestana(p.id)}
          >
            {p.titulo}
          </button>
        ))}
      </nav>

      {error && <p className="error">{error}</p>}
      {!datos && !error && <p className="sub">Cargando…</p>}

      {datos && pestana === 'apartamentos' && <TablaApartamentos datos={datos} />}
      {datos && pestana === 'lectores' && (
        <TablaLectores lectores={datos.lectores} puedeEditar={puedeEditar} guardar={guardar} />
      )}
      {datos && pestana === 'controladoras' && (
        <TablaControladoras datos={datos} puedeEditar={puedeEditar} guardar={guardar} />
      )}
      {datos && pestana === 'autoridades' && <Autoridades puedeEditar={puedeEditar} />}
    </section>
  )
}

function TablaApartamentos({ datos }: { datos: Datos }) {
  const activas = (id: number) =>
    datos.personas.filter((p) => p.apartamento_id === id && p.estado === 'activa').length
  const total = datos.personas.filter((p) => p.estado === 'activa').length

  return (
    <>
      <p className="sub">
        {datos.apartamentos.length} apartamentos · {total} personas activas.
        {total === 0 && ' Las personas se registran al leer los lectores (fase 3) o con el asistente de alta (fase 4).'}
      </p>
      <table>
        <thead>
          <tr>
            <th>Apartamento</th>
            <th>Piso</th>
            <th className="num">Personas activas</th>
          </tr>
        </thead>
        <tbody>
          {datos.apartamentos.map((a) => (
            <tr key={a.id}>
              <td>{a.numero}</td>
              <td>{a.piso ?? '—'}</td>
              <td className="num">{activas(a.id)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

type Guardar = (tabla: 'lectores' | 'puertas', id: number, cambios: Record<string, unknown>) => Promise<void>

function TablaLectores({
  lectores,
  puedeEditar,
  guardar,
}: {
  lectores: Lector[]
  puedeEditar: boolean
  guardar: Guardar
}) {
  const conteo = (n: number | null) => (n === null ? '—' : n)
  return (
    <>
      <p className="sub">
        {lectores.length} lectores en la línea RS485. Los conteos se llenan cuando el puente los lea.
      </p>
      <table>
        <thead>
          <tr>
            <th className="num">ID</th>
            <th>Nombre</th>
            <th>Puerta física</th>
            <th className="num">Usuarios</th>
            <th className="num">Huellas</th>
            <th className="num">Tarjetas</th>
          </tr>
        </thead>
        <tbody>
          {lectores.map((l) => (
            <tr key={l.id}>
              <td className="num">{l.device_id}</td>
              <td>
                <Texto
                  valor={l.nombre}
                  editable={puedeEditar}
                  obligatorio
                  etiqueta={`Nombre del lector ${l.device_id}`}
                  alGuardar={(v) => guardar('lectores', l.id, { nombre: v })}
                />
              </td>
              <td>
                <Texto
                  valor={l.puerta_fisica}
                  editable={puedeEditar}
                  etiqueta={`Puerta física del lector ${l.device_id}`}
                  alGuardar={(v) => guardar('lectores', l.id, { puerta_fisica: v })}
                />
              </td>
              <td className="num">{conteo(l.conteo_usuarios)}</td>
              <td className="num">{conteo(l.conteo_huellas)}</td>
              <td className="num">{conteo(l.conteo_tarjetas)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function TablaControladoras({
  datos,
  puedeEditar,
  guardar,
}: {
  datos: Datos
  puedeEditar: boolean
  guardar: Guardar
}) {
  return (
    <>
      {datos.controladoras.map((c) => (
        <div key={c.id} className="bloque">
          <h2>
            Controladora {c.serie}
            <span className="sub">
              {' '}
              · {c.tipo ?? 'sin tipo'} · {c.ip ?? 'sin IP'}
              {c.puerto ? `:${c.puerto}` : ''}
            </span>
          </h2>
          <table>
            <thead>
              <tr>
                <th className="num">Puerta</th>
                <th>Nombre físico</th>
                <th>Uso</th>
              </tr>
            </thead>
            <tbody>
              {datos.puertas
                .filter((p) => p.controladora_id === c.id)
                .map((p) => (
                  <tr key={p.id}>
                    <td className="num">{p.numero}</td>
                    <td>
                      <Texto
                        valor={p.nombre_fisico}
                        editable={puedeEditar}
                        etiqueta={`Nombre de la puerta ${p.numero} de ${c.serie}`}
                        alGuardar={(v) => guardar('puertas', p.id, { nombre_fisico: v })}
                      />
                    </td>
                    <td>
                      {puedeEditar ? (
                        <select
                          aria-label={`Uso de la puerta ${p.numero} de ${c.serie}`}
                          value={p.uso}
                          onChange={(e) => void guardar('puertas', p.id, { uso: e.target.value })}
                        >
                          {Object.entries(NOMBRE_USO).map(([v, t]) => (
                            <option key={v} value={v}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : (
                        NOMBRE_USO[p.uso]
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  )
}

// Celda de texto que se guarda al salir del campo o con Enter (Esc cancela).
export function Texto({
  valor,
  editable,
  etiqueta,
  obligatorio = false,
  alGuardar,
}: {
  valor: string | null
  editable: boolean
  etiqueta: string
  obligatorio?: boolean
  alGuardar: (v: string | null) => Promise<void>
}) {
  const [borrador, setBorrador] = useState(valor ?? '')
  useEffect(() => setBorrador(valor ?? ''), [valor])

  if (!editable) return <>{valor || '—'}</>

  function confirmar() {
    const limpio = borrador.trim()
    if (limpio === (valor ?? '')) return
    if (obligatorio && !limpio) {
      setBorrador(valor ?? '')
      return
    }
    void alGuardar(limpio || null)
  }

  return (
    <input
      className="celda"
      aria-label={etiqueta}
      placeholder="Sin definir"
      value={borrador}
      onChange={(e) => setBorrador(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setBorrador(valor ?? '')
          e.currentTarget.blur()
        }
      }}
    />
  )
}
