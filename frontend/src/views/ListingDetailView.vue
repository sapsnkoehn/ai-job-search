<script setup lang="ts">
import AppHeader from '@/components/layout/AppHeader.vue';
import { useListingsStore } from '@/stores/listings';
import type { ListingStatus } from '@/types';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Dropdown from 'primevue/dropdown';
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
 */
const sanitizedDescription = computed(() => {
  if (!listing.value?.description) return 'No description available.';

  const description = listing.value.description;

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
                    <div class="meta-item" v-if="listing.relevanceScore">
                      <i class="pi pi-star"></i>
                      <div class="meta-content">
                        <span class="meta-label">Match Score</span>
                        <span class="meta-value match-score">{{ listing.relevanceScore }}%</span>
                      </div>
                    </div>
                    <div class="meta-item reclassify-item">
                      <i class="pi pi-sync"></i>
                      <div class="meta-content">
                        <span class="meta-label">AI Classification</span>
                        <Button
                          :label="isReclassifying ? 'Reclassifying...' : 'Reclassify'"
                          icon="pi pi-sparkles"
                          size="small"
                          outlined
                          :loading="isReclassifying"
                          :disabled="isReclassifying"
                          @click="handleReclassify"
                        />
                      </div>
                    </div>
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
.dates-card {
  border: 1px solid #e2e8f0;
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

.meta-value.match-score {
  color: #10b981;
}

.reclassify-item .meta-content {
  gap: 0.5rem;
}

.reclassify-item :deep(.p-button) {
  font-size: 0.8125rem;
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
