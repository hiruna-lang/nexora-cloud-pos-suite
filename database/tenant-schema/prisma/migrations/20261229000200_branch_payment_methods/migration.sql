ALTER TABLE "branches"
  ADD COLUMN "paymentMethods" "PaymentMethod"[] NOT NULL DEFAULT ARRAY['CASH','CARD','BANK_TRANSFER','LANKA_QR','CREDIT','CHEQUE','GIFT_VOUCHER','STORE_CREDIT']::"PaymentMethod"[],
  ADD COLUMN "paymentVersion" INTEGER NOT NULL DEFAULT 1,
  ADD CONSTRAINT "branches_payment_methods_nonempty" CHECK (cardinality("paymentMethods") > 0);
