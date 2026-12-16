import { ShoppingBasket } from 'lucide-react'

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-lg">
        <ShoppingBasket size={48} className="mx-auto mb-4 text-emerald-600" />

        <h1 className="text-3xl font-bold text-emerald-600">My Pantry</h1>

        <p className="mt-2 text-slate-500">Shared household grocery inventory</p>

        <div className="mt-6 rounded-lg bg-emerald-50 p-3 text-emerald-700">
          Development environment ready
        </div>
      </div>
    </main>
  )
}
