// Copyright (c) 2026 onelpawarai. All rights reserved.

/** GF(256) arithmetic for QR Reed-Solomon codes (primitive polynomial 0x11d). */
const EXP = new Uint8Array(512)
const LOG = new Uint8Array(256)

{
  let value = 1
  for (let index = 0; index < 255; index += 1) {
    EXP[index] = value
    LOG[value] = index
    value <<= 1
    if (value & 0x100) value ^= 0x11d
  }
  for (let index = 255; index < 512; index += 1) EXP[index] = EXP[index - 255]!
}

export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return EXP[LOG[a]! + LOG[b]!]!
}

export function gfDiv(a: number, b: number): number {
  if (b === 0) throw new Error("division by zero in GF(256)")
  if (a === 0) return 0
  return EXP[(LOG[a]! - LOG[b]! + 255) % 255]!
}

export function gfPow(exponent: number): number {
  return EXP[((exponent % 255) + 255) % 255]!
}

export function gfInv(a: number): number {
  if (a === 0) throw new Error("inverse of zero in GF(256)")
  return EXP[255 - LOG[a]!]!
}

/** Reed-Solomon generator polynomial of the given degree. */
export function rsGenerator(degree: number): Uint8Array {
  let polynomial = Uint8Array.from([1])
  for (let index = 0; index < degree; index += 1) {
    const next = new Uint8Array(polynomial.length + 1)
    for (let position = 0; position < polynomial.length; position += 1) {
      next[position] ^= polynomial[position]!
      next[position + 1] ^= gfMul(polynomial[position]!, gfPow(index))
    }
    polynomial = next
  }
  return polynomial
}

/** Computes the EC codewords for a data block. */
export function rsEncode(data: Uint8Array, ecCodewords: number): Uint8Array {
  const generator = rsGenerator(ecCodewords)
  const remainder = new Uint8Array(ecCodewords)
  for (const byte of data) {
    const factor = byte ^ remainder[0]!
    remainder.copyWithin(0, 1)
    remainder[ecCodewords - 1] = 0
    if (factor !== 0) {
      for (let index = 0; index < ecCodewords; index += 1) remainder[index] ^= gfMul(generator[index + 1]!, factor)
    }
  }
  return remainder
}

export interface RsResult {
  data: Uint8Array
  corrected: number
  errors: number[]
}

/**
 * Corrects a Reed-Solomon codeword (data + EC) using syndromes,
 * Berlekamp-Massey, Chien search and Forney's algorithm.
 */
export function rsDecode(codeword: Uint8Array, ecCodewords: number): RsResult {
  const length = codeword.length
  const syndromes = new Uint8Array(ecCodewords)
  let hasError = false
  for (let index = 0; index < ecCodewords; index += 1) {
    let value = 0
    const alpha = gfPow(index)
    for (let position = 0; position < length; position += 1) {
      value = gfMul(value, alpha) ^ codeword[position]!
    }
    syndromes[index] = value
    if (value !== 0) hasError = true
  }
  if (!hasError) return { data: codeword.slice(0, length - ecCodewords), corrected: 0, errors: [] }

  // Berlekamp-Massey
  let lambda = Uint8Array.from([1])
  let previous = Uint8Array.from([1])
  let errors = 0
  let shift = 1
  let previousDiscrepancy = 1
  for (let round = 0; round < ecCodewords; round += 1) {
    let discrepancy = syndromes[round]!
    for (let index = 1; index <= errors; index += 1) {
      discrepancy ^= gfMul(lambda[index] ?? 0, syndromes[round - index] ?? 0)
    }
    if (discrepancy === 0) {
      shift += 1
      continue
    }
    const scale = gfDiv(discrepancy, previousDiscrepancy)
    const updated = Uint8Array.from(lambda)
    if (updated.length < previous.length + shift) {
      const grown = new Uint8Array(previous.length + shift)
      grown.set(updated)
      lambda = grown
    }
    for (let index = 0; index < previous.length; index += 1) {
      lambda[index + shift] = lambda[index + shift]! ^ gfMul(scale, previous[index]!)
    }
    if (2 * errors <= round) {
      errors = round + 1 - errors
      previous = updated
      previousDiscrepancy = discrepancy
      shift = 1
    } else {
      shift += 1
    }
  }
  while (lambda.length > 1 && lambda[lambda.length - 1] === 0) lambda = lambda.subarray(0, lambda.length - 1)
  const errorCount = lambda.length - 1
  if (errorCount === 0 || errorCount * 2 > ecCodewords) throw new Error("too many errors to correct")

  // Error evaluator polynomial: omega = (S * lambda) mod x^ec
  const omega = new Uint8Array(ecCodewords)
  for (let degree = 0; degree < ecCodewords; degree += 1) {
    let value = 0
    for (let index = 0; index <= degree; index += 1) value ^= gfMul(lambda[index] ?? 0, syndromes[degree - index] ?? 0)
    omega[degree] = value
  }
  const derivative = new Uint8Array(lambda.length)
  for (let index = 1; index < lambda.length; index += 1) derivative[index - 1] = index % 2 === 1 ? lambda[index]! : 0

  const corrected = codeword.slice()
  const errorPositions: number[] = []
  for (let position = 0; position < length; position += 1) {
    const power = length - 1 - position
    let locator = 0
    for (let index = 0; index < lambda.length; index += 1) locator ^= gfMul(lambda[index]!, gfPow(-index * power))
    if (locator !== 0) continue
    const x = gfPow(power)
    const xInverse = gfPow(-power)
    let numerator = 0
    for (let index = 0; index < omega.length; index += 1) numerator ^= gfMul(omega[index]!, gfPow(-index * power))
    let denominator = 0
    for (let index = 0; index < derivative.length; index += 1) denominator ^= gfMul(derivative[index]!, gfPow(-index * power))
    if (denominator === 0) throw new Error("singular error locator")
    const magnitude = gfMul(x, gfDiv(numerator, denominator))
    corrected[position] = corrected[position]! ^ magnitude
    errorPositions.push(position)
    void xInverse
  }
  if (errorPositions.length !== errorCount) throw new Error(`located ${errorPositions.length} errors, expected ${errorCount}`)

  for (let index = 0; index < ecCodewords; index += 1) {
    let value = 0
    const alpha = gfPow(index)
    for (let position = 0; position < length; position += 1) value = gfMul(value, alpha) ^ corrected[position]!
    if (value !== 0) throw new Error("error correction failed to converge")
  }
  return { data: corrected.slice(0, length - ecCodewords), corrected: errorPositions.length, errors: errorPositions }
}
