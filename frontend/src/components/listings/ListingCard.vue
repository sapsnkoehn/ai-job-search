<script setup lang="ts">
import type { Listing } from '@/types';
import Card from 'primevue/card';
import Tag from 'primevue/tag';
import { computed } from 'vue';

interface Props {
  listing: Listing;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  click: [listing: Listing];
}>();

const statusConfig = computed(() => {
  const configs: Record<
    string,
    { severity: 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast'; label: string }
  > = {
    new: { severity: 'info', label: 'New' },
    viewed: { severity: 'secondary', label: 'Viewed' },
    saved: { severity: 'secondary', label: 'Saved' },
    applied: { severity: 'success', label: 'Applied' },
    rejected: { severity: 'danger', label: 'Rejected' },
    archived: { severity: 'secondary', label: 'Archived' },
  };
  return configs[props.listing.status] || { severity: 'secondary', label: props.listing.status };
});

const matchScoreClass = computed(() => {
  const score = props.listing.relevanceScore;
  if (!score) return '';
  if (score >= 80) return 'score-high';
  if (score >= 60) return 'score-medium';
  return 'score-low';
});

function handleClick() {
  emit('click', props.listing);
}
</script>

<template>
  <Card class="listing-card" @click="handleClick">
    <template #content>
      <div class="card-header">
        <div class="title-section">
          <h3 class="listing-title">{{ listing.title }}</h3>
          <p class="listing-company">{{ listing.company }}</p>
        </div>
        <Tag :value="statusConfig.label" :severity="statusConfig.severity" />
      </div>
      
      <div class="card-meta">
        <div class="meta-item" v-if="listing.location">
          <i class="pi pi-map-marker"></i>
          <span>{{ listing.location }}</span>
        </div>
        <div class="meta-item" v-if="listing.salary">
          <i class="pi pi-dollar"></i>
          <span>{{ listing.salary }}</span>
        </div>
        <div class="meta-item" v-if="listing.employmentType">
          <i class="pi pi-briefcase"></i>
          <span>{{ listing.employmentType }}</span>
        </div>
        <div class="meta-item" v-if="listing.isRemote">
          <i class="pi pi-globe"></i>
          <span>Remote</span>
        </div>
      </div>

      <div class="card-footer">
        <div class="source-badge">
          <i class="pi pi-link"></i>
          <span>{{ listing.source }}</span>
        </div>
        <div v-if="listing.relevanceScore" :class="['match-score', matchScoreClass]">
          <i class="pi pi-star"></i>
          <span>{{ listing.relevanceScore }}% Match</span>
        </div>
      </div>
    </template>
  </Card>
</template>

<style scoped>
.listing-card {
  cursor: pointer;
  transition: all 0.2s ease;
  border: 1px solid #e2e8f0;
}

.listing-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  border-color: var(--p-primary-color, #3b82f6);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 0.75rem;
}

.title-section {
  flex: 1;
  min-width: 0;
}

.listing-title {
  font-size: 1.0625rem;
  font-weight: 600;
  color: #1e293b;
  margin: 0 0 0.25rem 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.listing-company {
  font-size: 0.9375rem;
  color: #64748b;
  margin: 0;
}

.card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}

.meta-item {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  color: #64748b;
}

.meta-item i {
  font-size: 0.875rem;
  color: #94a3b8;
}

.card-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 0.75rem;
  border-top: 1px solid #f1f5f9;
}

.source-badge {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.75rem;
  color: #94a3b8;
  text-transform: capitalize;
}

.source-badge i {
  font-size: 0.75rem;
}

.match-score {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 600;
  padding: 0.25rem 0.5rem;
  border-radius: 4px;
}

.match-score i {
  font-size: 0.75rem;
}

.score-high {
  background: #dcfce7;
  color: #16a34a;
}

.score-medium {
  background: #fef3c7;
  color: #d97706;
}

.score-low {
  background: #fee2e2;
  color: #dc2626;
}
</style>
