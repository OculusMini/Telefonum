// scrcpy 5.2 sunucusunun tel üstü biçimi. Sürüm değişirse burası da gözden geçirilmeli:
// sunucu ile istemci arasında sürümler arası uyumluluk yoktur.
export const SCRCPY_VERSION = '5.2'

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
/** Sayılar oyun modunun ek parmaklarıdır. */
export type PointerId = 'mouse' | 'finger' | 'virtual' | number

export type ControlMessage =
  | { type: 'key'; action: 'down' | 'up'; keycode: number; repeat?: number; meta?: number }
  | { type: 'text'; text: string }
  | {
      type: 'touch'; action: 'down' | 'up' | 'move'; pointer: PointerId
      point: Point; screen: Size; pressure: number; actionButton?: number; buttons?: number
    }
  | { type: 'scroll'; point: Point; screen: Size; h: number; v: number }
  | { type: 'backOrScreenOn'; action: 'down' | 'up' }
  | { type: 'notifications' }
  | { type: 'collapsePanels' }
  | { type: 'getClipboard'; key: 'none' | 'copy' | 'cut' }
  | { type: 'setClipboard'; sequence: number; paste: boolean; text: string }
  | { type: 'displayPower'; on: boolean }
  | { type: 'resetVideo' }
  | { type: 'scanFile'; path: string }
  | { type: 'startApp'; name: string }
  | { type: 'uhidCreate'; id: number; vendor: number; product: number; name: string; descriptor: Uint8Array }
  | { type: 'uhidInput'; id: number; data: Uint8Array }
  | { type: 'uhidDestroy'; id: number }
  | { type: 'keyboardSettings' }

const ACTION = { down: 0, up: 1, move: 2 } as const
const POINTER: Record<Exclude<PointerId, number>, bigint> = { mouse: -1n, finger: -2n, virtual: -3n }
const COPY_KEY = { none: 0, copy: 1, cut: 2 } as const
export const MAX_TEXT_BYTES = 300
const MAX_CLIPBOARD_BYTES = (1 << 18) - 14

/** UTF-8 karakteri ortadan bölmeden keser. */
export function utf8Truncate(text: string, max: number): Buffer {
  const b = Buffer.from(text, 'utf8')
  if (b.length <= max) return b
  let end = max
  while (end > 0 && (b[end]! & 0xc0) === 0x80) end--
  return b.subarray(0, end)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const scrollFixed = (v: number) => Math.min(0x7fff, Math.trunc(clamp(v / 16, -1, 1) * 0x8000))

function writePosition(b: Buffer, at: number, p: Point, s: Size) {
  b.writeInt32BE(Math.round(p.x), at)
  b.writeInt32BE(Math.round(p.y), at + 4)
  b.writeUInt16BE(s.width, at + 8)
  b.writeUInt16BE(s.height, at + 10)
}

function withString(head: Buffer, body: Buffer) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(body.length)
  return Buffer.concat([head, len, body])
}

export function encodeControl(m: ControlMessage): Buffer {
  switch (m.type) {
    case 'key': {
      const b = Buffer.alloc(14)
      b[0] = 0
      b[1] = ACTION[m.action]
      b.writeUInt32BE(m.keycode, 2)
      b.writeUInt32BE(m.repeat ?? 0, 6)
      b.writeUInt32BE(m.meta ?? 0, 10)
      return b
    }
    case 'text':
      return withString(Buffer.from([1]), utf8Truncate(m.text, MAX_TEXT_BYTES))
    case 'touch': {
      const b = Buffer.alloc(32)
      b[0] = 2
      b[1] = ACTION[m.action]
      b.writeBigInt64BE(typeof m.pointer === 'number' ? BigInt(m.pointer) : POINTER[m.pointer], 2)
      writePosition(b, 10, m.point, m.screen)
      b.writeUInt16BE(Math.min(0xffff, Math.trunc(clamp(m.pressure, 0, 1) * 0x10000)), 22)
      b.writeUInt32BE(m.actionButton ?? 0, 24)
      b.writeUInt32BE(m.buttons ?? 0, 28)
      return b
    }
    case 'scroll': {
      const b = Buffer.alloc(21)
      b[0] = 3
      writePosition(b, 1, m.point, m.screen)
      b.writeInt16BE(scrollFixed(m.h), 13)
      b.writeInt16BE(scrollFixed(m.v), 15)
      return b
    }
    case 'backOrScreenOn': return Buffer.from([4, ACTION[m.action]])
    case 'notifications': return Buffer.from([5])
    case 'collapsePanels': return Buffer.from([7])
    case 'getClipboard': return Buffer.from([8, COPY_KEY[m.key]])
    case 'setClipboard': {
      const head = Buffer.alloc(10)
      head[0] = 9
      head.writeBigUInt64BE(BigInt(m.sequence), 1)
      head[9] = m.paste ? 1 : 0
      return withString(head, utf8Truncate(m.text, MAX_CLIPBOARD_BYTES))
    }
    case 'displayPower': return Buffer.from([10, m.on ? 1 : 0])
    case 'uhidCreate': {
      const name = utf8Truncate(m.name, 127)
      const b = Buffer.alloc(8 + name.length + 2)
      b[0] = 12
      b.writeUInt16BE(m.id, 1)
      b.writeUInt16BE(m.vendor, 3)
      b.writeUInt16BE(m.product, 5)
      b[7] = name.length
      name.copy(b, 8)
      b.writeUInt16BE(m.descriptor.length, 8 + name.length)
      return Buffer.concat([b, m.descriptor])
    }
    case 'uhidInput': {
      const b = Buffer.alloc(5)
      b[0] = 13
      b.writeUInt16BE(m.id, 1)
      b.writeUInt16BE(m.data.length, 3)
      return Buffer.concat([b, m.data])
    }
    case 'uhidDestroy': return Buffer.from([14, m.id >> 8, m.id & 0xff])
    case 'keyboardSettings': return Buffer.from([15])
    case 'startApp': {
      const name = utf8Truncate(m.name, 255)
      return Buffer.concat([Buffer.from([16, name.length]), name])
    }
    case 'resetVideo': return Buffer.from([17])
    case 'scanFile': return withString(Buffer.from([22]), utf8Truncate(m.path, 256))
  }
}

export type StreamEvent =
  | { type: 'codec'; codec: string }
  | { type: 'disabled'; error: boolean }
  | { type: 'size'; size: Size }
  | { type: 'packet'; config: boolean; key: boolean; pts: number; data: Buffer }

/** Parça parça gelen baytları biriktirir; okuyucular tam bir kayıt oluşunca çağrılır. */
class ByteQueue {
  private chunks: Buffer[] = []
  length = 0
  push(b: Buffer) { this.chunks.push(b); this.length += b.length }
  peek(n: number): Buffer | null {
    if (this.length < n) return null
    if (this.chunks[0] && this.chunks[0].length >= n) return this.chunks[0].subarray(0, n)
    this.chunks = [Buffer.concat(this.chunks)]
    return this.chunks[0]!.subarray(0, n)
  }
  take(n: number): Buffer | null {
    const out = this.peek(n)
    if (!out) return null
    const first = this.chunks[0]
    if (first) {
      if (first.length === n) this.chunks.shift()
      else this.chunks[0] = first.subarray(n)
    }
    this.length -= n
    return out
  }
}

const MAX_PACKET = 64 * 1024 * 1024

/** Görüntü ve ses soketlerinin ortak çözücüsü. */
export class StreamParser {
  private q = new ByteQueue()
  private started = false
  private dead = false
  private header: { config: boolean; key: boolean; pts: number; size: number } | null = null

  push(chunk: Buffer): StreamEvent[] {
    const out: StreamEvent[] = []
    if (this.dead) return out
    this.q.push(chunk)
    if (!this.started) {
      const id = this.q.take(4)
      if (!id) return out
      this.started = true
      const n = id.readUInt32BE(0)
      if (n === 0 || n === 1) {
        this.dead = true
        return [{ type: 'disabled', error: n === 1 }]
      }
      out.push({ type: 'codec', codec: id.toString('latin1').replace(/\0/g, '') })
    }
    for (;;) {
      if (!this.header) {
        const h = this.q.take(12)
        if (!h) return out
        const flags = h[0]!
        if (flags & 0x80) {
          out.push({ type: 'size', size: { width: h.readUInt32BE(4), height: h.readUInt32BE(8) } })
          continue
        }
        const size = h.readUInt32BE(8)
        if (size === 0 || size > MAX_PACKET) throw new Error(`Geçersiz paket boyu: ${size}`)
        this.header = {
          config: !!(flags & 0x40), key: !!(flags & 0x20),
          pts: (h.readUInt32BE(0) & 0x1fffffff) * 2 ** 32 + h.readUInt32BE(4), size,
        }
      }
      const data = this.q.take(this.header.size)
      if (!data) return out
      const { config, key, pts } = this.header
      this.header = null
      out.push({ type: 'packet', config, key, pts, data })
    }
  }
}

export type DeviceMessage = { type: 'clipboard'; text: string } | { type: 'ack'; sequence: number }

export class DeviceMessageParser {
  private q = new ByteQueue()
  push(chunk: Buffer): DeviceMessage[] {
    const out: DeviceMessage[] = []
    this.q.push(chunk)
    for (;;) {
      const t = this.q.peek(1)
      if (!t) return out
      if (t[0] === 0) {
        const h = this.q.peek(5)
        if (!h) return out
        const n = h.readUInt32BE(1)
        const m = this.q.take(5 + n)
        if (!m) return out
        out.push({ type: 'clipboard', text: m.toString('utf8', 5) })
      } else if (t[0] === 1) {
        const m = this.q.take(9)
        if (!m) return out
        out.push({ type: 'ack', sequence: Number(m.readBigUInt64BE(1)) })
      } else if (t[0] === 2) {
        const h = this.q.peek(5)
        if (!h || !this.q.take(5 + h.readUInt16BE(3))) return out
      } else throw new Error(`Bilinmeyen cihaz mesajı: ${t[0]}`)
    }
  }
}
