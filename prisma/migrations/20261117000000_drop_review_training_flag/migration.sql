-- The optional training checkbox was removed: every published community review is used.
ALTER TABLE "Review" DROP COLUMN "useForTraining";
