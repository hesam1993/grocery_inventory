'use server'
import { createClient } from '@/src/lib/supabase/server'
import { loginSchema, registerSchema } from './schemas'
import { redirect } from 'next/navigation'

export type AuthState = {
    status: 'idle' | 'success' | 'error'
    message: string
}

export async function login(
    _previousState: AuthState,
    formData: FormData,
): Promise<AuthState> {
    const credentials = loginSchema.safeParse({
        email: formData.get('email'),
        password: formData.get('password'),
    })
    const invalidCredentials: AuthState = {
        status: 'error',
        message: 'Unable to sign in. Check your email and password and try again.',
    }

    if (!credentials.success) {
        return invalidCredentials
    }

    const supabase = await createClient()
    const { error } = await supabase.auth.signInWithPassword(credentials.data)

    if (error) {
        return invalidCredentials
    }

    redirect('/')
}

export async function register(
    _previousState: AuthState,
    formData: FormData,
): Promise<AuthState> {
    const validated = registerSchema.safeParse({
        name: formData.get('name'),
        email: formData.get('email'),
        password: formData.get('password'),
    })

    if (!validated.success) {
        return {
            status: 'error',
            message: validated.error.issues[0]?.message
                ?? 'Invalid registration data',
        }
    }

    const { name, email, password } = validated.data

    const supabase = await createClient()

    const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
            data: { name },
        },
    })

    if (error) {
        return {
            status: 'error',
            message: 'Unable to register. Please try again.',
        }
    }

    return {
        status: 'success',
        message: 'Check your email for confirmation instructions.',
    }
}

export async function logout(): Promise<AuthState> {
    // Supabase clears the local session before the revocation request finishes.
    // Keep the browser's session cookie until revocation succeeds.
    const cookieWrites: (() => void)[] = []
    const supabase = await createClient((write) => cookieWrites.push(write))

    const { error } = await supabase.auth.signOut({ scope: 'local' })

    if (error) {
        return {
            status: 'error',
            message: 'Unable to sign out. Please try again.',
        }
    }

    cookieWrites.forEach((write) => write())
    redirect('/login')
}
