import {
  aitjcizeSpectra6Palette,
  spectra6OriginalPalette,
  spectra6Palette,
  ditherImage,
  type CanvasLike,
  type DitherImageOptions,
} from 'epdoptimize'
import type { Settings } from './settings'

// Set the same priority for equidistant colors as SixColorPalette on Android.
const roles = ['black', 'white', 'yellow', 'red', 'blue', 'green']
const profiles = {
  pure: spectra6OriginalPalette,
  vivid: aitjcizeSpectra6Palette,
  measured: spectra6Palette,
  mono: spectra6OriginalPalette,
}
const algorithms: Record<Settings['dither'], DitherImageOptions> = {
  none: { ditheringType: 'quantizationOnly' },
  fs: { ditheringType: 'errorDiffusion', errorDiffusionMatrix: 'floydSteinberg' },
  atkinson: { ditheringType: 'errorDiffusion', errorDiffusionMatrix: 'atkinson' },
  bayer: { ditheringType: 'ordered', orderedDitheringMatrix: [8, 8] },
  noise: { ditheringType: 'blueNoise' },
}

function orderedPalette(profile: Settings['palette']) {
  return roles.slice(0, profile === 'mono' ? 2 : 6).map((name) => {
    const entry = profiles[profile].find((c) => c.name === name)
    if (!entry) throw Error('调色板缺少 ' + name)
    return entry
  })
}

export async function render(src: CanvasLike, dst: CanvasLike, s: Settings) {
  const result = await ditherImage(src, dst, {
    ...algorithms[s.dither],
    palette: orderedPalette(s.palette),
    colorMatching: s.match,
    serpentine: s.serpentine,
    protectTextAndGraphics: s.protect,
    toneMapping: {
      mode: 'contrast',
      exposure: s.exposure / 100,
      contrast: s.contrast / 100,
      saturation: s.palette === 'mono' ? -1 : s.saturation / 100,
    },
    clarity: { amount: s.clarity / 100 },
    dynamicRangeCompression: s.compression ? { mode: 'display', strength: s.compression / 100 } : false,
  })
  if (!result) throw Error('图像处理失败')
}

// Recover logical indices BEFORE replacing calibrated colors with ideal preview colors.
export function indexPreview(data: Uint8ClampedArray, s: Settings) {
  const palette = orderedPalette(s.palette)
  const byRgb = new Map(palette.map((c, i) => [parseInt(c.color.slice(1), 16), i]))
  const rgb = palette.map((c) => parseInt(c.deviceColor.slice(1), 16))
  const indices = new Uint8Array(data.length / 4)
  for (let i = 0; i < data.length; i += 4) {
    const ink = byRgb.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    if (ink === undefined) throw Error('输出包含调色板外的颜色')
    indices[i / 4] = ink
    if (!s.simulate) {
      data[i] = rgb[ink] >> 16
      data[i + 1] = (rgb[ink] >> 8) & 255
      data[i + 2] = rgb[ink] & 255
    }
  }
  return indices
}
