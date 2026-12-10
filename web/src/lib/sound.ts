let ctx: AudioContext | null = null

function getCtx(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (AC) ctx = new AC()
    }
    return ctx
  } catch {
    return null
  }
}

export function playMoveSound(isCapture: boolean, muted: boolean) {
  if (muted) return
  const ac = getCtx()
  if (!ac) return
  try {
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = isCapture ? 'triangle' : 'sine'
    osc.frequency.setValueAtTime(isCapture ? 220 : 320, ac.currentTime)
    osc.frequency.exponentialRampToValueAtTime(isCapture ? 95 : 140, ac.currentTime + 0.055)
    gain.gain.setValueAtTime(0.12, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.06)
    osc.connect(gain)
    gain.connect(ac.destination)
    osc.start()
    osc.stop(ac.currentTime + 0.065)
  } catch {
    // Ignore audio errors
  }
}
