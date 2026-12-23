import { createContext } from 'react'

export const ProductView = createContext<[boolean, (grid: boolean) => void]>([false, () => {}])
