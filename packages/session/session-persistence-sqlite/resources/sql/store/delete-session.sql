-- Remove one Session's row; its head Segment stays until no remaining history reaches it.
DELETE FROM sessions WHERE session_id = ?
