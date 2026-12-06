// Cliente del programa puente (WebSocket en 127.0.0.1).
// El token de emparejamiento se guarda en este navegador; el código de 6
// dígitos solo se pide la primera vez (o si el puente olvidó las apps).

export const URL_PUENTE = 'ws://127.0.0.1:8765'
const CLAVE_TOKEN = 'balcones.puente.token'
const ESPERA_MS = 15_000
const ESPERA_LARGA_MS = 120_000 // enrolar: la persona pone los dedos

export type EstadoPuente =
  | { tipo: 'desconectado'; motivo?: string }
  | { tipo: 'conectando' }
  | { tipo: 'emparejar'; error?: string }
  | { tipo: 'conectado'; modo: 'simulador' | 'real'; version: string }

export interface ErrorRespuesta {
  codigo: string
  mensaje: string
}

export class ErrorPuente extends Error {
  constructor(public codigo: string, mensaje: string) {
    super(mensaje)
  }
}

type Pendiente = {
  resolver: (v: unknown) => void
  rechazar: (e: Error) => void
  temporizador: ReturnType<typeof setTimeout>
}

export interface OpcionesCliente {
  crearSocket?: (url: string) => WebSocket // para pruebas fuera del navegador
  almacen?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  url?: string
}

export class ClientePuente {
  private ws: WebSocket | null = null
  private siguienteId = 1
  private pendientes = new Map<number, Pendiente>()
  private hola: { version: string; modo: 'simulador' | 'real' } | null = null
  private crearSocket: (url: string) => WebSocket
  private almacen: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  private url: string
  estado: EstadoPuente = { tipo: 'desconectado' }

  constructor(private alCambiar: (e: EstadoPuente) => void, opciones: OpcionesCliente = {}) {
    this.crearSocket = opciones.crearSocket ?? ((u) => new WebSocket(u))
    this.almacen = opciones.almacen ?? localStorage
    this.url = opciones.url ?? URL_PUENTE
  }

  get modo(): 'simulador' | 'real' | null {
    return this.estado.tipo === 'conectado' ? this.estado.modo : null
  }

  private poner(estado: EstadoPuente) {
    this.estado = estado
    this.alCambiar(estado)
  }

  conectar() {
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return
    this.poner({ tipo: 'conectando' })
    let ws: WebSocket
    try {
      ws = this.crearSocket(this.url)
    } catch {
      this.poner({ tipo: 'desconectado', motivo: 'El navegador no permitió conectar con el puente.' })
      return
    }
    this.ws = ws
    ws.onmessage = (e) => void this.recibir(e.data)
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      this.hola = null
      for (const p of this.pendientes.values()) {
        clearTimeout(p.temporizador)
        p.rechazar(new ErrorPuente('desconectado', 'Se perdió la conexión con el puente'))
      }
      this.pendientes.clear()
      this.poner({
        tipo: 'desconectado',
        motivo:
          this.estado.tipo === 'conectando'
            ? 'No se encontró el puente. ¿Está abierto en este portátil?'
            : 'Se cerró la conexión con el puente.',
      })
    }
  }

  desconectar() {
    const ws = this.ws
    this.ws = null
    ws?.close()
    this.poner({ tipo: 'desconectado' })
  }

  private async recibir(datos: string) {
    let msg: { tipo?: string; id?: number; ok?: boolean; resultado?: unknown; error?: ErrorRespuesta; version?: string; modo?: 'simulador' | 'real' }
    try {
      msg = JSON.parse(datos)
    } catch {
      return
    }
    if (msg.tipo === 'hola') {
      this.hola = { version: msg.version ?? '?', modo: msg.modo ?? 'real' }
      await this.autenticar()
      return
    }
    const p = msg.id !== undefined ? this.pendientes.get(msg.id) : undefined
    if (!p) return
    this.pendientes.delete(msg.id!)
    clearTimeout(p.temporizador)
    if (msg.ok) p.resolver(msg.resultado)
    else p.rechazar(new ErrorPuente(msg.error?.codigo ?? 'desconocido', msg.error?.mensaje ?? 'Error del puente'))
  }

  private async autenticar() {
    const token = this.almacen.getItem(CLAVE_TOKEN)
    if (!token) {
      this.poner({ tipo: 'emparejar' })
      return
    }
    try {
      await this.enviar('autenticar', { token })
      this.listo()
    } catch {
      this.almacen.removeItem(CLAVE_TOKEN)
      this.poner({ tipo: 'emparejar', error: 'El puente no reconoce este navegador. Escribe el código.' })
    }
  }

  async emparejar(codigo: string) {
    try {
      const r = (await this.enviar('emparejar', { codigo: codigo.replace(/\s/g, '') })) as { token: string }
      this.almacen.setItem(CLAVE_TOKEN, r.token)
      this.listo()
    } catch (e) {
      this.poner({ tipo: 'emparejar', error: e instanceof Error ? e.message : 'No se pudo emparejar' })
    }
  }

  private listo() {
    if (this.hola) this.poner({ tipo: 'conectado', ...this.hola })
  }

  pedir<T = unknown>(orden: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.estado.tipo !== 'conectado') {
      return Promise.reject(new ErrorPuente('desconectado', 'El puente no está conectado'))
    }
    return this.enviar(orden, params) as Promise<T>
  }

  private enviar(orden: string, params: Record<string, unknown>): Promise<unknown> {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new ErrorPuente('desconectado', 'El puente no está conectado'))
    }
    const id = this.siguienteId++
    const espera = orden === 'lector.enrolar' ? ESPERA_LARGA_MS : ESPERA_MS
    return new Promise((resolver, rechazar) => {
      const temporizador = setTimeout(() => {
        this.pendientes.delete(id)
        rechazar(new ErrorPuente('tiempo', `El puente no respondió a ${orden}`))
      }, espera)
      this.pendientes.set(id, { resolver, rechazar, temporizador })
      ws.send(JSON.stringify({ id, orden, params }))
    })
  }
}
