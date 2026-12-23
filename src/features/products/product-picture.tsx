import { Package } from 'lucide-react'
import Image from 'next/image'

const illustrations = new Map([
  ['milk', 'milk'],
  ['whole milk', 'milk'],
  ['sourdough', 'sourdough'],
  ['sourdough bread', 'sourdough'],
  ['avocado', 'avocado'],
  ['avocados', 'avocado'],
  ['egg', 'eggs'],
  ['eggs', 'eggs'],
  ['olive oil', 'olive-oil'],
  ['banana', 'banana'],
  ['bananas', 'banana'],
  ['tomato', 'tomato'],
  ['tomatoes', 'tomato'],
  ['cheddar', 'cheddar'],
  ['cheddar cheese', 'cheddar'],
  ['spaghetti', 'spaghetti'],
  ['blueberry', 'blueberry'],
  ['blueberries', 'blueberry'],
  ['carrot', 'carrot'],
  ['carrots', 'carrot'],
  ['coffee beans', 'coffee'],
])

export function ProductPicture({ name }: { name: string }) {
  const image = illustrations.get(name.trim().toLowerCase().replace(/\s+/g, ' '))
  return image ? (
    <Image src={`/pantry/products/${image}.webp`} alt="" width={90} height={90} unoptimized />
  ) : (
    <Package size={32} color="#617768" aria-hidden />
  )
}
