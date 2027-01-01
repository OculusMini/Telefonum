import type { ControlMessage, Size } from '../shared/protocol.ts'
import type { Api, PhoneRow, Settings, Status } from '../shared/types.ts'
import { HidKeyboard, gamepadClose, gamepadInput, gamepadOpen, gamepadReport } from '../shared/hid.ts'
import { GameUi } from './game-ui.ts'
import { KEY, attachInput } from './input.ts'
import { setupApps, setupFiles } from './panels.ts'
import { AudioPlayer, VideoPlayer } from './player.ts'
import { Recorder } from './recorder.ts'

declare global { interface Window { api: Api; __stats?: () => { frames: number; audio: number } } }
const api = window.api
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const canvas = $<HTMLCanvasElement>('screen')
const typer = $<HTMLTextAreaElement>('typer')
let size: Size | null = null
let status: Status = { phase: 'idle' }
let phones: PhoneRow[] = []
let settings: Settings
let wasConnected = false
let displayOff = false

const direct = (message: ControlMessage) => api.input({ kind: 'direct', message })
const video = new VideoPlayer(canvas, () => direct({ type: 'resetVideo' }))
const audio = new AudioPlayer()
const recorder = new Recorder(api, canvas)
const openApps = setupApps(api)
const openFiles = setupFiles(api)
const connected = () => status.phase === 'connected'
const apart = () => status.phase === 'connected' && status.mode === 'ayri'
let painted = false
video.onFrame = () => {
  recorder.draw()
  if (!painted) { painted = true; $('empty').hidden = true }
}
const game = new GameUi({
  layer: $('layer'), bar: $('gameBar'), getSize: () => size, getSettings: () => settings,
  save: () => void api.saveSettings(settings), send: direct,
  onToggle: (on) => railButton('Oyun modu').setAttribute('aria-pressed', String(on)),
})
window.__stats = () => ({ frames: video.frames, audio: audio.chunks })

function layout() {
  const stage = $('stage')
  // Alçak pencerede tuşlar tek sütuna sığmaz.
  $('phone').classList.toggle('wide', stage.clientHeight < 640)
  if (!size) return
  const k = Math.min(stage.clientWidth / size.width, stage.clientHeight / size.height)
  canvas.style.width = `${Math.floor(size.width * k)}px`
  canvas.style.height = `${Math.floor(size.height * k)}px`
}
new ResizeObserver(layout).observe($('stage'))

const key = (keycode: number) => () => {
  direct({ type: 'key', action: 'down', keycode })
  direct({ type: 'key', action: 'up', keycode })
}
type RailItem = { label: string; icon: string; run: () => void; mirrorOnly?: boolean }
const RAIL: (RailItem | null)[] = [
  { label: 'Geri', icon: '<path d="M15 5l-7 7 7 7"/>', run: () => { direct({ type: 'backOrScreenOn', action: 'down' }); direct({ type: 'backOrScreenOn', action: 'up' }) } },
  { label: 'Ana ekran', icon: '<circle cx="12" cy="12" r="6.5"/>', run: key(KEY.home) },
  { label: 'Son uygulamalar', icon: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>', run: key(KEY.recents) },
  { label: 'Bildirimler', icon: '<path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15zM10 20.5h4"/>', run: () => direct({ type: 'notifications' }), mirrorOnly: true },
  null,
  { label: 'Uygulama aç (Ctrl+Boşluk)', icon: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5L20 20"/>', run: openApps },
  { label: 'Telefondan dosya al', icon: '<path d="M4 18V6.5h5l2 2.5h9v9zM12 11.5v4M10 13.8l2 2 2-2"/>', run: openFiles },
  null,
  { label: 'Sesi aç', icon: '<path d="M4 10v4h3l5 4V6L7 10zM17 9v6M14 12h6"/>', run: key(KEY.volumeUp) },
  { label: 'Sesi kıs', icon: '<path d="M4 10v4h3l5 4V6L7 10zM15 12h5"/>', run: key(KEY.volumeDown) },
  { label: 'Güç tuşu', icon: '<path d="M12 4v7M7.5 7a7 7 0 109 0"/>', run: key(KEY.power), mirrorOnly: true },
  null,
  { label: 'Ekran görüntüsü al', icon: '<path d="M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2"/><circle cx="12" cy="12" r="2.5"/>', run: () => void screenshot() },
  { label: 'Ekranı kaydet', icon: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3" fill="currentColor"/>', run: () => void record() },
  { label: 'Ayrı ekran', icon: '<rect x="4" y="5" width="9" height="14" rx="2"/><path d="M16 8h2.5A1.5 1.5 0 0120 9.5v8a1.5 1.5 0 01-1.5 1.5H16"/>', run: () => void change({ mode: settings.mode === 'ayri' ? 'ayna' : 'ayri' }) },
  { label: 'Telefonun kendi ekranını kapat', icon: '<path d="M19 14.5A7.5 7.5 0 019.5 5a7.5 7.5 0 109.5 9.5z"/>', run: () => setDisplayOff(!displayOff, true), mirrorOnly: true },
  { label: 'Hep üstte küçük pencere', icon: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><rect x="12.5" y="10.5" width="5" height="5.5" rx="1" fill="currentColor"/>', run: () => void api.setMini(true) },
  { label: 'Oyun modu', icon: '<path d="M8 8h8a5 5 0 015 5.5c0 4-3.5 4-5 1.5H8c-1.5 2.5-5 2.5-5-1.5A5 5 0 018 8zM8 10.5v3M6.5 12h3M15.5 11v.01M17 13v.01"/>', run: () => game.toggle() },
  null,
  { label: 'Ayarlar', icon: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', run: () => openSettings() },
  { label: 'Bağlantıyı kes', icon: '<path d="M7 7l10 10M17 7L7 17"/>', run: () => void api.disconnect() },
]
const railButtons = new Map<string, HTMLButtonElement>()
const railButton = (label: string) => railButtons.get(label)!
for (const item of RAIL) {
  if (!item) { $('rail').append(document.createElement('hr')); continue }
  const b = document.createElement('button')
  b.type = 'button'
  b.title = item.label
  b.setAttribute('aria-label', item.label)
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${item.icon}</svg>`
  if (item.mirrorOnly) b.dataset.mirror = ''
  b.addEventListener('click', () => { item.run(); if (!document.querySelector('dialog[open]')) typer.focus() })
  railButtons.set(item.label, b)
  $('rail').append(b)
}

function setDisplayOff(off: boolean, send: boolean) {
  displayOff = off
  railButton('Telefonun kendi ekranını kapat').setAttribute('aria-pressed', String(off))
  if (send) direct({ type: 'displayPower', on: !off })
}

async function screenshot() {
  if (!apart()) return api.screenshot()
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done))
  if (blob) await api.screenshot(new Uint8Array(await blob.arrayBuffer()))
}

function stopRecording() {
  recorder.stop()
  const b = railButton('Ekranı kaydet')
  b.classList.remove('recording')
  b.setAttribute('aria-pressed', 'false')
}
async function record() {
  if (recorder.active) return stopRecording()
  if (!(await recorder.start(audio.capture()))) return toast('Kayıt başlatılamadı.', 'error')
  const b = railButton('Ekranı kaydet')
  b.classList.add('recording')
  b.setAttribute('aria-pressed', 'true')
  toast('Kaydediliyor. Bitirmek için aynı tuşa bas.', 'info')
}

async function change(part: Partial<Settings>) {
  const before = settings.keyboard
  settings = { ...settings, ...part }
  if (connected() && before !== settings.keyboard) hid(settings.keyboard === 'fiziksel')
  await api.saveSettings(settings)
}

// Gerçek klavye ve oyun kolu, telefonda oturum boyunca yaşayan sanal USB aygıtlarıdır.
const keyboard = new HidKeyboard()
let hidOpen = false
function hid(on: boolean) {
  if (on === hidOpen) return
  hidOpen = on
  direct(on ? keyboard.open() : keyboard.close())
}
const pads = new Map<number, string>()
setInterval(() => {
  if (!connected()) return
  for (const p of navigator.getGamepads()) {
    if (!p || p.mapping !== 'standard') continue
    const data = gamepadReport(p)
    if (!pads.has(p.index)) { direct(gamepadOpen(p.index)); pads.set(p.index, ''); toast('Oyun kolu telefona bağlandı.', 'info') }
    const now = data.join()
    if (pads.get(p.index) !== now) { pads.set(p.index, now); direct(gamepadInput(p.index, data)) }
  }
}, 8)
addEventListener('gamepaddisconnected', (e) => { if (pads.delete(e.gamepad.index) && connected()) direct(gamepadClose(e.gamepad.index)) })

const STATE = { unauthorized: 'Telefondaki izin penceresini onayla', offline: 'Yanıt vermiyor', hidden: 'Wi-Fi, uykuda olabilir' }

function button(text: string, run: (b: HTMLButtonElement) => void, primary = false) {
  const b = document.createElement('button')
  b.textContent = text
  if (primary) b.className = 'primary'
  b.addEventListener('click', () => run(b))
  return b
}

let lastRender = ''
function render() {
  const live = connected()
  const retrying = status.phase === 'connecting' && wasConnected
  $('phone').hidden = !(live || retrying)
  $('phone').classList.toggle('waiting', retrying)
  $('connect').hidden = live || retrying
  $('title').textContent = live ? (status as { name: string }).name : retrying ? 'Yeniden bağlanıyor…' : 'Telefonum'
  if (live || retrying) return

  // İki saniyede bir gelen aynı liste odağı ve tıklamayı bozmasın.
  const snapshot = JSON.stringify([status, phones])
  if (snapshot === lastRender) return
  lastRender = snapshot

  const connecting = status.phase === 'connecting'
  const error = status.phase === 'idle' ? status.error : undefined
  $('heading').textContent = phones.length ? 'Telefonların' : 'Telefonunu bağla'
  $('lead').classList.toggle('error', !!error)
  $('lead').textContent = error ?? (connecting ? `${(status as { name: string }).name} telefonuna bağlanıyor…` : phones.length ? '' : 'İlk seferde kablo gerekir. Sonra aynı Wi-Fi\'de kablosuz çalışır.')
  $('steps').hidden = phones.length > 0
  $('phones').replaceChildren(...phones.map((p) => {
    const row = document.createElement('div')
    row.className = 'phone'
    const info = document.createElement('div')
    const name = document.createElement('b')
    name.textContent = p.name
    const sub = document.createElement('span')
    sub.className = 'muted'
    sub.textContent = p.state === 'ready' ? (p.via === 'usb' ? 'Kablo' : 'Wi-Fi') : STATE[p.state]
    info.append(name, sub)
    row.append(info)
    if (p.state === 'ready' || p.state === 'hidden') {
      if (!p.wifiReady) row.append(button('Wi-Fi\'yi kur', (b) => { b.disabled = true; void api.setupWifi(p.id).finally(() => { b.disabled = false }) }))
      const c = button('Bağlan', () => void api.connect(p.id), true)
      c.disabled = connecting
      row.append(c)
    }
    return row
  }))
}

let toastTimer = 0
function toast(text: string, tone: 'info' | 'error') {
  const t = $('toast')
  t.textContent = text
  t.className = `on ${tone}`
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { t.className = '' }, tone === 'error' ? 9000 : 5000)
}

api.onEvent((e) => {
  switch (e.type) {
    case 'video': return video.push(e.packet)
    case 'audio': return audio.push(e.packet)
    case 'audioCodec': return audio.start(e.codec)
    case 'size': size = { width: e.width, height: e.height }; layout(); return game.refresh()
    case 'mini':
      document.body.classList.toggle('mini', e.on)
      $('grow').hidden = !e.on
      return layout()
    case 'notice': return toast(e.text, e.tone)
    case 'phones': phones = e.phones; return render()
    case 'status':
      status = e.status
      if (status.phase === 'connected') {
        wasConnected = true
        setDisplayOff(status.screenOff, false)
        railButton('Ayrı ekran').setAttribute('aria-pressed', String(apart()))
        for (const b of $('rail').querySelectorAll<HTMLElement>('[data-mirror]')) b.hidden = apart()
        $('empty').hidden = !apart() || painted
        hid(settings.keyboard === 'fiziksel')
      } else {
        if (recorder.active) stopRecording()
        audio.stop()
        video.reset()
        hidOpen = painted = false
        pads.clear()
        $('empty').hidden = true
        if (status.phase === 'idle') { wasConnected = false; game.toggle(false); size = null }
      }
      render()
      if (status.phase === 'connected') { layout(); typer.focus() }
  }
})

attachInput(canvas, typer, () => (status.phase === 'connected' ? size : null), (c) => api.input(c), {
  key(e, down) {
    if (down && e.ctrlKey && e.code === 'Space') { if (!e.repeat) openApps(); return true }
    if (game.key(e.code, down)) return true
    // Esc geri tuşu kalır; Ctrl+V bilgisayarın panosunu yapıştırır.
    if (!hidOpen || e.code === 'Escape' || (down && e.ctrlKey && !e.altKey && e.code === 'KeyV')) return false
    if (down && e.repeat) return true
    const m = keyboard.key(e.code, down)
    if (m) direct(m)
    return !!m
  },
  blur() {
    game.blur()
    const m = hidOpen ? keyboard.releaseAll() : null
    if (m) direct(m)
  },
})

const field = {
  mode: $<HTMLSelectElement>('mode'), quality: $<HTMLSelectElement>('quality'), audio: $<HTMLSelectElement>('audio'), keyboard: $<HTMLSelectElement>('keyboard'),
  autoConnect: $<HTMLInputElement>('auto'), screenOff: $<HTMLInputElement>('screenOff'), tray: $<HTMLInputElement>('tray'),
  autostart: $<HTMLInputElement>('autostart'), notifications: $<HTMLInputElement>('notifications'),
}
function syncSettings() {
  $('screenOffRow').hidden = field.mode.value === 'ayri'
  $('layoutRow').hidden = field.keyboard.value !== 'fiziksel' || !connected()
}
function openSettings() {
  for (const [k, el] of Object.entries(field)) {
    const v = settings[k as keyof typeof field]
    if (el instanceof HTMLInputElement) el.checked = v as boolean
    else el.value = v as string
  }
  syncSettings()
  $<HTMLDialogElement>('settings').showModal()
}
document.querySelector('[data-open=settings]')!.addEventListener('click', openSettings)
field.mode.addEventListener('change', syncSettings)
field.keyboard.addEventListener('change', syncSettings)
$('settings').addEventListener('close', () => {
  const part = Object.fromEntries(Object.entries(field).map(([k, el]) => [k, el instanceof HTMLInputElement ? el.checked : el.value]))
  void change(part as Partial<Settings>)
  if (connected()) typer.focus()
})
$('layout').addEventListener('click', () => {
  // Düzen ayarında görünmesi için sanal klavyenin o an takılı olması gerekir.
  $<HTMLDialogElement>('settings').close()
  direct({ type: 'keyboardSettings' })
})
$('helper').addEventListener('click', (e) => {
  const b = e.currentTarget as HTMLButtonElement
  b.disabled = true
  void api.installHelper().finally(() => { b.disabled = false })
})
$('report').addEventListener('click', () => void api.copyReport())
const pair = $<HTMLDialogElement>('pair')
$('showPair').addEventListener('click', () => pair.showModal())
$('grow').addEventListener('click', () => { void api.setMini(false); typer.focus() })
for (const b of document.querySelectorAll<HTMLElement>('dialog [data-close]')) b.addEventListener('click', () => b.closest('dialog')!.close())
pair.querySelector('form')!.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (await api.pair($<HTMLInputElement>('pairAddress').value.trim(), $<HTMLInputElement>('pairCode').value.trim())) pair.close()
})

addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.toggle('drop', status.phase === 'connected') })
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop') })
addEventListener('drop', (e) => {
  e.preventDefault()
  document.body.classList.remove('drop')
  if (status.phase === 'connected' && e.dataTransfer?.files.length) void api.dropFiles([...e.dataTransfer.files])
})

void api.ready().then((r) => {
  settings = r.settings
  document.body.classList.toggle('acrylic', r.acrylic)
})
