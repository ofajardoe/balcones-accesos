import { describe, expect, it } from 'vitest'
import { apartamentoDeUserId, compararEstado, proponerUserId, puertasPorControladora } from './logica'
import { esBaseLocal } from './entorno'
import type { Autoridad, Lectura, Persona } from './tipos'

const controladoras = [{ id: 1, serie: 'A' }, { id: 2, serie: 'B' }]
const puertas = [
  { id: 11, controladora_id: 1, numero: 1, nombre_fisico: null, uso: 'peatonal' as const },
  { id: 12, controladora_id: 1, numero: 2, nombre_fisico: null, uso: 'peatonal' as const },
  { id: 21, controladora_id: 2, numero: 1, nombre_fisico: null, uso: 'garaje' as const },
]
const lectores = [{ id: 1, device_id: 1, nombre: 'L1' }, { id: 2, device_id: 2, nombre: 'L2' }]
const soloA: Autoridad = { id: 1, nombre: 'Peatonal', descripcion: null, puertas: [12, 11] }

function persona(id: number, user_id: number, estado: 'activa' | 'retirada' = 'activa'): Persona {
  return { id, user_id, nombre: `P${id}`, codigo: null, apartamento_id: null, estado, fecha_alta: '2026-12-06', fecha_retiro: null }
}

function lectura(l1: number[], l2: number[] | null, a: number[], b: number[]): Lectura {
  const m = (ids: number[]) => new Map(ids.map((u) => [u, { user_id: u, huellas: 2, tarjeta: null, puertas: [1], horario: 'siempre' }]))
  return { lectores: { 1: m(l1), 2: l2 ? m(l2) : null }, controladoras: { A: m(a), B: m(b) }, errores: [], leido_el: '' }
}

describe('proponerUserId', () => {
  it('toma el primer número libre del apartamento', () => {
    expect(proponerUserId('402', new Set())).toBe(4021)
    expect(proponerUserId('402', new Set([4021, 4022]))).toBe(4023)
  })
  it('no propone si el apartamento está lleno o no es válido', () => {
    expect(proponerUserId('402', new Set([4021, 4022, 4023, 4024, 4025, 4026, 4027, 4028, 4029]))).toBeNull()
    expect(proponerUserId('A1', new Set())).toBeNull()
  })
})

describe('apartamentoDeUserId', () => {
  it('sigue el patrón de 3 + 1 dígitos', () => {
    expect(apartamentoDeUserId(4022)).toBe('402')
    expect(apartamentoDeUserId(99)).toBeNull()
  })
})

describe('puertasPorControladora', () => {
  it('devuelve los números de puerta ordenados por controladora', () => {
    const m = puertasPorControladora(soloA, controladoras, puertas)
    expect(m.get('A')).toEqual([1, 2])
    expect(m.get('B')).toEqual([])
  })
})

describe('compararEstado', () => {
  const inv = { lectores, controladoras, puertas }

  it('marca completo, incompleto, desconocido y retirada presente', () => {
    const personas = [persona(1, 2011), persona(2, 2021), persona(3, 3011, 'retirada'), persona(4, 3021, 'retirada')]
    const autoridadDe = new Map([[1, soloA], [2, soloA]])
    const filas = compararEstado(personas, autoridadDe, inv, lectura([2011, 2021, 3011, 9999], [2011, 9999], [2011, 2021], []))
    const por = new Map(filas.map((f) => [f.user_id, f]))

    // 2011: en ambos lectores y en A (su autoridad no tiene puertas en B) → completo
    expect(por.get(2011)!.situacion).toBe('completo')
    expect(por.get(2011)!.esperadas).toEqual(['A'])
    // 2021: le falta el lector 2
    expect(por.get(2021)!.situacion).toBe('incompleto')
    expect(por.get(2021)!.faltaEnLectores).toEqual([2])
    // 9999: en aparatos pero no en Supabase
    expect(por.get(9999)!.situacion).toBe('desconocido')
    // 3011: retirada pero sigue en el lector 1
    expect(por.get(3011)!.situacion).toBe('retirada_presente')
    // 3021: retirada y en ningún aparato → no aparece
    expect(por.has(3021)).toBe(false)
  })

  it('sin autoridad espera todas las controladoras y no culpa a un lector que no respondió', () => {
    const filas = compararEstado([persona(1, 2011)], new Map(), inv, lectura([2011], null, [2011], []))
    expect(filas[0].lectores[2]).toBeNull()
    expect(filas[0].faltaEnLectores).toEqual([])
    expect(filas[0].faltaEnControladoras).toEqual(['B'])
  })

  it('activa en Supabase y en ningún aparato', () => {
    const filas = compararEstado([persona(1, 5011)], new Map(), inv, lectura([], [], [], []))
    expect(filas[0].situacion).toBe('sin_aparatos')
  })
})

describe('esBaseLocal', () => {
  it('distingue la base local del proyecto real', () => {
    expect(esBaseLocal('http://127.0.0.1:54321')).toBe(true)
    expect(esBaseLocal('http://localhost:54321/')).toBe(true)
    expect(esBaseLocal('https://abc.supabase.co')).toBe(false)
    expect(esBaseLocal('https://localhost.evil.example')).toBe(false)
  })
})
