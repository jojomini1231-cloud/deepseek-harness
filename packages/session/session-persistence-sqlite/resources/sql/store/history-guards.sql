-- The append-only trigger definitions a permanent Session delete drops and reinstalls verbatim, in name order.
SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name IN ('events_no_delete', 'paths_no_delete')
  ORDER BY name
