-- Retire the cold archive locator of one Segment being pruned.
DELETE FROM cold_segments WHERE segment_id = ?
