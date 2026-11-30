-- Remove the event rows of one Segment being pruned with its last Session.
DELETE FROM events WHERE segment_id = ?
