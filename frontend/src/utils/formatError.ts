/**
 * Safely extract a human-readable string from Vapi SDK / Daily / Axios error payloads.
 * Prevents React crashes or raw JSON dumps when Vapi nests `{ message, error, errorMsg, msg }`.
 */
export function isCallEndedNotice(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const serialized = (() => {
    try {
      return JSON.stringify(err).toLowerCase()
    } catch {
      return ''
    }
  })()
  return (
    serialized.includes('"ejected"') ||
    serialized.includes('meeting has ended')
  )
}

export function formatVoiceError(err: unknown, fallback = 'Could not connect voice call.'): string {
  if (!err) return fallback
  if (typeof err === 'string') return err

  if (isCallEndedNotice(err)) {
    return 'Voice call ended. Tap the mic anytime to start a new session.'
  }

  const visited = new Set<unknown>()
  let cur: any = err
  while (cur && typeof cur === 'object' && !visited.has(cur)) {
    visited.add(cur)
    if (typeof cur.message === 'string' && cur.message.trim()) return cur.message
    if (typeof cur.errorMsg === 'string' && cur.errorMsg.trim()) return cur.errorMsg
    if (typeof cur.msg === 'string' && cur.msg.trim()) return cur.msg
    if (cur.error && typeof cur.error === 'string' && cur.error.trim()) return cur.error
    if (cur.response?.data?.detail && typeof cur.response.data.detail === 'string') {
      return cur.response.data.detail
    }
    if (cur.message && typeof cur.message === 'object') {
      cur = cur.message
      continue
    }
    if (cur.error && typeof cur.error === 'object') {
      cur = cur.error
      continue
    }
    break
  }

  try {
    return JSON.stringify(err)
  } catch {
    return fallback
  }
}
