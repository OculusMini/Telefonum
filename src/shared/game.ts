import type { ControlMessage, Point, Size } from './protocol.ts'

/** Konumlar 0-1 arası orandır; görüntü kalitesi değişse de yerinde kalır. */
export type Bind =
  | { kind: 'tap'; code: string; label: string; x: number; y: number }
  /** WASD ile sürülen yön çubuğu. */
  | { kind: 'stick'; x: number; y: number }
export type Keymap = { portrait: Bind[]; landscape: Bind[] }

const STICK: Record<string, [number, number]> = { KeyW: [0, -1], KeyA: [-1, 0], KeyS: [0, 1], KeyD: [1, 0] }
const STICK_RADIUS = 0.13
// scrcpy aynı anda en çok 10 parmak izler; ikisini fareye (ve yakınlaştırmaya) bırakıyoruz.
const MAX_FINGERS = 8

/** Basılan tuşları ekrandaki parmaklara çevirir. */
export class GameEngine {
  private binds: Bind[]
  private size: Size
  private send: (m: ControlMessage) => void
  private fingers = new Map<number, Point>()
  private held = new Set<string>()

  constructor(binds: Bind[], size: Size, send: (m: ControlMessage) => void) {
    this.binds = binds
    this.size = size
    this.send = send
  }

  /** Tuş oyun için atanmışsa true. */
  key(code: string, down: boolean): boolean {
    let used = false
    this.binds.forEach((b, i) => {
      if (b.kind === 'tap' ? b.code !== code : !(code in STICK)) return
      used = true
      if (down === this.held.has(code)) return
      if (b.kind === 'tap') this.finger(i, down ? { x: b.x * this.size.width, y: b.y * this.size.height } : null)
    })
    const stick = code in STICK ? this.binds.findIndex((b) => b.kind === 'stick') : -1
    const changed = down !== this.held.has(code)
    if (used) { if (down) this.held.add(code); else this.held.delete(code) }
    if (stick >= 0 && changed) this.moveStick(stick)
    return used
  }

  releaseAll() {
    this.held.clear()
    for (const i of [...this.fingers.keys()]) this.finger(i, null)
  }

  private moveStick(i: number) {
    const b = this.binds[i]!
    let dx = 0, dy = 0
    for (const code of this.held) { const d = STICK[code]; if (d) { dx += d[0]; dy += d[1] } }
    const centre = { x: b.x * this.size.width, y: b.y * this.size.height }
    if (!dx && !dy) return this.finger(i, null)
    // Oyunlar çubuğu, dokunuşun başladığı yere göre ölçer: önce merkeze basıp sonra kaydırıyoruz.
    if (!this.fingers.has(i)) this.finger(i, centre)
    const r = (STICK_RADIUS * Math.min(this.size.width, this.size.height)) / Math.hypot(dx, dy)
    this.finger(i, { x: centre.x + dx * r, y: centre.y + dy * r })
  }

  private finger(i: number, p: Point | null) {
    const old = this.fingers.get(i)
    if (!p && !old) return
    if (p && !old && this.fingers.size >= MAX_FINGERS) return
    const lim = (v: number, max: number) => Math.min(max - 1, Math.max(0, Math.round(v)))
    const point = p ? { x: lim(p.x, this.size.width), y: lim(p.y, this.size.height) } : old!
    if (p) this.fingers.set(i, point)
    else this.fingers.delete(i)
    this.send({ type: 'touch', action: p ? (old ? 'move' : 'down') : 'up', pointer: i + 1, point, screen: this.size, pressure: p ? 1 : 0 })
  }
}
