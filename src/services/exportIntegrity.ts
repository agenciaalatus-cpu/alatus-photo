import {hasDevelopPixels} from './developEffects.ts'
import { hasAdvancedColor } from '../../shared/advancedColor.js'
import { activeMasks } from './localMasks.ts'
import type { PhotoAdjustments, AppSettings } from '../types/photo.ts'

export type ImageFormat = AppSettings['exportFormat']
export interface ImageDimensions { width: number; height: number }
export interface EncodedImageInfo extends ImageDimensions { format: ImageFormat; bytes: number }

export function outputDimensions(width: number, height: number, rotation = 0): ImageDimensions {
  const radians = (Number.isFinite(rotation) ? rotation : 0) * Math.PI / 180
  if (Math.abs(radians) <= .01 * Math.PI / 180) return { width, height }
  const sin = Math.abs(Math.sin(radians)), cos = Math.abs(Math.cos(radians))
  return { width: Math.max(1, Math.ceil(width * cos + height * sin - 1e-9)), height: Math.max(1, Math.ceil(width * sin + height * cos - 1e-9)) }
}

export function hasPixelAdjustments(a: PhotoAdjustments): boolean {
  return [a.exposure,a.contrast,a.highlights,a.shadows,a.whites,a.blacks,a.temperature,a.tint,a.saturation,a.vibrance,a.sharpness,a.noise_reduction]
    .some(v => Number.isFinite(v) && v !== 0) || activeMasks(a).length>0 || hasAdvancedColor(a.advancedColor) || hasDevelopPixels(a.develop)
}

/** Read encoded image headers without allocating a second full-resolution pixel buffer. */
export function readImageHeader(bytes: Uint8Array): Omit<EncodedImageInfo,'bytes'> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ascii = (at: number, s: string) => at >= 0 && at+s.length <= bytes.length &&
    [...s].every((ch,i)=>bytes[at+i]===ch.charCodeAt(0))
  const u24le = (at: number) => bytes[at] + 256*bytes[at+1] + 65536*bytes[at+2]
  const checked = (format: ImageFormat, width: number, height: number) => {
    if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0) throw new Error('Dimensões inválidas no arquivo gerado.')
    return {format,width,height}
  }
  if(bytes.length>=33 && bytes[0]===137 && ascii(1,'PNG') && bytes[4]===13 && bytes[5]===10 && bytes[6]===26 && bytes[7]===10 && view.getUint32(8)===13 && ascii(12,'IHDR')) {
    return checked('image/png',view.getUint32(16),view.getUint32(20))
  }
  if(bytes.length>=12 && ascii(0,'RIFF') && ascii(8,'WEBP')) {
    let offset=12
    while(offset+8<=bytes.length) {
      const size=view.getUint32(offset+4,true), start=offset+8
      if(ascii(offset,'VP8X') && size>=10 && start+10<=bytes.length) return checked('image/webp',1+u24le(start+4),1+u24le(start+7))
      if(ascii(offset,'VP8L') && size>=5 && start+5<=bytes.length && bytes[start]===0x2f) {
        const bits=view.getUint32(start+1,true)
        return checked('image/webp',1+(bits&0x3fff),1+((bits>>>14)&0x3fff))
      }
      if(ascii(offset,'VP8 ') && size>=10 && start+10<=bytes.length && bytes[start+3]===0x9d && bytes[start+4]===1 && bytes[start+5]===0x2a) {
        return checked('image/webp',view.getUint16(start+6,true)&0x3fff,view.getUint16(start+8,true)&0x3fff)
      }
      offset=start+size+(size%2)
    }
  }
  if(bytes.length>=4 && bytes[0]===0xff && bytes[1]===0xd8) {
    let offset=2
    const sof = new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf])
    while(offset+4<=bytes.length) {
      if(bytes[offset++]!==0xff) break
      while(offset<bytes.length && bytes[offset]===0xff)offset++
      const marker=bytes[offset++]
      if(marker===0xd9||marker===0xda)break
      if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue
      if(offset+2>bytes.length)break
      const len=view.getUint16(offset)
      if(len<2||offset+len>bytes.length)break
      if(sof.has(marker)&&len>=8) return checked('image/jpeg',view.getUint16(offset+5),view.getUint16(offset+3))
      offset+=len
    }
  }
  throw new Error('O cabeçalho do arquivo gerado não corresponde a JPEG, PNG ou WebP válido.')
}

export async function verifyEncodedImage(blob: Blob, format: ImageFormat, expected: ImageDimensions): Promise<EncodedImageInfo> {
  if(!blob.size || blob.type !== format) throw new Error('O navegador não gerou o formato solicitado.')
  // Canvas output headers are normally small. Limit parsing to 1 MiB.
  const actual=readImageHeader(new Uint8Array(await blob.slice(0,1024*1024).arrayBuffer()))
  if(actual.format!==format)throw new Error('O conteúdo do arquivo gerado está em formato diferente do solicitado.')
  if(actual.width!==expected.width||actual.height!==expected.height)throw new Error(`Dimensões incorretas no arquivo gerado: ${actual.width} × ${actual.height}, esperado ${expected.width} × ${expected.height}.`)
  return {...actual,bytes:blob.size}
}

/** Safe flat filenames for all platforms and ZIP paths. */
export function safeFilenamePart(s: string) {
  return s.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_').replace(/[. ]+$/g,'').trim()
}
