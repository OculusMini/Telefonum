import type { Api, PhoneApp, PhoneFile } from '../shared/types.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '')

/** "what" -> WhatsApp. Baştan eşleşenler öne gelir; büyük/küçük ve Türkçe harf farkı gözetilmez. */
export function searchApps(apps: PhoneApp[], query: string): PhoneApp[] {
  const q = fold(query.trim())
  if (!q) return apps
  const score = (a: PhoneApp) => { const n = fold(a.name); return n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : n.includes(q) ? 2 : a.id.includes(q) ? 3 : 9 }
  return apps.map((a) => [score(a), a] as const).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).map(([, a]) => a)
}

export function setupApps(api: Api) {
  const dialog = $<HTMLDialogElement>('apps'), input = $<HTMLInputElement>('appQuery'), list = $('appList')
  let apps: PhoneApp[] = [], selected = 0, shown: PhoneApp[] = [], loading = false
  const launch = (a?: PhoneApp) => { if (a) { api.startApp(a.id); dialog.close() } }
  const render = () => {
    shown = searchApps(apps, input.value).slice(0, 60)
    selected = Math.min(selected, Math.max(0, shown.length - 1))
    if (!shown.length) {
      const p = document.createElement('p')
      p.className = 'muted'
      p.textContent = loading ? 'Uygulamalar okunuyor…' : 'Uygulama bulunamadı.'
      return list.replaceChildren(p)
    }
    list.replaceChildren(...shown.map((a, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = a.name
      b.title = a.id
      b.tabIndex = -1
      b.setAttribute('role', 'option')
      b.setAttribute('aria-selected', String(i === selected))
      b.addEventListener('click', () => launch(a))
      return b
    }))
    list.children[selected]?.scrollIntoView({ block: 'nearest' })
  }
  input.addEventListener('input', () => { selected = 0; render() })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      selected = Math.max(0, Math.min(shown.length - 1, selected + (e.key === 'ArrowDown' ? 1 : -1)))
      render()
    } else if (e.key === 'Enter') { e.preventDefault(); launch(shown[selected]) }
  })
  const load = async (refresh: boolean) => {
    loading = true
    render()
    apps = await api.apps(refresh)
    loading = false
    render()
  }
  $('appRefresh').addEventListener('click', () => { apps = []; void load(true); input.focus() })
  return () => {
    if (dialog.open) return
    input.value = ''
    selected = 0
    dialog.showModal()
    input.focus()
    void load(false)
  }
}

const size = (n: number) => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toLocaleString('tr', { maximumFractionDigits: 1 })} MB` : `${(n / 1e9).toLocaleString('tr', { maximumFractionDigits: 1 })} GB`
const PAGE = 200

export function setupFiles(api: Api) {
  const dialog = $<HTMLDialogElement>('files'), list = $('fileList'), get = $<HTMLButtonElement>('fileGet')
  let dir = '/sdcard/DCIM/Camera', items: PhoneFile[] = [], limit = PAGE, request = 0
  const chosen = new Set<string>()
  const message = (t: string) => { const p = document.createElement('p'); p.className = 'muted'; p.textContent = t; list.replaceChildren(p) }
  const render = () => {
    $('filePath').textContent = dir.replace('/sdcard', 'Telefon').replaceAll('/', ' › ')
    $<HTMLButtonElement>('fileUp').disabled = dir === '/sdcard'
    get.disabled = !chosen.size
    get.textContent = chosen.size ? `${chosen.size} dosyayı al` : 'Dosya seç'
    for (const t of dialog.querySelectorAll<HTMLElement>('[data-dir]')) t.setAttribute('aria-pressed', String(t.dataset.dir === dir))
  }
  const fill = () => {
    if (!items.length) return message('Bu klasör boş.')
    const rows = items.slice(0, limit).map((f) => {
      const b = document.createElement('button')
      b.type = 'button'
      const n = document.createElement('b'), s = document.createElement('span')
      n.textContent = f.name
      s.className = 'muted'
      s.textContent = f.dir ? 'Klasör' : `${size(f.size)}, ${new Date(f.time).toLocaleDateString('tr', { day: 'numeric', month: 'short', year: 'numeric' })}`
      b.append(n, s)
      if (f.dir) b.addEventListener('click', () => void open(`${dir}/${f.name}`))
      else {
        b.setAttribute('aria-pressed', String(chosen.has(f.name)))
        b.addEventListener('click', () => {
          if (!chosen.delete(f.name)) chosen.add(f.name)
          b.setAttribute('aria-pressed', String(chosen.has(f.name)))
          render()
        })
      }
      return b
    })
    if (items.length > limit) {
      const more = document.createElement('button')
      more.type = 'button'
      more.textContent = `${items.length - limit} öğe daha`
      more.addEventListener('click', () => { limit += PAGE; fill() })
      rows.push(more)
    }
    list.replaceChildren(...rows)
  }
  const open = async (next: string) => {
    const mine = ++request
    dir = next
    limit = PAGE
    chosen.clear()
    render()
    message('Okunuyor…')
    const r = await api.files(dir)
    if (mine !== request) return
    items = r ?? []
    if (r) fill()
    else message('Bu klasör açılamadı.')
  }
  for (const t of dialog.querySelectorAll<HTMLElement>('[data-dir]')) t.addEventListener('click', () => void open(t.dataset.dir!))
  $('fileUp').addEventListener('click', () => void open(dir.slice(0, dir.lastIndexOf('/'))))
  get.addEventListener('click', () => { void api.pull(dir, [...chosen]); dialog.close() })
  return () => { if (!dialog.open) { dialog.showModal(); void open(dir) } }
}
