# Holdings Notes and Sum Input Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Sum input (`a+b`) in the holdings field and one note per position, both covered by export/import.

**Architecture:** A pure `parseSum` in `validation.js`; notes live in `portfolio.notes` (`{ [etfId]: string }`), parallel to `portfolio.h`.

**Spec:** `docs/superpowers/specs/2026-12-29-holdings-notes-sum-design.md`

## Global Constraints
- No new dependencies, no build step, no `console.log`.
- Only the sum is stored; only the current note is stored.
- Do not commit: the working tree holds the user's uncommitted changes.

## Review Focus
- Incomplete terms (`800+`, `+`, `1++2`): error, old value kept.
- Thousands separators (`1.200,50`) and other text (`2*3`, `-5`, `1e3`): error.
- Float noise (`0.1+0.2`): stored as `0.3`.
- Note containing quotes or `<`: shown verbatim.
- Old export/localStorage without `notes`: loads with empty notes.

### Task 1: Sum input and notes

**Files:**
- Modify: `scripts/validation.js`, `scripts/holdingsPage.js`, `scripts/importExport.js`, `index.html` (table header)
- Test: `tests/e2e/holdings-page.spec.js`

**Interfaces:**
- Produces: `parseSum(input: string): number | null` (empty = 0, invalid = null, rounded to 8 decimals)

- [ ] **Step 1:** Add e2e tests for: `1200+800` -> `2000`; `12,5 + 3` -> `15.5`; `0.1+0.2` -> `0.3`; each Review Focus input; note persists over reload; export holds sum and note; import restores note; import without `notes` works.
- [ ] **Step 2:** `npx playwright test holdings-page` in `tests/`: new tests FAIL.
- [ ] **Step 3:** Implement `parseSum`; held input becomes `type="text"`; add column "Note" with `input[data-field="note"]`; empty note deletes the key; export and import `notes`.
- [ ] **Step 4:** `npx playwright test` in `tests/`: PASS (compare with baseline).
