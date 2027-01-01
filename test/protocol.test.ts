import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DeviceMessageParser, StreamParser, encodeControl, utf8Truncate, type StreamEvent } from '../src/shared/protocol.ts'

const hex = (b: Buffer) => b.toString('hex')
const screen = { width: 1080, height: 1920 }

// Beklenen baytlar scrcpy v5.2 app/tests/test_control_msg_serialize.c dosyasından.
test('kontrol mesajları scrcpy test vektörleriyle birebir aynı', () => {
  assert.equal(hex(encodeControl({ type: 'key', action: 'up', keycode: 66, repeat: 5, meta: 0x41 })), '0001000000420000000500000041')
  assert.equal(hex(encodeControl({ type: 'text', text: 'hello, world!' })), '010000000d' + hex(Buffer.from('hello, world!')))
  assert.equal(
    hex(encodeControl({ type: 'touch', action: 'down', pointer: 'mouse', point: { x: 100, y: 200 }, screen, pressure: 1, actionButton: 1, buttons: 1 })),
    '0200' + 'ffffffffffffffff' + '00000064000000c8' + '04380780' + 'ffff' + '0000000100000001')
  assert.equal(
    hex(encodeControl({ type: 'scroll', point: { x: 260, y: 1026 }, screen, h: 16, v: -16 })),
    '03' + '0000010400000402' + '04380780' + '7fff8000' + '00000000')
  assert.equal(hex(encodeControl({ type: 'backOrScreenOn', action: 'up' })), '0401')
  assert.equal(hex(encodeControl({ type: 'getClipboard', key: 'copy' })), '0801')
  assert.equal(
    hex(encodeControl({ type: 'setClipboard', sequence: 0x01020304, paste: true, text: 'hello, world!' })),
    '09' + '0000000001020304' + '01' + '0000000d' + hex(Buffer.from('hello, world!')))
  assert.equal(hex(encodeControl({ type: 'displayPower', on: true })), '0a01')
  assert.equal(hex(encodeControl({ type: 'resetVideo' })), '11')
  assert.equal(hex(encodeControl({ type: 'startApp', name: 'firefox' })), '1007' + hex(Buffer.from('firefox')))
  assert.equal(
    hex(encodeControl({ type: 'uhidCreate', id: 42, vendor: 0x1234, product: 0x5678, name: 'ABC', descriptor: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11) })),
    '0c002a12345678' + '03414243' + '000b' + '0102030405060708090a0b')
  assert.equal(hex(encodeControl({ type: 'uhidInput', id: 42, data: Uint8Array.of(1, 2, 3, 4, 5) })), '0d002a00050102030405')
  assert.equal(hex(encodeControl({ type: 'uhidDestroy', id: 42 })), '0e002a')
  assert.equal(hex(encodeControl({ type: 'keyboardSettings' })), '0f')
  assert.equal(hex(encodeControl({ type: 'scanFile', path: '/a' })), '16000000022f61')
})

test('uzun metin Türkçe harfi ortadan bölmez', () => {
  assert.equal(utf8Truncate('aş', 2).toString(), 'a')
  assert.equal(utf8Truncate('aş', 3).toString(), 'aş')
})

function sampleStream() {
  const size = Buffer.from('800000000000043800000780', 'hex')
  const config = Buffer.concat([Buffer.from('400000000000000000000003', 'hex'), Buffer.from([1, 2, 3])])
  const key = Buffer.concat([Buffer.from('200000010000000500000002', 'hex'), Buffer.from([9, 8])])
  return Buffer.concat([Buffer.from('h264'), size, config, key])
}

test('görüntü akışı tek parça ve bayt bayt gelince aynı çözülür', () => {
  const all = sampleStream()
  const whole = new StreamParser().push(all)
  const p = new StreamParser()
  const byByte: StreamEvent[] = []
  for (const b of all) byByte.push(...p.push(Buffer.from([b])))
  assert.deepEqual(byByte, whole)
  assert.deepEqual(whole.map((e) => e.type), ['codec', 'size', 'packet', 'packet'])
  assert.deepEqual(whole[1], { type: 'size', size: { width: 1080, height: 1920 } })
  const last = whole[3]!
  assert.ok(last.type === 'packet' && last.key && !last.config && last.pts === 2 ** 32 + 5)
})

test('telefon sesi kapatırsa akış hata vermeden biter', () => {
  assert.deepEqual(new StreamParser().push(Buffer.alloc(4)), [{ type: 'disabled', error: false }])
})

test('bozuk paket boyu reddedilir', () => {
  assert.throws(() => new StreamParser().push(Buffer.concat([Buffer.from('h264'), Buffer.from('0000000000000000ffffffff', 'hex')])))
})

test('cihaz mesajları parçalı gelse de çözülür', () => {
  const text = Buffer.from('ığdır')
  const len = Buffer.alloc(4); len.writeUInt32BE(text.length)
  const all = Buffer.concat([Buffer.from([0]), len, text, Buffer.from('010000000000000007', 'hex')])
  const p = new DeviceMessageParser()
  const out = [...all].flatMap((b) => p.push(Buffer.from([b])))
  assert.deepEqual(out, [{ type: 'clipboard', text: 'ığdır' }, { type: 'ack', sequence: 7 }])
})
