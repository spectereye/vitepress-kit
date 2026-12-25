import { getCurrentInstance, isReactive, provide, reactive } from 'vue'
import { withParamValidation } from './paramValidation.mjs'

/** Vue injection key used to share a page-local calculation store with `<inp>` fields. */
export const CALC_STORE_KEY = Symbol('vitepress-kit-calc-store')

/**
 * Create a reactive page-local calculation store and provide it to `<inp>` components.
 * When called outside a Vue component setup context (for example, in unit tests),
 * the store is still wrapped and returned without emitting an injection warning.
 * @param {Record<string, any>} params Initial parameters and computed getters.
 * @param {Record<string, object>} [rules] Optional validation rules passed to `withParamValidation`.
 * @returns {Record<string, any>} Reactive calculation store.
 */
export function defineCalc(params, rules) {
  if (!params || typeof params !== 'object') {
    throw new TypeError('defineCalc expects a non-null parameter object.')
  }
  const target = rules ? withParamValidation(params, rules) : params
  const store = isReactive(target) ? target : reactive(target)
  if (getCurrentInstance()) {
    provide(CALC_STORE_KEY, store)
  }
  return store
}
