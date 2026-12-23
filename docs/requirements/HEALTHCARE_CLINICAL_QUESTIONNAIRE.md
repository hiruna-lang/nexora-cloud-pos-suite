# Healthcare Clinical, Pharmacy & Regulatory Requirements Questionnaire

> **Pre-Release Gate for Product 11 (Pharmacy POS) and Product 15 (Clinic & Dispensary Management System)**  
> Per [MASTER_REQUIREMENTS.md](../../MASTER_REQUIREMENTS.md) and [AGENTS.md](../../AGENTS.md), Nexora Cloud POS Suite MUST NOT accept real patient PHI or release clinical/pharmacy editions into production until qualified participating Sri Lankan doctors, licensed pharmacists, privacy specialists, and regulatory advisers review and sign off on every section below.

## 1. Regulatory & Statutory Compliance (Sri Lanka)
1. Which **NMRA (National Medicines Regulatory Authority)** drug registration fields, schedule classifications (Schedule I / II / IIB / III / OTC), and controlled-substance register formats must be captured on every medicine batch and dispensing record?
2. Which **Personal Data Protection Act (PDPA — Sri Lanka)** consent wording, retention schedules, patient export rights, and breach notification workflows apply to participating private clinics?
3. What statutory retention period (e.g., 5 / 7 / 10 years, or paediatric age-of-majority rules) applies to consultation notes, signed prescriptions, and controlled-drug dispensing registers?

## 2. Pharmacy POS Clinical & Dispensing Workflow (Product 11)
1. Confirm mandatory prescription verification steps before releasing restricted/prescription-only medicines (pharmacist SLMC/NMRA registration number capture, prescriber verification, partial refill limits).
2. Confirm allowed unit conversions (box → strip → tablet/capsule) and whether partial strip dispensing requires printed dosage labels entered exclusively by authorised staff (zero automated prescribing/substitutions).
3. Confirm quarantine, batch recall notification, and expired-medicine destruction/supplier-return audit workflows.
4. Confirm applicable Sri Lankan maximum retail price (MRP / gazetted price control) enforcement alerts.

## 3. Clinic & Dispensary Workflow (Product 15)
1. Confirm exact role isolation boundaries across **Doctor**, **Receptionist**, **Authorised Dispenser / Pharmacist**, and **Cashier** (e.g., Receptionist sees demographics/queue only; Cashier sees billing items only without clinical notes/diagnoses; Doctor exclusively owns consultation notes, diagnosis, and prescription approval).
2. Confirm privacy-safe waiting-room queue display format (e.g., token number only, never full patient name or clinical reason).
3. Confirm immutable signed-encounter amendment rules (who may append an addendum, timestamping, reason requirement, preservation of original signed entry).
4. Confirm separate healthcare production VPS, dedicated PostgreSQL credentials, mandatory TOTP MFA, session timeout threshold (e.g., 15 minutes idle), and client-approved read-only-only support access policy.

## 4. Sign-Off Record
| Reviewer Role | Name & Registration # | Review Date | Status |
| --- | --- | --- | --- |
| Participating Medical Doctor (SLMC) | _Pending_ | _Pending_ | `BLOCKED` |
| Licensed Pharmacist (NMRA / SLMC) | _Pending_ | _Pending_ | `BLOCKED` |
| Privacy & Security Specialist (PDPA) | _Pending_ | _Pending_ | `BLOCKED` |
