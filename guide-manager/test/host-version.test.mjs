/**
 * Cold-install host expectations.
 *
 * 1.4 retired the exact host pin, so the executor must accept comparator
 * ranges while still blocking a readable, provably out-of-range host. An
 * unreadable value is "not checked", never a false mismatch.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hostVersionMismatch } from '../helper/apply-install.mjs'

test('host expectations accept ranges and exact historical versions', () => {
  assert.equal(hostVersionMismatch('0.2.2-rc.5', '>=0.2.2-rc.5 <0.3.0'), false)
  assert.equal(hostVersionMismatch('0.2.1-rc.3', '>=0.2.2-rc.5 <0.3.0'), true)
  assert.equal(hostVersionMismatch('0.2.2-rc.5', '0.2.1-rc.3'), true)
  assert.equal(hostVersionMismatch('0.2.1-rc.3', '0.2.1-rc.3'), false)
  assert.equal(hostVersionMismatch('4.1.0', '>=4.1.0 <5.0.0'), false)
  assert.equal(hostVersionMismatch('4.0.5', '>=4.1.0 <5.0.0'), true)
  assert.equal(hostVersionMismatch('0.33.0', '>=0.33.0 <0.34.0'), false)
  assert.equal(hostVersionMismatch('0.28.2', '>=0.33.0 <0.34.0'), true)
})

test('unknown versions and unparseable expectations are not mismatches', () => {
  assert.equal(hostVersionMismatch(undefined, '>=0.2.2-rc.5 <0.3.0'), false)
  assert.equal(hostVersionMismatch(null, '>=0.2.2-rc.5 <0.3.0'), false)
  assert.equal(hostVersionMismatch('', '>=0.2.2-rc.5 <0.3.0'), false)
  assert.equal(hostVersionMismatch('0.2.2-rc.5', undefined), false)
  assert.equal(hostVersionMismatch('0.2.2-rc.5', ''), false)
  assert.equal(hostVersionMismatch('0.2.2-rc.5', 'not-a-range'), false)
})
