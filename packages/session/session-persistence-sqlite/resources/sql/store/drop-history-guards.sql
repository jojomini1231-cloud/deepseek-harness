-- Release the append-only guards for the pruning transaction; history-guards reinstalls their stored definitions.
DROP TRIGGER events_no_delete;
DROP TRIGGER paths_no_delete;
