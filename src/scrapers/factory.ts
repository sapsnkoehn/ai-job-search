/**
 * Scraper Factory
 * Factory pattern for creating scraper instances
 */

import { AdzunaScraper, createAdzunaScraper } from './adzuna';
import { ArbeitsagenturScraper, createArbeitsagenturScraper } from './arbeitsagentur';
import { CareerjetScraper, createCareerjetScraper } from './careerjet';
import { StepStoneScraper, createStepStoneScraper } from './stepstone';
import type { IScraper, ScraperConfig, ScraperType } from './types';

/**
 * Configuration for creating scrapers
 */
export interface ScraperFactoryConfig {
  // Adzuna
  adzunaApiKey?: string;
  adzunaApiSecret?: string;
  adzunaCountry?: string;

  // Arbeitsagentur
  arbeitsagenturApiKey?: string;

  // Careerjet
  careerjetCountry?: string;

  // Custom configs per scraper
  customConfigs?: Partial<Record<ScraperType, Partial<ScraperConfig>>>;
}

/**
 * Factory class for creating scraper instances
 */
export class ScraperFactory {
  private config: ScraperFactoryConfig;
  private cache: Map<ScraperType, IScraper> = new Map();

  /** Valid scraper types */
  private static readonly VALID_TYPES: readonly ScraperType[] = [
    'adzuna',
    'arbeitsagentur',
    'careerjet',
    'stepstone',
  ];

  constructor(config: ScraperFactoryConfig = {}) {
    this.config = config;
  }

  /**
   * Check if a type is a valid scraper type
   */
  static isValidType(type: string): type is ScraperType {
    return ScraperFactory.VALID_TYPES.includes(type as ScraperType);
  }

  /**
   * Get a scraper by type
   * Caches instances for reuse
   * Returns null for invalid types (graceful handling)
   */
  get(type: ScraperType): IScraper;
  get(type: string): IScraper | null;
  get(type: string): IScraper | null {
    // Validate type - return null for invalid types (graceful handling)
    if (!ScraperFactory.isValidType(type)) {
      console.warn(
        `[ScraperFactory] Invalid scraper type: ${type}. Valid types are: ${ScraperFactory.VALID_TYPES.join(', ')}`
      );
      return null;
    }

    // Check cache first
    const cached = this.cache.get(type);
    if (cached) return cached;

    // Create new instance
    const scraper = this.create(type);
    this.cache.set(type, scraper);
    return scraper;
  }

  /**
   * Create a new scraper instance
   */
  create(type: ScraperType): IScraper {
    const customConfig = this.config.customConfigs?.[type];

    switch (type) {
      case 'adzuna':
        return new AdzunaScraper(
          {
            apiKey: this.config.adzunaApiKey,
            apiSecret: this.config.adzunaApiSecret,
            ...customConfig,
          },
          this.config.adzunaCountry || 'de'
        );

      case 'arbeitsagentur':
        return new ArbeitsagenturScraper({
          apiKey: this.config.arbeitsagenturApiKey,
          ...customConfig,
        });

      case 'careerjet':
        return new CareerjetScraper({
          baseUrl: this.getCareerjetUrl(this.config.careerjetCountry || 'de'),
          ...customConfig,
        });

      case 'stepstone':
        return new StepStoneScraper(customConfig);

      default: {
        // TypeScript exhaustive check
        const _exhaustive: never = type;
        throw new Error(`Unknown scraper type: ${_exhaustive}`);
      }
    }
  }

  /**
   * Get all available scrapers
   */
  getAllAvailable(): IScraper[] {
    const types: ScraperType[] = ['adzuna', 'arbeitsagentur', 'careerjet', 'stepstone'];
    return types.map((type) => this.get(type)).filter((scraper) => scraper.isAvailable);
  }

  /**
   * Get all scrapers (including unavailable)
   */
  getAll(): IScraper[] {
    const types: ScraperType[] = ['adzuna', 'arbeitsagentur', 'careerjet', 'stepstone'];
    return types.map((type) => this.get(type));
  }

  /**
   * Check which scrapers are available
   */
  getAvailability(): Record<ScraperType, boolean> {
    return {
      adzuna: this.get('adzuna').isAvailable,
      arbeitsagentur: this.get('arbeitsagentur').isAvailable,
      careerjet: this.get('careerjet').isAvailable,
      stepstone: this.get('stepstone').isAvailable,
    };
  }

  /**
   * Clear the scraper cache
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Get Careerjet URL for country
   */
  private getCareerjetUrl(country: string): string {
    const domainMap: Record<string, string> = {
      de: 'https://www.careerjet.de/stellenangebote',
      at: 'https://www.careerjet.at/stellenangebote',
      ch: 'https://www.careerjet.ch/stellenangebote',
      us: 'https://www.careerjet.com/jobs',
      uk: 'https://www.careerjet.co.uk/jobs',
      gb: 'https://www.careerjet.co.uk/jobs',
    };

    return domainMap[country] || domainMap.de;
  }
}

/**
 * Create a default factory with environment configuration
 */
export function createScraperFactory(config?: ScraperFactoryConfig): ScraperFactory {
  return new ScraperFactory(config);
}

/**
 * Convenience exports for individual scraper creation
 */
export {
  createAdzunaScraper,
  createArbeitsagenturScraper,
  createCareerjetScraper,
  createStepStoneScraper,
};
