import type { TenantPrisma } from '@nexora/db-tenant';
import type { DocumentTypeCode } from '@nexora/validation';

/**
 * Takes the next number when the business has turned on sequential numbering.
 * Call it inside the transaction that creates the document, as late as possible: the counter
 * row stays locked until commit, and a rollback returns the number so no gap appears.
 */
export async function nextDocumentNumber(
  tx: TenantPrisma.TransactionClient,
  documentType: DocumentTypeCode,
  fallback: string,
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ prefix: string; number: number }>>`
    UPDATE document_templates SET "nextNumber" = "nextNumber" + 1
    WHERE "documentType" = ${documentType}::"DocumentType" AND "useSequence"
    RETURNING prefix, "nextNumber" - 1 AS number`;
  const row = rows[0];
  return row ? `${row.prefix}-${String(row.number).padStart(6, '0')}` : fallback;
}
