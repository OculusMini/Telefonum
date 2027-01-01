import type { ControlMessage, Point, Size } from '../shared/protocol.ts'
import type { InputCommand } from '../shared/types.ts'

export const KEY = { home: 3, back: 4, volumeUp: 24, volumeDown: 25, power: 26, recents: 187 } as const

const SPECIAL: Record<string, number> = {
  Enter: 66, NumpadEnter: 66, Backspace: 67, Delete: 112, Tab: 61, Escape: KEY.back,
  ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Home: 122, End: 123, PageUp: 92, PageDown: 93,
  AudioVolumeUp: 24, AudioVolumeDown: 25,
}
const META_SHIFT = 0x41, META_CTRL = 0x3000

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey'> & { altGraph: boolean }

/** Tuşun Android karşılığı; null ise tuş metin olarak ele alınır. */
export function mapKey(e: KeyLike): { keycode: number; meta: number } | 'paste' | 'copy' | 'cut' | null {
  const meta = (e.shiftKey ? META_SHIFT : 0) | (e.ctrlKey && !e.altGraph ? META_CTRL : 0)
  const special = SPECIAL[e.key]
  if (special) return { keycode: special, meta }
  // Türkçe klavyede AltGr, Ctrl+Alt olarak gelir: @ € { [ gibi karakterler metindir.
  if (!e.ctrlKey || e.altGraph) return null
  const k = e.key.toLowerCase()
  if (k === 'v') return 'paste'
  if (k === 'c') return 'copy'
  if (k === 'x') return 'cut'
  if (/^[a-z]$/.test(k)) return { keycode: 29 + k.charCodeAt(0) - 97, meta }
  return null
}

/** Penceredeki noktayı telefonun görüntü pikseline çevirir. */
export function toPhone(x: number, y: number, box: { left: number; top: number; width: number; height: number }, size: Size): Point {
  const lim = (v: number, max: number) => Math.min(max - 1, Math.max(0, Math.floor(v)))
  return { x: lim(((x - box.left) / box.width) * size.width, size.width), y: lim(((y - box.top) / box.height) * size.height, size.height) }
}

/** Oyun modu ve gerçek klavye, tuşu normal yazıdan önce görür. true dönerse tuş işlenmiştir. */
export type KeyHook = { key(e: KeyboardEvent, down: boolean): boolean; blur(): void }

export function attachInput(canvas: HTMLCanvasElement, typer: HTMLTextAreaElement, getSize: () => Size | null, send: (c: InputCommand) => void, keys: KeyHook) {
  const direct = (message: ControlMessage) => send({ kind: 'direct', message })
  const queued = (message: ControlMessage) => send({ kind: 'queued', message })
  let drag: { pinch: boolean; size: Size; last: Point } | null = null

  const touch = (action: 'down' | 'move' | 'up', point: Point) => {
    if (!drag) return
    const { size, pinch } = drag
    drag.last = point
    const pressure = action === 'up' ? 0 : 1
    direct({ type: 'touch', action, pointer: 'finger', point, screen: size, pressure })
    if (pinch) {
      // Ctrl basılıyken ikinci parmak, ekranın merkezine göre karşı tarafta durur.
      direct({ type: 'touch', action, pointer: 'virtual', point: { x: size.width - 1 - point.x, y: size.height - 1 - point.y }, screen: size, pressure })
    }
  }

  const tap = (keycode: number) => {
    direct({ type: 'key', action: 'down', keycode })
    direct({ type: 'key', action: 'up', keycode })
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    typer.focus({ preventScroll: true })
    const size = getSize()
    if (!size) return
    if (e.button === 2) {
      direct({ type: 'backOrScreenOn', action: 'down' })
      direct({ type: 'backOrScreenOn', action: 'up' })
    } else if (e.button === 1) tap(KEY.home)
    else if (e.button === 0 && !drag) {
      canvas.setPointerCapture(e.pointerId)
      drag = { pinch: e.ctrlKey, size, last: { x: 0, y: 0 } }
      touch('down', toPhone(e.clientX, e.clientY, canvas.getBoundingClientRect(), size))
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (drag) touch('move', toPhone(e.clientX, e.clientY, canvas.getBoundingClientRect(), drag.size))
  })
  const end = () => { if (drag) { touch('up', drag.last); drag = null } }
  canvas.addEventListener('pointerup', (e) => { if (e.button === 0) end() })
  canvas.addEventListener('pointercancel', end)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    const size = getSize()
    if (!size) return
    direct({ type: 'scroll', point: toPhone(e.clientX, e.clientY, canvas.getBoundingClientRect(), size), screen: size, h: -e.deltaX / 100, v: -e.deltaY / 100 })
  }, { passive: false })

  const pressed = new Map<string, { keycode: number; meta: number }>()
  typer.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (keys.key(e, true)) return e.preventDefault()
    const m = mapKey({ key: e.key, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altGraph: e.getModifierState('AltGraph') || (e.ctrlKey && e.altKey) })
    if (!m) return
    e.preventDefault()
    if (m === 'paste') return void (e.repeat || send({ kind: 'paste' }))
    if (m === 'copy' || m === 'cut') return void (e.repeat || queued({ type: 'getClipboard', key: m }))
    pressed.set(e.code, m)
    queued({ type: 'key', action: 'down', keycode: m.keycode, meta: m.meta, repeat: e.repeat ? 1 : 0 })
  })
  const release = (code: string) => {
    const m = pressed.get(code)
    if (!m) return
    pressed.delete(code)
    queued({ type: 'key', action: 'up', ...m })
  }
  typer.addEventListener('keyup', (e) => { if (keys.key(e, false)) e.preventDefault(); release(e.code) })
  typer.addEventListener('blur', () => { keys.blur(); for (const code of [...pressed.keys()]) release(code) })
  // Harfleri tuş olayından değil metinden alıyoruz; böylece ölü tuşlar (^ + a = â) ve emoji paneli de çalışır.
  const flush = () => { if (typer.value) { send({ kind: 'text', text: typer.value }); typer.value = '' } }
  typer.addEventListener('input', (e) => { if (!(e as globalThis.InputEvent).isComposing) flush() })
  typer.addEventListener('compositionend', flush)
}
