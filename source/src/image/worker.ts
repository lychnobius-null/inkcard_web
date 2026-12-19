import { indexPreview, render } from './quantize'
import type { RenderRequest } from './settings'

self.onmessage = async ({ data: { image, settings, id } }: MessageEvent<RenderRequest>) => {
  try {
    const src = new OffscreenCanvas(image.width, image.height)
    const dst = new OffscreenCanvas(image.width, image.height)
    src.getContext('2d')!.putImageData(image, 0, 0)
    await render(src, dst, settings)
    const preview = dst.getContext('2d')!.getImageData(0, 0, image.width, image.height)
    const indices = indexPreview(preview.data, settings)
    self.postMessage({ id, preview, indices }, { transfer: [preview.data.buffer, indices.buffer] })
  } catch (error) {
    console.error(error)
    self.postMessage({
      id,
      error:
        settings.dither === 'noise'
          ? '蓝噪声处理失败，请检查离线资源或切换抖动算法。'
          : '处理图片失败，请重置参数后重试。',
    })
  }
}
