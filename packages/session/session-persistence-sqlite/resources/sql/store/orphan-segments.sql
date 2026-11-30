-- Segments reachable only through the Session whose row was just removed. Candidacy starts from the removed
-- head's path, which still holds its rows; a Segment survives when a remaining Session's path reaches it or a
-- remaining Segment names it as its parent.
WITH candidates(segment_id) AS (
  SELECT member_id FROM segment_paths WHERE segment_id = ?
)
SELECT c.segment_id FROM candidates c
WHERE NOT EXISTS (
    SELECT 1 FROM sessions s JOIN segment_paths p ON p.segment_id = s.head_segment_id WHERE p.member_id = c.segment_id)
  AND NOT EXISTS (SELECT 1 FROM segments child WHERE child.parent_id = c.segment_id)
