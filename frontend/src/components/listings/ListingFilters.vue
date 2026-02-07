<script setup lang="ts">
import type { ListingFilters } from '@/types';
import { JOB_SOURCES } from '@/types';
import Button from 'primevue/button';
import Dropdown from 'primevue/dropdown';
import InputText from 'primevue/inputtext';
import { onUnmounted, ref, watch } from 'vue';

interface Props {
  modelValue: ListingFilters;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  'update:modelValue': [value: ListingFilters];
  apply: [filters: ListingFilters];
  reset: [];
}>();

const localFilters = ref<ListingFilters>({ ...props.modelValue });
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => props.modelValue,
  (newVal) => {
    localFilters.value = { ...newVal };
  },
  { deep: true }
);

// Cleanup debounce timer on unmount
onUnmounted(() => {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
  }
});

const statusOptions = [
  { label: 'All Statuses', value: undefined },
  { label: 'New', value: 'new' },
  { label: 'Viewed', value: 'viewed' },
  { label: 'Saved', value: 'saved' },
  { label: 'Applied', value: 'applied' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Archived', value: 'archived' },
];

// Generate source options from JOB_SOURCES constant
const sourceOptions = [
  { label: 'All Sources', value: undefined },
  ...JOB_SOURCES.map((source) => ({
    label: source.charAt(0).toUpperCase() + source.slice(1),
    value: source,
  })),
];

// Min AI Score options
const minScoreOptions = [
  { label: 'Any Score', value: undefined },
  { label: '25+', value: 25 },
  { label: '50+', value: 50 },
  { label: '70+', value: 70 },
  { label: '80+', value: 80 },
  { label: '90+', value: 90 },
];

function applyFilters() {
  emit('update:modelValue', { ...localFilters.value });
  emit('apply', { ...localFilters.value });
}

function resetFilters() {
  localFilters.value = {};
  emit('update:modelValue', {});
  emit('reset');
}

function handleSearchInput(event: Event) {
  const target = event.target as HTMLInputElement;
  localFilters.value.search = target.value || undefined;

  // Debounce search input to prevent excessive API calls
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
  }
  searchDebounceTimer = setTimeout(() => {
    emit('update:modelValue', { ...localFilters.value });
  }, 300);
}
</script>

<template>
  <div class="listing-filters">
    <div class="filters-row">
      <div class="filter-group search-group">
        <span class="p-input-icon-left">
          <i class="pi pi-search" />
          <InputText
            :value="localFilters.search || ''"
            placeholder="Search listings..."
            class="search-input"
            @input="handleSearchInput"
            @keyup.enter="applyFilters"
          />
        </span>
      </div>

      <div class="filter-group">
        <Dropdown
          v-model="localFilters.status"
          :options="statusOptions"
          optionLabel="label"
          optionValue="value"
          placeholder="Status"
          class="filter-dropdown"
        />
      </div>

      <div class="filter-group">
        <Dropdown
          v-model="localFilters.source"
          :options="sourceOptions"
          optionLabel="label"
          optionValue="value"
          placeholder="Source"
          class="filter-dropdown"
        />
      </div>

      <div class="filter-group">
        <Dropdown
          v-model="localFilters.minScore"
          :options="minScoreOptions"
          optionLabel="label"
          optionValue="value"
          placeholder="Min Score"
          class="filter-dropdown"
        />
      </div>

      <div class="filter-actions">
        <Button
          label="Apply"
          icon="pi pi-check"
          severity="primary"
          size="small"
          @click="applyFilters"
        />
        <Button
          label="Reset"
          icon="pi pi-times"
          severity="secondary"
          size="small"
          text
          @click="resetFilters"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.listing-filters {
  background: white;
  padding: 1rem;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  margin-bottom: 1rem;
}

.filters-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.filter-group {
  flex-shrink: 0;
}

.search-group {
  flex: 1;
  min-width: 200px;
}

.search-input {
  width: 100%;
}

.filter-dropdown {
  min-width: 130px;
}

.filter-actions {
  display: flex;
  gap: 0.5rem;
  margin-left: auto;
}

@media (max-width: 768px) {
  .filters-row {
    flex-direction: column;
    align-items: stretch;
  }

  .filter-group {
    width: 100%;
  }

  .filter-dropdown {
    width: 100%;
  }

  .filter-actions {
    margin-left: 0;
    justify-content: flex-end;
  }
}
</style>
