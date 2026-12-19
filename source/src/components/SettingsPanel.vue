<script setup lang="ts">
import { computed } from 'vue'
import { RotateCcw, SlidersHorizontal, ChevronDown, Check } from 'lucide-vue-next'
import { defaults, palettes, matches, dithers, presets, type Settings } from '../image/settings'

const settings = defineModel<Settings>({ required: true })
const emit = defineEmits<{ edit: [] }>()
const sliders = [
  ['exposure', '曝光', -100],
  ['contrast', '对比度', -100],
  ['saturation', '饱和度', -100],
  ['clarity', '清晰度', 0],
  ['compression', '动态范围压缩', 0],
] as const
const active = computed(() =>
  presets.findIndex((p) => {
    const value = { ...defaults, ...p.values }
    return (Object.keys(value) as (keyof Settings)[]).every(
      (k) => k === 'simulate' || value[k] === settings.value[k],
    )
  }),
)
const diffusion = computed(() => ['fs', 'atkinson'].includes(settings.value.dither))
function resetSlider(key: (typeof sliders)[number][0]) {
  settings.value[key] = 0
  emit('edit')
}
function change(values: Partial<Settings>) {
  settings.value = { ...defaults, ...values, simulate: settings.value.simulate }
  emit('edit')
}
</script>

<template>
  <div class="inspector">
    <div class="panel-title row">
      <SlidersHorizontal :size="18" />
      <h2>图像调整</h2>
      <button class="text-btn" @click="change({})"><RotateCcw :size="14" />重置</button>
    </div>
    <section>
      <h3>场景预设</h3>
      <div class="presets">
        <button
          v-for="(p, i) in presets"
          :key="p.name"
          :aria-pressed="i === active"
          @click="change(p.values)"
        >
          <span class="thumb" :class="p.style"
            ><i></i><b v-if="i === active"><Check :size="12" :stroke-width="3" /></b
          ></span>
          {{ p.name }}
        </button>
      </div>
    </section>
    <section class="controls" @change="emit('edit')">
      <h3>墨水屏设置</h3>
      <label
        >调色板
        <span class="select">
          <select v-model="settings.palette">
            <option v-for="(v, k) in palettes" :key="k" :value="k">{{ v }}</option>
          </select>
          <ChevronDown />
        </span>
      </label>
      <label
        >抖动算法
        <span class="select">
          <select v-model="settings.dither">
            <option v-for="(v, k) in dithers" :key="k" :value="k">{{ v }}</option>
          </select>
          <ChevronDown />
        </span>
      </label>
      <details>
        <summary>高级选项 <ChevronDown :size="15" /></summary>
        <label v-if="diffusion || settings.dither === 'none'"
          >色彩匹配
          <span class="select"
            ><select v-model="settings.match">
              <option v-for="(v, k) in matches" :key="k" :value="k">{{ v }}</option></select
            ><ChevronDown
          /></span>
        </label>
        <label v-if="diffusion">蛇形扫描<input type="checkbox" v-model="settings.serpentine" /></label>
        <label v-if="settings.dither !== 'none'"
          >保护文字和图形<input type="checkbox" v-model="settings.protect"
        /></label>
        <label v-if="['measured', 'vivid'].includes(settings.palette)"
          >仿真屏幕发色<input type="checkbox" v-model="settings.simulate"
        /></label>
      </details>
    </section>
    <section class="sliders">
      <h3>色调调整</h3>
      <label
        v-for="[key, label, min] in sliders"
        :key="key"
        :class="{ muted: key === 'saturation' && settings.palette === 'mono' }"
      >
        <span>{{ label }}</span>
        <input
          type="range"
          :aria-label="label"
          :min="min"
          max="100"
          v-model.number="settings[key]"
          :disabled="key === 'saturation' && settings.palette === 'mono'"
          :style="{ '--fill': ((settings[key] - min) / (100 - min)) * 100 + '%' }"
          @change="emit('edit')"
          @dblclick="resetSlider(key)"
        />
        <output>{{ settings[key] > 0 ? '+' : '' }}{{ settings[key] }}</output>
      </label>
    </section>
  </div>
</template>
