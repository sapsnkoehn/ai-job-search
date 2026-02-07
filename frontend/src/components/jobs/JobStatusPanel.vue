<script setup lang="ts">
import { useJobsStore } from '@/stores/jobs';
import Badge from 'primevue/badge';
import Button from 'primevue/button';
import type OverlayPanel from 'primevue/overlaypanel';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import JobStatusItem from './JobStatusItem.vue';

const jobsStore = useJobsStore();
const panel = ref<InstanceType<typeof OverlayPanel> | null>(null);
const isOpen = ref(false);

// Computed properties
const activeCount = computed(() => jobsStore.activeJobCount);
const hasActiveJobs = computed(() => jobsStore.hasActiveJobs);
const hasFailedJobs = computed(() => jobsStore.failedJobs.length > 0);
const recentJobs = computed(() => jobsStore.recentJobs);

// Badge severity based on state
const badgeSeverity = computed(() => {
  if (hasFailedJobs.value) return 'danger';
  if (hasActiveJobs.value) return 'info';
  return 'secondary';
});

// Button icon based on state
const buttonIcon = computed(() => {
  if (hasActiveJobs.value) {
    return 'pi pi-spin pi-sync';
  }
  return 'pi pi-history';
});

// Format time helper
function formatTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);

  if (diffSecs < 10) {
    return 'just now';
  } else if (diffSecs < 60) {
    return `${diffSecs}s ago`;
  } else {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}

// Toggle panel
function togglePanel(event: Event) {
  panel.value?.toggle(event);
}

// Handle panel show/hide
function onPanelShow() {
  isOpen.value = true;
}

function onPanelHide() {
  isOpen.value = false;
}

// Refresh jobs manually
async function refreshJobs() {
  await jobsStore.refresh();
}

// Start polling when component mounts and user is authenticated
onMounted(async () => {
  // Initial fetch
  await jobsStore.fetchJobs();
  // Start polling
  jobsStore.startPolling();
});

// Stop polling when component unmounts
onUnmounted(() => {
  jobsStore.stopPolling();
});

// Watch for active jobs to show badge pulse animation
watch(hasActiveJobs, (active) => {
  if (active && !isOpen.value) {
    // Could trigger a notification or animation here
  }
});
</script>

<template>
  <div class="job-status-trigger">
    <Button
      type="button"
      :icon="buttonIcon"
      class="job-status-button"
      :class="{ 'has-active': hasActiveJobs, 'has-failed': hasFailedJobs && !hasActiveJobs }"
      severity="secondary"
      text
      rounded
      @click="togglePanel"
      v-tooltip.bottom="'Job Activity'"
      aria-label="View job activity"
    >
      <template #icon>
        <i :class="buttonIcon"></i>
        <Badge
          v-if="activeCount > 0"
          :value="activeCount"
          :severity="badgeSeverity"
          class="activity-badge"
        />
        <span
          v-else-if="hasFailedJobs"
          class="error-dot"
        ></span>
      </template>
    </Button>

    <OverlayPanel
      ref="panel"
      :style="{ width: '360px' }"
      class="job-status-panel"
      @show="onPanelShow"
      @hide="onPanelHide"
    >
      <div class="panel-header">
        <div class="header-title">
          <i class="pi pi-history"></i>
          <span>Job Activity</span>
        </div>
        <Button
          icon="pi pi-refresh"
          text
          rounded
          size="small"
          :loading="jobsStore.loading"
          @click="refreshJobs"
          v-tooltip="'Refresh'"
        />
      </div>

      <!-- Summary -->
      <div class="summary-bar">
        <div class="summary-item" v-if="jobsStore.summary.pending > 0">
          <span class="summary-count pending">{{ jobsStore.summary.pending }}</span>
          <span class="summary-label">pending</span>
        </div>
        <div class="summary-item" v-if="jobsStore.summary.running > 0">
          <span class="summary-count running">{{ jobsStore.summary.running }}</span>
          <span class="summary-label">running</span>
        </div>
        <div class="summary-item" v-if="jobsStore.summary.completed > 0">
          <span class="summary-count completed">{{ jobsStore.summary.completed }}</span>
          <span class="summary-label">completed</span>
        </div>
        <div class="summary-item" v-if="jobsStore.summary.failed > 0">
          <span class="summary-count failed">{{ jobsStore.summary.failed }}</span>
          <span class="summary-label">failed</span>
        </div>
      </div>

      <!-- Job list -->
      <div class="job-list" v-if="recentJobs.length > 0">
        <JobStatusItem
          v-for="job in recentJobs"
          :key="job.id"
          :job="job"
        />
      </div>

      <!-- Empty state -->
      <div v-else class="empty-state">
        <i class="pi pi-inbox"></i>
        <p>No recent job activity</p>
        <span class="empty-hint">Jobs will appear here when you run searches</span>
      </div>

      <!-- Last updated -->
      <div v-if="jobsStore.lastFetchedAt" class="last-updated">
        <span v-if="jobsStore.isPolling" class="polling-indicator">
          <i class="pi pi-circle-fill"></i>
          Auto-refreshing
        </span>
        <span v-else>
          Updated {{ formatTime(jobsStore.lastFetchedAt) }}
        </span>
      </div>
    </OverlayPanel>
  </div>
</template>

<style scoped>
.job-status-trigger {
  position: relative;
}

.job-status-button {
  position: relative;
  width: 40px;
  height: 40px;
}

.job-status-button.has-active {
  color: var(--p-primary-color, #3b82f6);
}

.job-status-button.has-failed {
  color: #ef4444;
}

.activity-badge {
  position: absolute;
  top: -2px;
  right: -2px;
  min-width: 18px;
  height: 18px;
  font-size: 0.65rem;
}

.error-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 8px;
  height: 8px;
  background: #ef4444;
  border-radius: 50%;
}

/* Panel styles */
.job-status-panel :deep(.p-overlaypanel-content) {
  padding: 0;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid #e2e8f0;
}

.header-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  color: #1e293b;
}

.header-title i {
  color: #64748b;
}

/* Summary bar */
.summary-bar {
  display: flex;
  gap: 1rem;
  padding: 0.75rem 1rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.summary-item {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
}

.summary-count {
  font-weight: 600;
  min-width: 16px;
  text-align: center;
}

.summary-count.pending {
  color: #64748b;
}

.summary-count.running {
  color: #3b82f6;
}

.summary-count.completed {
  color: #22c55e;
}

.summary-count.failed {
  color: #ef4444;
}

.summary-label {
  color: #94a3b8;
}

/* Job list */
.job-list {
  max-height: 400px;
  overflow-y: auto;
  padding: 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

/* Empty state */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 2rem 1rem;
  text-align: center;
  color: #64748b;
}

.empty-state i {
  font-size: 2rem;
  color: #cbd5e1;
  margin-bottom: 0.75rem;
}

.empty-state p {
  margin: 0;
  font-weight: 500;
  color: #475569;
}

.empty-hint {
  font-size: 0.75rem;
  color: #94a3b8;
  margin-top: 0.25rem;
}

/* Last updated footer */
.last-updated {
  padding: 0.5rem 1rem;
  border-top: 1px solid #e2e8f0;
  font-size: 0.6875rem;
  color: #94a3b8;
  text-align: center;
}

.polling-indicator {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  color: #22c55e;
}

.polling-indicator i {
  font-size: 0.375rem;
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
</style>
