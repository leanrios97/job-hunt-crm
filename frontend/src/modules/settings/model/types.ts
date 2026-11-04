/** App-wide preferences from `/api/settings/`. */
export interface AppSettings {
  /** Days without contact before an application in an active status is stale. */
  stale_after_days: number
}
