import type { Keymap } from './game.ts'
import type { ControlMessage } from './protocol.ts'

export type Settings = {
  quality: 'akici' | 'dengeli' | 'net'
  audio: 'kapali' | 'bilgisayar' | 'ikisi'
  autoConnect: boolean
  /** Bağlıyken telefonun fiziksel ekranı kapalı durur; telefon çalışmaya devam eder. */
  screenOff: boolean
  /** ayna: telefonun kendi ekranı. ayri: telefonun içinde, yalnızca bilgisayarda görünen ikinci ekran. */
  mode: 'ayna' | 'ayri'
  /** harf: metin gönderilir. fiziksel: telefon bunu takılı bir USB klavye sanır. */
  keyboard: 'harf' | 'fiziksel'
  tray: boolean
  autostart: boolean
  notifications: boolean
  keymap: Keymap
}
export const DEFAULT_SETTINGS: Settings = {
  quality: 'dengeli', audio: 'ikisi', autoConnect: true, screenOff: true, mode: 'ayna', keyboard: 'harf',
  tray: true, autostart: false, notifications: true, keymap: { portrait: [], landscape: [] },
}

export type PhoneApp = { id: string; name: string; system: boolean }
export type PhoneFile = { name: string; dir: boolean; size: number; time: number }

export type PhoneRow = { id: string; name: string; via: 'usb' | 'wifi'; state: 'ready' | 'unauthorized' | 'offline' | 'hidden'; wifiReady: boolean }

export type Status =
  | { phase: 'idle'; error?: string }
  | { phase: 'connecting'; name: string; attempt: number }
  | { phase: 'connected'; name: string; via: 'usb' | 'wifi'; screenOff: boolean; mode: Settings['mode'] }

/** Yazı ve tuşlar sıraya girer; dokunma ve kaydırma hemen gider. */
export type InputCommand =
  | { kind: 'direct'; message: ControlMessage }
  | { kind: 'queued'; message: ControlMessage }
  | { kind: 'text'; text: string }
  | { kind: 'paste' }

export type MediaPacket = { config: boolean; key: boolean; pts: number; data: Uint8Array }
export type AppEvent =
  | { type: 'status'; status: Status }
  | { type: 'phones'; phones: PhoneRow[] }
  | { type: 'size'; width: number; height: number }
  | { type: 'video'; packet: MediaPacket }
  | { type: 'audioCodec'; codec: string }
  | { type: 'audio'; packet: MediaPacket }
  | { type: 'mini'; on: boolean }
  | { type: 'notice'; text: string; tone: 'info' | 'error' }

export type Api = {
  onEvent(cb: (e: AppEvent) => void): void
  ready(): Promise<{ settings: Settings; acrylic: boolean }>
  connect(id: string): Promise<void>
  disconnect(): Promise<void>
  setupWifi(id: string): Promise<void>
  pair(address: string, code: string): Promise<boolean>
  input(c: InputCommand): void
  /** Ayrı ekranda görüntü arayüzden gelir, çünkü screencap yalnızca ana ekranı çeker. */
  screenshot(png?: Uint8Array): Promise<void>
  apps(refresh?: boolean): Promise<PhoneApp[]>
  startApp(id: string): void
  files(dir: string): Promise<PhoneFile[] | null>
  pull(dir: string, names: string[]): Promise<void>
  /** Hep üstte duran, tuşsuz küçük pencere. */
  setMini(on: boolean): Promise<void>
  recordStart(ext: 'mp4' | 'webm'): Promise<boolean>
  recordChunk(data: Uint8Array): void
  recordStop(): Promise<void>
  installHelper(): Promise<void>
  dropFiles(files: File[]): Promise<void>
  saveSettings(s: Settings): Promise<void>
  copyReport(): Promise<void>
}
