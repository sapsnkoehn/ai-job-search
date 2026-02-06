/**
 * Job Scrapers Module
 * Export all scraper types, classes, and utilities
 */

// ============================================================================
// Type Exports
// ============================================================================

export type {
  ScraperConfig,
  JobListing,
  SalaryInfo,
  SalaryPeriod,
  ScraperResult,
  ScraperError,
  SearchParams,
  AggregatedResult,
  IScraper,
  ScraperType,
} from './types';

// ============================================================================
// Base Class
// ============================================================================

export { BaseScraper } from './base';

// ============================================================================
// Individual Scrapers
// ============================================================================

export { AdzunaScraper, createAdzunaScraper, defaultAdzunaConfig } from './adzuna';

export {
  ArbeitsagenturScraper,
  createArbeitsagenturScraper,
  defaultArbeitsagenturConfig,
} from './arbeitsagentur';

export {
  CareerjetScraper,
  createCareerjetScraper,
  defaultCareerjetConfig,
} from './careerjet';

export {
  StepStoneScraper,
  createStepStoneScraper,
  defaultStepStoneConfig,
} from './stepstone';

// ============================================================================
// Factory
// ============================================================================

export {
  ScraperFactory,
  createScraperFactory,
  type ScraperFactoryConfig,
} from './factory';

// ============================================================================
// Orchestrator
// ============================================================================

export {
  ScraperOrchestrator,
  createOrchestrator,
  type OrchestratorOptions,
} from './orchestrator';
