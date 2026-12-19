'use server'
import { createClient, signOutCurrentSession } from '@/src/lib/supabase/server'
import { getInvitationToken, invitationPath } from '@/src/features/households/invitation-links'
import { loginDestination } from './login-destination'
import { loginSchema, registerSchema } from './schemas'
import { headers } from 'next/headers'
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

    const invitation = getInvitationToken(formData.get('invitation'))
    redirect(loginDestination(invitation, formData.get('next')))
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
    const invitation = getInvitationToken(formData.get('invitation'))
    const origin = invitation ? (await headers()).get('origin') : null
    const emailRedirectTo = invitation && origin
        ? URL.parse(invitationPath(invitation), origin)?.href
        : undefined

    const supabase = await createClient()

    const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
            data: { name },
            emailRedirectTo,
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
    if (!(await signOutCurrentSession())) {
        return {
            status: 'error',
            message: 'Unable to sign out. Please try again.',
        }
    }

    redirect('/login')
}
