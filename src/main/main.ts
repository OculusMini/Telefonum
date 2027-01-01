import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, screen, session as electronSession, shell, Tray } from 'electron'
import { appendFileSync, createWriteStream, existsSync, type WriteStream, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { type AppEvent, DEFAULT_SETTINGS, type InputCommand, type Settings } from '../shared/types.ts'
import { Adb } from './adb.ts'
import { Controller, type Store } from './controller.ts'
import { HelperLink } from './helper.ts'

const testDir = process.env.TELEFONUM_TEST_DIR
if (testDir) app.setPath('userData', testDir)
if (!app.requestSingleInstanceLock()) app.exit()
app.setAppUserModelId('local.telefonum')
const startHidden = process.argv.includes('--gizli')
let quitting = false

const vendor = app.isPackaged ? path.join(process.resourcesPath, 'vendor') : path.join(app.getAppPath(), 'vendor')
const exe = process.platform === 'win32' ? 'adb.exe' : 'adb'
const fakeAdb = process.env.TELEFONUM_FAKE_ADB
const adb = fakeAdb ? new Adb('node', [fakeAdb]) : new Adb(path.join(vendor, exe))

const storePath = path.join(app.getPath('userData'), 'telefonum.json')
function loadStore(): Store {
  try {
    const raw = JSON.parse(readFileSync(storePath, 'utf8')) as Partial<Store>
    return { ...raw, settings: { ...DEFAULT_SETTINGS, ...raw.settings }, known: raw.known ?? {} }
  } catch { return { settings: { ...DEFAULT_SETTINGS }, known: {} } }
}
const store = loadStore()
function save() {
  writeFileSync(storePath + '.tmp', JSON.stringify(store, null, 2))
  renameSync(storePath + '.tmp', storePath)
}

const stamp = () => new Date().toLocaleString('sv').replace(/:/g, '.')
function folder(kind: 'pictures' | 'videos' | 'downloads') {
  const dir = path.join(testDir ? path.join(testDir, kind) : app.getPath(kind), 'Telefonum')
  mkdirSync(dir, { recursive: true })
  return dir
}
function uniquePath(dir: string, name: string) {
  const { name: base, ext } = path.parse(name)
  let file = path.join(dir, name)
  for (let i = 2; existsSync(file); i++) file = path.join(dir, `${base} (${i})${ext}`)
  return file
}

// Gerçek cam (acrylic) Windows 11 22H2 ile geldi.
const acrylic = process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621
const TITLEBAR = 40
const RAIL = 60
const WIDE_RAIL = 102
const PAD = 12

const logPath = path.join(app.getPath('userData'), 'telefonum.log')
const readLog = () => { try { return readFileSync(logPath, 'utf8') } catch { return '' } }
writeFileSync(logPath, readLog().slice(-100_000))
const log = (line: string) => appendFileSync(logPath, `${new Date().toLocaleString('sv')} ${line.trim()}\n`)

let win: BrowserWindow | null = null
const controller = new Controller({
  adb, store, save, log,
  jar: path.join(vendor, 'scrcpy-server'),
  readClipboard: async () => clipboard.readText(),
  writeClipboard: (t) => { void clipboard.writeText(t) },
})
const emit = (e: AppEvent) => { if (win && !win.isDestroyed()) win.webContents.send('event', e) }

let phoneSize = { width: 9, height: 19 }
let mini = false
/** Küçük pencereye geçmeden önceki yer ve boy. */
let normalBounds: Electron.Rectangle | null = null
const MINI_LONG = 440
const MIN = { normal: [340, 320], mini: [190, 190] } as const

/** Telefon dönünce pencere de döner; uzun kenar korunur, ekrana sığmayan küçültülür. */
function fitWindow(wantedLong?: number) {
  if (!win || win.isMaximized() || win.isFullScreen()) return
  const { width, height } = phoneSize
  const old = win.getBounds()
  const area = screen.getDisplayMatching(old).workArea
  const chromeW = PAD + (mini ? 0 : width > height ? WIDE_RAIL : RAIL), chromeH = TITLEBAR + PAD
  const long = wantedLong ?? Math.max(win.getContentSize()[0]! - chromeW, win.getContentSize()[1]! - chromeH)
  const scale = Math.min(long / Math.max(width, height), (area.width - chromeW) / width, (area.height - chromeH) / height)
  win.setContentSize(Math.round(width * scale + chromeW), Math.round(height * scale + chromeH))
  const b = win.getBounds()
  // Küçük pencere köşesinden tutulur: dönünce ekranın ortasına doğru büyür.
  const x = mini ? old.x + old.width - b.width : b.x, y = mini ? old.y + old.height - b.height : b.y
  win.setPosition(
    Math.round(Math.min(Math.max(x, area.x), area.x + area.width - b.width)),
    Math.round(Math.min(Math.max(y, area.y), area.y + area.height - b.height)))
}

function setMini(on: boolean) {
  if (!win || on === mini) return
  mini = on
  const [minW, minH] = on ? MIN.mini : MIN.normal
  if (on) {
    if (win.isFullScreen()) win.setFullScreen(false)
    if (win.isMaximized()) win.unmaximize()
    normalBounds = win.getBounds()
  }
  win.setMinimumSize(minW, minH)
  win.setAlwaysOnTop(on)
  if (on) {
    fitWindow(MINI_LONG)
    const area = screen.getDisplayMatching(win.getBounds()).workArea, b = win.getBounds()
    win.setPosition(area.x + area.width - b.width - 16, area.y + area.height - b.height - 16)
  } else if (normalBounds) {
    win.setBounds(normalBounds)
    // Küçükken telefon dönmüş olabilir.
    fitWindow()
  }
  emit({ type: 'mini', on })
}

let pendingApp: string | null = null
controller.on('event', (e) => {
  if (e.type === 'size') {
    phoneSize = { width: e.width, height: e.height }
    fitWindow()
  }
  // Bağlantı ekranı küçük pencereye sığmaz. Yeniden bağlanırken küçük kalır.
  if (e.type === 'status' && e.status.phase === 'idle') setMini(false)
  if (e.type === 'status' && e.status.phase === 'connected' && pendingApp) {
    controller.startApp(pendingApp)
    pendingApp = null
  }
  emit(e)
})

const iconPath = path.join(import.meta.dirname, 'simge.png')
let tray: Tray | null = null

function showWindow() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  controller.setHidden(false)
}

function hideWindow() {
  win?.hide()
  controller.setHidden(true)
  if (!store.trayTold) {
    store.trayTold = true
    save()
    toast('Telefonum arka planda çalışıyor', 'Açmak için Ctrl+Alt+P. Kapatmak için saatin yanındaki simgeye sağ tıkla.')
  }
}

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 }))
  } catch { return }
  tray.setToolTip('Telefonum')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Telefonu aç', click: showWindow },
    { type: 'separator' },
    { label: 'Çık', click: () => app.quit() },
  ]))
  tray.on('click', showWindow)
}

// Referansı tutulmayan bildirimler çöp toplayıcıya gidince tıklama olayı da kaybolur.
const toasts = new Set<Notification>()
function toast(title: string, body: string, onClick?: () => void) {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body, icon: iconPath, silent: !onClick })
  toasts.add(n)
  const drop = () => { toasts.delete(n) }
  n.on('click', () => { drop(); (onClick ?? showWindow)() })
  n.on('close', drop)
  n.show()
}

const helper = new HelperLink(adb, () => controller.serialForHelper())
helper.on('notification', (n) => {
  if (testDir) log(`bildirim ${n.uygulama}: ${n.baslik}`)
  toast(n.baslik ? `${n.uygulama}: ${n.baslik}` : n.uygulama, n.yazi, () => {
    pendingApp = n.paket
    const visible = win?.isVisible()
    showWindow()
    if (visible && controller.connected) { controller.startApp(n.paket); pendingApp = null }
  })
})

function applySystemSettings() {
  if (store.settings.notifications) helper.start()
  else helper.stop()
  if (!app.isPackaged || process.platform !== 'win32') return
  app.setLoginItemSettings({ openAtLogin: store.settings.autostart, args: ['--gizli'] })
}

/** Windows, kurulum programı olmayan bir uygulamanın bildirimini ancak Başlat menüsünde kısayolu varsa gösterir. */
function ensureShortcut() {
  if (!app.isPackaged || process.platform !== 'win32') return
  const lnk = path.join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/Telefonum.lnk')
  try { shell.writeShortcutLink(lnk, existsSync(lnk) ? 'update' : 'create', { target: process.execPath, appUserModelId: 'local.telefonum' }) } catch (e) { log(`kısayol yazılamadı: ${e}`) }
}

const overlay = () => ({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#f2f2f4' : '#1b1b1f', height: TITLEBAR })

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea
  win = new BrowserWindow({
    width: 440, height: Math.min(860, area.height - 40), minWidth: MIN.normal[0], minHeight: MIN.normal[1],
    title: 'Telefonum', show: false, icon: iconPath,
    titleBarStyle: 'hidden', titleBarOverlay: overlay(),
    ...(acrylic ? { backgroundMaterial: 'acrylic' as const, backgroundColor: '#00000000' } : { backgroundColor: nativeTheme.shouldUseDarkColors ? '#17181b' : '#eceef1' }),
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  })
  win.setMenu(null)
  win.once('ready-to-show', () => { if (!startHidden) win?.show() })
  win.on('close', (e) => {
    if (quitting || !tray || !store.settings.tray) return
    e.preventDefault()
    hideWindow()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('closed', () => { win = null })
  void win.loadFile(path.join(import.meta.dirname, 'index.html'))
}

nativeTheme.on('updated', () => { if (process.platform === 'win32') win?.setTitleBarOverlay(overlay()) })

ipcMain.handle('ready', () => {
  setTimeout(() => { controller.resend(); controller.startPolling() }, 0)
  return { settings: store.settings, acrylic }
})
ipcMain.handle('connect', (_e, id: string) => controller.connect(id))
ipcMain.handle('mini', (_e, on: boolean) => { if (!on || controller.connected) setMini(on) })
ipcMain.handle('disconnect', () => controller.disconnect())
ipcMain.handle('setupWifi', (_e, id: string) => controller.setupWifi(id))
ipcMain.handle('pair', (_e, address: string, code: string) => controller.pair(address, code))
ipcMain.on('input', (_e, c: InputCommand) => controller.input(c))
ipcMain.handle('settings', async (_e, s: Settings) => {
  const applied = controller.applySettings(s)
  applySystemSettings()
  await applied
})
ipcMain.handle('apps', (_e, refresh?: boolean) => controller.listApps(refresh))
ipcMain.on('startApp', (_e, id: string) => controller.startApp(id))
ipcMain.handle('files', (_e, dir: string) => controller.listFiles(dir))
ipcMain.handle('pull', async (_e, dir: string, names: string[]) => {
  const out = folder('downloads')
  const done = await controller.pull(dir, names, (name) => uniquePath(out, name))
  if (done.length && !testDir) shell.showItemInFolder(done.at(-1)!)
})
ipcMain.handle('installHelper', () => {
  const apk = path.join(vendor, 'yardimci.apk')
  return controller.installHelper(existsSync(apk) || fakeAdb ? apk : null)
})

let recording: { file: string; stream: WriteStream } | null = null
ipcMain.handle('recordStart', (_e, ext: 'mp4' | 'webm') => {
  if (recording) return false
  const file = uniquePath(folder('videos'), `Kayıt ${stamp()}.${ext === 'mp4' ? 'mp4' : 'webm'}`)
  const stream = createWriteStream(file)
  stream.on('error', (e) => { recording = null; emit({ type: 'notice', tone: 'error', text: `Kayıt yazılamadı: ${e.message}` }) })
  recording = { file, stream }
  return true
})
ipcMain.on('recordChunk', (_e, data: Uint8Array) => recording?.stream.write(data))
ipcMain.handle('recordStop', async () => {
  const r = recording
  recording = null
  if (!r) return
  await new Promise<void>((resolve) => r.stream.end(resolve))
  emit({ type: 'notice', tone: 'info', text: 'Kayıt Videolar › Telefonum klasöründe.' })
  if (!testDir) shell.showItemInFolder(r.file)
})
ipcMain.handle('report', () => {
  // Seri numaraları cihazı tanıtır; rapora girmesin.
  let text = readLog().slice(-8000)
  for (const id of Object.keys(store.known)) text = text.replaceAll(id, '[telefon]')
  void clipboard.writeText(`Telefonum ${app.getVersion()}, Windows ${os.release()}\n${text || 'Kayıt yok.'}`)
  emit({ type: 'notice', tone: 'info', text: 'Rapor kopyalandı. Sohbete yapıştırabilirsin.' })
})
ipcMain.handle('screenshot', async (_e, own?: Uint8Array) => {
  const png = own ?? await controller.screenshot()
  if (!png) return
  const file = uniquePath(folder('pictures'), `Ekran ${stamp()}.png`)
  writeFileSync(file, png)
  emit({ type: 'notice', tone: 'info', text: 'Ekran görüntüsü Resimler › Telefonum klasöründe.' })
  if (!testDir) shell.showItemInFolder(file)
})
ipcMain.handle('drop', async (_e, files: string[]) => {
  for (const file of files) {
    if (!file || !existsSync(file)) continue
    const name = path.basename(file)
    if (/\.apk$/i.test(name)) {
      const r = await dialog.showMessageBox(win!, {
        type: 'question', message: `${name} telefona kurulsun mu?`,
        detail: 'Yalnızca kaynağına güvendiğin uygulamaları kur.', buttons: ['Kur', 'Sadece gönder', 'Vazgeç'], defaultId: 0, cancelId: 2, noLink: true,
      })
      if (r.response === 2) continue
      if (r.response === 0) { await controller.install(file, name); continue }
    }
    await controller.sendFile(file, name)
  }
})

const adbWasRunning = new Promise<boolean>((resolve) => {
  const s = net.connect(5037, '127.0.0.1')
  s.once('connect', () => { s.destroy(); resolve(true) })
  s.once('error', () => resolve(false))
})

app.whenReady().then(async () => {
  electronSession.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false))
  await adbWasRunning
  ensureShortcut()
  createTray()
  if (startHidden) controller.setHidden(true)
  createWindow()
  applySystemSettings()
  globalShortcut.register('Control+Alt+P', () => {
    if (win?.isVisible() && win.isFocused() && tray && store.settings.tray) hideWindow()
    else showWindow()
  })
})
app.on('second-instance', showWindow)
app.on('before-quit', () => { quitting = true })
app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', async () => {
  helper.stop()
  controller.dispose()
  // Sunucunun telefondaki ayarları geri alması için kısa bir süre. adb'yi biz başlattıysak kapatırız.
  await new Promise((r) => setTimeout(r, 400))
  if (!(await adbWasRunning)) await adb.run(['kill-server'], 3000).catch(() => {})
  app.quit()
})
