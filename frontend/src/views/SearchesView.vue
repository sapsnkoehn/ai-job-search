<script setup lang="ts">
import AppHeader from '@/components/layout/AppHeader.vue';
import { useJobsStore } from '@/stores/jobs';
import { useSearchesStore } from '@/stores/searches';
import type { CreateSearchRequest, JobResponse, SavedSearch, UpdateSearchRequest } from '@/types';
import { SCRAPER_SOURCES, SCHEDULE_OPTIONS } from '@/types';
import Badge from 'primevue/badge';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Dialog from 'primevue/dialog';
import Dropdown from 'primevue/dropdown';
import InputSwitch from 'primevue/inputswitch';
import InputText from 'primevue/inputtext';
import MultiSelect from 'primevue/multiselect';
import ProgressSpinner from 'primevue/progressspinner';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import { useToast } from 'primevue/usetoast';
import { computed, onMounted, onUnmounted, ref } from 'vue';

const toast = useToast();
const confirm = useConfirm();
const searchesStore = useSearchesStore();
const jobsStore = useJobsStore();

const showCreateDialog = ref(false);
const showEditDialog = ref(false);
const editingSearch = ref<SavedSearch | null>(null);
const runningSearchId = ref<string | null>(null);
const isCreating = ref(false);
const isUpdating = ref(false);

// Form model for creating a new search
const newSearch = ref({
  name: '',
  keywords: '',
  location: '',
  sources: ['adzuna'] as string[],
  schedule: 'daily' as const,
  isActive: true,
  notifyOnResults: true,
  maxPages: 2,
});

// Form model for editing
const editForm = ref({
  name: '',
  keywords: '',
  location: '',
  sources: [] as string[],
  schedule: 'daily' as string,
  isActive: true,
  notifyOnResults: true,
  maxPages: 2,
});

const sourceOptions = SCRAPER_SOURCES.map((source) => ({
  label: source.charAt(0).toUpperCase() + source.slice(1),
  value: source,
}));

const scheduleOptions = SCHEDULE_OPTIONS.map((schedule) => ({
  label: schedule.charAt(0).toUpperCase() + schedule.slice(1),
  value: schedule,
}));

// Job activity computed properties
const recentJobs = computed(() => jobsStore.recentJobs);
const activeJobCount = computed(() => jobsStore.activeJobCount);

onMounted(async () => {
  await searchesStore.fetchSearches();
  // Also fetch jobs for the activity section
  await jobsStore.fetchJobs();
  jobsStore.startPolling();
});

onUnmounted(() => {
  jobsStore.stopPolling();
});

// Format time for job activity
function formatJobTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);

  if (diffMins < 1) {
    return 'Just now';
  } else if (diffMins < 60) {
    return `${diffMins}m ago`;
  } else if (diffHours < 24) {
    return `${diffHours}h ago`;
  } else {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}

// Get icon for job type
function getJobTypeIcon(type: string): string {
  switch (type) {
    case 'scrape':
      return 'pi pi-search';
    case 'ai-classify':
      return 'pi pi-sparkles';
    case 'notification':
      return 'pi pi-bell';
    case 'cleanup':
      return 'pi pi-trash';
    default:
      return 'pi pi-cog';
  }
}

// Get human-readable job type
function getJobTypeLabel(type: string): string {
  switch (type) {
    case 'scrape':
      return 'Job Search';
    case 'ai-classify':
      return 'AI Classification';
    case 'notification':
      return 'Notification';
    case 'cleanup':
      return 'Cleanup';
    default:
      return type;
  }
}

// Get source breakdown from job result
function getSourceBreakdown(job: JobResponse): string {
  if (job.result && job.type === 'scrape') {
    const bySource = job.result.bySource as
      | Record<string, { found: number; created: number }>
      | undefined;
    if (bySource) {
      return Object.entries(bySource)
        .map(([source, data]) => `${source}: ${data.created} new`)
        .join(', ');
    }
  }
  return '';
}

// Format duration
function formatDuration(durationMs: number | undefined): string {
  if (!durationMs) return '';
  const seconds = Math.round(durationMs / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}

function openCreateDialog() {
  newSearch.value = {
    name: '',
    keywords: '',
    location: '',
    sources: ['adzuna'],
    schedule: 'daily',
    isActive: true,
    notifyOnResults: true,
    maxPages: 2,
  };
  showCreateDialog.value = true;
}

async function handleCreate() {
  if (!newSearch.value.name || !newSearch.value.keywords) {
    toast.add({
      severity: 'warn',
      summary: 'Validation Error',
      detail: 'Name and search keywords are required',
      life: 3000,
    });
    return;
  }

  const createData: CreateSearchRequest = {
    name: newSearch.value.name,
    searchParams: {
      keywords: newSearch.value.keywords,
      location: newSearch.value.location || undefined,
      maxPages: newSearch.value.maxPages,
    },
    sources: newSearch.value.sources as (typeof SCRAPER_SOURCES)[number][],
    schedule: newSearch.value.schedule,
    isActive: newSearch.value.isActive,
    notifyOnResults: newSearch.value.notifyOnResults,
  };

  isCreating.value = true;
  const result = await searchesStore.createSearch(createData);
  isCreating.value = false;

  if (result) {
    showCreateDialog.value = false;
    toast.add({
      severity: 'success',
      summary: 'Created',
      detail: 'Search created successfully',
      life: 3000,
    });
  } else {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: 'Failed to create search',
      life: 3000,
    });
  }
}

function openEditDialog(search: SavedSearch) {
  editingSearch.value = search;
  editForm.value = {
    name: search.name,
    keywords: search.searchParams?.keywords ?? '',
    location: search.searchParams?.location ?? '',
    sources: search.sources ?? [],
    schedule: search.schedule,
    isActive: search.isActive,
    notifyOnResults: search.notifyOnResults,
    maxPages: search.searchParams?.maxPages ?? 2,
  };
  showEditDialog.value = true;
}

async function handleUpdate() {
  if (!editingSearch.value) return;

  if (!editForm.value.name || !editForm.value.keywords) {
    toast.add({
      severity: 'warn',
      summary: 'Validation Error',
      detail: 'Name and search keywords are required',
      life: 3000,
    });
    return;
  }

  const updateData: UpdateSearchRequest = {
    name: editForm.value.name,
    searchParams: {
      keywords: editForm.value.keywords,
      location: editForm.value.location || undefined,
      maxPages: editForm.value.maxPages,
    },
    sources: editForm.value.sources as (typeof SCRAPER_SOURCES)[number][],
    schedule: editForm.value.schedule as (typeof SCHEDULE_OPTIONS)[number],
    isActive: editForm.value.isActive,
    notifyOnResults: editForm.value.notifyOnResults,
  };

  isUpdating.value = true;
  const success = await searchesStore.updateSearch(editingSearch.value.id, updateData);
  isUpdating.value = false;

  if (success) {
    showEditDialog.value = false;
    toast.add({
      severity: 'success',
      summary: 'Updated',
      detail: 'Search updated successfully',
      life: 3000,
    });
  } else {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: 'Failed to update search',
      life: 3000,
    });
  }
}

function handleDelete(search: SavedSearch) {
  confirm.require({
    message: `Are you sure you want to delete "${search.name}"?`,
    header: 'Confirm Delete',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    accept: async () => {
      const success = await searchesStore.deleteSearch(search.id);

      if (success) {
        toast.add({
          severity: 'success',
          summary: 'Deleted',
          detail: 'Search deleted successfully',
          life: 3000,
        });
      } else {
        toast.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to delete search',
          life: 3000,
        });
      }
    },
  });
}

async function handleRunSearch(search: SavedSearch) {
  runningSearchId.value = search.id;

  const result = await searchesStore.runSearch(search.id);

  runningSearchId.value = null;

  if (result) {
    toast.add({
      severity: 'info',
      summary: 'Search Running',
      detail: `"${search.name}" is now running. New jobs will appear in your listings shortly.`,
      life: 6000,
    });

    // Refresh the searches list to show updated lastRunAt
    await searchesStore.fetchSearches();

    // Refresh job status to show the new job immediately
    await jobsStore.refresh();
  } else {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: searchesStore.error || 'Failed to run search. Please try again.',
      life: 5000,
    });
  }
}

function formatDate(dateString?: string | null): string {
  if (!dateString) return 'Never';
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
</script>

<template>
  <div class="searches-layout">
    <AppHeader />
    
    <main class="searches-content">
      <div class="searches-container">
        <!-- Page Header -->
        <div class="page-header">
          <div class="header-left">
            <h1>Saved Searches</h1>
            <p>Manage your automated job searches</p>
          </div>
          <Button
            label="New Search"
            icon="pi pi-plus"
            @click="openCreateDialog"
          />
        </div>

        <!-- Error Message -->
        <div v-if="searchesStore.error && !searchesStore.loading" class="error-message">
          <i class="pi pi-exclamation-circle"></i>
          <span>{{ searchesStore.error }}</span>
          <Button
            label="Retry"
            icon="pi pi-refresh"
            size="small"
            @click="searchesStore.fetchSearches()"
          />
        </div>

        <!-- Loading State -->
        <div v-if="searchesStore.loading && !searchesStore.searches.length" class="loading-state">
          <i class="pi pi-spin pi-spinner"></i>
          <span>Loading searches...</span>
        </div>

        <!-- Empty State -->
        <Card v-else-if="!searchesStore.searches.length" class="empty-card">
          <template #content>
            <div class="empty-state">
              <i class="pi pi-search"></i>
              <h2>No Saved Searches</h2>
              <p>Create your first saved search to automatically find job listings.</p>
              <Button
                label="Create Search"
                icon="pi pi-plus"
                @click="openCreateDialog"
              />
            </div>
          </template>
        </Card>

        <!-- Searches Table -->
        <div v-else class="table-container">
          <DataTable
            :value="searchesStore.searches"
            :loading="searchesStore.loading"
            dataKey="id"
            class="searches-table"
          >
            <Column field="name" header="Name" sortable style="min-width: 200px">
              <template #body="{ data }">
                <div class="name-cell">
                  <span class="search-name">{{ data.name }}</span>
                  <Tag
                    v-if="data.isActive"
                    value="Active"
                    severity="success"
                    class="active-badge"
                  />
                </div>
              </template>
            </Column>
            
            <Column header="Keywords" style="min-width: 200px">
              <template #body="{ data }">
                <span class="query-cell">{{ data.searchParams?.keywords ?? 'N/A' }}</span>
              </template>
            </Column>

            <Column header="Location" style="min-width: 150px">
              <template #body="{ data }">
                <span class="location-cell">{{ data.searchParams?.location || 'Any' }}</span>
              </template>
            </Column>
            
            <Column header="Sources" style="min-width: 150px">
              <template #body="{ data }">
                <span class="source-badge">{{ data.sources?.join(', ') ?? 'None' }}</span>
              </template>
            </Column>

            <Column field="schedule" header="Schedule" style="min-width: 100px">
              <template #body="{ data }">
                <span class="schedule-badge">{{ data.schedule }}</span>
              </template>
            </Column>
            
            <Column header="Last Run" style="min-width: 150px">
              <template #body="{ data }">
                <span class="date-cell">{{ formatDate(data.lastRunAt) }}</span>
              </template>
            </Column>

            <Column header="Actions" style="min-width: 200px">
              <template #body="{ data }">
                <div class="actions-cell">
                  <Button
                    icon="pi pi-play"
                    text
                    severity="success"
                    size="small"
                    :loading="runningSearchId === data.id"
                    v-tooltip="'Run search now - find new job listings'"
                    @click="handleRunSearch(data)"
                  />
                  <Button
                    icon="pi pi-pencil"
                    text
                    severity="secondary"
                    size="small"
                    v-tooltip="'Edit'"
                    @click="openEditDialog(data)"
                  />
                  <Button
                    icon="pi pi-trash"
                    text
                    severity="danger"
                    size="small"
                    v-tooltip="'Delete'"
                    @click="handleDelete(data)"
                  />
                </div>
              </template>
            </Column>

            <template #empty>
              <div class="empty-table">
                <i class="pi pi-search"></i>
                <p>No searches found</p>
              </div>
            </template>
          </DataTable>
        </div>

        <!-- Job Activity Section -->
        <Card class="job-activity-section">
          <template #title>
            <div class="activity-header">
              <div class="activity-title">
                <i class="pi pi-history"></i>
                <span>Recent Job Activity</span>
                <Badge v-if="activeJobCount > 0" :value="activeJobCount" severity="info" />
              </div>
              <Button
                icon="pi pi-refresh"
                text
                rounded
                size="small"
                :loading="jobsStore.loading"
                @click="jobsStore.refresh()"
                v-tooltip="'Refresh'"
              />
            </div>
          </template>
          <template #content>
            <!-- Empty state -->
            <div v-if="recentJobs.length === 0" class="activity-empty">
              <i class="pi pi-inbox"></i>
              <p>No recent activity</p>
              <span class="empty-hint">Run a search to see job progress here.</span>
            </div>

            <!-- Job activity list -->
            <div v-else class="job-activity-list">
              <div 
                v-for="job in recentJobs" 
                :key="job.id" 
                class="job-activity-item"
                :class="[`status-${job.status}`]"
              >
                <!-- Job icon based on type -->
                <div class="job-icon">
                  <i :class="getJobTypeIcon(job.type)"></i>
                </div>

                <!-- Job details -->
                <div class="job-details">
                  <div class="job-title">{{ job.description }}</div>
                  <div class="job-meta">
                    <Tag :value="getJobTypeLabel(job.type)" severity="secondary" class="type-tag" />
                    <span class="job-time">{{ formatJobTime(job.createdAt) }}</span>
                  </div>

                  <!-- Progress/Result details for completed scrape jobs -->
                  <div v-if="job.status === 'completed' && job.type === 'scrape' && job.result" class="job-result">
                    <div class="result-stats">
                      <span class="stat-item">
                        <i class="pi pi-search"></i>
                        {{ job.result.jobsFound ?? 0 }} found
                      </span>
                      <span class="stat-item success">
                        <i class="pi pi-plus-circle"></i>
                        {{ job.result.jobsCreated ?? 0 }} new
                      </span>
                      <span v-if="job.result.duplicatesSkipped" class="stat-item muted">
                        <i class="pi pi-copy"></i>
                        {{ job.result.duplicatesSkipped }} duplicates
                      </span>
                      <span v-if="job.result.duration" class="stat-item muted">
                        <i class="pi pi-clock"></i>
                        {{ formatDuration(job.result.duration as number) }}
                      </span>
                    </div>
                    <!-- Source breakdown -->
                    <div v-if="getSourceBreakdown(job)" class="source-breakdown">
                      <span class="breakdown-label">By source:</span>
                      {{ getSourceBreakdown(job) }}
                    </div>
                  </div>

                  <!-- Progress for AI classify jobs -->
                  <div v-if="job.status === 'completed' && job.type === 'ai-classify' && job.result" class="job-result">
                    <div class="result-stats">
                      <span class="stat-item success">
                        <i class="pi pi-check"></i>
                        {{ job.result.classified ?? job.result.successful ?? 0 }} classified
                      </span>
                    </div>
                  </div>

                  <!-- Progress message -->
                  <div v-if="job.status === 'running' && job.progress" class="job-progress">
                    {{ job.progress }}
                  </div>

                  <!-- Error message -->
                  <div v-if="job.status === 'failed' && job.error" class="job-error">
                    <i class="pi pi-exclamation-triangle"></i>
                    <span>{{ job.error }}</span>
                  </div>
                </div>

                <!-- Status indicator -->
                <div class="job-status-icon">
                  <ProgressSpinner v-if="job.status === 'running'" style="width: 24px; height: 24px" strokeWidth="4" />
                  <i v-else-if="job.status === 'completed'" class="pi pi-check-circle text-green-500" />
                  <i v-else-if="job.status === 'failed'" class="pi pi-times-circle text-red-500" />
                  <i v-else class="pi pi-clock text-gray-400" />
                </div>
              </div>
            </div>

            <!-- Polling indicator -->
            <div v-if="jobsStore.isPolling" class="polling-status">
              <span class="polling-dot"></span>
              Auto-refreshing
            </div>
          </template>
        </Card>
      </div>
    </main>

    <!-- Create Dialog -->
    <Dialog
      v-model:visible="showCreateDialog"
      header="Create New Search"
      :style="{ width: '500px' }"
      modal
    >
      <div class="dialog-form">
        <div class="form-field">
          <label for="name">Name *</label>
          <InputText
            id="name"
            v-model="newSearch.name"
            placeholder="e.g., Senior Frontend Developer"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="keywords">Search Keywords *</label>
          <InputText
            id="keywords"
            v-model="newSearch.keywords"
            placeholder="e.g., frontend developer react"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="location">Location</label>
          <InputText
            id="location"
            v-model="newSearch.location"
            placeholder="e.g., Berlin, Germany"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="sources">Sources</label>
          <MultiSelect
            id="sources"
            v-model="newSearch.sources"
            :options="sourceOptions"
            optionLabel="label"
            optionValue="value"
            placeholder="Select sources"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="schedule">Schedule</label>
          <Dropdown
            id="schedule"
            v-model="newSearch.schedule"
            :options="scheduleOptions"
            optionLabel="label"
            optionValue="value"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="maxPages">Max pages per source</label>
          <InputNumber
            id="maxPages"
            v-model="newSearch.maxPages"
            :min="1"
            :max="5"
            showButtons
            class="w-full"
          />
          <small class="form-hint">Number of result pages to fetch from each source (1-5)</small>
        </div>

        <div class="form-field switch-field">
          <label for="isActive">Active</label>
          <InputSwitch id="isActive" v-model="newSearch.isActive" />
        </div>

        <div class="form-field switch-field">
          <label for="notifyOnResults">Notify on Results</label>
          <InputSwitch id="notifyOnResults" v-model="newSearch.notifyOnResults" />
        </div>
      </div>

      <template #footer>
        <Button
          label="Cancel"
          text
          @click="showCreateDialog = false"
          :disabled="isCreating"
        />
        <Button
          label="Create"
          icon="pi pi-check"
          :loading="isCreating"
          @click="handleCreate"
        />
      </template>
    </Dialog>

    <!-- Edit Dialog -->
    <Dialog
      v-model:visible="showEditDialog"
      header="Edit Search"
      :style="{ width: '500px' }"
      modal
    >
      <div class="dialog-form">
        <div class="form-field">
          <label for="edit-name">Name *</label>
          <InputText
            id="edit-name"
            v-model="editForm.name"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="edit-keywords">Search Keywords *</label>
          <InputText
            id="edit-keywords"
            v-model="editForm.keywords"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="edit-location">Location</label>
          <InputText
            id="edit-location"
            v-model="editForm.location"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="edit-sources">Sources</label>
          <MultiSelect
            id="edit-sources"
            v-model="editForm.sources"
            :options="sourceOptions"
            optionLabel="label"
            optionValue="value"
            placeholder="Select sources"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="edit-schedule">Schedule</label>
          <Dropdown
            id="edit-schedule"
            v-model="editForm.schedule"
            :options="scheduleOptions"
            optionLabel="label"
            optionValue="value"
            class="w-full"
          />
        </div>

        <div class="form-field">
          <label for="edit-maxPages">Max pages per source</label>
          <InputNumber
            id="edit-maxPages"
            v-model="editForm.maxPages"
            :min="1"
            :max="5"
            showButtons
            class="w-full"
          />
          <small class="form-hint">Number of result pages to fetch from each source (1-5)</small>
        </div>

        <div class="form-field switch-field">
          <label for="edit-isActive">Active</label>
          <InputSwitch id="edit-isActive" v-model="editForm.isActive" />
        </div>

        <div class="form-field switch-field">
          <label for="edit-notifyOnResults">Notify on Results</label>
          <InputSwitch id="edit-notifyOnResults" v-model="editForm.notifyOnResults" />
        </div>
      </div>

      <template #footer>
        <Button
          label="Cancel"
          text
          @click="showEditDialog = false"
          :disabled="isUpdating"
        />
        <Button
          label="Save"
          icon="pi pi-check"
          :loading="isUpdating"
          @click="handleUpdate"
        />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.searches-layout {
  min-height: 100vh;
  background: var(--app-bg, #f8fafc);
}

.searches-content {
  padding: 1.5rem;
}

.searches-container {
  max-width: 1200px;
  margin: 0 auto;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1.5rem;
}

.header-left h1 {
  font-size: 1.75rem;
  font-weight: 700;
  color: #1e293b;
  margin: 0 0 0.25rem 0;
}

.header-left p {
  color: #64748b;
  margin: 0;
  font-size: 0.875rem;
}

/* Error Message */
.error-message {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 8px;
  color: #dc2626;
  margin-bottom: 1rem;
}

.error-message i {
  font-size: 1.25rem;
}

.error-message span {
  flex: 1;
}

/* Loading & Empty States */
.loading-state {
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
}

.loading-state i {
  font-size: 2rem;
  color: #94a3b8;
}

.empty-card {
  border: 1px solid #e2e8f0;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3rem;
  text-align: center;
  color: #64748b;
  gap: 1rem;
}

.empty-state i {
  font-size: 3rem;
  color: #94a3b8;
}

.empty-state h2 {
  margin: 0;
  color: #1e293b;
}

.empty-state p {
  margin: 0;
  max-width: 400px;
}

/* Table Container */
.table-container {
  background: white;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  overflow: hidden;
}

.searches-table {
  border: none;
}

/* Cell Styles */
.name-cell {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.search-name {
  font-weight: 500;
  color: #1e293b;
}

.active-badge {
  font-size: 0.6875rem;
}

.query-cell {
  color: #475569;
}

.location-cell {
  color: #64748b;
}

.source-badge,
.schedule-badge {
  text-transform: capitalize;
  font-size: 0.8125rem;
  color: #64748b;
}

.date-cell {
  font-size: 0.8125rem;
  color: #64748b;
}

.actions-cell {
  display: flex;
  gap: 0.25rem;
}

.empty-table {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3rem;
  color: #64748b;
  gap: 0.75rem;
}

.empty-table i {
  font-size: 2rem;
  color: #94a3b8;
}

/* Dialog Form */
.dialog-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.form-field label {
  font-weight: 500;
  color: #374151;
  font-size: 0.875rem;
}

.switch-field {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.form-hint {
  color: #64748b;
  font-size: 0.75rem;
  margin-top: 0.25rem;
}

.w-full {
  width: 100%;
}

/* Job Activity Section */
.job-activity-section {
  margin-top: 1.5rem;
  border: 1px solid #e2e8f0;
}

.activity-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.activity-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  color: #1e293b;
}

.activity-title i {
  color: var(--p-primary-color, #3b82f6);
}

.activity-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 2rem 1rem;
  text-align: center;
  color: #64748b;
}

.activity-empty i {
  font-size: 2rem;
  color: #cbd5e1;
  margin-bottom: 0.75rem;
}

.activity-empty p {
  margin: 0;
  font-weight: 500;
  color: #475569;
}

.activity-empty .empty-hint {
  font-size: 0.75rem;
  color: #94a3b8;
  margin-top: 0.25rem;
}

.job-activity-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.job-activity-item {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 1rem;
  background: #f8fafc;
  border-radius: 8px;
  border-left: 3px solid #e2e8f0;
  transition: background-color 0.15s ease;
}

.job-activity-item:hover {
  background: #f1f5f9;
}

.job-activity-item.status-pending {
  border-left-color: #94a3b8;
}

.job-activity-item.status-running {
  border-left-color: #3b82f6;
  background: #eff6ff;
}

.job-activity-item.status-completed {
  border-left-color: #22c55e;
}

.job-activity-item.status-failed {
  border-left-color: #ef4444;
  background: #fef2f2;
}

.job-icon {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: white;
  border-radius: 8px;
  color: #64748b;
  flex-shrink: 0;
  border: 1px solid #e2e8f0;
}

.job-icon i {
  font-size: 1rem;
}

.job-details {
  flex: 1;
  min-width: 0;
}

.job-title {
  font-size: 0.875rem;
  font-weight: 500;
  color: #1e293b;
  line-height: 1.4;
  margin-bottom: 0.375rem;
}

.job-meta {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.type-tag {
  font-size: 0.6875rem;
}

.job-time {
  font-size: 0.75rem;
  color: #94a3b8;
}

.job-result {
  margin-top: 0.5rem;
  padding-top: 0.5rem;
  border-top: 1px solid #e2e8f0;
}

.result-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.stat-item {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: #475569;
}

.stat-item i {
  font-size: 0.75rem;
}

.stat-item.success {
  color: #16a34a;
}

.stat-item.muted {
  color: #94a3b8;
}

.source-breakdown {
  margin-top: 0.375rem;
  font-size: 0.6875rem;
  color: #64748b;
}

.breakdown-label {
  font-weight: 500;
  color: #94a3b8;
}

.job-progress {
  margin-top: 0.375rem;
  font-size: 0.75rem;
  color: #3b82f6;
}

.job-error {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  margin-top: 0.5rem;
  padding: 0.5rem;
  background: #fef2f2;
  border-radius: 4px;
  color: #dc2626;
  font-size: 0.75rem;
}

.job-error i {
  flex-shrink: 0;
  margin-top: 0.125rem;
}

.job-status-icon {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
}

.job-status-icon i {
  font-size: 1.25rem;
}

.text-green-500 {
  color: #22c55e;
}

.text-red-500 {
  color: #ef4444;
}

.text-gray-400 {
  color: #9ca3af;
}

.polling-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e2e8f0;
  font-size: 0.6875rem;
  color: #22c55e;
}

.polling-dot {
  width: 6px;
  height: 6px;
  background: #22c55e;
  border-radius: 50%;
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.5;
  }
}

@media (max-width: 768px) {
  .page-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 1rem;
  }
}
</style>
