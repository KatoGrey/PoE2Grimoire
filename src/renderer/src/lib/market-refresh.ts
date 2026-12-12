// A hidden dock must catch up on reopening. Throttle a stale reply whose retry time
// already passed so it can't schedule repeated immediate requests.
export function marketWake(now: number, due: number, visible: boolean, busy: boolean, lastAttempt: number) {
  if (!visible || busy || !Number.isFinite(due) || due <= 0) return
  const delay = Math.max(0, due - now, lastAttempt > 0 && lastAttempt <= now ? lastAttempt + 60000 - now : 0)
  return Math.min(delay, 2147483000)
}
