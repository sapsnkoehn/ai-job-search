<script setup lang="ts">
import type { JobResponse } from '@/types';
import { computed, ref } from 'vue';

const props = defineProps<{
  job: JobResponse;
}>();

const expanded = ref(false);

// Icon based on job type
const typeIcon = computed(() => {
  switch (props.job.type) {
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
});

// Status indicator class
const statusClass = computed(() => {
  switch (props.job.status) {
    case 'pending':
      return 'status-pending';
    case 'running':
      return 'status-running';
    case 'completed':
      return 'status-completed';
    case 'failed':
      return 'status-failed';
    default:
      return '';
  }
});

// Status icon
const statusIcon = computed(() => {
  switch (props.job.status) {
    case 'pending':
      return 'pi pi-clock';
    case 'running':
      return 'pi pi-spin pi-spinner';
    case 'completed':
      return 'pi pi-check-circle';
    case 'failed':
      return 'pi pi-times-circle';
    default:
      return 'pi pi-question-circle';
  }
});

// Formatted timestamp
const formattedTime = computed(() => {
  const date = new Date(props.job.createdAt);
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
});

// Toggle expanded state
function toggleExpand() {
  expanded.value = !expanded.value;
}
</script>

<template>
  <div :class="['job-item', statusClass]" @click="toggleExpand">
    <div class="job-main">
      <!-- Type Icon -->
      <div class="job-icon">
        <i :class="typeIcon"></i>
      </div>

      <!-- Content -->
      <div class="job-content">
        <div class="job-description">{{ job.description }}</div>
        <div class="job-meta">
          <span :class="['job-status', statusClass]">
            <i :class="statusIcon"></i>
            <span class="status-text">{{ job.progress || job.status }}</span>
          </span>
          <span class="job-time">{{ formattedTime }}</span>
        </div>
      </div>

      <!-- Expand indicator -->
      <div v-if="job.error || job.result" class="expand-icon">
        <i :class="expanded ? 'pi pi-chevron-up' : 'pi pi-chevron-down'"></i>
      </div>
    </div>

    <!-- Expanded details -->
    <div v-if="expanded && (job.error || job.result)" class="job-details">
      <!-- Error message -->
      <div v-if="job.error" class="error-details">
        <i class="pi pi-exclamation-triangle"></i>
        <span>{{ job.error }}</span>
      </div>

      <!-- Result details for scrape jobs -->
      <div v-if="job.result && job.type === 'scrape'" class="result-details">
        <div v-if="job.result.jobsFound !== undefined" class="result-item">
          <span class="result-label">Jobs found:</span>
          <span class="result-value">{{ job.result.jobsFound }}</span>
        </div>
        <div v-if="job.result.jobsCreated !== undefined" class="result-item">
          <span class="result-label">New jobs:</span>
          <span class="result-value">{{ job.result.jobsCreated }}</span>
        </div>
        <div v-if="job.result.duplicatesSkipped !== undefined" class="result-item">
          <span class="result-label">Duplicates:</span>
          <span class="result-value">{{ job.result.duplicatesSkipped }}</span>
        </div>
        <div v-if="job.result.duration !== undefined" class="result-item">
          <span class="result-label">Duration:</span>
          <span class="result-value">{{ Math.round((job.result.duration as number) / 1000) }}s</span>
        </div>
      </div>

      <!-- Retry info -->
      <div v-if="job.attempts > 1" class="retry-info">
        Attempt {{ job.attempts }} of {{ job.maxAttempts }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.job-item {
  padding: 0.75rem;
  border-radius: 6px;
  background: #f8fafc;
  cursor: pointer;
  transition: background-color 0.15s ease;
  border-left: 3px solid transparent;
}

.job-item:hover {
  background: #f1f5f9;
}

.job-item.status-pending {
  border-left-color: #94a3b8;
}

.job-item.status-running {
  border-left-color: #3b82f6;
  background: #eff6ff;
}

.job-item.status-completed {
  border-left-color: #22c55e;
}

.job-item.status-failed {
  border-left-color: #ef4444;
  background: #fef2f2;
}

.job-main {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
}

.job-icon {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: white;
  border-radius: 6px;
  color: #64748b;
  flex-shrink: 0;
}

.job-icon i {
  font-size: 1rem;
}

.job-content {
  flex: 1;
  min-width: 0;
}

.job-description {
  font-size: 0.8125rem;
  color: #1e293b;
  font-weight: 500;
  line-height: 1.4;
  margin-bottom: 0.25rem;
}

.job-meta {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.job-status {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: #64748b;
}

.job-status.status-running {
  color: #3b82f6;
}

.job-status.status-completed {
  color: #22c55e;
}

.job-status.status-failed {
  color: #ef4444;
}

.job-status i {
  font-size: 0.75rem;
}

.status-text {
  text-transform: capitalize;
}

.job-time {
  font-size: 0.6875rem;
  color: #94a3b8;
}

.expand-icon {
  color: #94a3b8;
  font-size: 0.75rem;
}

/* Expanded Details */
.job-details {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e2e8f0;
}

.error-details {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  color: #dc2626;
  font-size: 0.75rem;
  padding: 0.5rem;
  background: #fef2f2;
  border-radius: 4px;
}

.error-details i {
  margin-top: 0.125rem;
}

.result-details {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem;
}

.result-item {
  display: flex;
  justify-content: space-between;
  font-size: 0.75rem;
  color: #64748b;
}

.result-label {
  color: #94a3b8;
}

.result-value {
  font-weight: 500;
  color: #475569;
}

.retry-info {
  margin-top: 0.5rem;
  font-size: 0.6875rem;
  color: #94a3b8;
}
</style>
