import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergePhones, parseDevices, parseMdns } from '../src/main/adb.ts'
import { explain } from '../src/main/errors.ts'
import { DEFAULT_SETTINGS } from '../src/shared/types.ts'
import { serverArgs } from '../src/main/session.ts'

const MDNS = 'List of discovered mdns services\nadb-R5CT-aB3dEf\t_adb-tls-connect._tcp\t192.168.1.20:41234\nadb-R5CT-aB3dEf\t_adb-tls-pairing._tcp.\t192.168.1.20:40000\n'

test('Windows satır sonlu cihaz listesi ve boşluklu mDNS adı okunur', () => {
  const d = parseDevices('List of devices attached\r\nR5CT  device product:a model:SM_A546B device:b\r\nadb-X1-aB3dEf (2)._adb-tls-connect._tcp offline transport_id:3\r\nQ9 no permissions (udev); see x\r\n\r\n')
  assert.deepEqual(d.map((x) => [x.serial, x.state, x.model]), [
    ['R5CT', 'device', 'SM A546B'], ['adb-X1-aB3dEf (2)._adb-tls-connect._tcp', 'offline', ''], ['Q9', 'no permissions', '']])
})

test('kabloda ve ağda görünen aynı telefon tek satır olur, kablo öne geçer', () => {
  const phones = mergePhones(parseDevices('x\nR5CT device model:A'), parseMdns(MDNS), {})
  assert.equal(phones.length, 1)
  assert.equal(phones[0]!.via, 'usb')
})

test('kablo yoksa ağdaki telefon bulunur; izinsiz kablo bağlantısı onu gizlemez', () => {
  const [p] = mergePhones([], parseMdns(MDNS), { R5CT: { name: 'Telefonum' } })
  assert.deepEqual([p!.serial, p!.needsConnect, p!.name], ['192.168.1.20:41234', true, 'Telefonum'])
  const [q] = mergePhones(parseDevices('x\nR5CT unauthorized'), parseMdns(MDNS), {})
  assert.equal(q!.via, 'wifi')
})

test('adb kendiliğinden bağlandıysa aynı telefon olarak tanınır', () => {
  for (const serial of ['adb-R5CT-aB3dEf._adb-tls-connect._tcp', '192.168.1.20:41234']) {
    const [p, ...rest] = mergePhones(parseDevices(`x\n${serial} device model:A`), parseMdns(MDNS), {})
    assert.deepEqual([p!.id, p!.needsConnect, rest.length], ['R5CT', false, 0])
  }
})

test('ses seçenekleri Android sürümüne uyar', () => {
  const s = DEFAULT_SETTINGS
  assert.ok(serverArgs('1', s, 29).includes('audio=false'))
  assert.ok(!serverArgs('1', s, 31).some((a) => a.startsWith('audio')))
  assert.ok(serverArgs('1', s, 33).includes('audio_dup=true'))
})

test('hatalar ne yapılacağını söyler', () => {
  assert.match(explain(new Error('unauthorized')), /izin/)
  assert.match(explain(new Error("failed to connect to '1.2.3.4:5': Connection refused")), /Wi-Fi/)
})
