'use client'

import { useEffect } from 'react'

export function RegisterOffline() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
        // Online use is still available if the browser blocks service workers.
      })
    }
  }, [])

  return null
}
