import assert from 'node:assert/strict'
import test from 'node:test'
import { isReactive } from 'vue'
import { CALC_STORE_KEY, defineCalc } from '../common/defineCalc.mjs'

test('defineCalc wraps parameters reactively and supports computed getters', () => {
  const store = defineCalc({
    F: 1000,
    L: 2000,
    get M() {
      return (this.F * this.L) / 4
    },
  })

  assert.equal(typeof CALC_STORE_KEY, 'symbol')
  assert.equal(isReactive(store), true)
  assert.equal(store.M, 500000)
  store.F = 2000
  assert.equal(store.M, 1000000)
})

test('defineCalc attaches param validation and parses numeric input via set_input', () => {
  const store = defineCalc(
    {
      L: 100,
      get half() {
        return this.L / 2
      },
    },
    { L: { exclusiveMin: 0 } }
  )

  assert.equal(store.params_valid, true)
  store.set_input('L', '250.5')
  assert.equal(store.L, 250.5)
  assert.equal(store.half, 125.25)

  store.set_input('L', '-10')
  assert.equal(store.params_valid, false)
  assert.match(store.param_errors.L, /greater than 0/)
})

test('defineCalc rejects non-object arguments', () => {
  assert.throws(() => defineCalc(null), TypeError)
  assert.throws(() => defineCalc(42), TypeError)
})
