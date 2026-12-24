import assert from 'node:assert/strict'
import test from 'node:test'
import { parseNumericInput, validateParams, withParamValidation } from '../common/paramValidation.mjs'

test('decimal parsing accepts complete numeric text without coercing invalid values', () => {
  for (const [text, value] of [['4.', 4], [' .4 ', 0.4], ['4e-1', 0.4], ['0', 0]]) {
    assert.equal(parseNumericInput(text), value)
  }
  for (const value of ['', ' ', 'abc', '4e', 'Infinity', '1e999', '0x10', null, true]) {
    assert.equal(parseNumericInput(value), value)
  }
})

test('withParamValidation preserves getters and tracks input and result errors', () => {
  const params = withParamValidation({
    length: 2,
    width: 3,
    get area() { return this.length * this.width },
  }, {
    length: { exclusiveMin: 0 },
    width: { min: 1, max: 10 },
    area: { exclusiveMax: 30 },
  })
  assert.equal(params.params_valid, true)
  params.set_input('length', '10.')
  assert.equal(params.length, 10)
  assert.equal(params.params_valid, false)
  assert.deepEqual(Object.keys(params.param_errors), ['area'])
  params.set_input('length', '2')
  assert.equal(params.params_valid, true)
})

test('validateParams supports conditional rules, custom checks, and allowInfinity', () => {
  const params = { enabled: false, limit: 10, value: Infinity }
  const rules = {
    value: {
      when: state => state.enabled,
      allowInfinity: true,
      validate: (value, state) => value >= state.limit ? '' : 'Below the limit.',
    },
  }
  assert.deepEqual(validateParams(params, rules), {})
  params.enabled = true
  assert.deepEqual(validateParams(params, rules), {})
  params.value = 5
  assert.equal(validateParams(params, rules).value, 'Below the limit.')
  assert.ok(validateParams({ value: Infinity }, { value: {} }).value)
  assert.ok(validateParams({ get value() { throw new Error('Domain') } }, { value: {} }).value)
})
