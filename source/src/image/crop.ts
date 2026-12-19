import type { Size } from '../ble/protocol'

export function original() {
  return { angle: 0, flipX: false, flipY: false, fit: false, zoom: 1, x: 0, y: 0 }
}
export type Crop = ReturnType<typeof original>
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export function draw(canvas: HTMLCanvasElement, src: CanvasImageSource & Size, size: Size, crop: Crop) {
  const { width: w, height: h } = size
  const sideways = crop.angle % 180 !== 0
  const sw = sideways ? src.height : src.width
  const sh = sideways ? src.width : src.height
  const scale = (crop.fit ? Math.min : Math.max)(w / sw, h / sh) * crop.zoom
  const maxX = Math.abs((sw * scale - w) / 2)
  const maxY = Math.abs((sh * scale - h) / 2)
  crop.x = clamp(crop.x, -maxX, maxX)
  crop.y = clamp(crop.y, -maxY, maxY)
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(w / 2 + crop.x, h / 2 + crop.y)
  ctx.scale(crop.flipX ? -scale : scale, crop.flipY ? -scale : scale)
  ctx.rotate((crop.angle * Math.PI) / 180)
  ctx.drawImage(src, -src.width / 2, -src.height / 2)
}
