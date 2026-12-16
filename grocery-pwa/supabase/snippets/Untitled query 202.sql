revoke all on public.stock_history
from public, anon, authenticated;

grant select on public.stock_history
to authenticated;