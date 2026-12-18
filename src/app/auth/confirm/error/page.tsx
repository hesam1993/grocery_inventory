import Link from 'next/link'

export default function ConfirmationErrorPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-4 text-2xl font-semibold">Email confirmation failed</h1>
        <p className="mb-4">This confirmation link is invalid or has expired.</p>
        <p className="mb-4">
          <Link href="/resend-confirmation" className="underline">
            Resend confirmation email
          </Link>
        </p>
        <Link href="/login" className="underline">
          Back to sign in
        </Link>
      </div>
    </main>
  )
}
