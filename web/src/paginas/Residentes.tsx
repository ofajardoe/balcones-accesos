import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Perfil } from '../supabase'
import { usePuente } from '../contextoPuente'
import { nombreApartamento, Resultados, useAccion, useDatos } from '../componentes/comunes'
import { darDeBaja, type ResultadoAparato } from '../servicios/flujos'
import type { Persona } from '../servicios/tipos'

export function Residentes({ perfil }: { perfil: Perfil }) {
  const { env, inv, datos, error, recargar } = useDatos()
  const { estado } = usePuente()
  const [filtro, setFiltro] = useState('')
  const [verRetiradas, setVerRetiradas] = useState(false)
  const [aBorrar, setABorrar] = useState<Persona | null>(null)
  const [resultados, setResultados] = useState<ResultadoAparato[]>([])
  const accion = useAccion()
  const puedeDarDeBaja = perfil.rol === 'admin_sistema'

  const texto = filtro.trim().toLowerCase()
  const lista = (datos?.personas ?? []).filter(
    (p) =>
      (verRetiradas || p.estado === 'activa') &&
      (!texto ||
        p.nombre.toLowerCase().includes(texto) ||
        String(p.user_id).includes(texto) ||
        nombreApartamento(inv, p.apartamento_id).includes(texto)),
  )

  async function confirmarBaja() {
    if (!aBorrar || !inv) return
    const r = await accion.correr(() => darDeBaja(env, inv, aBorrar))
    if (r) {
      setResultados(r)
      setABorrar(null)
      await recargar()
    }
  }

  return (
    <section className="pila">
      <div className="fila-titulo">
        <h2>Residentes</h2>
        <Link className="boton" to="/alta">Nuevo residente</Link>
      </div>

      <div className="filtros">
        <input placeholder="Buscar por nombre, User ID o apartamento" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        <label className="casilla">
          <input type="checkbox" checked={verRetiradas} onChange={(e) => setVerRetiradas(e.target.checked)} /> Ver retiradas
        </label>
      </div>

      {(error || accion.error) && <p className="error">{error ?? accion.error}</p>}

      {aBorrar && (
        <div className="aviso peligro">
          <p>
            <strong>Dar de baja a {aBorrar.nombre} ({aBorrar.user_id})</strong>. Queda como retirada en Supabase (con su
            historial) y se borra de las controladoras —con eso ya no abre— y después de los lectores.
          </p>
          <div className="acciones">
            <button className="peligro" disabled={accion.trabajando} onClick={() => void confirmarBaja()}>
              {accion.trabajando ? 'Dando de baja…' : 'Sí, dar de baja'}
            </button>
            <button className="secundario" disabled={accion.trabajando} onClick={() => setABorrar(null)}>Cancelar</button>
          </div>
        </div>
      )}
      <Resultados lista={resultados} />

      {!datos ? (
        <p className="sub">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="sub">
          {datos.personas.length === 0
            ? 'Todavía no hay residentes. Se agregan con "Nuevo residente" o importándolos desde Estado.'
            : 'Nadie coincide con la búsqueda.'}
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th className="num">User ID</th>
              <th>Nombre</th>
              <th>Apto.</th>
              <th>Autoridad</th>
              <th className="num">Huellas</th>
              <th>Tarjeta</th>
              <th>Estado</th>
              {puedeDarDeBaja && <th />}
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => {
              const cred = datos.credenciales.get(p.id)
              return (
                <tr key={p.id} className={p.estado === 'retirada' ? 'tenue' : ''}>
                  <td className="num">{p.user_id}</td>
                  <td>{p.nombre}{p.codigo && <span className="sub"> · {p.codigo}</span>}</td>
                  <td>{nombreApartamento(inv, p.apartamento_id)}</td>
                  <td>{datos.autoridadDe.get(p.id)?.nombre ?? <span className="sub">sin autoridad</span>}</td>
                  <td className="num">{cred?.huellas ?? 0}</td>
                  <td>{cred?.tarjeta_em ? 'Sí' : 'No'}</td>
                  <td>{p.estado === 'activa' ? 'Activa' : `Retirada${p.fecha_retiro ? ' ' + p.fecha_retiro : ''}`}</td>
                  {puedeDarDeBaja && (
                    <td>
                      {p.estado === 'activa' && (
                        <button
                          className="secundario"
                          disabled={estado.tipo !== 'conectado' || accion.trabajando}
                          title={estado.tipo !== 'conectado' ? 'Conecta el puente para dar de baja' : undefined}
                          onClick={() => { setResultados([]); setABorrar(p) }}
                        >
                          Dar de baja
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
