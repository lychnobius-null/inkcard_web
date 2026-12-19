import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { encode, formats, packet, packetCount } from '../src/ble/protocol'
import { indexPreview, render } from '../src/image/quantize'
import { defaults, type Settings } from '../src/image/settings'

for (const size of formats) {
  const { width, height } = size
  const base = '../core/protocol/src/test/resources/vectors/' + width + 'x' + height
  const bytes = gunzipSync(readFileSync(base + '.bin.gz'))
  describe(width + 'x' + height, () => {
    it('matches the RGB vector byte for byte, including color ties', async () => {
      const rgb = gunzipSync(readFileSync(base + '.rgb.gz'))
      const data = new Uint8ClampedArray(width * height * 4)
      for (let i = 0; i < width * height; i++) {
        data[i * 4] = rgb[i * 3]
        data[i * 4 + 1] = rgb[i * 3 + 1]
        data[i * 4 + 2] = rgb[i * 3 + 2]
        data[i * 4 + 3] = 255
      }
      const s: Settings = { ...defaults, palette: 'pure', dither: 'none' }
      let output: Uint8ClampedArray | undefined
      const canvas = {
        width,
        height,
        getContext: () => ({
          getImageData: () => ({ width, height, data }),
          putImageData: (image: { data: Uint8ClampedArray }) => {
            output = image.data
          },
        }),
      }
      await render(canvas, canvas, s)
      expect(bytes.equals(encode(indexPreview(output!, s), size))).toBe(true)
    })
    it('preserves hardware indices with simulated display colors', () => {
      const pixels = Uint8ClampedArray.of(5, 64, 158, 255, 39, 102, 60, 255)
      const copy = pixels.slice()
      const a = indexPreview(pixels, defaults)
      expect(a).toEqual(Uint8Array.of(4, 5))
      expect(indexPreview(copy, { ...defaults, simulate: true })).toEqual(a)
      expect(copy).not.toEqual(pixels)
      const image = new Uint8Array(width * height)
      image[0] = 4
      image[width] = 5
      const green = width === 300 ? 6 : 4
      expect(encode(image, size)[0]).toBe(0x50 + green)
      expect(encode(image, size, true).at(-1)).toBe(green * 16 + 5)
    })
    it('matches reference first and last frames and packet count', () => {
      for (const line of readFileSync(base + '.packets.txt', 'utf8')
        .trim()
        .split(/\r?\n/)) {
        const [payload, count, first, last] = line.split(' ')
        expect(packetCount(bytes.length, +payload)).toBe(+count)
        expect(Buffer.from(packet(bytes, +payload, 0)).toString('hex')).toBe(first)
        expect(Buffer.from(packet(bytes, +payload, +count - 1)).toString('hex')).toBe(last)
      }
    })
  })
}
