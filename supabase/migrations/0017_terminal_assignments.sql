-- 0017_terminal_assignments.sql
-- SRS v4.5 §7.1 and §29: assign lessons, systems, safety resources, meetings and announcements
-- to one or both terminals, and preserve history. Safe to re-run.
-- Convention: terminal_ids = '{}' (empty) means "all terminals". Otherwise the listed terminal ids.

ALTER TABLE public.modules          ADD COLUMN IF NOT EXISTS terminal_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.system_resources ADD COLUMN IF NOT EXISTS terminal_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.safety_resources ADD COLUMN IF NOT EXISTS terminal_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.safety_meetings  ADD COLUMN IF NOT EXISTS terminal_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.announcements    ADD COLUMN IF NOT EXISTS terminal_ids uuid[] NOT NULL DEFAULT '{}';

-- Visibility rule used by the app and by tests: item applies when it targets all terminals
-- or the viewer's terminal.
CREATE OR REPLACE FUNCTION public.terminal_applies(p_item_terminal_ids uuid[], p_terminal_id uuid)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT cardinality(coalesce(p_item_terminal_ids, '{}')) = 0
      OR (p_terminal_id IS NOT NULL AND p_terminal_id = ANY (p_item_terminal_ids));
$$;

-- History is preserved: terminals are deactivated, never deleted.
CREATE OR REPLACE FUNCTION public.prevent_terminal_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Terminals cannot be deleted because jobs, drivers, applications and assignments reference them. Deactivate the terminal instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_terminals_no_delete ON public.terminals;
CREATE TRIGGER trg_terminals_no_delete
  BEFORE DELETE ON public.terminals
  FOR EACH ROW EXECUTE FUNCTION public.prevent_terminal_delete();
