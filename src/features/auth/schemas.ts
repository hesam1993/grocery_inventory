import { z } from 'zod'

import { minimumPasswordLength } from './password-policy'

export const emailSchema = z.string().trim().pipe(z.email())

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
})

export const passwordSchema = z.string().min(minimumPasswordLength, {
  message: `Password must contain at least ${minimumPasswordLength} characters`,
})

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),

  email: emailSchema,

  password: passwordSchema,
})
