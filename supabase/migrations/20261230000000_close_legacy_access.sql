-- Retire shared client access. The local console needs no database role.
REVOKE ALL ON TABLE public.runs, public.steps, public.scan_batches,
 public.incidents, public.usage_counters FROM PUBLIC, anon, authenticated;
