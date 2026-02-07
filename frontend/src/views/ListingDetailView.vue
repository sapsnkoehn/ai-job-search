<script setup lang="ts">
import {
  type ClassificationPromptsResponse,
  type DebugReclassifyResponse,
  type DebugScrapeResponse,
  debugReclassifyListing,
  debugScrapeListing,
  getClassificationPrompts,
} from '@/api/listings';
import AppHeader from '@/components/layout/AppHeader.vue';
import { useListingsStore } from '@/stores/listings';
import type { ListingStatus } from '@/types';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Dropdown from 'primevue/dropdown';
import Panel from 'primevue/panel';
import TabPanel from 'primevue/tabpanel';
import TabView from 'primevue/tabview';
import Tag from 'primevue/tag';
import Textarea from 'primevue/textarea';
import { useConfirm } from 'primevue/useconfirm';
import { useToast } from 'primevue/usetoast';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const router = useRouter();
const route = useRoute();
const toast = useToast();
const confirm = useConfirm();
const listingsStore = useListingsStore();

const notes = ref('');
const isEditingNotes = ref(false);
const isUpdatingStatus = ref(false);
const isSavingNotes = ref(false);
const isReclassifying = ref(false);

// Debug scrape state
const isLoadingDebug = ref(false);
const debugData = ref<DebugScrapeResponse['debug'] | null>(null);
const debugError = ref<string | null>(null);
const updateOnFetch = ref(false);

// AI Classification debug state
const isLoadingAiPrompts = ref(false);
const aiPromptsData = ref<ClassificationPromptsResponse | null>(null);
const aiPromptsError = ref<string | null>(null);
const isRunningAiDebug = ref(false);
const aiDebugResult = ref<DebugReclassifyResponse['debug'] | null>(null);
const aiDebugError = ref<string | null>(null);

const statusOptions = [
  { label: 'New', value: 'new' },
  { label: 'Viewed', value: 'viewed' },
  { label: 'Applied', value: 'applied' },
  { label: 'Interviewing', value: 'interviewing' },
  { label: 'Offered', value: 'offered' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Withdrawn', value: 'withdrawn' },
];

const listing = computed(() => listingsStore.currentListing);

/**
 * Sanitize HTML content to prevent XSS attacks
 * Uses a whitelist approach for allowed tags and attributes
 * Prefers fullText (complete description) over description (snippet)
 */
const sanitizedDescription = computed(() => {
  // Prefer fullText (complete job description) over description (snippet)
  const rawDescription = listing.value?.fullText || listing.value?.description;
  if (!rawDescription) return 'No description available.';

  const description = rawDescription;

  // Create a temporary DOM element to parse HTML safely
  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = description;

  // Whitelist of allowed tags
  const allowedTags = new Set([
    'p',
    'br',
    'b',
    'i',
    'strong',
    'em',
    'u',
    'ul',
    'ol',
    'li',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'span',
    'div',
    'a',
  ]);

  // Whitelist of allowed attributes per tag
  const allowedAttributes: Record<string, Set<string>> = {
    a: new Set(['href', 'title']),
    '*': new Set(['class']),
  };

  // Recursively sanitize nodes
  function sanitizeNode(node: Node): void {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as Element;
      const tagName = element.tagName.toLowerCase();

      // Remove disallowed tags entirely
      if (!allowedTags.has(tagName)) {
        // Keep text content but remove the tag
        const textContent = element.textContent || '';
        element.replaceWith(document.createTextNode(textContent));
        return;
      }

      // Remove disallowed attributes
      const attrsToRemove: string[] = [];
      for (const attr of Array.from(element.attributes)) {
        const attrName = attr.name.toLowerCase();
        const tagAllowed = allowedAttributes[tagName] || new Set();
        const globalAllowed = allowedAttributes['*'] || new Set();

        // Block all event handlers and dangerous attributes
        if (
          attrName.startsWith('on') ||
          attrName === 'style' ||
          attrName === 'srcset' ||
          attrName === 'formaction'
        ) {
          attrsToRemove.push(attr.name);
          continue;
        }

        // Check if attribute is allowed
        if (!tagAllowed.has(attrName) && !globalAllowed.has(attrName)) {
          attrsToRemove.push(attr.name);
          continue;
        }

        // Sanitize href attributes to prevent javascript: URLs
        if (attrName === 'href') {
          const href = attr.value.toLowerCase().trim();
          if (
            href.startsWith('javascript:') ||
            href.startsWith('data:') ||
            href.startsWith('vbscript:')
          ) {
            attrsToRemove.push(attr.name);
          }
        }
      }

      // Remove collected attributes
      attrsToRemove.forEach((attr) => element.removeAttribute(attr));

      // Recursively sanitize children
      Array.from(element.childNodes).forEach(sanitizeNode);
    }
  }

  // Sanitize all nodes
  Array.from(tempDiv.childNodes).forEach(sanitizeNode);

  return tempDiv.innerHTML || 'No description available.';
});

onMounted(async () => {
  const id = route.params.id as string;
  await listingsStore.fetchListing(id);
  if (listing.value) {
    notes.value = listing.value.notes || '';
  }
});

function getStatusSeverity(
  status: ListingStatus
): 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast' {
  const severities: Record<
    ListingStatus,
    'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast'
  > = {
    new: 'info',
    viewed: 'secondary',
    saved: 'secondary',
    applied: 'success',
    rejected: 'danger',
    archived: 'secondary',
  };
  return severities[status] || 'secondary';
}

async function handleStatusChange(newStatus: ListingStatus) {
  if (!listing.value) return;

  isUpdatingStatus.value = true;
  const success = await listingsStore.updateListing(listing.value.id, { status: newStatus });
  isUpdatingStatus.value = false;

  if (success) {
    toast.add({
      severity: 'success',
      summary: 'Updated',
      detail: 'Status updated successfully',
      life: 3000,
    });
  } else {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: 'Failed to update status',
      life: 3000,
    });
  }
}

async function saveNotes() {
  if (!listing.value) return;

  isSavingNotes.value = true;
  const success = await listingsStore.updateListing(listing.value.id, { notes: notes.value });
  isSavingNotes.value = false;

  if (success) {
    isEditingNotes.value = false;
    toast.add({
      severity: 'success',
      summary: 'Saved',
      detail: 'Notes saved successfully',
      life: 3000,
    });
  } else {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: 'Failed to save notes',
      life: 3000,
    });
  }
}

function openOriginalUrl() {
  if (listing.value?.url) {
    window.open(listing.value.url, '_blank');
  }
}

async function handleReclassify() {
  if (!listing.value) return;

  isReclassifying.value = true;
  const result = await listingsStore.reclassifyListing(listing.value.id);
  isReclassifying.value = false;

  if (result) {
    toast.add({
      severity: 'success',
      summary: 'Reclassified',
      detail: `New match score: ${result.classification.score}%`,
      life: 3000,
    });
  } else {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: 'Failed to reclassify listing',
      life: 3000,
    });
  }
}

function handleDelete() {
  if (!listing.value) return;

  confirm.require({
    message: 'Are you sure you want to delete this listing?',
    header: 'Confirm Delete',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    accept: async () => {
      if (!listing.value) return;
      const success = await listingsStore.deleteListing(listing.value.id);

      if (success) {
        toast.add({
          severity: 'success',
          summary: 'Deleted',
          detail: 'Listing deleted successfully',
          life: 3000,
        });
        router.push('/listings');
      } else {
        toast.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to delete listing',
          life: 3000,
        });
      }
    },
  });
}

function onStatusDropdownChange(e: { value: ListingStatus }) {
  handleStatusChange(e.value);
}

function goBack() {
  router.push('/listings');
}

async function retryLoad() {
  const id = route.params.id as string;
  await listingsStore.fetchListing(id);
  if (listing.value) {
    notes.value = listing.value.notes || '';
  }
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

// Debug scrape functions
async function fetchDebugData() {
  if (!listing.value) return;

  isLoadingDebug.value = true;
  debugError.value = null;

  try {
    const response = await debugScrapeListing(listing.value.id, { update: updateOnFetch.value });
    debugData.value = response.debug;

    // If update was successful, refresh the listing to show updated data
    if (response.debug.updated) {
      toast.add({
        severity: 'success',
        summary: 'Listing Updated',
        detail: 'Listing has been updated with fresh scraped data',
        life: 3000,
      });
      await listingsStore.fetchListing(listing.value.id);
    }
  } catch (error) {
    debugError.value = error instanceof Error ? error.message : 'Failed to fetch debug data';
    console.error('[ListingDetail] Debug scrape failed:', error);
  } finally {
    isLoadingDebug.value = false;
  }
}

function clearDebugData() {
  debugData.value = null;
  debugError.value = null;
  updateOnFetch.value = false;
}

// AI Classification debug functions
async function fetchAiPrompts() {
  if (!listing.value) return;

  isLoadingAiPrompts.value = true;
  aiPromptsError.value = null;

  try {
    const response = await getClassificationPrompts(listing.value.id);
    aiPromptsData.value = response;
  } catch (error) {
    aiPromptsError.value = error instanceof Error ? error.message : 'Failed to fetch prompts';
    console.error('[ListingDetail] AI prompts fetch failed:', error);
  } finally {
    isLoadingAiPrompts.value = false;
  }
}

async function runAiDebugClassification() {
  if (!listing.value) return;

  isRunningAiDebug.value = true;
  aiDebugError.value = null;

  try {
    const response = await debugReclassifyListing(listing.value.id);
    aiDebugResult.value = response.debug;

    // Refresh the listing to show updated score
    await listingsStore.fetchListing(listing.value.id);

    toast.add({
      severity: 'success',
      summary: 'Classification Complete',
      detail: `New score: ${response.debug.parsed.relevanceScore}% (${response.debug.totalTimeMs}ms)`,
      life: 5000,
    });
  } catch (error) {
    aiDebugError.value = error instanceof Error ? error.message : 'Failed to run classification';
    console.error('[ListingDetail] AI debug classification failed:', error);
  } finally {
    isRunningAiDebug.value = false;
  }
}

function clearAiDebugData() {
  aiPromptsData.value = null;
  aiPromptsError.value = null;
  aiDebugResult.value = null;
  aiDebugError.value = null;
}

function getScoreClass(score: number): string {
  if (score >= 70) return 'score-high';
  if (score >= 50) return 'score-medium';
  return 'score-low';
}

function getScoreLabel(score: number): string {
  if (score >= 80) return 'Excellent Match';
  if (score >= 70) return 'Strong Match';
  if (score >= 50) return 'Potential Match';
  if (score >= 30) return 'Weak Match';
  return 'Low Match';
}
</script>

<template>
  <div class="detail-layout">
    <AppHeader />
    
    <main class="detail-content">
      <div class="detail-container">
        <!-- Loading State -->
        <div v-if="listingsStore.loading" class="loading-state">
          <i class="pi pi-spin pi-spinner"></i>
          <span>Loading listing...</span>
        </div>

        <!-- Error State -->
        <div v-else-if="listingsStore.error && !listing" class="error-state">
          <i class="pi pi-exclamation-triangle"></i>
          <h2>Error Loading Listing</h2>
          <p>{{ listingsStore.error }}</p>
          <div class="error-actions">
            <Button label="Retry" icon="pi pi-refresh" @click="retryLoad" />
            <Button label="Back to Listings" icon="pi pi-arrow-left" severity="secondary" @click="goBack" />
          </div>
        </div>

        <!-- Not Found State -->
        <div v-else-if="!listing" class="not-found-state">
          <i class="pi pi-exclamation-circle"></i>
          <h2>Listing Not Found</h2>
          <p>The listing you're looking for doesn't exist or has been removed.</p>
          <Button label="Back to Listings" icon="pi pi-arrow-left" @click="goBack" />
        </div>

        <!-- Listing Detail -->
        <template v-else>
          <!-- Back Button & Actions -->
          <div class="detail-header">
            <Button
              label="Back to Listings"
              icon="pi pi-arrow-left"
              text
              @click="goBack"
            />
            <div class="header-actions">
              <Button
                label="Open Original"
                icon="pi pi-external-link"
                outlined
                @click="openOriginalUrl"
                :disabled="!listing.url"
              />
              <Button
                label="Delete"
                icon="pi pi-trash"
                severity="danger"
                outlined
                @click="handleDelete"
              />
            </div>
          </div>

          <!-- Main Content -->
          <div class="detail-grid">
            <!-- Left Column: Main Info -->
            <div class="main-column">
              <Card class="info-card">
                <template #content>
                  <div class="listing-header">
                    <div class="title-section">
                      <h1>{{ listing.title }}</h1>
                      <p class="company">{{ listing.company }}</p>
                    </div>
                    <Tag 
                      :value="listing.status" 
                      :severity="getStatusSeverity(listing.status)"
                      class="status-tag"
                    />
                  </div>

                  <div class="meta-grid">
                    <div class="meta-item" v-if="listing.location">
                      <i class="pi pi-map-marker"></i>
                      <div class="meta-content">
                        <span class="meta-label">Location</span>
                        <span class="meta-value">{{ listing.location }}</span>
                      </div>
                    </div>
                    <div class="meta-item" v-if="listing.salary">
                      <i class="pi pi-dollar"></i>
                      <div class="meta-content">
                        <span class="meta-label">Salary</span>
                        <span class="meta-value">{{ listing.salary }}</span>
                      </div>
                    </div>
                    <div class="meta-item" v-if="listing.employmentType">
                      <i class="pi pi-briefcase"></i>
                      <div class="meta-content">
                        <span class="meta-label">Job Type</span>
                        <span class="meta-value">{{ listing.employmentType }}</span>
                      </div>
                    </div>
                    <div class="meta-item">
                      <i class="pi pi-globe"></i>
                      <div class="meta-content">
                        <span class="meta-label">Remote</span>
                        <span class="meta-value">{{ listing.isRemote ? 'Yes' : 'No' }}</span>
                      </div>
                    </div>
                    <div class="meta-item">
                      <i class="pi pi-link"></i>
                      <div class="meta-content">
                        <span class="meta-label">Source</span>
                        <span class="meta-value capitalize">{{ listing.source }}</span>
                      </div>
                    </div>
                    <div class="meta-item" v-if="listing.experienceLevel">
                      <i class="pi pi-chart-bar"></i>
                      <div class="meta-content">
                        <span class="meta-label">Experience Level</span>
                        <span class="meta-value capitalize">{{ listing.experienceLevel }}</span>
                      </div>
                    </div>
                  </div>
                </template>
              </Card>

              <!-- AI Match Analysis Card (Prominent) -->
              <Card v-if="listing.relevanceScore !== null" class="ai-analysis-card">
                <template #title>
                  <div class="card-title ai-card-title">
                    <i class="pi pi-sparkles"></i>
                    <span>AI Match Analysis</span>
                    <Button
                      :label="isReclassifying ? 'Reclassifying...' : 'Reclassify'"
                      icon="pi pi-sync"
                      size="small"
                      outlined
                      :loading="isReclassifying"
                      :disabled="isReclassifying"
                      @click="handleReclassify"
                      class="reclassify-btn"
                    />
                  </div>
                </template>
                <template #content>
                  <!-- Score Section -->
                  <div class="ai-score-section">
                    <div class="score-display">
                      <div class="score-badge" :class="getScoreClass(listing.relevanceScore)">
                        {{ Math.round(listing.relevanceScore) }}
                      </div>
                      <div class="score-details">
                        <span class="score-label-text">{{ getScoreLabel(listing.relevanceScore) }}</span>
                        <span class="score-out-of">out of 100</span>
                      </div>
                    </div>
                    <div class="score-bar-container">
                      <div class="score-bar" :class="getScoreClass(listing.relevanceScore)" :style="{ width: `${listing.relevanceScore}%` }"></div>
                    </div>
                  </div>

                  <!-- AI Summary -->
                  <div v-if="listing.aiSummary" class="ai-summary-section">
                    <h4 class="section-heading">
                      <i class="pi pi-file-edit"></i>
                      AI Summary
                    </h4>
                    <p class="ai-summary-text">{{ listing.aiSummary }}</p>
                  </div>

                  <!-- Match Reasons -->
                  <div v-if="listing.matchReasons?.length" class="match-reasons-section">
                    <h4 class="section-heading match-heading">
                      <i class="pi pi-check-circle"></i>
                      Why This Matches Your Profile
                    </h4>
                    <ul class="reasons-list">
                      <li v-for="reason in listing.matchReasons" :key="reason">
                        <i class="pi pi-check"></i>
                        <span>{{ reason }}</span>
                      </li>
                    </ul>
                  </div>

                  <!-- Concerns -->
                  <div v-if="listing.concerns?.length" class="concerns-section">
                    <h4 class="section-heading concerns-heading">
                      <i class="pi pi-exclamation-triangle"></i>
                      Potential Concerns
                    </h4>
                    <ul class="concerns-list">
                      <li v-for="concern in listing.concerns" :key="concern">
                        <i class="pi pi-info-circle"></i>
                        <span>{{ concern }}</span>
                      </li>
                    </ul>
                  </div>

                  <!-- No Analysis Yet -->
                  <div v-if="!listing.aiSummary && !listing.matchReasons?.length" class="no-analysis">
                    <p>No detailed analysis available yet. Click "Reclassify" to generate AI insights.</p>
                  </div>
                </template>
              </Card>

              <!-- No Score Yet Card -->
              <Card v-else class="ai-analysis-card no-score-card">
                <template #content>
                  <div class="no-score-content">
                    <i class="pi pi-sparkles"></i>
                    <h3>No AI Analysis Yet</h3>
                    <p>This listing hasn't been analyzed by AI yet.</p>
                    <Button
                      label="Run AI Analysis"
                      icon="pi pi-sparkles"
                      :loading="isReclassifying"
                      :disabled="isReclassifying"
                      @click="handleReclassify"
                    />
                  </div>
                </template>
              </Card>

              <!-- Description -->
              <Card class="description-card">
                <template #title>
                  <div class="card-title">
                    <i class="pi pi-file-edit"></i>
                    <span>Job Description</span>
                  </div>
                </template>
                <template #content>
                  <div class="description-content" v-html="sanitizedDescription"></div>
                </template>
              </Card>
            </div>

            <!-- Right Column: Actions & Notes -->
            <div class="side-column">
              <!-- Status Update -->
              <Card class="action-card">
                <template #title>
                  <div class="card-title">
                    <i class="pi pi-tag"></i>
                    <span>Update Status</span>
                  </div>
                </template>
                <template #content>
                  <Dropdown
                    :modelValue="listing.status"
                    :options="statusOptions"
                    optionLabel="label"
                    optionValue="value"
                    class="status-dropdown"
                    :loading="isUpdatingStatus"
                    :disabled="isUpdatingStatus"
                    @change="onStatusDropdownChange"
                  />
                </template>
              </Card>

              <!-- Notes -->
              <Card class="notes-card">
                <template #title>
                  <div class="card-title-row">
                    <div class="card-title">
                      <i class="pi pi-pencil"></i>
                      <span>Notes</span>
                    </div>
                    <Button
                      v-if="!isEditingNotes"
                      icon="pi pi-pencil"
                      text
                      size="small"
                      @click="isEditingNotes = true"
                    />
                  </div>
                </template>
                <template #content>
                  <div v-if="isEditingNotes" class="notes-edit">
                    <Textarea
                      v-model="notes"
                      rows="5"
                      class="notes-textarea"
                      placeholder="Add your notes here..."
                    />
                    <div class="notes-actions">
                      <Button
                        label="Cancel"
                        text
                        size="small"
                        :disabled="isSavingNotes"
                        @click="isEditingNotes = false; notes = listing.notes || ''"
                      />
                      <Button
                        label="Save"
                        icon="pi pi-check"
                        size="small"
                        :loading="isSavingNotes"
                        @click="saveNotes"
                      />
                    </div>
                  </div>
                  <div v-else class="notes-display">
                    <p v-if="listing.notes">{{ listing.notes }}</p>
                    <p v-else class="no-notes">No notes added yet.</p>
                  </div>
                </template>
              </Card>

              <!-- Dates -->
              <Card class="dates-card">
                <template #title>
                  <div class="card-title">
                    <i class="pi pi-calendar"></i>
                    <span>Timeline</span>
                  </div>
                </template>
                <template #content>
                  <div class="dates-list">
                    <div class="date-item">
                      <span class="date-label">Added</span>
                      <span class="date-value">{{ formatDate(listing.createdAt) }}</span>
                    </div>
                    <div class="date-item" v-if="listing.postedAt">
                      <span class="date-label">Posted</span>
                      <span class="date-value">{{ formatDate(listing.postedAt) }}</span>
                    </div>
                    <div class="date-item">
                      <span class="date-label">Last Updated</span>
                      <span class="date-value">{{ formatDate(listing.updatedAt) }}</span>
                    </div>
                  </div>
                </template>
              </Card>
            </div>
          </div>

          <!-- Debug Section (Expandable) -->
          <Panel header="Debug Panel" toggleable collapsed class="debug-panel">
            <template #header>
              <div class="debug-header">
                <i class="pi pi-code"></i>
                <span>Debug Panel</span>
                <Tag value="Developer" severity="warn" class="debug-tag" />
              </div>
            </template>
            
            <TabView class="debug-tabs">
              <!-- Scraper Debug Tab -->
              <TabPanel value="scraper" header="Scraper Debug">
                <div class="debug-content">
                  <div class="debug-actions">
                    <Button 
                      label="Fetch Raw Data" 
                      icon="pi pi-download" 
                      @click="fetchDebugData"
                      :loading="isLoadingDebug"
                      severity="secondary"
                      outlined
                    />
                    <div class="update-option">
                      <Checkbox 
                        v-model="updateOnFetch" 
                        inputId="updateOnFetch"
                        :binary="true"
                      />
                      <label for="updateOnFetch">Update listing with fresh data</label>
                    </div>
                    <Button 
                      v-if="debugData"
                      label="Clear" 
                      icon="pi pi-times" 
                      @click="clearDebugData"
                      severity="secondary"
                      text
                    />
                  </div>

                  <div class="debug-info">
                    <i class="pi pi-info-circle"></i>
                    <span>Fetches this specific job's detail page from {{ listing.source }}. When "Update listing" is checked, the stored data will be refreshed with the newly scraped data.</span>
                  </div>

                  <!-- Error state -->
                  <div v-if="debugError" class="debug-error">
                    <i class="pi pi-exclamation-triangle"></i>
                    <span>{{ debugError }}</span>
                  </div>

                  <!-- Debug output -->
                  <div v-if="debugData" class="debug-output">
                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-check-circle"></i>
                        Scraper Info
                      </h4>
                      <div class="scraper-info">
                        <div class="info-item">
                          <span class="info-label">Scraper:</span>
                          <span class="info-value">{{ debugData.scraperName }}</span>
                        </div>
                        <div class="info-item">
                          <span class="info-label">Available:</span>
                          <Tag :value="debugData.scraperAvailable ? 'Yes' : 'No'" :severity="debugData.scraperAvailable ? 'success' : 'danger'" />
                        </div>
                        <div class="info-item">
                          <span class="info-label">Fetch Method:</span>
                          <Tag :value="debugData.fetchMethod" severity="info" />
                        </div>
                        <div class="info-item">
                          <span class="info-label">Updated DB:</span>
                          <Tag :value="debugData.updated ? 'Yes' : 'No'" :severity="debugData.updated ? 'success' : 'secondary'" />
                        </div>
                      </div>
                    </div>

                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-file"></i>
                        Freshly Scraped Data
                      </h4>
                      <pre class="debug-pre">{{ JSON.stringify(debugData.parsed, null, 2) }}</pre>
                    </div>

                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-database"></i>
                        Previously Stored in Database
                      </h4>
                      <pre class="debug-pre">{{ JSON.stringify(debugData.stored, null, 2) }}</pre>
                    </div>
                  </div>
                </div>
              </TabPanel>

              <!-- AI Classification Debug Tab -->
              <TabPanel value="ai" header="AI Classification">
                <div class="debug-content">
                  <div class="debug-actions">
                    <Button 
                      label="Preview Prompts" 
                      icon="pi pi-eye" 
                      @click="fetchAiPrompts"
                      :loading="isLoadingAiPrompts"
                      severity="secondary"
                      outlined
                    />
                    <Button 
                      label="Run Classification (Debug)" 
                      icon="pi pi-sparkles" 
                      @click="runAiDebugClassification"
                      :loading="isRunningAiDebug"
                      severity="info"
                      outlined
                    />
                    <Button 
                      v-if="aiPromptsData || aiDebugResult"
                      label="Clear" 
                      icon="pi pi-times" 
                      @click="clearAiDebugData"
                      severity="secondary"
                      text
                    />
                  </div>

                  <div class="debug-info">
                    <i class="pi pi-info-circle"></i>
                    <span>Preview the exact prompts sent to OpenAI or run classification with full debug output including raw API response.</span>
                  </div>

                  <!-- Error states -->
                  <div v-if="aiPromptsError" class="debug-error">
                    <i class="pi pi-exclamation-triangle"></i>
                    <span>{{ aiPromptsError }}</span>
                  </div>
                  <div v-if="aiDebugError" class="debug-error">
                    <i class="pi pi-exclamation-triangle"></i>
                    <span>{{ aiDebugError }}</span>
                  </div>

                  <!-- Prompts Preview -->
                  <div v-if="aiPromptsData" class="debug-output">
                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-cog"></i>
                        Configuration
                      </h4>
                      <div class="scraper-info">
                        <div class="info-item">
                          <span class="info-label">Nano Model:</span>
                          <span class="info-value">{{ aiPromptsData.prompts.models.nano }}</span>
                        </div>
                        <div class="info-item">
                          <span class="info-label">Full Model:</span>
                          <span class="info-value">{{ aiPromptsData.prompts.models.full }}</span>
                        </div>
                        <div class="info-item">
                          <span class="info-label">Nano Threshold:</span>
                          <span class="info-value">{{ aiPromptsData.prompts.settings.nanoThreshold }}</span>
                        </div>
                        <div class="info-item">
                          <span class="info-label">API Key:</span>
                          <Tag :value="aiPromptsData.apiKeyConfigured ? 'Configured' : 'Missing'" :severity="aiPromptsData.apiKeyConfigured ? 'success' : 'danger'" />
                        </div>
                        <div class="info-item">
                          <span class="info-label">User Preferences:</span>
                          <Tag :value="aiPromptsData.hasPreferences ? 'Set' : 'Not Set'" :severity="aiPromptsData.hasPreferences ? 'success' : 'warn'" />
                        </div>
                      </div>
                    </div>

                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-bolt"></i>
                        Nano Stage System Prompt
                      </h4>
                      <pre class="debug-pre prompt-pre">{{ aiPromptsData.prompts.nano.system }}</pre>
                    </div>

                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-bolt"></i>
                        Nano Stage User Prompt
                      </h4>
                      <pre class="debug-pre prompt-pre">{{ aiPromptsData.prompts.nano.user }}</pre>
                    </div>

                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-star"></i>
                        Full Stage System Prompt
                      </h4>
                      <pre class="debug-pre prompt-pre">{{ aiPromptsData.prompts.full.system }}</pre>
                    </div>

                    <div class="debug-section">
                      <h4>
                        <i class="pi pi-star"></i>
                        Full Stage User Prompt
                      </h4>
                      <pre class="debug-pre prompt-pre">{{ aiPromptsData.prompts.full.user }}</pre>
                    </div>
                  </div>

                  <!-- Debug Classification Result -->
                  <div v-if="aiDebugResult" class="debug-output">
                    <div class="debug-section result-highlight">
                      <h4>
                        <i class="pi pi-check-circle"></i>
                        Classification Result
                      </h4>
                      <div class="result-summary">
                        <div class="result-score">
                          <span class="score-label">Score:</span>
                          <span class="score-value" :class="getScoreClass(aiDebugResult.parsed.relevanceScore)">
                            {{ aiDebugResult.parsed.relevanceScore }}%
                          </span>
                        </div>
                        <div class="result-meta">
                          <Tag :value="aiDebugResult.parsed.stage" :severity="aiDebugResult.parsed.stage === 'full' ? 'success' : 'info'" />
                          <Tag :value="aiDebugResult.parsed.modelUsed" severity="secondary" />
                          <Tag :value="`${aiDebugResult.totalTimeMs}ms`" severity="secondary" />
                        </div>
                      </div>
                      
                      <div v-if="aiDebugResult.parsed.matchReasons.length > 0" class="result-list">
                        <span class="list-label">Match Reasons:</span>
                        <ul>
                          <li v-for="reason in aiDebugResult.parsed.matchReasons" :key="reason">{{ reason }}</li>
                        </ul>
                      </div>
                      
                      <div v-if="aiDebugResult.parsed.concerns.length > 0" class="result-list concerns">
                        <span class="list-label">Concerns:</span>
                        <ul>
                          <li v-for="concern in aiDebugResult.parsed.concerns" :key="concern">{{ concern }}</li>
                        </ul>
                      </div>
                      
                      <div v-if="aiDebugResult.parsed.summary" class="result-summary-text">
                        <span class="list-label">Summary:</span>
                        <p>{{ aiDebugResult.parsed.summary }}</p>
                      </div>
                    </div>

                    <!-- Stage Details -->
                    <div v-for="stage in aiDebugResult.stages" :key="stage.stage" class="debug-section">
                      <h4>
                        <i :class="stage.stage === 'nano' ? 'pi pi-bolt' : 'pi pi-star'"></i>
                        {{ stage.stage === 'nano' ? 'Nano' : 'Full' }} Stage - {{ stage.model }}
                        <Tag :value="`${stage.timeMs}ms`" severity="secondary" class="stage-time" />
                        <Tag v-if="stage.error" value="Error" severity="danger" class="stage-time" />
                      </h4>
                      
                      <div v-if="stage.error" class="stage-error">
                        <i class="pi pi-exclamation-triangle"></i>
                        {{ stage.error }}
                      </div>
                      
                      <div class="stage-details">
                        <div class="stage-section">
                          <h5>Request - System Prompt</h5>
                          <pre class="debug-pre prompt-pre small">{{ stage.request.systemPrompt }}</pre>
                        </div>
                        
                        <div class="stage-section">
                          <h5>Request - User Prompt</h5>
                          <pre class="debug-pre prompt-pre small">{{ stage.request.userPrompt }}</pre>
                        </div>
                        
                        <div v-if="stage.rawResponse" class="stage-section">
                          <h5>Raw API Response</h5>
                          <div class="response-meta">
                            <Tag :value="`ID: ${stage.rawResponse.id}`" severity="secondary" />
                            <Tag :value="`Model: ${stage.rawResponse.model}`" severity="secondary" />
                            <Tag v-if="stage.rawResponse.finishReason" :value="`Finish: ${stage.rawResponse.finishReason}`" severity="secondary" />
                          </div>
                          <div v-if="stage.rawResponse.usage" class="usage-info">
                            <span>Tokens: {{ stage.rawResponse.usage.prompt_tokens }} prompt + {{ stage.rawResponse.usage.completion_tokens }} completion = {{ stage.rawResponse.usage.total_tokens }} total</span>
                          </div>
                          <pre class="debug-pre">{{ stage.rawResponse.content }}</pre>
                        </div>
                        
                        <div v-if="stage.parsed" class="stage-section">
                          <h5>Parsed Result</h5>
                          <pre class="debug-pre">{{ JSON.stringify(stage.parsed, null, 2) }}</pre>
                        </div>
                      </div>
                    </div>

                    <div v-if="aiDebugResult.error" class="debug-section">
                      <h4>
                        <i class="pi pi-exclamation-triangle"></i>
                        Overall Error
                      </h4>
                      <div class="debug-error inline">{{ aiDebugResult.error }}</div>
                    </div>
                  </div>
                </div>
              </TabPanel>
            </TabView>
          </Panel>
        </template>
      </div>
    </main>
  </div>
</template>

<style scoped>
.detail-layout {
  min-height: 100vh;
  background: var(--app-bg, #f8fafc);
}

.detail-content {
  padding: 1.5rem;
}

.detail-container {
  max-width: 1200px;
  margin: 0 auto;
}

/* Loading & Not Found States */
.loading-state,
.not-found-state,
.error-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4rem;
  background: white;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  color: #64748b;
  gap: 1rem;
  text-align: center;
}

.loading-state i,
.not-found-state i,
.error-state i {
  font-size: 3rem;
  color: #94a3b8;
}

.not-found-state h2,
.error-state h2 {
  margin: 0;
  color: #1e293b;
}

.error-state {
  border-color: #fecaca;
  background: #fef2f2;
}

.error-state i {
  color: #dc2626;
}

.error-actions {
  display: flex;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

/* Header */
.detail-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1.5rem;
}

.header-actions {
  display: flex;
  gap: 0.75rem;
}

/* Grid Layout */
.detail-grid {
  display: grid;
  grid-template-columns: 1fr 350px;
  gap: 1.5rem;
}

.main-column,
.side-column {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

/* Cards */
.info-card,
.description-card,
.action-card,
.notes-card,
.dates-card,
.ai-analysis-card {
  border: 1px solid #e2e8f0;
}

/* AI Analysis Card */
.ai-analysis-card {
  border: 2px solid var(--p-primary-color, #3b82f6);
  background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
}

.ai-card-title {
  width: 100%;
  justify-content: flex-start;
}

.ai-card-title .reclassify-btn {
  margin-left: auto;
}

.ai-score-section {
  margin-bottom: 1.5rem;
}

.score-display {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 0.75rem;
}

.score-badge {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
  font-weight: 700;
  color: white;
}

.score-badge.score-high {
  background: linear-gradient(135deg, #10b981 0%, #059669 100%);
}

.score-badge.score-medium {
  background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
}

.score-badge.score-low {
  background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
}

.score-details {
  display: flex;
  flex-direction: column;
}

.score-label-text {
  font-size: 1.125rem;
  font-weight: 600;
  color: #1e293b;
}

.score-out-of {
  font-size: 0.875rem;
  color: #64748b;
}

.score-bar-container {
  height: 8px;
  background: #e2e8f0;
  border-radius: 4px;
  overflow: hidden;
}

.score-bar {
  height: 100%;
  border-radius: 4px;
  transition: width 0.5s ease-out;
}

.score-bar.score-high {
  background: linear-gradient(90deg, #10b981 0%, #34d399 100%);
}

.score-bar.score-medium {
  background: linear-gradient(90deg, #f59e0b 0%, #fbbf24 100%);
}

.score-bar.score-low {
  background: linear-gradient(90deg, #ef4444 0%, #f87171 100%);
}

.section-heading {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: #475569;
  margin: 0 0 0.75rem 0;
  text-transform: uppercase;
  letter-spacing: 0.025em;
}

.section-heading i {
  font-size: 1rem;
}

.match-heading i {
  color: #10b981;
}

.concerns-heading i {
  color: #f59e0b;
}

.ai-summary-section {
  margin-bottom: 1.5rem;
  padding: 1rem;
  background: white;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
}

.ai-summary-text {
  margin: 0;
  color: #475569;
  line-height: 1.6;
}

.match-reasons-section,
.concerns-section {
  margin-bottom: 1rem;
}

.reasons-list,
.concerns-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.reasons-list li,
.concerns-list li {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: 6px;
  font-size: 0.875rem;
  color: #1e293b;
}

.reasons-list li {
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
}

.reasons-list li i {
  color: #10b981;
  flex-shrink: 0;
  margin-top: 2px;
}

.concerns-list li {
  background: #fffbeb;
  border: 1px solid #fde68a;
}

.concerns-list li i {
  color: #f59e0b;
  flex-shrink: 0;
  margin-top: 2px;
}

.no-analysis {
  text-align: center;
  padding: 1.5rem;
  color: #64748b;
}

.no-analysis p {
  margin: 0;
}

.no-score-card {
  border: 2px dashed #cbd5e1;
  background: #f8fafc;
}

.no-score-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 1rem;
  padding: 2rem;
}

.no-score-content i {
  font-size: 3rem;
  color: #cbd5e1;
}

.no-score-content h3 {
  margin: 0;
  color: #64748b;
  font-weight: 600;
}

.no-score-content p {
  margin: 0;
  color: #94a3b8;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  color: #1e293b;
}

.card-title i {
  color: var(--p-primary-color, #3b82f6);
}

.card-title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

/* Listing Header */
.listing-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.title-section h1 {
  font-size: 1.5rem;
  font-weight: 700;
  color: #1e293b;
  margin: 0 0 0.5rem 0;
}

.company {
  font-size: 1.125rem;
  color: #64748b;
  margin: 0;
}

.status-tag {
  flex-shrink: 0;
}

/* Meta Grid */
.meta-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 1rem;
}

.meta-item {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.75rem;
  background: #f8fafc;
  border-radius: 8px;
}

.meta-item i {
  color: #64748b;
  margin-top: 0.125rem;
}

.meta-content {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.meta-label {
  font-size: 0.75rem;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.meta-value {
  font-weight: 500;
  color: #1e293b;
}

.capitalize {
  text-transform: capitalize;
}

/* Description */
.description-content {
  color: #475569;
  line-height: 1.7;
}

.description-content :deep(p) {
  margin: 0 0 1rem 0;
}

.description-content :deep(ul),
.description-content :deep(ol) {
  margin: 0 0 1rem 1.5rem;
}

/* Status Dropdown */
.status-dropdown {
  width: 100%;
}

/* Notes */
.notes-textarea {
  width: 100%;
}

.notes-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.75rem;
}

.notes-display p {
  margin: 0;
  color: #475569;
  white-space: pre-wrap;
}

.no-notes {
  color: #94a3b8;
  font-style: italic;
}

/* Dates */
.dates-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.date-item {
  display: flex;
  justify-content: space-between;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid #f1f5f9;
}

.date-item:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.date-label {
  color: #64748b;
  font-size: 0.875rem;
}

.date-value {
  color: #1e293b;
  font-size: 0.875rem;
}

/* Debug Panel */
.debug-panel {
  margin-top: 1.5rem;
  border: 1px dashed #94a3b8;
  background: #f8fafc;
}

.debug-panel :deep(.p-panel-header) {
  background: #f1f5f9;
  border-bottom: 1px dashed #cbd5e1;
}

.debug-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  color: #475569;
  font-family: 'SF Mono', 'Fira Code', 'Monaco', monospace;
  font-size: 0.875rem;
}

.debug-header i {
  color: #64748b;
}

.debug-tag {
  font-size: 0.625rem;
}

.debug-content {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.debug-actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  flex-wrap: wrap;
}

.update-option {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  background: #fef3c7;
  border-radius: 6px;
  font-size: 0.8125rem;
  color: #92400e;
}

.update-option label {
  cursor: pointer;
  user-select: none;
}

.debug-info {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.75rem;
  background: #e0f2fe;
  border-radius: 6px;
  color: #0369a1;
  font-size: 0.75rem;
}

.debug-info i {
  flex-shrink: 0;
  margin-top: 0.125rem;
}

.debug-error {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.75rem;
  background: #fef2f2;
  border-radius: 6px;
  color: #dc2626;
  font-size: 0.8125rem;
}

.debug-error i {
  flex-shrink: 0;
  margin-top: 0.125rem;
}

.debug-output {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.debug-section {
  background: white;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  overflow: hidden;
}

.debug-section h4 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  padding: 0.75rem 1rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
  font-size: 0.8125rem;
  font-weight: 600;
  color: #475569;
  font-family: 'SF Mono', 'Fira Code', 'Monaco', monospace;
}

.debug-section h4 i {
  font-size: 0.875rem;
  color: #64748b;
}

.scraper-info {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  padding: 1rem;
}

.info-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.info-label {
  font-size: 0.75rem;
  color: #64748b;
  font-family: 'SF Mono', 'Fira Code', 'Monaco', monospace;
}

.info-value {
  font-size: 0.8125rem;
  font-weight: 500;
  color: #1e293b;
}

.debug-pre {
  margin: 0;
  padding: 1rem;
  overflow-x: auto;
  background: #1e293b;
  color: #e2e8f0;
  font-family: 'SF Mono', 'Fira Code', 'Monaco', monospace;
  font-size: 0.75rem;
  line-height: 1.5;
  max-height: 400px;
  overflow-y: auto;
}

.debug-pre.prompt-pre {
  background: #0f172a;
  white-space: pre-wrap;
  word-break: break-word;
}

.debug-pre.small {
  max-height: 200px;
  font-size: 0.6875rem;
}

/* Debug Tabs */
.debug-tabs :deep(.p-tabview-nav) {
  background: #f1f5f9;
  border-bottom: 1px solid #e2e8f0;
}

.debug-tabs :deep(.p-tabview-nav-link) {
  font-family: 'SF Mono', 'Fira Code', 'Monaco', monospace;
  font-size: 0.8125rem;
}

.debug-tabs :deep(.p-tabview-panels) {
  background: transparent;
  padding: 0;
}

.debug-tabs :deep(.p-tabview-panel) {
  padding: 1rem 0 0 0;
}

/* AI Classification specific styles */
.result-highlight {
  border: 2px solid var(--p-primary-color, #3b82f6);
}

.result-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
  padding: 1rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.result-score {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.score-label {
  font-size: 0.875rem;
  color: #64748b;
}

.score-value {
  font-size: 1.5rem;
  font-weight: 700;
}

.score-high {
  color: #10b981;
}

.score-medium {
  color: #f59e0b;
}

.score-low {
  color: #ef4444;
}

.result-meta {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.result-list {
  padding: 1rem;
  border-bottom: 1px solid #f1f5f9;
}

.result-list.concerns {
  background: #fef2f2;
}

.list-label {
  font-size: 0.75rem;
  font-weight: 600;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  display: block;
  margin-bottom: 0.5rem;
}

.result-list ul {
  margin: 0;
  padding-left: 1.25rem;
}

.result-list li {
  font-size: 0.8125rem;
  color: #475569;
  margin-bottom: 0.25rem;
}

.result-summary-text {
  padding: 1rem;
}

.result-summary-text p {
  margin: 0;
  font-size: 0.875rem;
  color: #475569;
  line-height: 1.6;
}

.stage-time {
  margin-left: 0.5rem;
  font-size: 0.625rem;
}

.stage-error {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  background: #fef2f2;
  color: #dc2626;
  font-size: 0.8125rem;
  border-bottom: 1px solid #fecaca;
}

.stage-details {
  display: flex;
  flex-direction: column;
}

.stage-section {
  border-bottom: 1px solid #e2e8f0;
}

.stage-section:last-child {
  border-bottom: none;
}

.stage-section h5 {
  margin: 0;
  padding: 0.75rem 1rem;
  background: #f8fafc;
  font-size: 0.75rem;
  font-weight: 600;
  color: #64748b;
  font-family: 'SF Mono', 'Fira Code', 'Monaco', monospace;
}

.response-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  background: #f1f5f9;
}

.usage-info {
  padding: 0.5rem 1rem;
  background: #f1f5f9;
  font-size: 0.75rem;
  color: #64748b;
  font-family: 'SF Mono', 'Fira Code', 'Monaco', monospace;
}

.debug-error.inline {
  display: block;
  margin: 0;
  padding: 1rem;
}

/* Responsive */
@media (max-width: 1024px) {
  .detail-grid {
    grid-template-columns: 1fr;
  }

  .side-column {
    order: -1;
  }
}

@media (max-width: 640px) {
  .detail-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 1rem;
  }

  .header-actions {
    width: 100%;
    justify-content: flex-end;
  }

  .meta-grid {
    grid-template-columns: 1fr;
  }
}
</style>
