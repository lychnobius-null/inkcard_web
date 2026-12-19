import { packet, packetCount, readCapability, validateUpload, type Size } from './protocol'

const nus = (n: number) => '6e40000' + n + '-b5a3-f393-e0a9-e50e24dcca9e'
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
class ReplyTimeout extends Error {}

export function pickCard(showAll: boolean) {
  const optionalServices = [nus(1)]
  if (showAll) return navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices })
  const filters = [
    { services: [0xdd0a] },
    ...['AI充电宝', '充电宝', 'INKCARD', 'InkCard', 'XIAO', 'IOT', 'HOLY'].map((namePrefix) => ({
      namePrefix,
    })),
  ]
  return navigator.bluetooth.requestDevice({ filters, optionalServices })
}

export class Card {
  private rx?: BluetoothRemoteGATTCharacteristic
  private tx?: BluetoothRemoteGATTCharacteristic
  private receive?: (frame: Uint8Array) => void
  private readonly lifetime = new AbortController()

  constructor(
    readonly device: BluetoothDevice,
    readonly onLost: () => void,
  ) {
    device.addEventListener('gattserverdisconnected', this.lost)
  }

  private lost = () => {
    this.close()
    this.onLost()
  }

  close() {
    this.device.removeEventListener('gattserverdisconnected', this.lost)
    this.tx?.removeEventListener('characteristicvaluechanged', this.notify)
    this.lifetime.abort(Error('蓝牙连接已断开'))
    if (this.device.gatt?.connected) this.device.gatt.disconnect()
  }

  private notify = () => {
    const v = this.tx?.value
    if (v) this.receive?.(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))
  }

  // Release abort listeners after each operation, even for a transfer of thousands of packets.
  private async wait<T>(task: Promise<T>, ms: number, failure: Error) {
    const { signal } = this.lifetime
    signal.throwIfAborted()
    let timer: ReturnType<typeof setTimeout> | undefined
    let cancel: () => void
    const stopped = new Promise<never>((_, reject) => {
      cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel)
      timer = setTimeout(() => reject(failure), ms)
    })
    try {
      return await Promise.race([task, stopped])
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel!)
    }
  }

  private async subscribe() {
    const gatt = await this.device.gatt!.connect()
    if (this.lifetime.signal.aborted) {
      gatt.disconnect()
      this.lifetime.signal.throwIfAborted()
    }
    const service = await gatt.getPrimaryService(nus(1))
    this.rx = await service.getCharacteristic(nus(2))
    this.tx = await service.getCharacteristic(nus(3))
    this.lifetime.signal.throwIfAborted()
    if (!(this.rx.properties.writeWithoutResponse || this.rx.properties.write) || !this.tx.properties.notify)
      throw Error('此设备缺少所需的蓝牙读写能力')
    this.tx.addEventListener('characteristicvaluechanged', this.notify)
    await this.tx.startNotifications()
    await sleep(300)
  }

  async open() {
    if (!this.device.gatt) throw Error('设备不支持 GATT')
    await this.wait(this.subscribe(), 15000, Error('连接超时，请唤醒卡片并断开其他设备'))
    try {
      await this.command(0xff, 3)
    } catch (e) {
      if (!(e instanceof ReplyTimeout)) throw e // Device info is optional.
    }
    return this.capability()
  }

  private async write(frame: Uint8Array<ArrayBuffer>) {
    this.lifetime.signal.throwIfAborted()
    const rx = this.rx!
    const gatt = this.device.gatt as BluetoothRemoteGATTServer & { maxWriteWithoutResponseSize?: number }
    const max = gatt.maxWriteWithoutResponseSize
    if (rx.properties.writeWithoutResponse && max && frame.length > max)
      throw Error('当前蓝牙写入上限不足，请更换适配器或重新连接')
    const sent = rx.properties.writeWithoutResponse
      ? rx.writeValueWithoutResponse(frame)
      : rx.writeValueWithResponse(frame)
    await this.wait(sent, 10000, Error('蓝牙写入超时'))
  }

  // Register before writing. The reply can arrive before the write promise settles.
  private async exchange(
    match: (b: Uint8Array) => boolean,
    send: () => Promise<void>,
    ms: number,
    label: string,
  ) {
    if (this.receive) throw Error('正在与卡片通信')
    const response = new Promise<Uint8Array>((resolve) => {
      this.receive = (b) => {
        if (match(b)) resolve(b.slice())
      }
    })
    try {
      await send()
      return await this.wait(response, ms, new ReplyTimeout(label + '超时'))
    } finally {
      this.receive = undefined
    }
  }

  private command(op: number, length: number, args: number[] = []) {
    return this.exchange(
      (b) => b.length >= length && b[0] === 0xac && b[1] === op && b[2] === 0xca,
      () => this.write(Uint8Array.of(0xac, op, 0xca, ...args)),
      5000,
      '卡片应答',
    )
  }

  async capability() {
    return readCapability(await this.command(0x20, 13, [4, 0, 0, 0, 0]))
  }

  private async ready() {
    while (true) {
      try {
        if ((await this.command(0x2f, 4))[3] === 0) return
      } catch (e) {
        if (!(e instanceof ReplyTimeout)) throw e
      }
      await sleep(1000)
      this.lifetime.signal.throwIfAborted()
    }
  }

  async upload(target: Size, data: Uint8Array, progress: (sent: number, total: number) => void) {
    const cap = await this.capability()
    validateUpload(cap, target)
    if (data.length !== (cap.width * cap.height) / 2) throw Error('图片数据长度有误')
    const count = packetCount(data.length, cap.payload)
    // The caller closes the session on any transfer error, cancelling pending commands.
    await this.wait(this.ready(), 15000, Error('卡片未就绪，请稍后重试'))
    const result = await this.exchange(
      (b) => b.length >= 3 && b[0] === 0x91 && b[1] === 2,
      async () => {
        for (let seq = 0; seq < count; seq++) {
          await this.write(packet(data, cap.payload, seq))
          progress(seq + 1, count)
        }
      },
      90000,
      '刷新确认',
    )
    if (result[2] !== 0) throw Error('刷新失败，卡片状态码 ' + result[2])
    return cap
  }
}
