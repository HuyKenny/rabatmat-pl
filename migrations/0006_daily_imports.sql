-- Kenny 3. 11. 2026: kuponmat is refreshed once a day. All import sources run daily in the night window of the
-- import Worker cron (*/30 2-7 * * * UTC, several invocations because a run is checkpointed per 10 pages).
-- 23 h, not 24: next_run_at = finish + interval, so 24 h would drift past the window by ~30 min a day
UPDATE import_sources SET interval_min = 1380;
UPDATE import_sources SET next_run_at = CAST(strftime('%s', date('now', '+1 day') || ' 02:00:00') AS INTEGER) WHERE enabled = 1 AND current_run_id IS NULL;
