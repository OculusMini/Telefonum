import type { ControlMessage } from './protocol.ts'

// scrcpy metni sanal klavye olaylarına çevirir; "ş ğ ı İ" gibi harflerin karşılığı yoktur ve
// sessizce kaybolurlar. Onları pano + yapıştır ile yolluyoruz.
const TYPEABLE = /^[\x20-\x7eçÇöÖüÜâÂîÎûÛéÉ\n]*$/

type Item = { text: string } | { message: ControlMessage }

/**
 * Yazılanların sırasını korur. Yapıştırma, uygulama panoyu okuyana kadar bitmiş sayılmaz;
 * o sürede gelen harfler bekletilip tek seferde gönderilir.
 */
export class TypingQueue {
  private items: Item[] = []
  private waiting: number | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private sequence = 0
  private disposed = false
  private send: (m: ControlMessage) => void
  private settleMs: number
  private ackTimeoutMs: number

  constructor(send: (m: ControlMessage) => void, settleMs = 60, ackTimeoutMs = 1000) {
    this.send = send
    this.settleMs = settleMs
    this.ackTimeoutMs = ackTimeoutMs
  }

  text(text: string) {
    if (!text) return
    const last = this.items.at(-1)
    if (last && 'text' in last) last.text += text
    else this.items.push({ text })
    this.flush()
  }

  message(message: ControlMessage) {
    this.items.push({ message })
    this.flush()
  }

  paste(text: string) {
    if (!text) return
    // Uzun metin olsa da tek yapıştırma; önceki öğelerle birleştirilmez.
    this.items.push({ message: { type: 'setClipboard', sequence: 0, paste: true, text } })
    this.flush()
  }

  ack(sequence: number) {
    if (sequence === this.waiting) this.release(this.settleMs)
  }

  dispose() {
    this.disposed = true
    if (this.timer) clearTimeout(this.timer)
    this.items = []
  }

  private release(ms: number) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.waiting = null; this.timer = null; this.flush() }, ms)
  }

  private sendPaste(text: string) {
    this.waiting = ++this.sequence
    this.send({ type: 'setClipboard', sequence: this.waiting, paste: true, text })
    this.release(this.ackTimeoutMs)
  }

  private flush() {
    while (this.waiting === null && !this.disposed) {
      const item = this.items.shift()
      if (!item) return
      if ('message' in item) {
        if (item.message.type === 'setClipboard' && item.message.paste) this.sendPaste(item.message.text)
        else this.send(item.message)
      } else if (TYPEABLE.test(item.text)) {
        for (let i = 0; i < item.text.length; i += 100) this.send({ type: 'text', text: item.text.slice(i, i + 100) })
      } else this.sendPaste(item.text)
    }
  }
}
