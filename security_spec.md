# Firestore Security Specification

## 1. Data Invariants
- Every `/teachers/{teacherId}` document must have `teacherId == request.auth.uid == data.uid`, and `subject` is immutable after initial registration.
- PII (`contact`) inside `/teachers/{teacherId}` is strictly owner-readable (`get` only by owner; `list` is always denied).
- Every `/rubrics/{rubricId}` document must belong to `request.auth.uid` (`ownerId == request.auth.uid`), have `id == rubricId`, bounded `questions` list (`1..50`), and immutable `ownerId`, `subject`, and `createdAt`.
- Every `/results/{resultId}` document must belong to `request.auth.uid` (`ownerId == request.auth.uid`), have `id == resultId`, bounded `questionResults` list (`<= 50`), no base64 image payloads, and immutable `ownerId` and `createdAt`.
- All `createdAt` / `updatedAt` timestamps must match `request.time`.

## 2. "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/teachers/teacher1`
2. Teacher A attempting to `get` or `update` Teacher B's `/teachers/teacherB`
3. Any user attempting `list` on `/teachers` (PII scraping)
4. Shadow field injection on `/teachers/{uid}` (`{ ..., isAdmin: true }`)
5. Mutating `subject` on `/teachers/{uid}` after registration
6. Forged `ownerId` when creating `/rubrics/r1` (`ownerId: "victimUid"`)
7. Oversized `id` path variable (`150` chars or invalid symbols) on `/rubrics/{id}`
8. Unbounded `questions` array (`> 50` items) or non-map element on `/rubrics/{id}`
9. Client-forged `createdAt` timestamp (not `request.time`) on `/rubrics/{id}`
10. Blanket `list` query by Teacher A reading Teacher B's `/results`
11. Mutating `createdAt` or `ownerId` during `update` on `/results/{id}`
12. Deleting another teacher's `/results/{id}` or `/rubrics/{id}`
