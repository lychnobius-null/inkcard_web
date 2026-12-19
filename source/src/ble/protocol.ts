export interface Size {
  width: number
  height: number
}
export const formats = [
  { width: 528, height: 792 },
  { width: 300, height: 400 },
]
export function supported({ width, height }: Size) {
  return formats.some((s) => s.width === width && s.height === height)
}

export function readCapability(b: Uint8Array) {
  if (b.length < 13 || b[0] !== 0xac || b[1] !== 0x20 || b[2] !== 0xca) throw Error('无法读取卡片信息')
  const u16 = (i: number) => b[i] * 256 + b[i + 1]
  const size = { width: u16(6), height: u16(8) }
  if (b[5] !== 4 || !supported(size)) throw Error('仅支持 528 × 792 和 300 × 400 的六色名片')
  return { ...size, payload: u16(10) || 192, battery: b[12] & 127, busy: !!(b[12] & 128) }
}
export type Capability = ReturnType<typeof readCapability>

export function validateUpload(cap: Capability, target: Size) {
  if (cap.width !== target.width || cap.height !== target.height)
    throw Error('卡片尺寸有变，请重新连接并检查裁剪')
  if (cap.busy) throw Error('卡片正在刷新，请稍后重试')
  if (cap.battery < 5) throw Error('电量不足 5%，请先给卡片充电')
}

// Logical order: black, white, yellow, red, blue, green. Pack two vertical pixels per byte.
export function encode(indices: Uint8Array, { width, height }: Size, rotate180 = false) {
  if (!supported({ width, height }) || indices.length !== width * height) throw Error('图片尺寸不匹配')
  const codes = [0, 1, 2, 3, 5, width === 300 ? 6 : 4]
  const data = new Uint8Array(indices.length / 2)
  const code = (i: number) => {
    const value = codes[indices[rotate180 ? indices.length - 1 - i : i]]
    if (value === undefined) throw Error('无效的六色索引')
    return value
  }
  let j = 0
  for (let x = 0; x < width; x++)
    for (let i = x; i < indices.length; i += width * 2) data[j++] = (code(i) << 4) | code(i + width)
  return data
}

export function packetCount(length: number, payload: number) {
  if (!Number.isInteger(payload) || payload <= 0 || payload > 508 || Math.ceil(length / payload) > 65536)
    throw Error('卡片回报的分包长度不支持')
  return Math.ceil(length / payload)
}
export function packet(data: Uint8Array, payload: number, seq: number) {
  const part = data.subarray(seq * payload, (seq + 1) * payload)
  const frame = new Uint8Array(4 + part.length)
  frame.set([0xac, 2, seq >> 8, seq & 255])
  frame.set(part, 4)
  return frame
}
