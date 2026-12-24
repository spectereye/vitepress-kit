/** Parse complete decimal input without coercing blanks, booleans, or null to zero. */
export function parseNumericInput(value) {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return value
  const number = Number(text)
  return Number.isFinite(number) ? number : value
}

/** Validate a numeric parameter against its declared range and optional custom rule. */
export function validateParam(value, rule, params) {
  if (!Number.isFinite(value) && !(rule.allowInfinity && value === Infinity)) return 'Enter a finite number.'
  if (rule.min !== undefined && value < rule.min) return `Must be at least ${rule.min}.`
  if (rule.max !== undefined && value > rule.max) return `Must be at most ${rule.max}.`
  if (rule.exclusiveMin !== undefined && value <= rule.exclusiveMin) return `Must be greater than ${rule.exclusiveMin}.`
  if (rule.exclusiveMax !== undefined && value >= rule.exclusiveMax) return `Must be less than ${rule.exclusiveMax}.`
  return rule.validate ? rule.validate(value, params) : ''
}

/** Collect errors for declared inputs or results; a custom validator returns an error string or ''. */
export function validateParams(params, rules) {
  const errors = {}
  for (const [field, rule] of Object.entries(rules)) {
    try {
      if (rule.when && !rule.when(params)) continue
      const error = validateParam(params[field], rule, params)
      if (error) errors[field] = error
    } catch {
      errors[field] = 'Could not evaluate this parameter.'
    }
  }
  return errors
}

/** Attach reusable validation to a parameter object without evaluating or changing its formulas. */
export function withParamValidation(params, rules) {
  return Object.defineProperties(params, {
    param_rules: { value: rules, enumerable: true, configurable: true, writable: true },
    param_errors: {
      enumerable: true,
      /** Validate current parameter values on access. */
      get() { return validateParams(this, this.param_rules) },
    },
    params_valid: {
      enumerable: true,
      /** Whether all enabled parameter rules pass. */
      get() { return Object.keys(this.param_errors).length === 0 },
    },
    set_input: {
      /** Parse declared numeric fields on edits and storage restoration. */
      value(field, value) {
        this[field] = Object.hasOwn(this.param_rules, field) ? parseNumericInput(value) : value
      },
    },
  })
}
