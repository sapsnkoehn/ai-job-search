/**
 * Test script to verify all scrapers are working correctly
 *
 * Run with: bun run scripts/test-scrapers.ts
 */

import { ScraperFactory } from '../src/scrapers/factory';
import type { ScraperType } from '../src/scrapers/types';

async function testScrapers() {
  console.log('='.repeat(60));
  console.log('SCRAPER AVAILABILITY TEST');
  console.log('='.repeat(60));
  console.log('');

  // Create factory with environment credentials
  const config = {
    adzunaApiKey: process.env.ADZUNA_APP_KEY,
    adzunaApiSecret: process.env.ADZUNA_APP_ID,
    adzunaCountry: 'de',
    arbeitsagenturApiKey: process.env.ARBEITSAGENTUR_API_KEY,
    careerjetCountry: 'de',
  };

  console.log('Configuration:');
  console.log('  - ADZUNA_APP_KEY:', config.adzunaApiKey ? 'SET' : 'NOT SET');
  console.log('  - ADZUNA_APP_ID:', config.adzunaApiSecret ? 'SET' : 'NOT SET');
  console.log(
    '  - ARBEITSAGENTUR_API_KEY:',
    config.arbeitsagenturApiKey ? 'SET (optional)' : 'NOT SET (optional)'
  );
  console.log('');

  const factory = new ScraperFactory(config);

  // Test each implemented scraper type
  const types: ScraperType[] = ['adzuna', 'arbeitsagentur', 'careerjet', 'stepstone'];

  console.log('Scraper Status:');
  console.log('-'.repeat(60));

  for (const type of types) {
    const scraper = factory.get(type);
    if (scraper) {
      const status = scraper.isAvailable ? '✓ AVAILABLE' : '✗ NOT AVAILABLE (missing credentials)';
      console.log(`  ${type.padEnd(15)} ${status}`);
    } else {
      console.log(`  ${type.padEnd(15)} ✗ FAILED TO CREATE`);
    }
  }

  console.log('');
  console.log('-'.repeat(60));

  // Test invalid types (should return null, not throw)
  console.log('Testing invalid type handling:');
  const invalidTypes = ['linkedin', 'indeed', 'glassdoor'];
  for (const type of invalidTypes) {
    const scraper = factory.get(type);
    if (scraper === null) {
      console.log(`  ${type.padEnd(15)} ✓ Correctly returned null`);
    } else {
      console.log(`  ${type.padEnd(15)} ✗ Should have returned null`);
    }
  }

  console.log('');
  console.log('='.repeat(60));
  console.log('EXPECTED RESULTS:');
  console.log('  - Adzuna: AVAILABLE only if ADZUNA_APP_KEY and ADZUNA_APP_ID are set');
  console.log('  - Arbeitsagentur: ALWAYS AVAILABLE (API key is optional)');
  console.log('  - Careerjet: ALWAYS AVAILABLE (no API key needed)');
  console.log('  - Stepstone: ALWAYS AVAILABLE (no API key needed)');
  console.log('='.repeat(60));
}

testScrapers().catch(console.error);
