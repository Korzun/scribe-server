-- CreateTable
CREATE TABLE "browser_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "created_at" REAL NOT NULL,
    "last_active_at" REAL NOT NULL,
    "expires_at" REAL NOT NULL
);

-- CreateTable
CREATE TABLE "unlock_bundles" (
    "session_id" TEXT NOT NULL PRIMARY KEY,
    "bundle" BLOB NOT NULL,
    "created_at" REAL NOT NULL,
    CONSTRAINT "unlock_bundles_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "browser_sessions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_refresh_tokens" (
    "token_hash" TEXT NOT NULL PRIMARY KEY,
    "expires_at" REAL NOT NULL,
    "session_id" TEXT,
    CONSTRAINT "refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "browser_sessions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_refresh_tokens" ("expires_at", "token_hash") SELECT "expires_at", "token_hash" FROM "refresh_tokens";
DROP TABLE "refresh_tokens";
ALTER TABLE "new_refresh_tokens" RENAME TO "refresh_tokens";
CREATE INDEX "refresh_tokens_session_id_idx" ON "refresh_tokens"("session_id");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "browser_sessions_expires_at_idx" ON "browser_sessions"("expires_at");

