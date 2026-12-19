import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Card } from '../src/ble/card'
import { formats, packetCount, readCapability } from '../src/ble/protocol'

function fakeCard(
  opts: {
    status?: number
    disconnect?: boolean
    wait?: boolean
    busy?: boolean
    battery?: number
    noInfo?: boolean
    withResponse?: boolean
    limit?: number
    neverReady?: boolean
  } = {},
) {
  const frames: Uint8Array[] = []
  const notify = Object.assign(new EventTarget(), {
    value: new DataView(new ArrayBuffer(0)),
    properties: { notify: true },
    startNotifications: vi.fn(async () => {}),
  })
  function reply(...bytes: number[]) {
    // A nonzero view offset and a synchronous notification exercise two common Web Bluetooth races.
    notify.value = new DataView(Uint8Array.of(0, ...bytes).buffer, 1)
    notify.dispatchEvent(new Event('characteristicvaluechanged'))
  }
  const write = vi.fn(async (frame: Uint8Array) => {
    switch (frame[1]) {
      case 0xff:
        if (!opts.noInfo) reply(0xac, 0xff, 0xca)
        break
      case 0x20:
        reply(0xac, 0x20, 0xca, 0, 4, 4, 2, 16, 3, 24, 0, 144, opts.busy ? 255 : (opts.battery ?? 100))
        break
      case 0x2f:
        reply(0xac, 0x2f, 0xca, opts.neverReady ? 1 : 0)
        break
      case 2:
        frames.push(frame)
        if (opts.disconnect && frames.length === 3) device.dispatchEvent(new Event('gattserverdisconnected'))
        if (!opts.wait && frames.length === 1452) reply(0x91, 2, opts.status ?? 0)
        break
      default:
        throw Error('unexpected opcode')
    }
  })
  const rx = {
    properties: { write: true, writeWithoutResponse: !opts.withResponse },
    writeValueWithoutResponse: opts.withResponse ? undefined : write,
    writeValueWithResponse: write,
  }
  const gatt = {
    maxWriteWithoutResponseSize: opts.limit,
    connected: true,
    disconnect: vi.fn(),
    connect: async () => gatt,
    getPrimaryService: async () => ({
      getCharacteristic: async (uuid: string) => (uuid.startsWith('6e400002') ? rx : notify),
    }),
  }
  const device = Object.assign(new EventTarget(), { gatt })
  const lost = vi.fn()
  const card = new Card(device as unknown as BluetoothDevice, lost)
  return { card, lost, frames, write, notify }
}

describe('Xiao six-color session', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())
  const data = Uint8Array.from({ length: 209088 }, (_, i) => i % 256)

  it('subscribes before querying and handles a refresh reply before write completion', async () => {
    const { card, frames, write, notify } = fakeCard()
    const opened = card.open()
    await vi.advanceTimersByTimeAsync(300)
    expect(await opened).toMatchObject({ width: 528, height: 792, payload: 144, battery: 100, busy: false })
    expect(notify.startNotifications).toHaveBeenCalledBefore(write)
    const progress = vi.fn()
    await card.upload(formats[0], data, progress)
    expect(frames.length).toBe(1452)
    expect(
      frames.every((p, i) => p.length === 148 && p[0] === 172 && p[1] === 2 && p[2] * 256 + p[3] === i),
    ).toBe(true)
    expect(Buffer.concat(frames.map((p) => p.subarray(4))).equals(data)).toBe(true)
    expect(progress).toHaveBeenLastCalledWith(1452, 1452)
    expect(write.mock.calls.slice(0, 4).map(([p]) => p[1])).toEqual([255, 32, 32, 47])
    card.close()
  })

  it('supports writeWithResponse and optional device info timeout', async () => {
    const { card } = fakeCard({ noInfo: true, withResponse: true })
    const opened = card.open()
    await vi.advanceTimersByTimeAsync(5300)
    expect((await opened).payload).toBe(144)
    card.close()
  })
  it.each([
    [{ busy: true }, '正在刷新', 0],
    [{ battery: 4 }, '电量不足', 0],
    [{ limit: 147 }, '上限不足', 0],
    [{ disconnect: true }, '已断开', 3],
    [{ status: 2 }, '刷新失败', 1452],
    [{ wait: true }, '刷新确认超时', 1452],
    [{ neverReady: true }, '未就绪', 0],
  ] as const)('does not report success for %j', async (opts, reason, count) => {
    const { card, frames } = fakeCard(opts)
    const opened = card.open()
    await vi.advanceTimersByTimeAsync(300)
    await opened
    const result = expect(card.upload(formats[0], data, () => {})).rejects.toThrow(reason)
    await vi.advanceTimersByTimeAsync(92000)
    await result
    expect(frames).toHaveLength(count)
    card.close()
  })
  it('rejects a mismatched card before sending any image data', async () => {
    const { card, frames } = fakeCard()
    const opened = card.open()
    await vi.advanceTimersByTimeAsync(300)
    await opened
    await expect(card.upload(formats[1], data, () => {})).rejects.toThrow('尺寸')
    expect(frames).toHaveLength(0)
    card.close()
  })
  it('checks frame counts and uses the Android fallback for a zero payload', () => {
    expect(readCapability(Uint8Array.of(172, 32, 202, 0, 0, 4, 1, 44, 1, 144, 0, 0, 70)).payload).toBe(192)
    expect(() => packetCount(209088, 509)).toThrow()
    expect(() => packetCount(209088, 2)).toThrow()
    expect(packetCount(60000, 144)).toBe(417)
  })
})
