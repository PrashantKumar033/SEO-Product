-- Only unstarted waiting scans become reservations. Completed/interrupted historical charges are preserved.
UPDATE "UsageLedger" AS ledger
SET "state"='reserved', "settledAt"=NULL, "settlementReason"='Upgraded waiting scan reservation; processing has not started'
FROM "JobExecution" AS job
WHERE ledger."reservationKey"=job."runId" AND ledger."state"='charged'
  AND job."status"='queued' AND job."attempts"=0;
