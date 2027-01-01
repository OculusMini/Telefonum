import { EventEmitter } from 'node:events'
import type { AppEvent, InputCommand, PhoneApp, PhoneFile, PhoneRow, Settings, Status } from '../shared/types.ts'
import { TypingQueue } from '../shared/typing.ts'
import type { Adb, Phone } from './adb.ts'
import { explain } from './errors.ts'
import { installHelper } from './helper.ts'
import { listApps, listFiles, safePhonePath, windowsName } from './phone-data.ts'
import { Session, separate } from './session.ts'

export type Store = {
  settings: Settings
  known: Record<string, { name: string; address?: string }>
  lastPhone?: string
  /** Ayrı ekran açılınca başlatılır; boş ikinci ekran görüntü üretmez. */
  lastApp?: string
  trayTold?: boolean
}

type Deps = {
  adb: Adb
  jar: string
  store: Store
  save: () => void
  readClipboard: () => Promise<string>
  writeClipboard: (t: string) => void
  retryDelays?: number[]
  log?: (line: string) => void
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Uygulamanın durumu burada yaşar. Electron'a bağlı değildir, bu yüzden tek başına test edilebilir. */
export class Controller extends EventEmitter<{ event: [AppEvent] }> {
  private d: Deps
  private session: Session | null = null
  private typing: TypingQueue | null = null
  private status: Status = { phase: 'idle' }
  private phones: Phone[] = []
  private polling = false
  private pollTimer: ReturnType<typeof setTimeout> | null = null
  /** Her bağlan/kes isteğinde artar; eski denemeler bunu görüp vazgeçer. */
  private generation = 0
  private autoTried = false
  private blockedTold = false
  /** Telefon erişilebilirken oturum düştüyse sonraki denemeler sessiz yapılır (scrcpy'de ses hatası oturumu kapatır). */
  private noAudio = false
  private hidden = false
  private apps: { id: string; list: PhoneApp[] } | null = null
  /** Pano okuması asenkron; ardından yazılanlar yapıştırmanın önüne geçmesin. */
  private inputs: Promise<void> = Promise.resolve()

  constructor(deps: Deps) { super(); this.d = deps }

  get connected() { return this.status.phase === 'connected' }
  private out(e: AppEvent) { this.emit('event', e) }
  private setStatus(s: Status) { this.status = s; this.out({ type: 'status', status: s }) }
  private log(line: string) { this.d.log?.(line) }
  private notice(text: string, tone: 'info' | 'error' = 'info') { this.out({ type: 'notice', text, tone }) }

  startPolling() {
    if (this.polling) return
    this.polling = true
    const tick = async () => {
      if (!this.polling) return
      if (this.status.phase === 'idle') await this.refresh().catch((e) => this.notice(explain(e), 'error'))
      this.pollTimer = setTimeout(tick, this.hidden ? 15000 : 2000)
    }
    void tick()
  }

  resend() {
    this.setStatus(this.status)
    this.sendPhones()
  }

  private sendPhones() {
    const rows: PhoneRow[] = this.phones.map((p) => ({ id: p.id, name: p.name, via: p.via, state: p.state, wifiReady: p.via === 'wifi' || !!this.d.store.known[p.id]?.address }))
    // Ekranı kapalı telefon ağda kendini duyurmayabilir; son adresiyle yine de denenebilir.
    for (const [id, k] of Object.entries(this.d.store.known)) {
      if (k.address && !rows.some((r) => r.id === id)) rows.push({ id, name: k.name, via: 'wifi', state: 'hidden', wifiReady: true })
    }
    this.out({ type: 'phones', phones: rows })
  }

  async refresh() {
    this.phones = await this.d.adb.phones(this.d.store.known)
    this.sendPhones()
    const id = this.d.store.lastPhone
    const seen = this.phones.find((p) => p.id === id)
    if (id && (seen ? seen.state === 'ready' : this.d.store.known[id]?.address) && !this.autoTried && !this.hidden && this.d.store.settings.autoConnect && this.status.phase === 'idle') {
      this.autoTried = true
      void this.connect(id)
    }
  }

  async connect(id: string) {
    const gen = ++this.generation
    this.autoTried = true
    this.dropSession()
    const name = this.phones.find((p) => p.id === id)?.name ?? this.d.store.known[id]?.name ?? 'Telefon'
    this.noAudio = false
    this.setStatus({ phase: 'connecting', name, attempt: 0 })
    try {
      await this.open(id, gen)
    } catch (e) {
      this.log(`bağlanılamadı: ${e}`)
      if (gen === this.generation) { this.dropSession(); this.setStatus({ phase: 'idle', error: explain(e) }) }
    }
  }

  private async findPhone(id: string): Promise<Phone> {
    this.phones = await this.d.adb.phones(this.d.store.known)
    let p = this.phones.find((x) => x.id === id)
    const address = this.d.store.known[id]?.address
    // Bazı modemler mDNS duyurularını iletmez; son bilinen adresi de deniyoruz.
    if ((!p || p.state === 'offline') && address) {
      // Uyuyan telefonun Wi-Fi'si ilk pakette uyanmayabilir.
      for (let i = 1; ; i++) {
        try { await this.d.adb.connect(address); break } catch (e) {
          if (i === 3) throw e
          await sleep(1000)
        }
      }
      // Modem bu adresi başka bir cihaza vermiş olabilir.
      if ((await this.d.adb.info(address)).id !== id) throw new Error('PHONE_NOT_FOUND')
      p = { id, name: this.d.store.known[id]!.name, via: 'wifi', state: 'ready', serial: address, needsConnect: false }
    }
    if (!p) throw new Error('PHONE_NOT_FOUND')
    if (p.state !== 'ready') throw new Error(p.state)
    if (p.needsConnect) await this.d.adb.connect(p.serial)
    return p
  }

  private async open(id: string, gen: number) {
    const { store, adb } = this.d
    const phone = await this.findPhone(id)
    const info = await adb.info(phone.serial)
    if (gen !== this.generation) return
    const session = new Session(adb, phone.serial, this.d.jar)
    const typing = new TypingQueue((m) => session.send(m))
    session.on('video', (e) => {
      if (e.type === 'size') this.out({ type: 'size', ...e.size })
      else if (e.type === 'packet') this.out({ type: 'video', packet: e })
    })
    session.on('audio', (e) => {
      if (e.type === 'codec') this.out({ type: 'audioCodec', codec: e.codec })
      else if (e.type === 'packet') this.out({ type: 'audio', packet: e })
      else if (e.type === 'disabled') this.notice('Bu telefondan ses alınamadı, görüntü ve kontrol çalışıyor.')
    })
    session.on('clipboard', (t) => { if (t) this.d.writeClipboard(t) })
    session.on('ack', (n) => typing.ack(n))
    session.on('inputBlocked', () => {
      if (this.blockedTold) return
      this.blockedTold = true
      this.notice('Telefon dokunmaya izin vermiyor. Geliştirici seçeneklerinden "USB hata ayıklama (Güvenlik ayarları)"nı aç ve telefonu yeniden başlat.', 'error')
    })
    session.on('uhidFailed', () => this.notice('Telefon gerçek klavye moduna izin vermedi. Ayarlardan harf moduna dönebilirsin.', 'error'))
    session.on('end', (e) => { if (gen === this.generation) void this.reconnect(id, gen, e) })
    // Görüntü paketleri start() bitmeden gelebilir; oturum önceden kaydedilir.
    this.session = session
    this.typing = typing
    try {
      await session.start(store.settings, info.sdk, this.noAudio)
    } catch (e) {
      typing.dispose()
      throw e
    }
    if (gen !== this.generation) return session.close()
    const old = store.known[id]
    store.known[id] = { ...old, name: info.name, ...(phone.via === 'wifi' && /^[\d.]+:\d+$/.test(phone.serial) ? { address: phone.serial } : {}) }
    store.lastPhone = id
    this.d.save()
    this.log(`bağlandı: ${phone.via}, Android API ${info.sdk}, ses ${this.noAudio ? 'kapatıldı' : store.settings.audio}`)
    // Görüntü akmaya devam eder, yalnızca fiziksel panel kapanır. Sunucu bunu telefonu uyandırdıktan sonra işler.
    const apart = separate(store.settings, info.sdk)
    if (store.settings.mode === 'ayri' && !apart) this.notice('Ayrı ekran Android 10 veya üstü ister. Telefonun kendi ekranı gösteriliyor.')
    const screenOff = store.settings.screenOff && !apart
    if (screenOff) session.send({ type: 'displayPower', on: false })
    if (apart && store.lastApp) session.send({ type: 'startApp', name: store.lastApp })
    this.setStatus({ phase: 'connected', name: info.name, via: phone.via, screenOff, mode: apart ? 'ayri' : 'ayna' })
  }

  private async reconnect(id: string, gen: number, cause: Error) {
    const serial = this.session?.serial
    this.dropSession()
    const name = this.d.store.known[id]?.name ?? 'Telefon'
    let last: unknown = cause
    this.log(`bağlantı koptu: ${cause.message}`)
    this.setStatus({ phase: 'connecting', name, attempt: 1 })
    await sleep(300)
    const alive = await this.d.adb.phones(this.d.store.known).then((l) => l.some((p) => p.serial === serial && p.state === 'ready' && !p.needsConnect), () => false)
    if (gen !== this.generation) return
    this.log(alive ? 'telefon hâlâ bağlı: oturum telefonda kapandı' : 'telefon adb listesinde yok: kablo veya Wi-Fi koptu')
    if (alive && !this.noAudio && this.d.store.settings.audio !== 'kapali') {
      this.noAudio = true
      this.notice('Bağlantı kopmasın diye bu oturumda ses kapatıldı.')
    }
    const delays = this.d.retryDelays ?? [500, 2000, 4000, 8000, 15000]
    for (const [i, ms] of delays.entries()) {
      this.setStatus({ phase: 'connecting', name, attempt: i + 1 })
      await sleep(ms)
      if (gen !== this.generation) return
      try { return await this.open(id, gen) } catch (e) { last = e; this.log(`deneme ${i + 1}: ${e}`); this.dropSession() }
      if (gen !== this.generation) return
    }
    this.setStatus({ phase: 'idle', error: explain(last) })
  }

  private dropSession() {
    this.typing?.dispose()
    this.session?.removeAllListeners()
    this.session?.close()
    this.session = this.typing = null
  }

  disconnect() {
    this.generation++
    this.dropSession()
    this.setStatus({ phase: 'idle' })
  }

  async setupWifi(id: string) {
    const phone = this.phones.find((p) => p.id === id && p.via === 'usb')
    if (!phone) return this.notice('Önce telefonu USB kabloyla bağla.', 'error')
    try {
      const { name } = await this.d.adb.info(phone.serial)
      const address = await this.d.adb.enableWifi(phone.serial, () => this.notice('Telefonuna bak: çıkan pencerede "Bu ağda her zaman izin ver"i seçip onayla.'))
      this.d.store.known[id] = { name, address }
      this.d.store.lastPhone = id
      this.d.save()
      this.notice('Wi-Fi hazır. Artık kabloyu çıkarabilirsin.')
      this.sendPhones()
    } catch (e) { this.notice(explain(e), 'error') }
  }

  async pair(address: string, code: string): Promise<boolean> {
    try {
      await this.d.adb.pair(address, code)
      this.notice('Eşleşti. Telefon birazdan listede görünecek.')
      return true
    } catch (e) { this.notice(explain(e), 'error'); return false }
  }

  input(c: InputCommand) {
    const { session, typing } = this
    if (!session || !typing) return
    if (c.kind === 'direct') return session.send(c.message)
    this.inputs = this.inputs.then(async () => {
      if (c.kind === 'queued') typing.message(c.message)
      else if (c.kind === 'text') typing.text(c.text)
      else typing.paste(await this.d.readClipboard())
    }).catch((e) => this.notice(explain(e), 'error'))
  }

  async screenshot(): Promise<Buffer | null> {
    if (!this.session) return null
    try {
      const png = await this.d.adb.runBinary(['-s', this.session.serial, 'exec-out', 'screencap', '-p'])
      if (png.length < 100 || png.readUInt32BE(0) !== 0x89504e47) throw new Error('screencap')
      return png
    } catch { this.notice('Ekran görüntüsü alınamadı.', 'error'); return null }
  }

  /** Tepsiye inince oturum biter: telefon boşuna yayın yapıp pil harcamaz. Bildirimler ayrı bağlantıdan gelir. */
  setHidden(hidden: boolean) {
    if (this.hidden === hidden) return
    this.hidden = hidden
    if (hidden) {
      this.resume = this.status.phase !== 'idle'
      if (this.resume) this.disconnect()
      return
    }
    const id = this.d.store.lastPhone
    if (this.resume && id) void this.connect(id)
    else { this.autoTried = false; void this.refresh().catch(() => {}) }
  }
  private resume = false

  /** Bildirim bağlantısı için: ekran oturumu yokken de telefona ulaşır. */
  async serialForHelper(): Promise<string | null> {
    if (this.session && this.status.phase === 'connected') return this.session.serial
    const id = this.d.store.lastPhone
    if (!id) return null
    const p = (await this.d.adb.phones(this.d.store.known)).find((x) => x.id === id && x.state === 'ready')
    if (p?.needsConnect) await this.d.adb.connect(p.serial)
    return p?.serial ?? null
  }

  async listApps(refresh = false): Promise<PhoneApp[]> {
    const s = this.session, id = this.d.store.lastPhone
    if (!s || !id) return []
    if (!refresh && this.apps?.id === id) return this.apps.list
    try {
      const list = await listApps(this.d.adb, s.serial, this.d.jar)
      this.apps = { id, list }
      return list
    } catch (e) { this.notice(explain(e), 'error'); return [] }
  }

  startApp(id: string) {
    if (!this.session || !/^[\w.]+$/.test(id)) return
    this.session.send({ type: 'startApp', name: id })
    this.d.store.lastApp = id
    this.d.save()
  }

  async listFiles(dir: string): Promise<PhoneFile[] | null> {
    if (!this.session) return null
    try { return await listFiles(this.d.adb, this.session.serial, dir) } catch (e) { this.notice(explain(e), 'error'); return null }
  }

  /** @returns kaydedilen dosyalar. Aynı adlı dosyanın üstüne yazmaz. */
  async pull(dir: string, names: string[], target: (name: string) => string): Promise<string[]> {
    const s = this.session
    if (!s) return []
    const done: string[] = []
    try {
      for (const [i, name] of names.entries()) {
        this.notice(names.length > 1 ? `Alınıyor: ${i + 1}/${names.length}` : `${name} alınıyor…`)
        const to = target(windowsName(name))
        await this.d.adb.run(['-s', s.serial, 'pull', '-a', safePhonePath(`${dir}/${name}`), to], 60 * 60_000)
        done.push(to)
      }
      this.notice(`${done.length} dosya İndirilenler › Telefonum klasöründe.`)
    } catch (e) { this.notice(explain(e), 'error') }
    return done
  }

  async installHelper(apk: string | null) {
    try {
      const serial = await this.serialForHelper() ?? this.phones.find((p) => p.state === 'ready' && !p.needsConnect)?.serial
      if (!serial) throw new Error('PHONE_NOT_FOUND')
      if (!apk) throw new Error('HELPER_MISSING')
      this.notice('Yardımcı kuruluyor. Telefon onay isterse kabul et.')
      const r = await installHelper(this.d.adb, serial, apk)
      if (!r.wifi || !r.notifications) this.notice(`Yardımcı kuruldu ama telefon ${!r.wifi ? 'ayar' : 'bildirim'} yetkisini vermedi.${r.xiaomi ? ' Geliştirici seçeneklerinde "USB hata ayıklama (Güvenlik ayarları)"nı açıp yeniden kur.' : ' Telefonda Telefonum Yardımcı uygulamasını açıp kontrol et.'}`, 'error')
      else this.notice(r.xiaomi ? 'Yardımcı hazır. Telefonda Telefonum Yardımcı için "Otomatik başlatma"yı da aç; yoksa yeniden başlatınca çalışmaz.' : 'Yardımcı hazır.')
    } catch (e) { this.notice(explain(e), 'error') }
  }

  async sendFile(path: string, name: string) {
    const s = this.session
    if (!s) return
    const target = `/sdcard/Download/${name}`
    try {
      this.notice(`${name} gönderiliyor…`)
      await this.d.adb.run(['-s', s.serial, 'push', path, target], 30 * 60_000)
      s.send({ type: 'scanFile', path: target })
      this.notice(`${name} telefonun İndirilenler klasöründe.`)
    } catch (e) { this.notice(explain(e), 'error') }
  }

  async install(path: string, name: string) {
    const s = this.session
    if (!s) return
    try {
      this.notice(`${name} kuruluyor…`)
      await this.d.adb.run(['-s', s.serial, 'install', '-r', path], 10 * 60_000)
      this.notice(`${name} kuruldu.`)
    } catch (e) { this.notice(explain(e), 'error') }
  }

  async applySettings(s: Settings) {
    const old = this.d.store.settings
    if (this.status.phase === 'connected' && this.status.mode === 'ayna' && s.mode === 'ayna' && old.screenOff !== s.screenOff) {
      this.session?.send({ type: 'displayPower', on: !s.screenOff })
      this.setStatus({ ...this.status, screenOff: s.screenOff })
    }
    this.d.store.settings = s
    this.d.save()
    // Kalite ve ses yalnızca oturum başında seçilebilir.
    if (this.status.phase === 'connected' && this.d.store.lastPhone && (old.quality !== s.quality || old.audio !== s.audio || old.mode !== s.mode)) await this.connect(this.d.store.lastPhone)
  }

  dispose() {
    this.polling = false
    if (this.pollTimer) clearTimeout(this.pollTimer)
    this.generation++
    this.dropSession()
  }
}
