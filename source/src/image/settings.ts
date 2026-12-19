export const palettes = {
  pure: '理想纯色',
  vivid: 'Spectra 6 鲜明',
  measured: 'Spectra 6 实测',
  mono: '黑白双色',
}
export const dithers = {
  none: '无抖动',
  fs: 'Floyd–Steinberg',
  atkinson: 'Atkinson',
  bayer: 'Bayer 8×8',
  noise: '蓝噪声',
}
export const matches = { rgb: 'RGB', lab: 'CIE Lab', chroma: '色度优先' }
export interface Settings {
  palette: keyof typeof palettes
  dither: keyof typeof dithers
  match: keyof typeof matches
  serpentine: boolean
  protect: boolean
  simulate: boolean
  exposure: number
  contrast: number
  saturation: number
  clarity: number
  compression: number
}
export const defaults: Settings = {
  palette: 'vivid',
  dither: 'fs',
  match: 'rgb',
  serpentine: true,
  protect: false,
  simulate: false,
  exposure: 0,
  contrast: 0,
  saturation: 0,
  clarity: 0,
  compression: 0,
}
export const presets: { name: string; style: string; values: Partial<Settings> }[] = [
  { name: '均衡照片', style: 'standard', values: {} },
  { name: '鲜艳插画', style: 'vivid', values: { saturation: 35, match: 'chroma', compression: 30 } },
  {
    name: '柔和人像',
    style: 'soft',
    values: { contrast: -10, saturation: 5, compression: 90, dither: 'noise' },
  },
  {
    name: '锐利图文',
    style: 'sharp',
    values: { palette: 'pure', dither: 'atkinson', contrast: 15, clarity: 35, protect: true },
  },
  {
    name: '复古网点',
    style: 'retro',
    values: { palette: 'measured', contrast: 10, compression: 70, dither: 'bayer' },
  },
  {
    name: '黑白版画',
    style: 'mono',
    values: { palette: 'mono', match: 'lab', compression: 85, saturation: -100 },
  },
]
export interface RenderRequest {
  id: number
  image: ImageData
  settings: Settings
}
export interface RenderResult {
  id: number
  preview: ImageData
  indices: Uint8Array
}
