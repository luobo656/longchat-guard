import type { RiskAssessment, RiskInput, RiskState } from './types'
import {
  calibrationIsUsable,
  measurementIsUsable
} from './product-state'

const SEVERITY_SCORE: Record<RiskState, number> = {
  unknown: 0,
  normal: 20,
  long: 55,
  organize: 72,
  high: 90
}

export function assessRisk(input: RiskInput): RiskAssessment {
  const currentLoad = Math.max(0, input.currentLoad)
  const composerDraftLoad = Math.max(0, input.composerDraftLoad)
  const baseLoad = currentLoad + composerDraftLoad
  const reasons: string[] = []

  const manual = input.manualCalibration
  const manualActive = Boolean(
    manual?.enabled &&
    Number.isFinite(manual.baseLoad) && manual.baseLoad > 0 &&
    Number.isFinite(manual.multiplier) && manual.multiplier >= 1 &&
    Number.isFinite(manual.alertAtPercent)
  )

  if (!measurementIsUsable(input.measurementState)) {
    if (!manualActive || currentLoad <= 0 || input.measurementState === 'unavailable') {
      reasons.push(`measurement_${input.measurementState}`)
      return unknownAssessment(baseLoad, reasons)
    }
    reasons.push(`manual_partial_measurement_${input.measurementState}`)
  }

  if (input.calibrationState === 'calibrating') {
    reasons.push('calibration_calibrating')
    return unknownAssessment(baseLoad, reasons)
  }

  if (!manualActive && !calibrationIsUsable(input.calibrationState)) {
    reasons.push(`calibration_${input.calibrationState}`)
    return unknownAssessment(baseLoad, reasons)
  }

  const failureReference = manualActive
    ? {
        load: manual!.baseLoad * manual!.multiplier,
        quality: 'conservative' as const,
        sourceConversationCount: 0
      }
    : input.failureReference
  if (!failureReference || failureReference.load <= 0) {
    reasons.push('missing_empirical_failure_reference')
    return unknownAssessment(baseLoad, reasons)
  }
  if (manualActive) reasons.push('manual_estimate_active')

  if (failureReference.quality === 'conservative') {
    reasons.push('conservative_failure_reference')
  } else {
    reasons.push('strong_failure_reference')
  }

  if (composerDraftLoad > 0) reasons.push('composer_draft_included')

  const reserve =
    input.growthReserve !== undefined && input.growthReserve > 0
      ? input.growthReserve
      : 0
  const referenceLoad = failureReference.load * (manualActive ? clamp(manual!.alertAtPercent, 50, 100) / 100 : 1)
  const projectedLoad = baseLoad + reserve
  if (manualActive) reasons.push(`manual_alert_threshold_${Math.round(manual!.alertAtPercent)}_percent`)

  const referencePositionScore = computeReferencePositionScore(
    baseLoad,
    referenceLoad
  )

  let state: Exclude<RiskState, 'unknown'> = 'normal'

  if (manualActive) {
    // Manual mode has no empirical turn-growth reserve. Keep the pill, dot,
    // label and risk bar aligned by deriving its bands from the same alert limit.
    if (referencePositionScore >= 100) {
      state = 'high'
      reasons.push('manual_risk_band_high')
    } else if (referencePositionScore >= 80) {
      state = 'organize'
      reasons.push('manual_risk_band_near')
    } else if (referencePositionScore >= 60) {
      state = 'long'
      reasons.push('manual_risk_band_long')
    } else {
      reasons.push('manual_risk_band_lower')
    }
  } else if (reserve > 0) {
    reasons.push('turn_growth_reserve_ready')
    if (baseLoad + reserve >= referenceLoad) {
      state = 'high'
      reasons.push('projected_next_turn_reaches_reference')
    } else if (baseLoad + 2 * reserve >= referenceLoad) {
      state = 'organize'
      reasons.push('within_two_turn_growth_reserves')
    } else if (baseLoad + 3 * reserve >= referenceLoad) {
      state = 'long'
      reasons.push('within_three_turn_growth_reserves')
    }
  } else {
    reasons.push('turn_growth_reserve_learning')
    if (baseLoad >= referenceLoad) {
      state = 'high'
      reasons.push('at_or_above_failure_reference')
    }
  }

  if (input.environmentConfidence === 'mismatch') {
    reasons.push('environment_mismatch')
    return unknownAssessment(projectedLoad, reasons)
  }

  return {
    state,
    score: SEVERITY_SCORE[state],
    referencePositionScore,
    projectedLoad,
    reasons
  }
}

function unknownAssessment(
  projectedLoad: number,
  reasons: string[],
  referencePositionScore = 0
): RiskAssessment {
  return {
    state: 'unknown',
    score: SEVERITY_SCORE.unknown,
    referencePositionScore,
    projectedLoad,
    reasons
  }
}

function computeReferencePositionScore(
  load: number,
  failureReference: number
): number {
  if (load <= 0 || failureReference <= 0) return 0
  return clamp((load / failureReference) * 100, 0, 100)
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
