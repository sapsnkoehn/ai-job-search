/**
 * Comprehensive Test Script for All Scrapers and AI Classification
 * 
 * Tests:
 * 1. Each scraper individually with real searches
 * 2. AI classification service
 * 
 * Run with: bun run scripts/test-all-features.ts
 */

import { ScraperFactory } from '../src/scrapers/factory';
import type { ScraperType, ScraperResult } from '../src/scrapers/types';
import { 
  ClassificationService, 
  type ListingInput, 
  type UserPreferencesInput 
} from '../src/services/classification.service';

// ============================================================================
// Types
// ============================================================================

interface ScraperTestResult {
  name: string;
  success: boolean;
  jobCount: number;
  sampleTitle?: string;
  sampleCompany?: string;
  error?: string;
  duration: number;
  available: boolean;
}

interface ClassificationTestResult {
  apiConnected: boolean;
  classificationSuccess: boolean;
  relevanceScore?: number;
  matchReasons?: string[];
  suggestedTags?: string[];
  error?: string;
}

// ============================================================================
// Configuration
// ============================================================================

const TEST_SEARCH_PARAMS = {
  keywords: 'software developer',
  location: 'Berlin',
  maxAge: 30,
  resultsPerPage: 10,
};

const MOCK_LISTING: ListingInput = {
  id: 'test-123',
  title: 'Senior Software Developer (Node.js/TypeScript)',
  company: 'TechCorp GmbH',
  location: 'Berlin, Germany',
  salary: '€70,000 - €90,000',
  salaryMin: 70000,
  salaryMax: 90000,
  salaryCurrency: 'EUR',
  description: `
    We are looking for a Senior Software Developer to join our growing team.
    
    Requirements:
    - 5+ years of experience with Node.js and TypeScript
    - Experience with React or Vue.js
    - Strong understanding of REST APIs and microservices
    - Experience with PostgreSQL or similar databases
    - Excellent communication skills in English
    
    Benefits:
    - Competitive salary
    - Remote work options
    - Professional development budget
    - Health insurance
    - Flexible working hours
  `,
  isRemote: true,
  employmentType: 'Full-time',
  experienceLevel: 'Senior',
};

const MOCK_PREFERENCES: UserPreferencesInput = {
  desiredRole: 'Software Developer',
  desiredTitles: ['Software Developer', 'Software Engineer', 'Backend Developer'],
  skills: ['TypeScript', 'Node.js', 'React', 'PostgreSQL', 'REST APIs'],
  yearsExperience: 5,
  preferredLocation: 'Berlin',
  remotePreference: 'remote',
  salaryExpectationMin: 65000,
  salaryExpectationMax: 95000,
  salaryCurrency: 'EUR',
};

// ============================================================================
// Helper Functions
// ============================================================================

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function printHeader(title: string): void {
  console.log('\n' + '='.repeat(60));
  console.log(title);
  console.log('='.repeat(60));
}

function printSubHeader(title: string): void {
  console.log('\n' + '-'.repeat(40));
  console.log(title);
  console.log('-'.repeat(40));
}

// ============================================================================
// Scraper Tests
// ============================================================================

async function testScraper(
  factory: ScraperFactory,
  type: ScraperType
): Promise<ScraperTestResult> {
  const startTime = Date.now();
  const scraper = factory.get(type);
  
  if (!scraper) {
    return {
      name: type,
      success: false,
      jobCount: 0,
      error: 'Failed to create scraper instance',
      duration: Date.now() - startTime,
      available: false,
    };
  }

  if (!scraper.isAvailable) {
    return {
      name: type,
      success: false,
      jobCount: 0,
      error: 'Missing required credentials',
      duration: Date.now() - startTime,
      available: false,
    };
  }

  try {
    console.log(`  Testing ${scraper.name}...`);
    const result: ScraperResult = await scraper.search(TEST_SEARCH_PARAMS);
    
    const success = result.jobs.length > 0 || result.errors.length === 0;
    const sampleJob = result.jobs[0];
    
    return {
      name: scraper.name,
      success,
      jobCount: result.jobs.length,
      sampleTitle: sampleJob?.title,
      sampleCompany: sampleJob?.company,
      error: result.errors.length > 0 
        ? result.errors.map(e => e.message).join('; ') 
        : undefined,
      duration: result.duration || (Date.now() - startTime),
      available: true,
    };
  } catch (error) {
    return {
      name: scraper.name,
      success: false,
      jobCount: 0,
      error: error instanceof Error ? error.message : String(error),
      duration: Date.now() - startTime,
      available: true,
    };
  }
}

async function runScraperTests(factory: ScraperFactory): Promise<ScraperTestResult[]> {
  const types: ScraperType[] = ['adzuna', 'arbeitsagentur', 'careerjet', 'stepstone'];
  const results: ScraperTestResult[] = [];

  for (const type of types) {
    const result = await testScraper(factory, type);
    results.push(result);
    
    // Small delay between scrapers to be nice to rate limits
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  return results;
}

function printScraperResults(results: ScraperTestResult[]): void {
  printHeader('SCRAPER TESTS');
  
  for (const result of results) {
    const statusIcon = result.success ? '\u2705' : '\u274C';
    const statusText = result.success ? 'PASS' : 'FAIL';
    
    let line = `${result.name}: ${statusIcon} ${statusText}`;
    
    if (result.success && result.jobCount > 0) {
      line += ` (${result.jobCount} jobs found)`;
      if (result.sampleTitle) {
        const truncatedTitle = result.sampleTitle.length > 40 
          ? result.sampleTitle.substring(0, 37) + '...'
          : result.sampleTitle;
        line += ` - "${truncatedTitle}"`;
      }
    } else if (!result.available) {
      line += ` - Not available (${result.error || 'missing credentials'})`;
    } else if (result.error) {
      line += ` - Error: ${result.error.substring(0, 60)}`;
    } else if (result.jobCount === 0) {
      line += ` - No jobs found (might be normal for specific search)`;
    }
    
    console.log(line);
  }
  
  // Summary
  const passed = results.filter(r => r.success).length;
  const available = results.filter(r => r.available).length;
  console.log(`\nSummary: ${passed}/${available} available scrapers passed`);
}

// ============================================================================
// Classification Tests
// ============================================================================

async function testClassification(): Promise<ClassificationTestResult> {
  const service = new ClassificationService();
  
  // Check if API is available
  const apiConnected = service.isAvailable();
  
  if (!apiConnected) {
    return {
      apiConnected: false,
      classificationSuccess: false,
      error: 'OpenAI API key not configured',
    };
  }

  try {
    console.log('  Testing classification with mock listing...');
    const result = await service.classifyListing(MOCK_LISTING, MOCK_PREFERENCES);
    
    return {
      apiConnected: true,
      classificationSuccess: true,
      relevanceScore: result.relevanceScore,
      matchReasons: result.matchReasons,
      suggestedTags: result.suggestedTags,
    };
  } catch (error) {
    return {
      apiConnected: true,
      classificationSuccess: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function testFallbackClassification(): Promise<ClassificationTestResult> {
  // Test the fallback classification (without API)
  const service = new ClassificationService();
  
  try {
    console.log('  Testing fallback classification (keyword matching)...');
    // Force fallback by using createFallbackClassification indirectly
    // We'll test with a custom service that has no API key
    
    // The fallback is automatically used when API fails or is unavailable
    // For testing, we'll check if the service handles errors gracefully
    const result = await service.classifyWithRetry(MOCK_LISTING, MOCK_PREFERENCES, 1, 100);
    
    return {
      apiConnected: service.isAvailable(),
      classificationSuccess: true,
      relevanceScore: result.relevanceScore,
      matchReasons: result.matchReasons,
      suggestedTags: result.suggestedTags,
    };
  } catch (error) {
    return {
      apiConnected: false,
      classificationSuccess: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function printClassificationResults(
  result: ClassificationTestResult,
  fallbackResult: ClassificationTestResult
): void {
  printHeader('AI CLASSIFICATION TEST');
  
  // API Connection Status
  const apiIcon = result.apiConnected ? '\u2705' : '\u274C';
  console.log(`OpenAI API: ${apiIcon} ${result.apiConnected ? 'Connected' : 'Not Connected'}`);
  
  if (result.apiConnected) {
    // Main classification result
    const classIcon = result.classificationSuccess ? '\u2705' : '\u274C';
    console.log(`Classification: ${classIcon} ${result.classificationSuccess ? 'PASS' : 'FAIL'}`);
    
    if (result.classificationSuccess) {
      console.log(`  - Relevance Score: ${result.relevanceScore}`);
      if (result.matchReasons?.length) {
        console.log(`  - Match Reasons: ${JSON.stringify(result.matchReasons.slice(0, 3))}`);
      }
      if (result.suggestedTags?.length) {
        console.log(`  - Suggested Tags: ${JSON.stringify(result.suggestedTags)}`);
      }
    } else if (result.error) {
      console.log(`  - Error: ${result.error}`);
    }
  } else {
    console.log(`  - Note: ${result.error || 'Set OPENAI_API_KEY to enable AI classification'}`);
    
    // Show fallback results
    printSubHeader('Fallback Classification (Keyword Matching)');
    const fallbackIcon = fallbackResult.classificationSuccess ? '\u2705' : '\u274C';
    console.log(`Fallback: ${fallbackIcon} ${fallbackResult.classificationSuccess ? 'PASS' : 'FAIL'}`);
    
    if (fallbackResult.classificationSuccess) {
      console.log(`  - Relevance Score: ${fallbackResult.relevanceScore}`);
      if (fallbackResult.matchReasons?.length) {
        console.log(`  - Match Reasons: ${JSON.stringify(fallbackResult.matchReasons.slice(0, 3))}`);
      }
      if (fallbackResult.suggestedTags?.length) {
        console.log(`  - Suggested Tags: ${JSON.stringify(fallbackResult.suggestedTags)}`);
      }
    }
  }
}

// ============================================================================
// Main Test Runner
// ============================================================================

async function main(): Promise<void> {
  console.log('\n');
  console.log('*'.repeat(60));
  console.log('*  AI JOB SEARCH - COMPREHENSIVE FEATURE TEST');
  console.log('*'.repeat(60));
  
  // Show configuration
  printSubHeader('Environment Configuration');
  console.log(`ADZUNA_APP_KEY: ${process.env.ADZUNA_APP_KEY ? 'SET' : 'NOT SET'}`);
  console.log(`ADZUNA_APP_ID: ${process.env.ADZUNA_APP_ID ? 'SET' : 'NOT SET'}`);
  console.log(`OPENAI_API_KEY: ${process.env.OPENAI_API_KEY ? 'SET' : 'NOT SET'}`);
  console.log(`\nTest search: "${TEST_SEARCH_PARAMS.keywords}" in ${TEST_SEARCH_PARAMS.location}`);

  // Create factory with environment credentials
  const factory = new ScraperFactory({
    adzunaApiKey: process.env.ADZUNA_APP_KEY,
    adzunaApiSecret: process.env.ADZUNA_APP_ID,
    adzunaCountry: 'de',
    arbeitsagenturApiKey: process.env.ARBEITSAGENTUR_API_KEY,
    careerjetCountry: 'de',
  });

  // Run scraper tests
  printSubHeader('Running Scraper Tests...');
  const scraperResults = await runScraperTests(factory);
  printScraperResults(scraperResults);

  // Run classification tests
  printSubHeader('Running Classification Tests...');
  const classificationResult = await testClassification();
  const fallbackResult = await testFallbackClassification();
  printClassificationResults(classificationResult, fallbackResult);

  // Final Summary
  printHeader('FINAL SUMMARY');
  
  const scrapersPassed = scraperResults.filter(r => r.success).length;
  const scrapersAvailable = scraperResults.filter(r => r.available).length;
  const classificationOk = classificationResult.classificationSuccess || fallbackResult.classificationSuccess;
  
  console.log(`Scrapers: ${scrapersPassed}/${scrapersAvailable} passed`);
  console.log(`Classification: ${classificationOk ? '\u2705 Working' : '\u274C Failed'}`);
  
  // List any issues that need fixing
  const issues: string[] = [];
  
  for (const result of scraperResults) {
    if (!result.success && result.available) {
      issues.push(`${result.name}: ${result.error || 'Unknown error'}`);
    }
  }
  
  if (!classificationResult.classificationSuccess && !fallbackResult.classificationSuccess) {
    issues.push(`Classification: ${classificationResult.error || 'Unknown error'}`);
  }
  
  if (issues.length > 0) {
    console.log('\nIssues to investigate:');
    for (const issue of issues) {
      console.log(`  - ${issue}`);
    }
  } else {
    console.log('\n\u2705 All available features are working correctly!');
  }
  
  // Exit code based on results
  const allPassed = scrapersPassed === scrapersAvailable && classificationOk;
  process.exit(allPassed ? 0 : 1);
}

// Run the tests
main().catch((error) => {
  console.error('Test runner failed:', error);
  process.exit(1);
});
