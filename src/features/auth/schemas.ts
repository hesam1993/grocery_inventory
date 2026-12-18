import { z } from 'zod'

export const emailSchema = z.string().trim().pipe(z.email())

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
})

export const passwordSchema = z.string().min(12, {
  message: 'Password must contain at least 12 characters',
})

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),

  email: emailSchema,

  password: passwordSchema,
})
