<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  Bluetooth,
  BluetoothConnected,
  CircleHelp,
  ImagePlus,
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Maximize,
  Minus,
  Plus,
  Send,
  Undo2,
  Redo2,
  ChevronDown,
  X,
  LoaderCircle,
  MonitorDown,
  BatteryMedium,
  Crop,
  Scan,
  Image as ImageIcon,
  CircleAlert,
  RefreshCw,
  Unplug,
  CheckCircle2,
  Aperture,
  SquareStack,
  FileImage,
  ChevronRight,
} from 'lucide-vue-next'
import SettingsPanel from './components/SettingsPanel.vue'
import { Card, pickCard } from './ble/card'
import { encode, formats, type Capability } from './ble/protocol'
import { useEditor } from './image/useEditor'

const notice = ref('')
const failed = ref(false)
let noticeTimer: ReturnType<typeof setTimeout>
function message(text: string, isError = false) {
  clearTimeout(noticeTimer)
  notice.value = text
  failed.value = isError
  noticeTimer = setTimeout(() => (notice.value = ''), isError ? 8500 : 3600)
}
const {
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
} = useEditor((text) => message(text, true))
const fileInput = ref<HTMLInputElement>()
const dropping = ref(false)
const dialog = ref<HTMLDialogElement>()
const modal = ref<'help' | 'device' | 'send'>('help')
const card = shallowRef<Card>()
const cap = ref<Capability>()
const status = ref<'idle' | 'connecting' | 'ready' | 'sending' | 'refreshing'>('idle')
const busy = computed(() => status.value !== 'idle')
const transferring = computed(() => busy.value && status.value !== 'connecting')
const showAll = ref(false)
const rotateUpload = ref(false)
const thumbnail = ref('')
const sent = ref(0),
  total = ref(0)
const deviceError = ref('')
const supported = !!(window.isSecureContext && navigator.bluetooth?.requestDevice)
const deviceName = computed(() => card.value?.device.name || 'InkCard')
const ready = computed(() => !!indices.value && !loading.value && !processing.value && !dragging.value)
const progressText = computed(
  () =>
    ({
      idle: '上传到卡片',
      connecting: '正在连接…',
      ready: '正在检查卡片…',
      sending: '正在发送 ' + Math.floor((sent.value / total.value) * 100) + '%',
      refreshing: '等待卡片刷新…',
    })[status.value],
)
interface InstallEvent extends Event {
  prompt(): Promise<void>
}
const install = shallowRef<InstallEvent>()
function offerInstall(e: Event) {
  e.preventDefault()
  install.value = e as InstallEvent
}
async function installApp() {
  await install.value?.prompt()
  install.value = undefined
}
function open(name: typeof modal.value) {
  notice.value = ''
  deviceError.value = ''
  modal.value = name
  if (name === 'send') thumbnail.value = previewCanvas.value!.toDataURL()
  if (!dialog.value?.open) dialog.value?.showModal()
}
function close() {
  dialog.value?.close()
}
function disconnect() {
  card.value?.close()
  card.value = undefined
  cap.value = undefined
}
function forgetSession() {
  disconnect()
  close()
}
function onDrop(e: DragEvent) {
  dropping.value = false
  choose(e.dataTransfer?.files[0])
}
async function connect() {
  if (busy.value) return
  status.value = 'connecting'
  deviceError.value = ''
  try {
    const device = await pickCard(showAll.value)
    const link = new Card(device, () => {
      if (card.value !== link) return
      card.value = undefined
      cap.value = undefined
      deviceError.value = '卡片已断开，请重新连接'
      if (!dialog.value?.open && !busy.value) message(deviceError.value, true)
    })
    card.value = link
    const info = await link.open()
    cap.value = info
    if (info.width !== size.value.width) {
      resize(info)
      close()
      message('已按卡片尺寸重新居中，请检查裁剪后再上传。')
    } else if (modal.value === 'device') {
      close()
      message('已连接 ' + deviceName.value)
    }
  } catch (e) {
    const selected = !!card.value
    disconnect()
    deviceError.value =
      e instanceof DOMException && e.name === 'NotFoundError' && !selected
        ? '未选择卡片。找不到设备时，可勾选显示全部后重试。'
        : e instanceof DOMException
          ? '连接失败，请唤醒名片、断开手机连接并重试。'
          : (e as Error).message
  } finally {
    status.value = 'idle'
  }
}
async function upload() {
  const link = card.value
  if (!link || !cap.value || !ready.value || busy.value) return
  status.value = 'ready'
  sent.value = total.value = 0
  deviceError.value = ''
  try {
    const data = encode(indices.value!, size.value, rotateUpload.value)
    const info = await link.upload(size.value, data, (n, count) => {
      sent.value = n
      total.value = count
      status.value = n === count ? 'refreshing' : 'sending'
    })
    if (link === card.value) {
      cap.value = info
      close()
      message('上传成功，卡片已确认刷新')
    }
  } catch (e) {
    const interrupted = link !== card.value
    disconnect()
    deviceError.value =
      (interrupted ? '传输已中断' : e instanceof DOMException ? '蓝牙写入失败' : (e as Error).message) +
      (sent.value ? '。请检查卡片画面，重新连接后可整图重发。' : '。请重新连接后重试。')
  } finally {
    status.value = 'idle'
  }
}
function choose(file?: File) {
  if (!file || busy.value || dialog.value?.open) return
  if (file.type && !file.type.startsWith('image/')) return message('请选择图片文件', true)
  void load(file)
}
function onInput() {
  choose(fileInput.value?.files?.[0])
  fileInput.value!.value = ''
}
function onPaste(e: ClipboardEvent) {
  choose(e.clipboardData?.files[0])
}
function onKey(e: KeyboardEvent) {
  if (dialog.value?.open || busy.value || !(e.ctrlKey || e.metaKey)) return
  const key = e.key.toLowerCase()
  if (key === 'o') {
    e.preventDefault()
    fileInput.value?.click()
  }
  if (key === 'z' || key === 'y') {
    e.preventDefault()
    history(e.shiftKey || key === 'y')
  }
}
function beforeLeave(e: BeforeUnloadEvent) {
  if (transferring.value) {
    e.preventDefault()
    e.returnValue = true
  }
}
function selectSize(e: Event) {
  resize(formats[Number((e.target as HTMLSelectElement).value)])
}
watch(modal, () => nextTick(() => dialog.value?.querySelector('button')?.focus()))
onMounted(() => {
  window.addEventListener('beforeinstallprompt', offerInstall)
  window.addEventListener('paste', onPaste)
  window.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', beforeLeave)
  window.addEventListener('pagehide', disconnect)
  void load()
})
onUnmounted(() => {
  window.removeEventListener('beforeinstallprompt', offerInstall)
  window.removeEventListener('paste', onPaste)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('beforeunload', beforeLeave)
  window.removeEventListener('pagehide', disconnect)
  clearTimeout(noticeTimer)
  disconnect()
})
</script>

<template>
  <div
    class="app-shell"
    @dragover.prevent="dropping = !busy"
    @dragleave.self="dropping = false"
    @drop.prevent="onDrop"
  >
    <header class="row">
      <img src="/icon.svg" class="brand-icon" alt="" /><strong>InkCard</strong>
      <span class="subtitle">墨水屏编辑器</span>
      <div class="spacer"></div>
      <button v-if="install" class="quiet install" @click="installApp"><MonitorDown />安装应用</button>
      <button class="quiet help" @click="open('help')" aria-label="使用帮助">
        <CircleHelp /><span>使用帮助</span>
      </button>
      <button class="connect" :class="{ online: cap }" @click="open('device')">
        <BluetoothConnected v-if="cap" /><Bluetooth v-else /><span>{{ cap ? deviceName : '连接卡片' }}</span>
        <small v-if="cap">{{ cap.battery }}%</small>
      </button>
    </header>

    <main>
      <div class="workspace">
        <div class="toolbar row">
          <input ref="fileInput" type="file" accept="image/*" hidden @change="onInput" />
          <button class="choose" title="打开本地图片 (Ctrl+O)" @click="fileInput?.click()">
            <ImagePlus />选择图片
          </button>
          <div class="sep"></div>
          <button
            class="icon"
            title="撤销 (Ctrl+Z)"
            aria-label="撤销"
            :disabled="!undoStack.length"
            @click="history()"
          >
            <Undo2 />
          </button>
          <button
            class="icon"
            title="重做 (Ctrl+Y)"
            aria-label="重做"
            :disabled="!redoStack.length"
            @click="history(true)"
          >
            <Redo2 />
          </button>
          <div class="spacer"></div>
          <span class="size row">
            <Scan :size="16" />
            <select
              aria-label="卡片分辨率"
              :value="size.width === 528 ? 0 : 1"
              :disabled="!!cap"
              @change="selectSize"
            >
              <option v-for="(s, i) in formats" :key="s.width" :value="i">
                {{ s.width }} × {{ s.height }} px
              </option></select
            ><ChevronDown v-if="!cap" :size="14" />
          </span>
        </div>
        <div class="stage">
          <div class="switch row">
            <button :aria-pressed="!showInk" @click="preview(false)"><ImageIcon />原图</button>
            <button :disabled="!source || !originalCanvas" :aria-pressed="showInk" @click="preview(true)">
              <SquareStack />六色预览
            </button>
          </div>
          <div class="artboard">
            <div
              class="frame"
              :style="{ '--ratio': size.width / size.height }"
              :class="{ moving: dragging }"
              @pointerdown="start"
              @pointermove="move"
              @lostpointercapture="end"
              @wheel.prevent="zoom($event.deltaY < 0 ? 1 : -1)"
              @dblclick="transform('reset')"
              title="拖动调整构图，滚轮缩放，双击重置"
            >
              <canvas ref="originalCanvas" aria-label="裁剪后的原图"></canvas>
              <canvas
                ref="previewCanvas"
                aria-label="六色预览图"
                v-show="showInk && !dragging && indices"
              ></canvas>
              <div v-if="dragging" class="grid"></div>
              <span v-if="loading || (showInk && !dragging && processing)" class="working"
                ><LoaderCircle class="spin" />处理中</span
              >
            </div>
          </div>
          <div class="tools row">
            <button class="icon" title="向左旋转" aria-label="向左旋转" @click="transform('left')">
              <RotateCcw />
            </button>
            <button class="icon" title="向右旋转" aria-label="向右旋转" @click="transform('right')">
              <RotateCw />
            </button>
            <button class="icon" title="水平翻转" aria-label="水平翻转" @click="transform('x')">
              <FlipHorizontal2 />
            </button>
            <button class="icon" title="垂直翻转" aria-label="垂直翻转" @click="transform('y')">
              <FlipVertical2 />
            </button>
            <div class="sep"></div>
            <button
              class="icon"
              :title="crop.fit ? '填满画面' : '完整适应'"
              :aria-pressed="crop.fit"
              aria-label="完整适应"
              @click="transform('fit')"
            >
              <Maximize />
            </button>
            <button class="icon" title="重置裁剪" aria-label="重置裁剪" @click="transform('reset')">
              <Crop />
            </button>
            <div class="sep"></div>
            <button class="icon" title="缩小" aria-label="缩小" :disabled="crop.zoom <= 1" @click="zoom(-1)">
              <Minus />
            </button>
            <span>{{ Math.round(crop.zoom * 100) }}%</span>
            <button class="icon" title="放大" aria-label="放大" :disabled="crop.zoom >= 6" @click="zoom(1)">
              <Plus />
            </button>
          </div>
          <div class="hint row">
            <FileImage :size="14" /><span>{{ fileName }}</span
            ><span>·</span>拖动调整位置，滚轮缩放
          </div>
        </div>
      </div>
      <aside>
        <SettingsPanel v-model="settings" @edit="commit" />
        <footer>
          <button class="primary" :disabled="!ready || busy" @click="open('send')">
            <LoaderCircle v-if="processing" class="spin" /><Send v-else />{{
              processing ? '正在生成预览…' : progressText
            }}
          </button>
        </footer>
      </aside>
    </main>
    <div v-if="dropping" class="drop" @dragleave="dropping = false">
      <ImagePlus :size="38" />松开以载入图片
    </div>
    <div v-if="notice" class="toast row" :class="{ failed }" role="status" @click="notice = ''">
      <CircleAlert v-if="failed" /><CheckCircle2 v-else />{{ notice }}
    </div>
  </div>

  <dialog ref="dialog" @cancel="busy && $event.preventDefault()" @click.self="!busy && close()">
    <div class="modal">
      <div class="row modal-title">
        <h2>
          {{
            modal === 'help'
              ? '使用帮助'
              : modal === 'device'
                ? cap
                  ? '我的卡片'
                  : '连接卡片'
                : '上传到卡片'
          }}
        </h2>
        <button class="icon" aria-label="关闭" :disabled="busy" @click="close"><X /></button>
      </div>
      <template v-if="modal === 'help'">
        <h3><FileImage />选图与裁剪</h3>
        <p>
          选择、拖入或粘贴图片。拖动画面调整构图，用滚轮缩放，双击重置。点击完整适应可为不同比例的图片留白。
        </p>
        <h3><Aperture />六色预览</h3>
        <p>
          照片可从均衡预设开始，名片和二维码建议用锐利图文或无抖动。高级选项里的仿真发色仅影响预览。双击滑块可归零。
        </p>
        <h3><Bluetooth />蓝牙上传</h3>
        <p>
          用 Windows Chrome
          打开，唤醒名片并断开手机连接。选择卡片后核对尺寸和方向，上传时保持窗口打开，等名片确认刷新。
        </p>
        <p>
          所有图像均在本机处理，关窗后不会保留。可在浏览器菜单中安装应用，首次联网缓存完成后支持离线编辑。
        </p>
        <a href="./licenses.txt" target="_blank" rel="noopener">开源许可 <ChevronRight :size="14" /></a>
      </template>
      <template v-else>
        <div class="summary row" v-if="modal === 'send'">
          <img
            v-if="previewCanvas && ready"
            :src="thumbnail"
            alt="上传效果"
            :class="{ rotated: rotateUpload }"
          />
          <div>
            <b>{{ fileName }}</b>
            <p>{{ size.width }} × {{ size.height }} px · 六色墨水屏</p>
            <label class="row"
              ><input type="checkbox" v-model="rotateUpload" :disabled="busy" />上传时旋转 180°</label
            >
          </div>
        </div>
        <div v-if="cap" class="device row">
          <BluetoothConnected /><b>{{ deviceName }}</b
          ><BatteryMedium />{{ cap.battery }}%
        </div>
        <template v-if="transferring">
          <progress :value="sent" :max="total || 1"></progress>
          <p aria-live="polite">{{ progressText }} {{ total ? sent + ' / ' + total + ' 包' : '' }}</p>
          <p>请保持窗口打开。中断连接无法撤回已发送的数据。</p>
          <button class="outline wide" @click="disconnect">中断连接</button>
        </template>
        <template v-else-if="cap && modal === 'device'">
          <p>{{ cap.width }} × {{ cap.height }} px · 六色 · 每包 {{ cap.payload }} 字节</p>
          <button class="outline wide" @click="forgetSession">
            <Unplug />断开连接
          </button>
        </template>
        <template v-else-if="cap">
          <p>这将替换名片当前画面。请保持卡片唤醒并靠近电脑。</p>
          <button class="primary" :disabled="!ready" @click="upload"><Send />确认上传</button>
        </template>
        <template v-else-if="supported">
          <p>唤醒名片，断开其他设备的连接，然后在浏览器中选择你的卡片。</p>
          <label class="row"
            ><input type="checkbox" v-model="showAll" :disabled="busy" />显示全部附近设备</label
          >
          <button class="primary" :disabled="busy" @click="connect">
            <LoaderCircle v-if="busy" class="spin" /><RefreshCw v-else-if="deviceError" /><Bluetooth v-else />
            {{ busy ? '正在连接…' : '选择蓝牙卡片' }}
          </button>
        </template>
        <p v-else>
          当前环境无法使用蓝牙。请在 Windows Chrome 中通过 HTTPS 或 localhost 打开，并允许蓝牙访问。
        </p>
        <p v-if="deviceError" class="error" role="alert">{{ deviceError }}</p>
      </template>
    </div>
  </dialog>
</template>
