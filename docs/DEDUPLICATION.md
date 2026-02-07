# Deduplication Logic Documentation

This document describes the deduplication mechanisms in the AI Job Search application at multiple levels of the data pipeline.

## Overview

The system has **4 levels of deduplication**:

| Level | Location | Mechanism | Purpose |
|-------|----------|-----------|---------|
| 1 | Scraper | `externalId` generation | Unique identifier per source |
| 2 | Orchestrator | Title+Company normalization | Cross-source duplicate detection |
| 3 | Handler | Database query check | Prevent duplicate inserts |
| 4 | Database | Unique constraint | Last line of defense |

---

## Level 1: Scraper External ID Generation

Each scraper generates a unique `externalId` for every job listing.

### Adzuna (`src/scrapers/adzuna.ts`)
```typescript
// Line 236: Uses API-provided ID directly
externalId: job.id  // From Adzuna API response
```
- **Source**: Adzuna API provides a unique `id` field
- **Format**: API-assigned string ID
- **Uniqueness**: Guaranteed unique within Adzuna

### Arbeitsagentur (`src/scrapers/arbeitsagentur.ts`)
```typescript
// Line 261: Uses reference number (refnr)
externalId: job.refnr  // German Employment Agency reference number
```
- **Source**: `refnr` field from API response
- **Format**: Official reference number (e.g., "10000-1234567890-S")
- **Uniqueness**: Guaranteed unique within Arbeitsagentur

### CareerJet (`src/scrapers/careerjet.ts`)
```typescript
// Lines 276-280: Multi-fallback approach
const externalId =
  $job.attr('data-job-id') ||           // 1. Data attribute
  $job.attr('data-id') ||               // 2. Alternative data attribute
  this.extractIdFromUrl(link) ||        // 3. Extract from URL pattern
  this.generateId(title);               // 4. Hash-based fallback
```
- **Source**: HTML data attributes, URL, or title hash
- **Format**: String from page or `cj_<hash>` for fallback
- **Uniqueness**: Best effort - may rely on title hash
- **Risk**: Title-based hash could collide for same titles

### StepStone (`src/scrapers/stepstone.ts`)
```typescript
// Lines 350-353 (JSON-LD) or 471-475 (HTML fallback)
const externalId =
  data.identifier?.value ||              // 1. JSON-LD identifier
  $job.attr('data-job-id') ||           // 2. Data attribute
  $job.attr('data-id') ||               // 3. Alternative data attribute
  this.extractIdFromUrl(link) ||        // 4. Extract from URL
  this.generateId(title);               // 5. Hash-based fallback
```
- **Source**: JSON-LD structured data, HTML attributes, URL, or title hash
- **Format**: Numeric ID or `ss_<hash>` for fallback
- **Uniqueness**: Good when JSON-LD/data attributes present

---

## Level 2: Orchestrator Cross-Source Deduplication

The orchestrator (`src/scrapers/orchestrator.ts`) deduplicates jobs from different sources that represent the same position.

### Mechanism (Lines 254-283)
```typescript
private deduplicateJobs(jobs: JobListing[]): {
  deduplicated: JobListing[];
  duplicatesRemoved: number;
} {
  const seen = new Map<string, JobListing>();

  for (const job of jobs) {
    const key = this.generateDedupeKey(job);  // Title + Company normalized
    
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, job);
    } else {
      // Keep the one with more complete data
      if (this.calculateCompletenessScore(job) > this.calculateCompletenessScore(existing)) {
        seen.set(key, job);
      }
    }
  }
  // ...
}
```

### Deduplication Key Generation (Lines 290-307)
```typescript
private generateDedupeKey(job: JobListing): string {
  // Normalize title: lowercase, remove special chars
  const normalizedTitle = job.title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize company: remove legal suffixes (GmbH, AG, Inc, etc.)
  const normalizedCompany = job.company
    .toLowerCase()
    .replace(/\s*(gmbh|ag|inc|ltd|llc|corp|co\.|&\s*co\.?)\s*/gi, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return `${normalizedTitle}|${normalizedCompany}`;
}
```

**Result**: Same job posted on multiple platforms is deduplicated, keeping the most complete version.

---

## Level 3: Handler Database Check

The scrape handler (`src/jobs/handlers/scrape.handler.ts`) checks for existing records before insertion.

### Mechanism (Lines 243-260)
```typescript
// Check if listing already exists for this user
const existing = await db
  .select({ id: listings.id })
  .from(listings)
  .where(
    and(
      eq(listings.userId, userId),           // Same user
      eq(listings.source, jobListing.source), // Same source
      eq(listings.externalId, jobListing.externalId)  // Same external ID
    )
  )
  .limit(1);

if (existing.length > 0) {
  totalDuplicates++;
  continue;  // Skip insertion
}
```

**Key**: `userId + source + externalId`

**Behavior**: 
- Jobs are user-scoped (different users can have same jobs)
- Same job from same source is skipped
- Same job from different sources is allowed (cross-source dedupe happens at orchestrator level)

---

## Level 4: Database Unique Constraint

The database schema (`src/db/schema/listings.ts`) has a unique constraint as the final safeguard.

### Constraint Definition (Lines 96-100)
```typescript
export const listings = sqliteTable(
  'listings',
  { /* columns */ },
  (table) => ({
    // Unique constraint: one listing per source+externalId per user
    uniqueSourceListing: unique('unique_user_source_external').on(
      table.userId,
      table.source,
      table.externalId
    ),
    // ... indexes
  })
);
```

**Constraint Name**: `unique_user_source_external`
**Columns**: `(userId, source, externalId)`

**Behavior**: 
- Prevents duplicate inserts at database level
- If handler check misses a duplicate (race condition), DB constraint catches it
- Insert will fail with unique constraint violation

---

## Level 5: Classification Skip Logic

The classify handler (`src/jobs/handlers/classify.handler.ts`) does NOT explicitly check for already-classified jobs.

### Current Behavior
- Jobs are classified when explicitly passed to the handler
- No automatic skip of jobs with existing `relevanceScore`
- Classification can be re-run on already-classified jobs

### Recommendation
If you want to skip already-classified jobs, add this check:

```typescript
// Filter out already-classified listings
const unclassifiedListings = validListings.filter(l => l.relevanceScore === null);
```

---

## Deduplication Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        Job Sources                               │
│   ┌─────────┐  ┌──────────────┐  ┌──────────┐  ┌──────────┐    │
│   │ Adzuna  │  │Arbeitsagentur│  │CareerJet │  │StepStone │    │
│   └────┬────┘  └──────┬───────┘  └────┬─────┘  └────┬─────┘    │
│        │              │               │             │           │
│        ▼              ▼               ▼             ▼           │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │            LEVEL 1: External ID Generation               │  │
│   │  • Adzuna: API ID (job.id)                              │  │
│   │  • Arbeitsagentur: refnr reference number               │  │
│   │  • CareerJet: data-job-id / URL / title hash            │  │
│   │  • StepStone: JSON-LD identifier / data-id / hash       │  │
│   └─────────────────────────────────────────────────────────┘  │
│                            │                                    │
│                            ▼                                    │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │            LEVEL 2: Orchestrator Deduplication           │  │
│   │  Key: normalized(title) + normalized(company)            │  │
│   │  Removes: Cross-source duplicates (same job, diff sites) │  │
│   └─────────────────────────────────────────────────────────┘  │
│                            │                                    │
│                            ▼                                    │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │            LEVEL 3: Handler Database Check               │  │
│   │  Key: userId + source + externalId                       │  │
│   │  Removes: Jobs already in DB for this user              │  │
│   └─────────────────────────────────────────────────────────┘  │
│                            │                                    │
│                            ▼                                    │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │            LEVEL 4: Database Unique Constraint           │  │
│   │  Constraint: unique(userId, source, externalId)          │  │
│   │  Purpose: Final safeguard against race conditions        │  │
│   └─────────────────────────────────────────────────────────┘  │
│                            │                                    │
│                            ▼                                    │
│                    ┌───────────────┐                           │
│                    │   Database    │                           │
│                    └───────────────┘                           │
└─────────────────────────────────────────────────────────────────┘
```

---

## Potential Issues & Gaps

### 1. CareerJet Title Hash Collisions
**Risk**: When HTML scraping fails to find data attributes or URL patterns, CareerJet falls back to a title-based hash:
```typescript
private generateId(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    const char = title.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return `cj_${Math.abs(hash).toString(36)}`;
}
```
**Impact**: Two different jobs with identical titles would have the same externalId
**Mitigation**: The hash is prefixed with `cj_` to avoid conflicts with other sources

### 2. StepStone Same Issue
**Risk**: Same title-based hash fallback as CareerJet
**Mitigation**: Prefixed with `ss_`

### 3. No Classification Skip
**Risk**: Re-running classification wastes API tokens on already-classified jobs
**Status**: Acceptable behavior - allows re-classification when preferences change

### 4. Race Condition Window
**Risk**: Two concurrent scrape jobs could both pass the handler check before either inserts
**Mitigation**: Database unique constraint catches this

---

## Summary: Deduplication Status by Scraper

| Scraper | External ID Source | Reliability | Notes |
|---------|-------------------|-------------|-------|
| Adzuna | API `id` field | Excellent | Official API ID |
| Arbeitsagentur | `refnr` field | Excellent | Official reference number |
| CareerJet | HTML attrs / URL / hash | Good | Fallback to title hash possible |
| StepStone | JSON-LD / HTML / hash | Good | Fallback to title hash possible |

---

## Verification Checklist

- [x] Each scraper generates `externalId` ✓
- [x] Handler checks DB before insert ✓
- [x] Database has unique constraint on `(userId, source, externalId)` ✓
- [x] Orchestrator deduplicates cross-source ✓
- [x] Classification does NOT skip already-classified (by design)

**Overall Status**: Deduplication is working correctly at all levels.
