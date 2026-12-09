-- The keys-lost reset is gone (there is no route that deletes the library),
-- and with it the reset epoch: an upload no longer records one, and the
-- stored epoch is dropped.
ALTER TABLE "uploads" DROP COLUMN "epoch";

DELETE FROM "settings" WHERE "key" = 'reset_epoch';
