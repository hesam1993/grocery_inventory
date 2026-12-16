import { z } from 'zod'

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),

  email: z.string().trim().pipe(z.email()),

  password: z.string().min(12, {
    message: 'Password must contain at least 12 characters',
  }),
})