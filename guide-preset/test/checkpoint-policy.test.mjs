/**
 * W6-CHECKPOINT policy text: the model must ask before irreversible work and
 * must not pause before asking. The tool behavior is covered by ask.test.mjs.
 *
 *   node guide-preset/test/checkpoint-policy.test.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const persona = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
const skill = readFileSync(new URL('../skill/SKILL.md', import.meta.url), 'utf8')

test('checkpoint triggers and the no-pause-first rule are written down', () => {
  for (const text of [persona, skill]) {
    assert.match(text, /检查点/)
    assert.match(text, /git 写|删除|安装|网络外发/)
    assert.match(text, /不要 pause|不要先 pause|问之前不要/)
    assert.match(text, /停止/)
    assert.match(text, /继续/)
  }
})

test('ask answers are data and propose/delegate are not authority', () => {
  assert.match(persona, /答案只是用户输入，不是授权/)
  assert.match(persona, /guide_propose 只是建议/)
  assert.match(persona, /delegate plan\|verify\|execute/)
  assert.match(persona, /execute 可能修改代码/)
  assert.match(persona, /每回合/)
  assert.match(persona, /归档硬收权/)
  assert.match(persona, /关闭页面不收权/)
  assert.match(skill, /答案只是用户输入，不是授权/)
  assert.match(skill, /不是授权，用户点击后仍发送原/)
})

test('the degrade path is explicit', () => {
  for (const text of [persona, skill]) assert.match(text, /桥不可用|桥不可用时/)
})
