# Security Specification & Payload-First TDD — Patrimônius

## 1. Data Invariants
1. **Master Gate Isolation**: Every asset, sector, servidor, commission, schedule, activity report, and audit session resides under `/workspaces/{workspaceId}` and is strictly inaccessible unless `request.auth.uid` is a verified member in `/workspaces/{workspaceId}/members/{request.auth.uid}` (or workspace owner during initial provisioning).
2. **Email Verification Enforcement**: Every read and write operation requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Role Segregation (No Self-Escalation)**: Users joining via a field audit link or sector QR token can only create their own `members/{uid}` document with `role == 'auditor'` and a matching active `shareToken`/`qrToken`. They cannot assign `'admin'` or `'comissao'` to themselves.
4. **Terminal State Locking**: Once an `auditSession` reaches `status == 'encerrada'`, non-admin auditors cannot create or update checks under that session, and the session itself cannot be modified except by an admin.
5. **Temporal & Identity Integrity**: `createdAt`, `updatedAt`, `joinedAt`, and `checkedAt` must equal `request.time`. `createdBy`, `ownerId`, and `conferidoUid` must equal `request.auth.uid` on creation and remain immutable on update.
6. **Strict Schema & Boundary Limits**: Every collection uses `keys().hasAll(...)` + `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, explicit `is string` + `.size() <= MAX` on all strings, `isValidId()` regex (`^[a-zA-Z0-9_\-]+$`) on all path variables, and bounded arrays (`membrosNomes.size() <= 20`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: User with `email_verified: false` tries to read `/workspaces/ws1/assets`. -> `PERMISSION_DENIED`.
2. **Self-Role Escalation**: Non-member tries to create `/workspaces/ws1/members/{uid}` with `role: 'admin'`. -> `PERMISSION_DENIED`.
3. **Invalid Invite Token**: Non-member tries to join as `role: 'auditor'` with fabricated `inviteToken: 'fake'`. -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Member tries to create an asset with extra ghost field `isAdminApproved: true`. -> `PERMISSION_DENIED`.
5. **Identity Spoofing**: Member creates an asset with `createdBy: 'other_uid'`. -> `PERMISSION_DENIED`.
6. **Client Timestamp Tampering**: Member creates an asset with backdated `createdAt`. -> `PERMISSION_DENIED`.
7. **Path ID Poisoning**: Attacker targets `/workspaces/ws1/assets/invalid$id*with>1500chars`. -> `PERMISSION_DENIED`.
8. **Invalid Enum Poisoning**: Member tries to set `estadoBem: 'destruido'` or `statusBem: 'roubado'`. -> `PERMISSION_DENIED`.
9. **Auditor Privilege Abuse**: User with `role: 'auditor'` tries to delete an asset or create a commission. -> `PERMISSION_DENIED`.
10. **Closed Audit Write**: Auditor tries to write to `/auditSessions/{auditId}/checks/{assetId}` after `status == 'encerrada'`. -> `PERMISSION_DENIED`.
11. **PII / Cross-User Membership Scraping**: User tries to list `/userWorkspaces/otherUid/memberships`. -> `PERMISSION_DENIED`.
12. **Unbounded Array / String DoS**: Admin tries to create a commission with 25 members or a 5,000-char `descricao`. -> `PERMISSION_DENIED`.
