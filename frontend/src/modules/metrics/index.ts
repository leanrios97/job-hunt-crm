// Public API of the metrics module: conversion funnel and outreach results.
import './keys' // registers what metric reads derive from

// Page, lazy-loaded by the router.
export { MetricsPage } from './ui/MetricsPage'
export { metricsKeys } from './keys'
// The overall funnel, also drawn by the dashboard.
export { useConversionMetrics } from './hooks'
export type { ConversionMetrics, FunnelLevel } from './model/types'
