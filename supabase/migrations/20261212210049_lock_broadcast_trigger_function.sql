-- The broadcast function is only ever called by triggers; nobody should call it over the API.
revoke execute on function public.broadcast_dashboard_change() from public, anon, authenticated;
