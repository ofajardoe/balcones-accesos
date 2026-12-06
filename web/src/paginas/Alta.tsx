import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { RequierePuente, Resultados, useAccion, useDatos } from '../componentes/comunes'
import {
  altaEnControladoras, copiarALectores, crearPersona, enrolar, verificarUserId, type ResultadoAparato,
} from '../servicios/flujos'
import { proponerUserId } from '../servicios/logica'
import type { Persona, UsuarioLector } from '../servicios/tipos'

type Paso = 'datos' | 'enrolar' | 'copiar' | 'controladoras' | 'listo'
const PASOS: { id: Paso; titulo: string }[] = [
  { id: 'datos', titulo: 'Datos' },
  { id: 'enrolar', titulo: 'Huella y tarjeta' },
  { id: 'copiar', titulo: 'Copiar a lectores' },
  { id: 'controladoras', titulo: 'Controladoras' },
  { id: 'listo', titulo: 'Prueba' },
]

// Asistente de alta, en el orden del diseño. La persona se guarda en Supabase
// antes de tocar los aparatos: si algo falla a mitad, queda visible en Estado.
export function Alta() {
  const { env, inv, datos } = useDatos()
  const accion = useAccion()
  const [paso, setPaso] = useState<Paso>('datos')

  const [apartamentoId, setApartamentoId] = useState<number | ''>('')
  const [userId, setUserId] = useState('')
  const [nombre, setNombre] = useState('')
  const [codigo, setCodigo] = useState('')
  const [autoridadId, setAutoridadId] = useState<number | ''>('')
  const [libre, setLibre] = useState<{ libre: boolean; mensaje: string } | null>(null)

  const [persona, setPersona] = useState<Persona | null>(null)
  const [lector, setLector] = useState<number | ''>('')
  const [huellas, setHuellas] = useState(2)
  const [tarjeta, setTarjeta] = useState(true)
  const [enrolado, setEnrolado] = useState<UsuarioLector | null>(null)
  const [resultados, setResultados] = useState<ResultadoAparato[]>([])

  const usados = useMemo(() => new Set((datos?.personas ?? []).map((p) => p.user_id)), [datos])
  const apartamento = inv?.apartamentos.find((a) => a.id === apartamentoId)
  const autoridad = inv?.autoridades.find((a) => a.id === autoridadId)

  useEffect(() => {
    if (inv && lector === '' && inv.lectores.length) setLector(inv.lectores[0].device_id)
    if (inv && autoridadId === '' && inv.autoridades.length === 1) setAutoridadId(inv.autoridades[0].id)
  }, [inv, lector, autoridadId])

  function elegirApartamento(id: number | '') {
    setApartamentoId(id)
    setLibre(null)
    const a = inv?.apartamentos.find((x) => x.id === id)
    setUserId(a ? String(proponerUserId(a.numero, usados) ?? '') : '')
  }

  async function verificar(e: FormEvent) {
    e.preventDefault()
    if (!inv || !apartamento) return
    const r = await accion.correr(() => verificarUserId(env, inv, apartamento.numero, Number(userId)))
    if (!r) return
    if (r.userId !== null) setUserId(String(r.userId))
    setLibre({ libre: r.userId !== null, mensaje: r.mensaje })
  }

  async function crear() {
    if (!inv || !libre?.libre) return
    const p = await accion.correr(() =>
      crearPersona(env, {
        user_id: Number(userId), nombre, codigo, apartamento_id: apartamentoId || null, autoridad_id: autoridadId || null,
      }),
    )
    if (p) {
      setPersona(p)
      setPaso('enrolar')
    }
  }

  async function hacerEnrolar() {
    if (!inv || !persona || lector === '') return
    const r = await accion.correr(() => enrolar(env, inv, persona, lector, huellas, tarjeta))
    if (r) {
      setEnrolado(r)
      setPaso('copiar')
    }
  }

  async function hacerCopiar() {
    if (!inv || !persona || lector === '') return
    const r = await accion.correr(() => copiarALectores(env, inv, persona, lector))
    if (r) {
      setResultados(r)
      if (r.every((x) => x.ok)) setPaso('controladoras')
    }
  }

  async function hacerControladoras() {
    if (!inv || !persona) return
    const r = await accion.correr(() => altaEnControladoras(env, inv, persona, autoridad))
    if (r) {
      setResultados(r)
      if (r.every((x) => x.ok)) setPaso('listo')
    }
  }

  const userIdValido = /^\d{4}$/.test(userId) && apartamento && userId.startsWith(apartamento.numero)

  return (
    <section className="pila">
      <h2>Nuevo residente</h2>
      <ol className="pasos">
        {PASOS.map((p) => (
          <li key={p.id} className={p.id === paso ? 'actual' : PASOS.findIndex((x) => x.id === paso) > PASOS.findIndex((x) => x.id === p.id) ? 'hecho' : ''}>
            {p.titulo}
          </li>
        ))}
      </ol>

      <RequierePuente para="dar de alta">
        {!inv || !datos ? (
          <p className="sub">Cargando…</p>
        ) : (
          <>
            {paso === 'datos' && (
              <form className="formulario" onSubmit={verificar}>
                <label>
                  Apartamento
                  <select required value={apartamentoId} onChange={(e) => elegirApartamento(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Elige…</option>
                    {inv.apartamentos.map((a) => <option key={a.id} value={a.id}>{a.numero}</option>)}
                  </select>
                </label>
                <div className="campo">
                  <label>
                    User ID
                    <input required inputMode="numeric" aria-describedby="ayuda-user-id" value={userId}
                      onChange={(e) => { setUserId(e.target.value.trim()); setLibre(null) }} />
                  </label>
                  <span id="ayuda-user-id" className="sub">3 dígitos del apartamento + 1 del usuario. Se propone el primero libre.</span>
                </div>
                <label>
                  Nombre
                  <input required value={nombre} onChange={(e) => setNombre(e.target.value)} />
                </label>
                <label>
                  Código <span className="sub">(opcional, ej. BAC2002)</span>
                  <input value={codigo} onChange={(e) => setCodigo(e.target.value)} />
                </label>
                <label>
                  Autoridad
                  <select required value={autoridadId} onChange={(e) => setAutoridadId(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">Elige…</option>
                    {inv.autoridades.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                  </select>
                  {inv.autoridades.length === 0 && (
                    <span className="error">No hay autoridades: el administrador del sistema debe crearlas primero.</span>
                  )}
                </label>

                {userId && !userIdValido && <p className="error">El User ID debe tener 4 dígitos y empezar por el número del apartamento.</p>}
                {libre && <p className={libre.libre ? 'exito' : 'error'}>{libre.mensaje}</p>}

                <div className="acciones">
                  {!libre?.libre ? (
                    <button type="submit" disabled={!userIdValido || accion.trabajando}>
                      {accion.trabajando ? 'Revisando aparatos…' : 'Verificar User ID'}
                    </button>
                  ) : (
                    <button type="button" disabled={!nombre.trim() || !autoridadId || accion.trabajando} onClick={() => void crear()}>
                      Guardar y continuar
                    </button>
                  )}
                </div>
              </form>
            )}

            {paso === 'enrolar' && persona && (
              <div className="formulario">
                <p><strong>{persona.nombre}</strong> · User ID {persona.user_id} quedó guardado en Supabase.</p>
                <label>
                  Lector donde se enrola
                  <select value={lector} onChange={(e) => setLector(Number(e.target.value))}>
                    {inv.lectores.map((l) => <option key={l.id} value={l.device_id}>{l.nombre}</option>)}
                  </select>
                </label>
                <label>
                  Huellas
                  <select value={huellas} onChange={(e) => setHuellas(Number(e.target.value))}>
                    <option value={2}>2 dedos</option>
                    <option value={1}>1 dedo</option>
                    <option value={0}>Ninguna (solo tarjeta)</option>
                  </select>
                </label>
                <label className="casilla">
                  <input type="checkbox" checked={tarjeta} onChange={(e) => setTarjeta(e.target.checked)} /> Registrar tarjeta
                </label>
                <p className="sub">Al pulsar, el lector queda esperando: la persona pone los dedos y acerca la tarjeta.</p>
                <div className="acciones">
                  <button disabled={accion.trabajando || (huellas === 0 && !tarjeta)} onClick={() => void hacerEnrolar()}>
                    {accion.trabajando ? 'Esperando al lector…' : 'Poner lector en modo enrolar'}
                  </button>
                </div>
              </div>
            )}

            {paso === 'copiar' && persona && enrolado && (
              <div className="formulario">
                <p className="exito">
                  Enrolado en el lector {lector}: {enrolado.huellas} huella(s){enrolado.tarjeta ? ' y tarjeta' : ''}.
                </p>
                <p>Ahora se copia a los otros {inv.lectores.length - 1} lectores.</p>
                <div className="acciones">
                  <button disabled={accion.trabajando} onClick={() => void hacerCopiar()}>
                    {accion.trabajando ? 'Copiando…' : resultados.length ? 'Reintentar' : 'Copiar a los lectores'}
                  </button>
                </div>
              </div>
            )}

            {paso === 'controladoras' && persona && (
              <div className="formulario">
                <p className="exito">Copiado a todos los lectores.</p>
                <p>
                  Ahora se da de alta en las controladoras con las puertas de <strong>{autoridad?.nombre}</strong>.
                </p>
                <div className="acciones">
                  <button disabled={accion.trabajando} onClick={() => { setResultados([]); void hacerControladoras() }}>
                    {accion.trabajando ? 'Dando de alta…' : 'Dar de alta en controladoras'}
                  </button>
                </div>
              </div>
            )}

            {paso === 'listo' && persona && (
              <div className="formulario">
                <p className="exito"><strong>{persona.nombre}</strong> quedó creado en todos los aparatos.</p>
                <p>
                  Pídele que pruebe con huella y con tarjeta en una puerta, y revisa que aparezca en{' '}
                  <Link to="/eventos">Eventos</Link> (descarga los eventos después de la prueba).
                </p>
                <div className="acciones">
                  <Link className="boton" to="/residentes">Ver residentes</Link>
                  <button className="secundario" onClick={() => window.location.reload()}>Dar de alta a otra persona</button>
                </div>
              </div>
            )}

            {accion.error && <p className="error">{accion.error}</p>}
            {paso !== 'datos' && <Resultados lista={resultados} />}
            {paso !== 'datos' && paso !== 'listo' && (
              <p className="sub">
                Si no puedes terminar ahora, la persona ya está en Supabase: su estado incompleto aparecerá en{' '}
                <Link to="/estado">Estado</Link> y se puede reparar desde ahí.
              </p>
            )}
          </>
        )}
      </RequierePuente>
    </section>
  )
}
