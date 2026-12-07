-- CreateTable
CREATE TABLE "assistant_calls" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "library_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "at" REAL NOT NULL,
    "tool" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "duration_ms" REAL NOT NULL,
    "details" BLOB NOT NULL,
    CONSTRAINT "assistant_calls_library_id_fkey" FOREIGN KEY ("library_id") REFERENCES "libraries" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "assistant_calls_library_id_client_id_at_idx" ON "assistant_calls"("library_id", "client_id", "at");

-- CreateIndex
CREATE INDEX "assistant_calls_at_idx" ON "assistant_calls"("at");
