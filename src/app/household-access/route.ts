import { getHouseholdAccess } from '@/src/features/households/access'

const headers = { 'Cache-Control': 'private, no-store' }

export async function GET() {
  const access = await getHouseholdAccess()

  if (access.status === 'signed-out') {
    return Response.json({ status: 'signed-out' }, { status: 401, headers })
  }
  if (access.status === 'unavailable') {
    return Response.json({ status: 'unavailable' }, { status: 503, headers })
  }

  return Response.json(
    { status: 'verified', scope: access.scope, hasMembership: Boolean(access.membership) },
    { headers },
  )
}
