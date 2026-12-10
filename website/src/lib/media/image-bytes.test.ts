import { describe, expect, it } from 'vitest'
import { bytes, JPEG, PNG, webpHeader } from '@/test/webp'
import { rasterType, webpSize } from './image-bytes'

describe('raster type from the bytes', () => {
  it('knows JPEG, PNG, WebP and GIF by their signatures', () => {
    expect(rasterType(JPEG)).toBe('image/jpeg')
    expect(rasterType(PNG)).toBe('image/png')
    expect(rasterType(webpHeader.lossy(10, 10))).toBe('image/webp')
    expect(rasterType(bytes('GIF89a'))).toBe('image/gif')
    expect(rasterType(bytes('GIF87a'))).toBe('image/gif')
  })

  it('refuses SVG, HTML, text, other RIFF files and too little', () => {
    for (const other of [
      bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      bytes('<?xml version="1.0"?><svg/>'),
      bytes('<!doctype html><html>'),
      bytes('{"error":"NotFound"}'),
      bytes('RIFF', [0, 0, 0, 0], 'WAVE'),
      bytes([0xff, 0xd8]),
      bytes([0x89], 'PNG'),
      new Uint8Array(),
    ])
      expect(rasterType(other)).toBeNull()
  })
})

describe('WebP size from the header', () => {
  it('reads lossy, lossless and extended files', () => {
    expect(webpSize(webpHeader.lossy(2000, 1333))).toEqual({ width: 2000, height: 1333 })
    expect(webpSize(webpHeader.lossless(128, 128))).toEqual({ width: 128, height: 128 })
    expect(webpSize(webpHeader.extended(960, 504))).toEqual({ width: 960, height: 504 })
    // The first bytes of a copy Chromium's canvas made in the end-to-end tests (VP8X, ICC profile).
    const chromium = Buffer.from(
      '52494646e836000057454250565038580a00000020000000cf07003405004943',
      'hex'
    )
    expect(webpSize(chromium)).toEqual({ width: 2000, height: 1333 })
  })

  it('reads nothing from other files, cut-off headers or broken frames', () => {
    expect(webpSize(JPEG)).toBeNull()
    expect(webpSize(webpHeader.lossy(100, 100).slice(0, 20))).toBeNull()
    const broken = webpHeader.lossy(100, 100)
    broken[23] = 0
    expect(webpSize(broken)).toBeNull()
    const notLossless = webpHeader.lossless(100, 100)
    notLossless[20] = 0
    expect(webpSize(notLossless)).toBeNull()
    expect(webpSize(bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'ALPH', Array(20).fill(0)))).toBeNull()
  })
})
