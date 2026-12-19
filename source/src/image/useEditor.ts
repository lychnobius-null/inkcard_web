import { onUnmounted, ref, shallowRef, watch } from 'vue'
import { draw, original, clamp } from './crop'
import { defaults, type Settings, type RenderResult } from './settings'
import { formats, type Size } from '../ble/protocol'

export function useEditor(onError: (msg: string) => void) {
  const originalCanvas = ref<HTMLCanvasElement>()
  const previewCanvas = ref<HTMLCanvasElement>()
  const size = ref<Size>(formats[0])
  const crop = ref(original())
  const settings = ref<Settings>({ ...defaults })
  const source = shallowRef<ImageBitmap>()
  const fileName = ref('')
  const showInk = ref(false)
  const indices = shallowRef<Uint8Array>()
  const dragging = ref(false)
  const loading = ref(false)
  const processing = ref(false)
  let job = 0,
    decoding = 0,
    worker: Worker | undefined
  let running = false,
    timer: ReturnType<typeof setTimeout>
  let error = false

  // Discard stale work, keeping at most one running job and one pending change.
  function run() {
    if (running || !source.value || dragging.value) return
    const canvas = originalCanvas.value!
    const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    if (!worker) {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      worker.onerror = () => {
        worker?.terminate()
        worker = undefined
        running = processing.value = false
        error = true
        onError('图像处理组件加载失败，请刷新页面')
      }
      worker.onmessage = ({ data }: MessageEvent<RenderResult & { error?: string }>) => {
        running = false
        if (data.id !== job) return schedule(0)
        processing.value = false
        if (data.error) {
          error = true
          onError(data.error)
          return
        }
        const out = previewCanvas.value!
        out.width = data.preview.width
        out.height = data.preview.height
        out.getContext('2d')!.putImageData(data.preview, 0, 0)
        indices.value = data.indices
      }
    }
    running = true
    worker.postMessage({ id: job, image, settings: { ...settings.value } }, [image.data.buffer])
  }
  function schedule(ms = 90) {
    clearTimeout(timer)
    timer = setTimeout(run, ms)
  }
  function invalidate() {
    job++
    error = false
    indices.value = undefined
    processing.value = true
    schedule()
  }
  watch(
    [source, size, crop],
    () => {
      if (!source.value) return
      draw(originalCanvas.value!, source.value, size.value, crop.value)
      invalidate()
    },
    { deep: true, flush: 'post' },
  )
  watch(
    settings,
    () => {
      if (!source.value) return
      showInk.value = true
      invalidate()
    },
    { deep: true, flush: 'sync' },
  )
  function preview(ink: boolean) {
    showInk.value = ink
    if (ink && error) invalidate()
  }
  async function load(file?: File) {
    const id = ++decoding
    loading.value = true
    const url = file ? URL.createObjectURL(file) : './alpine.svg'
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      if (!img.naturalWidth || !img.naturalHeight) throw Error()
      if (decoding !== id) return
      // Decode one still frame and bound the working copy for smooth panning of large photos.
      const scale = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight))
      const bitmap = await createImageBitmap(img, {
        resizeWidth: Math.max(1, Math.round(img.naturalWidth * scale)),
        resizeHeight: Math.max(1, Math.round(img.naturalHeight * scale)),
        resizeQuality: 'high',
      })
      if (decoding !== id) {
        bitmap.close()
        return
      }
      fileName.value = file?.name ?? '示例图片'
      source.value?.close()
      source.value = bitmap
      crop.value = original()
      settings.value = { ...defaults }
      showInk.value = false
      clearHistory()
    } catch {
      if (decoding === id) onError('无法读取图片，请尝试 JPG、PNG 或 WebP 文件')
    } finally {
      if (file) URL.revokeObjectURL(url)
      if (decoding === id) loading.value = false
    }
  }

  // Snapshots contain only the current file's transform and controls. No image history is stored.
  const undoStack = ref<string[]>([])
  const redoStack = ref<string[]>([])
  const snapshot = () => JSON.stringify([crop.value, settings.value])
  let last = snapshot()
  function clearHistory() {
    undoStack.value = []
    redoStack.value = []
    last = snapshot()
  }
  function commit() {
    const next = snapshot()
    if (next === last) return
    undoStack.value.push(last)
    if (undoStack.value.length > 50) undoStack.value.shift()
    redoStack.value = []
    last = next
  }
  function history(redo = false) {
    const next = (redo ? redoStack : undoStack).value.pop()
    if (!next) return
    ;(redo ? undoStack : redoStack).value.push(snapshot())
    const [transform, options] = JSON.parse(next)
    crop.value = transform
    if (JSON.stringify(settings.value) !== JSON.stringify(options)) settings.value = options
    last = next
  }
  function resize(target: Size) {
    if (size.value.width === target.width) return
    size.value = target
    crop.value = original()
    clearHistory()
  }

  function transform(action: 'left' | 'right' | 'x' | 'y' | 'fit' | 'reset') {
    const c = crop.value
    if (action === 'left' || action === 'right') {
      c.angle = (c.angle + (action === 'left' ? 270 : 90)) % 360
      ;[c.flipX, c.flipY] = [c.flipY, c.flipX]
      c.x = c.y = 0
    }
    if (action === 'x') {
      c.flipX = !c.flipX
      c.x = -c.x
    }
    if (action === 'y') {
      c.flipY = !c.flipY
      c.y = -c.y
    }
    if (action === 'fit') {
      c.fit = !c.fit
      c.x = c.y = 0
      c.zoom = 1
    }
    if (action === 'reset') crop.value = original()
    commit()
  }
  let pointer: { id: number; x: number; y: number; left: number; top: number } | undefined
  function start(e: PointerEvent) {
    if (e.button !== 0 || pointer || !source.value) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, left: crop.value.x, top: crop.value.y }
    dragging.value = true
  }
  function move(e: PointerEvent) {
    if (pointer?.id !== e.pointerId) return
    const scale = size.value.width / (e.currentTarget as HTMLElement).getBoundingClientRect().width
    crop.value.x = pointer.left + (e.clientX - pointer.x) * scale
    crop.value.y = pointer.top + (e.clientY - pointer.y) * scale
  }
  function end() {
    if (!pointer) return
    pointer = undefined
    dragging.value = false
    if (processing.value) schedule(0)
    commit()
  }
  function zoom(step: number) {
    const c = crop.value
    const next = clamp(Math.round(c.zoom * 10 + step) / 10, 1, 6)
    c.x *= next / c.zoom
    c.y *= next / c.zoom
    c.zoom = next
    commit()
  }
  onUnmounted(() => {
    decoding++
    source.value?.close()
    clearTimeout(timer)
    worker?.terminate()
  })
  return {
    originalCanvas,
    previewCanvas,
    source,
    size,
    settings,
    showInk,
    preview,
    indices,
    processing,
    loading,
    load,
    fileName,
    resize,
    commit,
    history,
    undoStack,
    redoStack,
    crop,
    transform,
    start,
    move,
    end,
    dragging,
    zoom,
  }
}
