-- CreateTable
CREATE TABLE "DatasetImportCheckpoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "split" TEXT NOT NULL,
    "lastOffset" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "DatasetImportRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "config" TEXT NOT NULL,
    "split" TEXT NOT NULL,
    "rowIndex" INTEGER NOT NULL,
    "externalId" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "sentimentLabel" TEXT,
    "productSlug" TEXT,
    "matchConfidence" REAL,
    "importedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "DatasetImportCheckpoint_source_datasetId_config_split_key" ON "DatasetImportCheckpoint"("source", "datasetId", "config", "split");

-- CreateIndex
CREATE UNIQUE INDEX "DatasetImportRecord_externalId_key" ON "DatasetImportRecord"("externalId");

-- CreateIndex
CREATE INDEX "DatasetImportRecord_source_datasetId_config_split_idx" ON "DatasetImportRecord"("source", "datasetId", "config", "split");
