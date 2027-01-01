import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ControlMessage } from '../src/shared/protocol.ts'
import { TypingQueue } from '../src/shared/typing.ts'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('normal harfler ve ç ö ü doğrudan yazılır', () => {
  const sent: ControlMessage[] = []
  new TypingQueue((m) => sent.push(m)).text('çok güzel')
  assert.deepEqual(sent, [{ type: 'text', text: 'çok güzel' }])
})

test('ş ğ ı yapıştırılır; arkadan gelenler onay gelene kadar sırada bekler', async () => {
  const sent: ControlMessage[] = []
  const q = new TypingQueue((m) => sent.push(m), 5, 1000)
  q.text('ı'); q.text('ş'); q.text('ık')
  q.message({ type: 'key', action: 'down', keycode: 66 })
  assert.equal(sent.length, 1)
  q.ack(1); await sleep(20)
  assert.deepEqual(sent[1], { type: 'setClipboard', sequence: 2, paste: true, text: 'şık' })
  assert.equal(sent.length, 2)
  q.ack(2); await sleep(20)
  assert.equal(sent[2]!.type, 'key')
})

test('onay hiç gelmezse kuyruk kilitlenmez', async () => {
  const sent: ControlMessage[] = []
  const q = new TypingQueue((m) => sent.push(m), 5, 20)
  q.text('ğ'); q.text('a'); await sleep(50)
  assert.deepEqual(sent[1], { type: 'text', text: 'a' })
})
