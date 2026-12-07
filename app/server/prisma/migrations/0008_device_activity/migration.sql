-- A Mac's activity page lists its own changes over the last 90 days.
CREATE INDEX "changes_device_id_at_idx" ON "changes"("device_id", "at");

-- The Mac that held a job when it finished or lapsed; the lease is cleared then.
ALTER TABLE "jobs" ADD COLUMN "finished_by_device_id" TEXT;
