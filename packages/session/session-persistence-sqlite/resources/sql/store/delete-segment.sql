-- Remove one Segment row after its events, paths, and cold locator are gone.
DELETE FROM segments WHERE segment_id = ?
