/**
 * Synthesizes a gentle, realistic dual-tone phone ringback sound using Web Audio API.
 * Must be triggered from a user gesture (e.g. button click) so browsers allow playback.
 */
let activeCtx: AudioContext | null = null
let activeInterval: number | null = null
let activeTimeouts: number[] = []

function playBurst(ctx: AudioContext, durationSec: number) {
  const now = ctx.currentTime
  const master = ctx.createGain()
  master.gain.setValueAtTime(0.0001, now)
  master.gain.exponentialRampToValueAtTime(0.055, now + 0.03)
  master.gain.setValueAtTime(0.055, now + Math.max(0.04, durationSec - 0.04))
  master.gain.exponentialRampToValueAtTime(0.0001, now + durationSec)
  master.connect(ctx.destination)

  const osc1 = ctx.createOscillator()
  const osc2 = ctx.createOscillator()
  osc1.type = 'sine'
  osc2.type = 'sine'
  osc1.frequency.setValueAtTime(425, now)
  osc2.frequency.setValueAtTime(440, now)
  osc1.connect(master)
  osc2.connect(master)

  osc1.start(now)
  osc2.start(now)
  osc1.stop(now + durationSec + 0.02)
  osc2.stop(now + durationSec + 0.02)
}

function scheduleDoubleRing(ctx: AudioContext) {
  if (ctx.state === 'closed') return
  playBurst(ctx, 0.38)
  const t = window.setTimeout(() => {
    if (activeCtx === ctx && ctx.state === 'running') {
      playBurst(ctx, 0.38)
    }
  }, 550)
  activeTimeouts.push(t)
}

export function startRingbackTone(): void {
  stopRingbackTone()
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    activeCtx = ctx
    if (ctx.state === 'suspended') {
      void ctx.resume()
    }
    scheduleDoubleRing(ctx)
    activeInterval = window.setInterval(() => {
      if (activeCtx === ctx) {
        scheduleDoubleRing(ctx)
      }
    }, 2800)
  } catch {
    // Ignore audio errors on restricted devices
  }
}

export function stopRingbackTone(): void {
  if (activeInterval !== null) {
    window.clearInterval(activeInterval)
    activeInterval = null
  }
  for (const t of activeTimeouts) {
    window.clearTimeout(t)
  }
  activeTimeouts = []
  if (activeCtx) {
    const ctx = activeCtx
    activeCtx = null
    if (ctx.state !== 'closed') {
      void ctx.close().catch(() => {})
    }
  }
}
