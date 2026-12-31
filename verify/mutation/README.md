# Seeded mutation proofs

Each verification ledger row has a failing run in `verify/red/<id>.txt`.
The failing runs were produced in a throwaway copy made with `git archive HEAD`
under `/tmp`, with one real defect applied to the copied project code. The
project tree was never mutated.

| Ledger id | File | Seeded defect | Failing check |
| --- | --- | --- | --- |
| `quota-invariant` | `server/room-state.js` | `reserveUpload` allows `limitBytes + 100` bytes past the room limit | `inv:quota-and-shape` |
| `reserve-transition` | `server/room-state.js` | `reserveUpload` adds `bytes + 1` to `reservedBytes` | `post:reserve` |
| `commit-transition` | `server/room-state.js` | `commitUpload` forgets to release `file.size` from `reservedBytes` | `post:commit` |
| `cancel-transition` | `server/room-state.js` | `cancelUpload` leaves `reservedBytes` unchanged instead of subtracting `bytes` | `post:cancel` |
| `delete-transition` | `server/room-state.js` | `deleteFile` drops the last file instead of the requested `id` | `post:delete` |
| `session-token-validity` | `server/auth.js` | `verifySession` accepts tokens whose `exp` has passed | `session-token-expires-at-exp` |

The red commands were:

```bash
node verify/check.mjs
node verify/session-check.mjs
```

A green run from the real project is saved in `.100x/must-not-break/properties.txt`.
