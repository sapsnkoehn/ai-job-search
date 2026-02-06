/**
 * Test script for AI Classification Service
 * Tests the two-stage classification flow with user job profile
 */

import { classificationService } from '../src/services/classification.service';
import type { UserPreferencesInput } from '../src/services/classification.service';

const testProfile: UserPreferencesInput = {
  desiredRole: 'AI Engineer',
  desiredTitles: ['AI Engineer', 'ML Engineer', 'LLM Developer', 'AI Architect'],
  skills: ['Python', 'PyTorch', 'LLMs', 'Claude', 'GPT', 'Machine Learning', 'NLP'],
  yearsExperience: 5,
  educationLevel: 'masters',
  preferredLocation: 'Dresden',
  remotePreference: 'hybrid',
  salaryExpectationMin: 80000,
  salaryExpectationMax: 120000,
  salaryCurrency: 'EUR',
  preferredCompanySizes: ['startup', 'mid'],
  employmentTypes: ['full-time'],
  careerGoals: 'Lead AI/ML projects, work with cutting-edge LLM technologies',
  dealBreakers: ['No remote work at all', 'Requires relocation to another country'],
  niceToHaves: ['Stock options', 'Conference budget', 'Learning budget'],
};

const testListing = {
  id: 'test-1',
  title: 'Senior AI Engineer - LLM Applications',
  company: 'TechStartup GmbH',
  description: `
    We are looking for a Senior AI Engineer to join our team building cutting-edge LLM applications.
    
    Requirements:
    - 5+ years of experience in ML/AI
    - Strong Python skills
    - Experience with LLMs (GPT, Claude, etc.)
    - PyTorch or TensorFlow experience
    
    We offer:
    - Hybrid work (2 days office in Dresden)
    - Competitive salary 90k-130k EUR
    - Stock options
    - Conference budget
  `,
  location: 'Dresden, Germany',
  salary: '90000-130000 EUR',
  isRemote: false,
  employmentType: 'full-time',
};

const testListingBadMatch = {
  id: 'test-2',
  title: 'Junior Frontend Developer',
  company: 'WebAgency Inc',
  description: `
    Looking for a Junior Frontend Developer to work on React projects.
    
    Requirements:
    - 1-2 years experience with React
    - HTML, CSS, JavaScript
    - No remote work - must be in Berlin office
    
    We offer:
    - Competitive salary 40k-50k EUR
    - Free coffee
  `,
  location: 'Berlin, Germany',
  salary: '40000-50000 EUR',
  isRemote: false,
  employmentType: 'full-time',
};

async function testClassification() {
  console.log('='.repeat(60));
  console.log('Testing AI Classification Service');
  console.log('='.repeat(60));

  // Check if service is available
  const isAvailable = classificationService.isAvailable();
  console.log(`\nOpenAI Service Available: ${isAvailable}`);

  if (!isAvailable) {
    console.log('\nWARNING: OpenAI API key not configured - using fallback keyword matching');
  }

  console.log('\n--- User Profile ---');
  console.log(`Desired Role: ${testProfile.desiredRole}`);
  console.log(`Skills: ${testProfile.skills?.join(', ')}`);
  console.log(`Location: ${testProfile.preferredLocation}`);
  console.log(`Remote Preference: ${testProfile.remotePreference}`);
  console.log(`Salary Range: ${testProfile.salaryCurrency} ${testProfile.salaryExpectationMin}-${testProfile.salaryExpectationMax}`);

  // Test 1: Good Match Listing
  console.log('\n' + '='.repeat(60));
  console.log('TEST 1: Good Match Listing');
  console.log('='.repeat(60));
  console.log(`Title: ${testListing.title}`);
  console.log(`Company: ${testListing.company}`);
  console.log(`Location: ${testListing.location}`);

  try {
    const startTime = Date.now();
    const result1 = await classificationService.classifyTwoStage(
      testListing,
      testProfile,
      { nanoThreshold: 0.5 }
    );
    const elapsed = Date.now() - startTime;

    console.log('\n--- Classification Result ---');
    console.log(`Stage: ${result1.stage}`);
    console.log(`Model Used: ${result1.modelUsed}`);
    console.log(`Nano Confidence: ${result1.nanoConfidence?.toFixed(2) ?? 'N/A'}`);
    console.log(`Relevance Score: ${result1.relevanceScore}/100`);
    console.log(`Match Reasons: ${result1.matchReasons.join('; ') || 'None'}`);
    console.log(`Concerns: ${result1.concerns.join('; ') || 'None'}`);
    console.log(`Suggested Tags: ${result1.suggestedTags.join(', ') || 'None'}`);
    console.log(`Summary: ${result1.summary}`);
    console.log(`Time: ${elapsed}ms`);
  } catch (error) {
    console.error('ERROR:', error);
  }

  // Test 2: Bad Match Listing
  console.log('\n' + '='.repeat(60));
  console.log('TEST 2: Bad Match Listing (should be filtered by nano or get low score)');
  console.log('='.repeat(60));
  console.log(`Title: ${testListingBadMatch.title}`);
  console.log(`Company: ${testListingBadMatch.company}`);
  console.log(`Location: ${testListingBadMatch.location}`);

  try {
    const startTime = Date.now();
    const result2 = await classificationService.classifyTwoStage(
      testListingBadMatch,
      testProfile,
      { nanoThreshold: 0.5 }
    );
    const elapsed = Date.now() - startTime;

    console.log('\n--- Classification Result ---');
    console.log(`Stage: ${result2.stage}`);
    console.log(`Model Used: ${result2.modelUsed}`);
    console.log(`Nano Confidence: ${result2.nanoConfidence?.toFixed(2) ?? 'N/A'}`);
    console.log(`Relevance Score: ${result2.relevanceScore}/100`);
    console.log(`Match Reasons: ${result2.matchReasons.join('; ') || 'None'}`);
    console.log(`Concerns: ${result2.concerns.join('; ') || 'None'}`);
    console.log(`Suggested Tags: ${result2.suggestedTags.join(', ') || 'None'}`);
    console.log(`Summary: ${result2.summary}`);
    console.log(`Time: ${elapsed}ms`);
  } catch (error) {
    console.error('ERROR:', error);
  }

  // Test 3: Quick (Nano) Classification Only
  console.log('\n' + '='.repeat(60));
  console.log('TEST 3: Quick (Nano) Classification Only');
  console.log('='.repeat(60));

  try {
    const startTime = Date.now();
    const quickResult = await classificationService.classifyQuick(testListing, testProfile);
    const elapsed = Date.now() - startTime;

    console.log('\n--- Quick Classification Result ---');
    console.log(`Relevant: ${quickResult.relevant}`);
    console.log(`Confidence: ${quickResult.confidence.toFixed(2)}`);
    console.log(`Reason: ${quickResult.quickReason}`);
    console.log(`Time: ${elapsed}ms`);
  } catch (error) {
    console.error('ERROR:', error);
  }

  // Test 4: Full Classification Only
  console.log('\n' + '='.repeat(60));
  console.log('TEST 4: Full Classification Only');
  console.log('='.repeat(60));

  try {
    const startTime = Date.now();
    const fullResult = await classificationService.classifyFull(testListing, testProfile);
    const elapsed = Date.now() - startTime;

    console.log('\n--- Full Classification Result ---');
    console.log(`Score: ${fullResult.score}/100`);
    console.log(`Match Reasons: ${fullResult.matchReasons.join('; ')}`);
    console.log(`Concerns: ${fullResult.concerns.join('; ') || 'None'}`);
    console.log(`Suggested Tags: ${fullResult.suggestedTags.join(', ')}`);
    console.log(`Summary: ${fullResult.summary}`);
    console.log(`Time: ${elapsed}ms`);
  } catch (error) {
    console.error('ERROR:', error);
  }

  console.log('\n' + '='.repeat(60));
  console.log('Classification Tests Complete');
  console.log('='.repeat(60));
}

testClassification().catch(console.error);
