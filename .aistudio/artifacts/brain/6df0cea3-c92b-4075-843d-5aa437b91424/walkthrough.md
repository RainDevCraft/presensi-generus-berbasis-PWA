# Security Summary

**Reviewed Files**: 12
**Issues Resolved**: 2

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Vulnerable Spreadsheet Dependency | `package.json`, `src/utils/excelGenerus.ts` | 1–293 | `xlsx` (`0.18.5`) had known Prototype Pollution and ReDoS advisories when parsing crafted spreadsheets. | High | Fixed | Removed `xlsx` and replaced it with `read-excel-file`, `write-excel-file`, a pure TypeScript CSV parser, and a 5 MB / 5,000-row upload limit. |
| Permissive Audit Log Insert Policy | `supabase/schema.sql`, `supabase/migration_v6_audit_log_rls.sql` | 650 | `logs_insert_actors` only checked read visibility on `attendances`, allowing read-only viewers to insert spoofed log entries via direct API calls. | Medium | Fixed | Restricted `logs_insert_actors` so only roles permitted to modify that event's attendance (`super_admin`, owning `admin_*`, or `pamong` while open) with matching `attendance_id`, `event_id`, and `generus_id` can insert logs. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Access Control & Roles | `supabase/schema.sql`, `supabase/migration_v5_super_admin_lock_and_sync_fix.sql` | PostgreSQL RLS enforces per-role and per-region access; Primary Super Admin is locked by database policies and triggers. |
| Authentication & Secrets | `src/context/AuthContext.tsx`, `src/lib/supabase.ts` | Google OAuth via Supabase Auth with server-side whitelist verification (`sync_my_profile`); only public anon key is used in browser. |
| Safe Rendering & Queries | `src/components/*` | Parameterized Supabase PostgREST queries and safe React text rendering with no raw HTML injection. |

## PoC Verification

### Crafted Spreadsheet Parsing & Oversized Upload
| Field | Value |
|---|---|
| Issue Type | Vulnerable Dependency & Unbounded File Upload |
| Impact | High |
| Affected File | `src/utils/excelGenerus.ts:198` |
| Test Scenario | Uploading a legacy `.xls` file, a >5 MB file, or a spreadsheet with >5,000 rows or `__proto__` header keys. |

#### How It Was Fixed
Removed `xlsx` (`0.18.5`) entirely and switched to `read-excel-file/browser` + `write-excel-file/browser` + a bounded CSV parser, enforcing a 5 MB size check, explicit `.xlsx`/`.csv` validation, and a 5,000-row limit.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User drops or selects a file in `GenerusManager` (`processExcelFile`) | Passed to `parseAndValidateGenerusExcel` |
| 2 | `excelGenerus.ts` checks `file.size > 5 MB` and rejects `.xls` or non-`.xlsx`/`.csv` files | Blocked before parsing |
| 3 | Valid `.xlsx` is read via `readSheet(file)` and checked against `MAX_IMPORT_ROWS` (`5000`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - The vulnerable `xlsx` dependency is no longer in `package.json` or the bundle, and uploaded files are bounded by size, format, and row count.

### Cross-Scope Audit Log Insertion
| Field | Value |
|---|---|
| Issue Type | Missing Role/Event-Ownership Check on Audit Log Insert |
| Impact | Medium |
| Affected File | `supabase/migration_v6_audit_log_rls.sql:21` |
| Test Scenario | An `admin_desa` (who has read-only access to their Desa's rows in a `daerah`-level event) calls `supabase.from('attendance_logs').insert(...)` directly for that `daerah` event. |

#### How It Was Fixed
Updated the `logs_insert_actors` RLS `with check` clause to join `attendances` with `events` and require the same role, region scope, and open-event rules as `attendances_update_scoped`, plus exact matching of `attendance_id`, `event_id`, and `generus_id`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Read-only `admin_desa` submits a direct PostgREST `INSERT` to `attendance_logs` referencing a `daerah` event | Request hits PostgreSQL RLS `logs_insert_actors` |
| 2 | `with check` joins `attendances a` and `events e` and evaluates caller role vs `e.level` (`'daerah'`) | Policy returns `false` (only `super_admin`, `admin_daerah`, or `pamong` Daerah while open match) |
| 3 | PostgreSQL rejects the statement | **Handled Safely** |

#### Conclusion
**Fix Verified** - Read-only observers can no longer insert fabricated audit log records into higher-level or closed events.
