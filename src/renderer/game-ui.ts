import { type Bind, GameEngine } from '../shared/game.ts'
import type { ControlMessage, Size } from '../shared/protocol.ts'
import type { Settings } from '../shared/types.ts'

type Deps = {
  layer: HTMLElement
  bar: HTMLElement
  getSize: () => Size | null
  getSettings: () => Settings
  save: () => void
  send: (m: ControlMessage) => void
  onToggle: (on: boolean) => void
}

const NAMES: Record<string, string> = { Space: 'Boşluk', ShiftLeft: 'Shift', ControlLeft: 'Ctrl', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', Tab: 'Tab' }

/** Oyun modunun çubuğu ve tuş yerleştirme ekranı. */
export class GameUi {
  private d: Deps
  private engine: GameEngine | null = null
  private pending: { x: number; y: number } | null = null
  private placingStick = false
  on = false
  editing = false

  constructor(d: Deps) {
    this.d = d
    d.layer.addEventListener('pointerdown', (e) => {
      if (!this.editing || e.target !== d.layer) return
      const r = d.layer.getBoundingClientRect()
      const at = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
      if (this.placingStick) {
        this.placingStick = false
        this.change([...this.binds().filter((b) => b.kind !== 'stick'), { kind: 'stick', ...at }])
      } else { this.pending = at; this.render() }
    })
    addEventListener('keydown', (e) => {
      if (!this.editing) return
      e.preventDefault()
      e.stopPropagation()
      if (e.code === 'Escape') { if (this.pending) { this.pending = null; this.render() } else this.edit(false); return }
      if (!this.pending) return
      const label = NAMES[e.code] ?? (e.key.length === 1 ? e.key.toLocaleUpperCase('tr') : e.code)
      const at = this.pending
      this.pending = null
      this.change([...this.binds().filter((b) => b.kind !== 'tap' || b.code !== e.code), { kind: 'tap', code: e.code, label, ...at }])
    }, true)
  }

  private side() { const s = this.d.getSize(); return s && s.width > s.height ? 'landscape' as const : 'portrait' as const }
  private binds(): Bind[] { return this.d.getSettings().keymap[this.side()] }
  private change(b: Bind[]) {
    this.d.getSettings().keymap[this.side()] = b
    this.d.save()
    this.refresh()
  }

  toggle(on = !this.on) {
    if (on === this.on) return
    this.on = on
    this.editing = on && !this.binds().length
    this.d.onToggle(on)
    this.refresh()
  }
  private edit(on: boolean) { this.editing = on; this.pending = null; this.placingStick = false; this.refresh() }

  /** Telefon dönünce veya tuşlar değişince. */
  refresh() {
    this.engine?.releaseAll()
    const size = this.d.getSize()
    this.engine = this.on && !this.editing && size ? new GameEngine(this.binds(), size, this.d.send) : null
    this.render()
  }

  key(code: string, down: boolean) { return this.engine?.key(code, down) ?? false }
  blur() { this.engine?.releaseAll() }

  private render() {
    const { layer, bar } = this.d
    bar.hidden = !this.on
    layer.hidden = !this.on
    layer.classList.toggle('editing', this.editing)
    const text = document.createElement('span')
    text.textContent = !this.editing ? 'Oyun modu' : this.placingStick ? 'Yön çubuğunun ortasına tıkla' : this.pending ? 'Şimdi bir tuşa bas' : 'Tuş koymak istediğin yere tıkla. Silmek için tuşa tıkla.'
    const button = (label: string, run: () => void) => {
      const b = document.createElement('button')
      b.textContent = label
      b.addEventListener('click', run)
      return b
    }
    bar.replaceChildren(text, ...(this.editing
      ? [button('WASD çubuğu', () => { this.pending = null; this.placingStick = true; this.render() }), button('Bitti', () => this.edit(false))]
      : [button('Tuşları düzenle', () => this.edit(true)), button('Kapat', () => this.toggle(false))]))
    const mark = (x: number, y: number, label: string, cls: string, remove?: () => void) => {
      const m = document.createElement(remove && this.editing ? 'button' : 'span')
      m.className = `mark ${cls}`
      m.textContent = label
      m.style.left = `${x * 100}%`
      m.style.top = `${y * 100}%`
      if (remove && this.editing) { m.setAttribute('aria-label', `${label} tuşunu sil`); m.addEventListener('click', remove) }
      return m
    }
    const binds = this.binds()
    layer.replaceChildren(
      ...binds.map((b) => mark(b.x, b.y, b.kind === 'stick' ? 'WASD' : b.label, b.kind, () => this.change(binds.filter((o) => o !== b)))),
      ...(this.pending ? [mark(this.pending.x, this.pending.y, '?', 'tap')] : []))
  }
}
