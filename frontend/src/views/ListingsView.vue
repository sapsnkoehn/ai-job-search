<script setup lang="ts">
import AppHeader from '@/components/layout/AppHeader.vue';
import ListingFilters from '@/components/listings/ListingFilters.vue';
import { usePersistedState } from '@/composables/usePersistedState';
import { useListingsStore } from '@/stores/listings';
import type { Listing, ListingFilters as ListingFiltersType, ListingStatus, ListListingsQuery } from '@/types';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import type { DataTableSortEvent } from 'primevue/datatable';
import Dropdown from 'primevue/dropdown';
import Paginator from 'primevue/paginator';
import Tag from 'primevue/tag';
import { useConfirm } from 'primevue/useconfirm';
import { useToast } from 'primevue/usetoast';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const router = useRouter();
const route = useRoute();
const toast = useToast();
const confirm = useConfirm();
const listingsStore = useListingsStore();

// API sort field type
type SortByField = NonNullable<ListListingsQuery['sortBy']>;

// Persisted UI state
const persistedPageSize = usePersistedState('listings_pageSize', 20);
const persistedSortField = usePersistedState<SortByField>('listings_sortField', 'createdAt');
const persistedSortOrder = usePersistedState<'asc' | 'desc'>('listings_sortOrder', 'desc');
const persistedFilters = usePersistedState<ListingFiltersType>('listings_filters', {});

// Local state
const filters = ref<ListingFiltersType>({ ...persistedFilters.value });
const selectedListings = ref<Listing[]>([]);
const sortField = ref<string>(persistedSortField.value);
const sortOrder = ref<1 | -1>(persistedSortOrder.value === 'desc' ? -1 : 1);

const bulkStatusOptions = [
  { label: 'Mark as New', value: 'new' },
  { label: 'Mark as Viewed', value: 'viewed' },
  { label: 'Mark as Saved', value: 'saved' },
  { label: 'Mark as Applied', value: 'applied' },
  { label: 'Mark as Rejected', value: 'rejected' },
  { label: 'Mark as Archived', value: 'archived' },
];

// Page size options including 1000
const pageSizeOptions = [10, 25, 50, 100, 1000];

// Showing X of Y text
const showingText = computed(() => {
  const { page, limit, total } = listingsStore.pagination;
  const start = (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);
  if (total === 0) return 'No listings';
  return `Showing ${start}-${end} of ${total} listings`;
});

onMounted(async () => {
  // Check for search query param
  if (route.query.search) {
    filters.value.search = route.query.search as string;
  }
  
  // Apply persisted page size
  listingsStore.setPageSize(persistedPageSize.value);
  
  await loadListings();
});

watch(
  () => route.query,
  () => {
    if (route.query.search) {
      filters.value.search = route.query.search as string;
      loadListings();
    }
  }
);

// Watch for filter changes to persist them
watch(
  filters,
  (newFilters) => {
    persistedFilters.value = { ...newFilters };
  },
  { deep: true }
);

async function loadListings() {
  listingsStore.setFilters(filters.value);
  
  // Pass sort params to store
  const sortBy = mapSortFieldToApi(sortField.value);
  const sortOrderApi: 'asc' | 'desc' = sortOrder.value === -1 ? 'desc' : 'asc';
  
  await listingsStore.fetchListings({
    sortBy,
    sortOrder: sortOrderApi,
  });
}

// Map DataTable sort field to API sort field
function mapSortFieldToApi(field: string): SortByField {
  const fieldMap: Record<string, SortByField> = {
    title: 'title',
    company: 'company',
    relevanceScore: 'relevanceScore',
    createdAt: 'createdAt',
    postedAt: 'postedAt',
    salaryMax: 'salaryMax',
  };
  
  return fieldMap[field] || 'createdAt';
}

function handleFiltersApply(newFilters: ListingFiltersType) {
  filters.value = newFilters;
  listingsStore.setPage(1);
  loadListings();
}

function handleFiltersReset() {
  filters.value = {};
  listingsStore.setPage(1);
  loadListings();
}

function handleRowClick(event: { data: Listing }) {
  router.push(`/listings/${event.data.id}`);
}

function onPageChange(event: { page: number; rows: number }) {
  listingsStore.setPage(event.page + 1);
  listingsStore.setPageSize(event.rows);
  
  // Persist page size
  persistedPageSize.value = event.rows;
  
  loadListings();
}

// Handle server-side sorting
function onSort(event: DataTableSortEvent) {
  sortField.value = (event.sortField as string) || 'createdAt';
  sortOrder.value = event.sortOrder === 1 ? 1 : -1;
  
  // Persist sort settings
  persistedSortField.value = mapSortFieldToApi(sortField.value);
  persistedSortOrder.value = sortOrder.value === -1 ? 'desc' : 'asc';
  
  // Reset to page 1 when sorting changes
  listingsStore.setPage(1);
  loadListings();
}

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

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

async function handleBulkStatusChange(status: ListingStatus) {
  if (selectedListings.value.length === 0) {
    toast.add({
      severity: 'warn',
      summary: 'No Selection',
      detail: 'Please select listings to update',
      life: 3000,
    });
    return;
  }

  const ids = selectedListings.value.map((l) => l.id);
  const success = await listingsStore.bulkUpdate(ids, status);

  if (success) {
    toast.add({
      severity: 'success',
      summary: 'Updated',
      detail: `${ids.length} listing(s) updated`,
      life: 3000,
    });
    selectedListings.value = [];
    // Refresh the list to get updated data
    await loadListings();
  } else {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: 'Failed to update listings',
      life: 3000,
    });
  }
}

function onBulkStatusDropdownChange(e: { value: ListingStatus }) {
  handleBulkStatusChange(e.value);
}

function handleBulkDelete() {
  if (selectedListings.value.length === 0) {
    toast.add({
      severity: 'warn',
      summary: 'No Selection',
      detail: 'Please select listings to delete',
      life: 3000,
    });
    return;
  }

  confirm.require({
    message: `Are you sure you want to delete ${selectedListings.value.length} listing(s)?`,
    header: 'Confirm Delete',
    icon: 'pi pi-exclamation-triangle',
    rejectClass: 'p-button-secondary p-button-outlined',
    acceptClass: 'p-button-danger',
    accept: async () => {
      const ids = selectedListings.value.map((l) => l.id);
      const success = await listingsStore.bulkDelete(ids);

      if (success) {
        toast.add({
          severity: 'success',
          summary: 'Deleted',
          detail: `${ids.length} listing(s) deleted`,
          life: 3000,
        });
        selectedListings.value = [];
        // Refresh the list after deletion
        await listingsStore.fetchListings();
      } else {
        toast.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Failed to delete listings',
          life: 3000,
        });
      }
    },
  });
}

const hasSelection = computed(() => selectedListings.value.length > 0);
</script>

<template>
  <div class="listings-layout">
    <AppHeader />
    
    <main class="listings-content">
      <div class="listings-container">
        <!-- Page Header -->
        <div class="page-header">
          <div class="header-left">
            <h1>Job Listings</h1>
            <p class="total-count">{{ showingText }}</p>
          </div>
        </div>

        <!-- Filters -->
        <ListingFilters
          v-model="filters"
          @apply="handleFiltersApply"
          @reset="handleFiltersReset"
        />

        <!-- Bulk Actions -->
        <div v-if="hasSelection" class="bulk-actions">
          <span class="selection-count">
            {{ selectedListings.length }} selected
          </span>
          <Dropdown
            :options="bulkStatusOptions"
            optionLabel="label"
            optionValue="value"
            placeholder="Change Status"
            class="bulk-status-dropdown"
            @change="onBulkStatusDropdownChange"
          />
          <Button
            label="Delete"
            icon="pi pi-trash"
            severity="danger"
            outlined
            size="small"
            @click="handleBulkDelete"
          />
        </div>

        <!-- Error Message -->
        <div v-if="listingsStore.error" class="error-message">
          <i class="pi pi-exclamation-circle"></i>
          <span>{{ listingsStore.error }}</span>
          <Button
            label="Retry"
            icon="pi pi-refresh"
            size="small"
            @click="loadListings"
          />
        </div>

        <!-- Data Table -->
        <div class="table-container">
          <DataTable
            v-model:selection="selectedListings"
            v-model:sortField="sortField"
            v-model:sortOrder="sortOrder"
            :value="listingsStore.listings"
            :loading="listingsStore.loading"
            dataKey="id"
            selectionMode="multiple"
            scrollable
            scrollHeight="flex"
            class="listings-table"
            :lazy="true"
            @row-click="handleRowClick"
            @sort="onSort"
          >
            <Column selectionMode="multiple" headerStyle="width: 3rem" />
            
            <Column field="title" header="Title" sortable style="min-width: 200px">
              <template #body="{ data }">
                <div class="title-cell">
                  <span class="listing-title">{{ data.title }}</span>
                  <span class="listing-company">{{ data.company }}</span>
                </div>
              </template>
            </Column>
            
            <Column field="location" header="Location" style="min-width: 150px">
              <template #body="{ data }">
                <div class="location-cell">
                  <i class="pi pi-map-marker"></i>
                  <span>{{ data.location || 'Not specified' }}</span>
                </div>
              </template>
            </Column>
            
            <Column field="source" header="Source" style="min-width: 100px">
              <template #body="{ data }">
                <span class="source-badge">{{ data.source }}</span>
              </template>
            </Column>
            
            <Column field="status" header="Status" style="min-width: 120px">
              <template #body="{ data }">
                <Tag :value="data.status" :severity="getStatusSeverity(data.status)" />
              </template>
            </Column>
            
            <Column field="relevanceScore" header="Match" sortable style="min-width: 80px">
              <template #body="{ data }">
                <span v-if="data.relevanceScore" class="match-score">
                  {{ data.relevanceScore }}%
                </span>
                <span v-else class="no-score">-</span>
              </template>
            </Column>
            
            <Column field="createdAt" header="Added" sortable style="min-width: 100px">
              <template #body="{ data }">
                <span class="date-cell">{{ formatDate(data.createdAt) }}</span>
              </template>
            </Column>

            <template #empty>
              <div class="empty-table">
                <i class="pi pi-inbox"></i>
                <p>No listings found</p>
              </div>
            </template>
          </DataTable>
        </div>

        <!-- Paginator -->
        <Paginator
          :rows="listingsStore.pagination.limit"
          :totalRecords="listingsStore.pagination.total"
          :first="(listingsStore.pagination.page - 1) * listingsStore.pagination.limit"
          :rowsPerPageOptions="pageSizeOptions"
          @page="onPageChange"
        />
      </div>
    </main>
  </div>
</template>

<style scoped>
.listings-layout {
  min-height: 100vh;
  background: var(--app-bg, #f8fafc);
}

.listings-content {
  padding: 1.5rem;
}

.listings-container {
  max-width: 1400px;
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

.header-left .total-count {
  color: #64748b;
  margin: 0;
  font-size: 0.875rem;
}

/* Bulk Actions */
.bulk-actions {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 1rem;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  border-radius: 8px;
  margin-bottom: 1rem;
}

.selection-count {
  font-weight: 500;
  color: #1e40af;
}

.bulk-status-dropdown {
  min-width: 160px;
}

/* Table Container */
.table-container {
  background: white;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  margin-bottom: 1rem;
  overflow: hidden;
}

.listings-table {
  border: none;
}

.listings-table :deep(.p-datatable-tbody > tr) {
  cursor: pointer;
}

.listings-table :deep(.p-datatable-tbody > tr:hover) {
  background: #f8fafc;
}

/* Cell Styles */
.title-cell {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.listing-title {
  font-weight: 500;
  color: #1e293b;
}

.listing-company {
  font-size: 0.8125rem;
  color: #64748b;
}

.location-cell {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  color: #64748b;
  font-size: 0.875rem;
}

.location-cell i {
  font-size: 0.75rem;
  color: #94a3b8;
}

.source-badge {
  text-transform: capitalize;
  font-size: 0.8125rem;
  color: #64748b;
}

.match-score {
  font-weight: 600;
  color: #10b981;
}

.no-score {
  color: #cbd5e1;
}

.date-cell {
  font-size: 0.8125rem;
  color: #64748b;
}

/* Empty State */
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

@media (max-width: 768px) {
  .bulk-actions {
    flex-wrap: wrap;
  }
}
</style>
