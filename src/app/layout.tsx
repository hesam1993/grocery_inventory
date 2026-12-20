import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'

import { RegisterOffline } from '@/src/features/pwa/register-offline'

import './globals.css'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: 'Grocery Inventory',
  description: 'Track groceries and stock levels in your household.',
  icons: { apple: '/pwa/icon-192.png' },
}

export const viewport: Viewport = { themeColor: '#047857' }

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <RegisterOffline />
        {children}
        <footer className="mx-auto mt-auto w-full max-w-lg p-6 text-sm">
          <details className="space-y-2">
            <summary className="cursor-pointer">Installation help</summary>
            <p>On iPhone or iPad, open Share in Safari and choose Add to Home Screen. Turn on Open as Web App if shown, then tap Add.</p>
            <p>On Android, open Chrome’s menu and choose Install or Add to Home screen.</p>
            <p>Desktop: choose the install icon in the address bar or find the install option in the Chrome or Edge menu.</p>
            <p>Open the installed app once while online to set up its offline screen.</p>
          </details>
        </footer>
      </body>
    </html>
  )
}
