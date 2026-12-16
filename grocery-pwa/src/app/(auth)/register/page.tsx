import { RegisterForm } from "@/src/features/auth/components/register-form"

export default function RegisterPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-2xl font-semibold">
          Create your account
        </h1>

        <RegisterForm />
      </div>
    </main>
  )
}