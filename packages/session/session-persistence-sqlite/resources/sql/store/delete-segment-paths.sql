-- Remove one pruned Segment's own path rows and every path entry that names it.
DELETE FROM segment_paths WHERE segment_id = ? OR member_id = ?
