'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'

type Props = {
  page: 'login' | 'register'
  invitation?: string
  shopping: boolean
  enabled: boolean
  error?: string | string[]
}

export function GoogleSignIn({ page, invitation, shopping, enabled, error }: Props) {
  const [pending, setPending] = useState(false)
  useEffect(() => {
    const reset = () => setPending(false)
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  return (
    <>
      {error && (
        <p role="alert" className="mt-2 text-red-600 dark:text-red-400">
          {error === 'closed'
            ? 'Registration is currently closed.'
            : 'Google sign-in failed. Please try again.'}
        </p>
      )}
      {enabled && (
        <>
          <form
            method="post"
            action="/auth/google"
            onSubmit={(event) => {
              if (pending) event.preventDefault()
              setPending(true)
            }}
          >
            <input type="hidden" name="page" value={page} />
            {invitation && <input type="hidden" name="invitation" value={invitation} />}
            {shopping && <input type="hidden" name="next" value="shopping-list" />}
            <button
              type="submit"
              disabled={pending}
              aria-busy={pending}
              className="flex w-full items-center justify-center gap-1 rounded-md border border-[#747775] bg-white py-1 text-sm font-medium text-[#1f1f1f] hover:bg-gray-50 disabled:opacity-60"
            >
              <Image src="/google.svg" width={40} height={40} alt="" unoptimized />
              {pending ? 'Connecting to Google…' : 'Continue with Google'}
            </button>
          </form>
          <div className="my-4 flex items-center gap-3 text-sm">
            <hr className="grow opacity-30" />
            or
            <hr className="grow opacity-30" />
          </div>
        </>
      )}
    </>
  )
}
