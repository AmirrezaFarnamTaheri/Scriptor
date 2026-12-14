import { readPreferenceFlag, savePreferenceFlag } from '../lib/versionedStorage'
import { useCallback, useState } from 'react'

const STORAGE_KEY = 'scriptor:onboarding-complete'

function readComplete(): boolean {
  if (typeof window === 'undefined') return true
  return readPreferenceFlag(STORAGE_KEY)
}

export function useOnboarding() {
  const [initialState] = useState(() => {
    const complete = readComplete()
    return { complete, open: !complete }
  })
  const [complete, setComplete] = useState(initialState.complete)
  const [open, setOpen] = useState(initialState.open)

  const markComplete = useCallback(() => {
    savePreferenceFlag(STORAGE_KEY, true)
    setComplete(true)
    setOpen(false)
  }, [])

  const replay = useCallback(() => {
    setOpen(true)
  }, [])

  return {
    onboardingOpen: open,
    setOnboardingOpen: setOpen,
    completeOnboarding: markComplete,
    replayOnboarding: replay,
    onboardingComplete: complete,
  }
}
