-- CreateSequence
CREATE SEQUENCE "record_seq";

-- CreateTable
CREATE TABLE "Record" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "nonce" TEXT NOT NULL,
    "ct" TEXT NOT NULL,
    "clientUpdatedAt" TIMESTAMP(3) NOT NULL,
    "seq" BIGINT NOT NULL DEFAULT nextval('record_seq'::regclass),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Record_pkey" PRIMARY KEY ("userId","id")
);

-- CreateIndex
CREATE INDEX "Record_userId_seq_idx" ON "Record"("userId", "seq");

-- AddForeignKey
ALTER TABLE "Record" ADD CONSTRAINT "Record_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
