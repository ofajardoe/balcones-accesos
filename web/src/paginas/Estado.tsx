import { useMemo, useState } from 'react'
import type { Perfil } from '../supabase'
import { nombreApartamento, RequierePuente, Resultados, useAccion, useDatos } from '../componentes/comunes'
import { ErrorOperacion } from '../servicios/entorno'
import {
  darDeBaja, guardarEstado, importarDesdeAparatos, leerAparatos, reparar, type ResultadoAparato,
} from '../servicios/flujos'
import { apartamentoDeUserId, compararEstado, type FilaEstado, type Situacion } from '../servicios/logica'
import type { Lectura } from '../servicios/tipos'

const TEXTO: Record<Situacion, string> = {
  completo: 'Completo',
  incompleto: 'Le faltan aparatos',
  desconocido: 'No está en Supabase',
  retirada_presente: 'Retirada, sigue en aparatos',
  sin_aparatos: 'En ningún aparato',
}

// Tabla persona × aparato: compara Supabase con lo que el puente lee de cada
// lector y controladora, y repara con un clic.
export function Estado({ perfil }: { perfil: Perfil }) {
  const { env, inv, datos, recargar } = useDatos()
  const accion = useAccion()
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [soloProblemas, setSoloProblemas] = useState(true)
  const [resultados, setResultados] = useState<{ user_id: number; lista: ResultadoAparato[] } | null>(null)
  const [nombres, setNombres] = useState<Record<number, string>>({})
  const [autoridadImportar, setAutoridadImportar] = useState<number | ''>('')

  const filas = useMemo(
    () => (inv && datos && lectura ? compararEstado(datos.personas, datos.autoridadDe, inv, lectura) : []),
    [inv, datos, lectura],
  )
  const visibles = soloProblemas ? filas.filter((f) => f.situacion !== 'completo') : filas
  const cuenta = (s: Situacion) => filas.filter((f) => f.situacion === s).length

  async function leer() {
    if (!inv || !datos) return
    setResultados(null)
    const l = await accion.correr(() => leerAparatos(env, inv))
    if (!l) return
    setLectura(l)
    try {
      await guardarEstado(env, inv, datos.personas, l)
      setAviso(null)
    } catch (e) {
      // En modo simulador contra el Supabase real se muestra, pero no se guarda.
      setAviso(e instanceof ErrorOperacion ? e.message : (e as Error).message)
    }
  }

  async function despuesDe(userId: number, lista: ResultadoAparato[] | undefined) {
    if (!lista || !inv) return
    setResultados({ user_id: userId, lista })
    await recargar()
    const l = await accion.correr(() => leerAparatos(env, inv))
    if (l) setLectura(l)
  }

  async function hacerReparar(f: FilaEstado) {
    if (!inv || !datos) return
    const r = await accion.correr(() => reparar(env, inv, f, datos.autoridadDe.get(f.persona!.id)))
    await despuesDe(f.user_id, r)
  }

  async function hacerImportar(f: FilaEstado) {
    if (!inv || !lectura) return
    const nombre = nombres[f.user_id]?.trim()
    if (!nombre) return accion.setError('Escribe el nombre antes de importar.')
    const p = await accion.correr(() =>
      importarDesdeAparatos(env, inv, f.user_id, nombre, autoridadImportar || null, lectura),
    )
    await despuesDe(f.user_id, p ? [{ aparato: 'Supabase', ok: true, mensaje: `${p.nombre} importado` }] : undefined)
  }

  async function hacerBorrar(f: FilaEstado) {
    if (!inv) return
    const r = await accion.correr(() => darDeBaja(env, inv, f.persona!))
    await despuesDe(f.user_id, r)
  }

  return (
    <section className="pila">
      <h2>Estado de los aparatos</h2>
      <RequierePuente para="leer los aparatos">
        <div className="acciones">
          <button disabled={!inv || !datos || accion.trabajando} onClick={() => void leer()}>
            {accion.trabajando ? 'Leyendo aparatos…' : lectura ? 'Volver a leer' : 'Leer aparatos'}
          </button>
          {lectura && (
            <label className="casilla">
              <input type="checkbox" checked={soloProblemas} onChange={(e) => setSoloProblemas(e.target.checked)} /> Solo con problemas
            </label>
          )}
        </div>
      </RequierePuente>

      {aviso && <p className="aviso">{aviso}</p>}
      {accion.error && <p className="error">{accion.error}</p>}
      {lectura?.errores.map((e) => <p key={e} className="error">No respondió: {e}</p>)}

      {lectura && inv && (
        <>
          <p className="sub">
            {filas.length} User ID · {cuenta('completo')} completos · {cuenta('incompleto')} incompletos ·{' '}
            {cuenta('desconocido')} sin registrar · {cuenta('retirada_presente')} retirados presentes ·{' '}
            {cuenta('sin_aparatos')} en ningún aparato
          </p>

          {cuenta('desconocido') > 0 && (
            <div className="aviso">
              <p>
                Hay User ID en los aparatos que no están en Supabase. Escribe el nombre y pulsa Importar: el apartamento
                se toma del User ID.
              </p>
              <label>
                Autoridad para los importados
                <select value={autoridadImportar} onChange={(e) => setAutoridadImportar(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Sin autoridad (asignar después)</option>
                  {inv.autoridades.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                </select>
              </label>
            </div>
          )}

          {visibles.length === 0 ? (
            <p className="exito">Todo está en orden: cada persona está en los aparatos que le corresponden.</p>
          ) : (
            <div className="desplazable">
              <table className="matriz">
                <thead>
                  <tr>
                    <th className="num">User ID</th>
                    <th>Persona</th>
                    {inv.lectores.map((l) => <th key={l.id} className="centro-txt" title={l.nombre}>L{l.device_id}</th>)}
                    {inv.controladoras.map((c) => <th key={c.id} className="centro-txt" title={`Controladora ${c.serie}`}>{c.serie}</th>)}
                    <th>Situación</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((f) => (
                    <tr key={f.user_id}>
                      <td className="num">{f.user_id}</td>
                      <td>
                        {f.persona ? (
                          <>
                            {f.persona.nombre}
                            <span className="sub"> · {nombreApartamento(inv, f.persona.apartamento_id)}</span>
                          </>
                        ) : (
                          <input
                            className="celda"
                            placeholder={`Nombre (apto. ${apartamentoDeUserId(f.user_id) ?? '?'})`}
                            aria-label={`Nombre para el User ID ${f.user_id}`}
                            value={nombres[f.user_id] ?? ''}
                            onChange={(e) => setNombres({ ...nombres, [f.user_id]: e.target.value })}
                          />
                        )}
                      </td>
                      {inv.lectores.map((l) => <Celda key={l.id} valor={f.lectores[l.device_id]} />)}
                      {inv.controladoras.map((c) => (
                        <Celda key={c.id} valor={f.controladoras[c.serie]} noAplica={!!f.persona && !f.esperadas.includes(c.serie) && !f.controladoras[c.serie]} />
                      ))}
                      <td className={f.situacion === 'completo' ? 'exito' : 'error'}>{TEXTO[f.situacion]}</td>
                      <td>
                        {f.situacion === 'incompleto' && (
                          <button className="secundario" disabled={accion.trabajando} onClick={() => void hacerReparar(f)}>Reparar</button>
                        )}
                        {f.situacion === 'desconocido' && (
                          <button className="secundario" disabled={accion.trabajando} onClick={() => void hacerImportar(f)}>Importar</button>
                        )}
                        {f.situacion === 'retirada_presente' && perfil.rol === 'admin_sistema' && (
                          <button className="secundario" disabled={accion.trabajando} onClick={() => void hacerBorrar(f)}>Borrar de aparatos</button>
                        )}
                        {f.situacion === 'sin_aparatos' && <span className="sub">Enrolar de nuevo</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {resultados && (
            <div>
              <p className="sub">Resultado para el User ID {resultados.user_id}:</p>
              <Resultados lista={resultados.lista} />
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Celda({ valor, noAplica = false }: { valor: boolean | null | undefined; noAplica?: boolean }) {
  if (noAplica) return <td className="centro-txt sub" title="Su autoridad no tiene puertas aquí">·</td>
  if (valor === null || valor === undefined) return <td className="centro-txt sub" title="El aparato no respondió">?</td>
  return (
    <td className={`centro-txt ${valor ? 'exito' : 'error'}`} title={valor ? 'Está' : 'Falta'}>
      {valor ? '✓' : '✗'}
    </td>
  )
}
