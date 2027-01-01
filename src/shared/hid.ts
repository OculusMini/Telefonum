// Telefonda sanal USB klavye ve oyun kolu oluşturan HID tanımları.
// Rapor tanımları scrcpy v5.2'den (app/src/hid, Apache 2.0) alınmıştır.
import type { ControlMessage } from './protocol.ts'

const bytes = (hex: string) => Uint8Array.from(hex.trim().split(/\s+/), (h) => parseInt(h, 16))

const KEYBOARD_ID = 1
const KEYBOARD_DESC = bytes(`05 01 09 06 A1 01 05 07 19 E0 29 E7 15 00 25 01 75 01 95 08 81 02 75 08 95 01 81 01
  05 08 19 01 29 05 75 01 95 05 91 02 75 03 95 01 91 01 05 07 19 00 29 65 15 00 25 65 75 08 95 06 81 00 C0`)

const USAGE: Record<string, number> = {
  Enter: 0x28, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c, Minus: 0x2d, Equal: 0x2e, BracketLeft: 0x2f, BracketRight: 0x30,
  Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35, Comma: 0x36, Period: 0x37, Slash: 0x38, CapsLock: 0x39,
  Insert: 0x49, Home: 0x4a, PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e, ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
  NumpadDivide: 0x54, NumpadMultiply: 0x55, NumpadSubtract: 0x56, NumpadAdd: 0x57, NumpadEnter: 0x58, NumpadDecimal: 0x63, IntlBackslash: 0x64,
  Digit0: 0x27, Numpad0: 0x62,
}
for (let i = 0; i < 26; i++) USAGE[`Key${String.fromCharCode(65 + i)}`] = 4 + i
for (let i = 1; i < 10; i++) { USAGE[`Digit${i}`] = 0x1d + i; USAGE[`Numpad${i}`] = 0x58 + i }
for (let i = 1; i < 13; i++) USAGE[`F${i}`] = 0x39 + i
// Windows tuşu telefona gitmez: bilgisayarda Başlat menüsünü açar ve bırakılışı bize ulaşmaz.
const MODIFIER: Record<string, number> = { ControlLeft: 1, ShiftLeft: 2, AltLeft: 4, ControlRight: 16, ShiftRight: 32, AltRight: 64 }

/** Tuşları harf olarak değil, klavyedeki yeri olarak gönderir; harfi telefonun klavye düzeni belirler. */
export class HidKeyboard {
  private mods = 0
  private keys: number[] = []

  open(): ControlMessage {
    this.mods = 0
    this.keys = []
    return { type: 'uhidCreate', id: KEYBOARD_ID, vendor: 0, product: 0, name: 'Telefonum klavye', descriptor: KEYBOARD_DESC }
  }
  close(): ControlMessage { return { type: 'uhidDestroy', id: KEYBOARD_ID } }

  /** Tuş tanınmıyorsa null. */
  key(code: string, down: boolean): ControlMessage | null {
    const mod = MODIFIER[code]
    const usage = USAGE[code]
    if (mod) {
      // Windows, AltGr'yi sahte bir sol Ctrl ile birlikte bildirir; telefonda Ctrl+AltGr olurdu.
      if (code === 'AltRight' && down) this.mods &= ~MODIFIER.ControlLeft!
      this.mods = down ? this.mods | mod : this.mods & ~mod
    } else if (usage) {
      this.keys = this.keys.filter((k) => k !== usage)
      if (down) this.keys.push(usage)
    } else return null
    return this.report()
  }

  releaseAll(): ControlMessage | null {
    if (!this.mods && !this.keys.length) return null
    this.mods = 0
    this.keys = []
    return this.report()
  }

  private report(): ControlMessage {
    const data = new Uint8Array(8)
    data[0] = this.mods
    // HID kuralı: altıdan fazla tuşta hepsi 0x01 (hayalet) bildirilir.
    if (this.keys.length > 6) data.fill(1, 2)
    else data.set(this.keys, 2)
    return { type: 'uhidInput', id: KEYBOARD_ID, data }
  }
}

const GAMEPAD_FIRST = 3
const GAMEPAD_DESC = bytes(`05 01 09 05 A1 01 A1 00 05 01 09 30 09 31 09 33 09 34 15 00 27 FF FF 00 00 75 10 95 04 81 02
  05 01 09 32 09 35 15 00 26 FF 7F 75 10 95 02 81 02 05 09 19 01 29 10 15 00 25 01 95 10 75 01 81 02
  05 01 09 39 15 01 25 08 75 04 95 01 81 42 C0 C0`)
// Tarayıcının "standard" düğme sırası -> HID biti. 6 ve 7 analog tetik, 12-15 yön tuşu.
const BUTTON_BITS: Record<number, number> = { 0: 1, 1: 2, 2: 8, 3: 0x10, 4: 0x40, 5: 0x80, 8: 0x400, 9: 0x800, 10: 0x2000, 11: 0x4000, 16: 0x1000 }
const HAT = [[8, 1, 2], [7, 0, 3], [6, 5, 4]]

type PadState = { axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }

export const gamepadOpen = (slot: number): ControlMessage => ({
  type: 'uhidCreate', id: GAMEPAD_FIRST + slot, vendor: 0x045e, product: 0x028e, name: 'Microsoft X-Box 360 Pad', descriptor: GAMEPAD_DESC,
})
export const gamepadClose = (slot: number): ControlMessage => ({ type: 'uhidDestroy', id: GAMEPAD_FIRST + slot })
export function gamepadReport(p: PadState): Uint8Array {
  const data = new Uint8Array(15)
  const v = new DataView(data.buffer)
  for (let i = 0; i < 4; i++) v.setUint16(i * 2, Math.min(65535, Math.max(0, Math.round(((p.axes[i] ?? 0) + 1) * 32768))), true)
  for (const i of [0, 1]) v.setUint16(8 + i * 2, Math.round((p.buttons[6 + i]?.value ?? 0) * 32767), true)
  let bits = 0
  for (const [i, bit] of Object.entries(BUTTON_BITS)) if (p.buttons[Number(i)]?.pressed) bits |= bit
  v.setUint16(12, bits, true)
  const on = (i: number) => (p.buttons[i]?.pressed ? 1 : 0)
  data[14] = HAT[1 - on(12) + on(13)]![1 - on(14) + on(15)]!
  return data
}
export const gamepadInput = (slot: number, data: Uint8Array): ControlMessage => ({ type: 'uhidInput', id: GAMEPAD_FIRST + slot, data })
