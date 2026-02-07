<script setup lang="ts">
import AppHeader from '@/components/layout/AppHeader.vue';
import ListingCard from '@/components/listings/ListingCard.vue';
import { useListingsStore } from '@/stores/listings';
import { useSearchesStore } from '@/stores/searches';
import type { Listing } from '@/types';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

const router = useRouter();
const listingsStore = useListingsStore();
const searchesStore = useSearchesStore();

const searchQuery = ref('');

onMounted(async () => {
  await Promise.all([
    listingsStore.fetchStats(),
    listingsStore.fetchListings(),
    searchesStore.fetchSearches(),
  ]);
});

const stats = [
  {
    key: 'total',
    label: 'Total Listings',
    icon: 'pi pi-list',
    color: '#3b82f6',
    bgColor: '#eff6ff',
    getValue: () => listingsStore.stats?.total ?? 0,
  },
  {
    key: 'new',
    label: 'New',
    icon: 'pi pi-star',
    color: '#8b5cf6',
    bgColor: '#f5f3ff',
    getValue: () => listingsStore.stats?.byStatus?.['new'] ?? 0,
  },
  {
    key: 'applied',
    label: 'Applied',
    icon: 'pi pi-check-circle',
    color: '#10b981',
    bgColor: '#ecfdf5',
    getValue: () => listingsStore.stats?.byStatus?.['applied'] ?? 0,
  },
  {
    key: 'saved',
    label: 'Saved',
    icon: 'pi pi-bookmark',
    color: '#f59e0b',
    bgColor: '#fffbeb',
    getValue: () => listingsStore.stats?.byStatus?.['saved'] ?? 0,
  },
];

function navigateToListings() {
  router.push('/listings');
}

function handleListingClick(listing: Listing) {
  router.push(`/listings/${listing.id}`);
}

function handleQuickSearch() {
  if (searchQuery.value.trim()) {
    router.push({
      path: '/listings',
      query: { search: searchQuery.value.trim() },
    });
  }
}

async function retryLoad() {
  await Promise.all([listingsStore.fetchStats(), searchesStore.fetchSearches()]);
}
</script>

<template>
  <div class="dashboard-layout">
    <AppHeader />
    
    <main class="dashboard-content">
      <div class="dashboard-container">
        <!-- Page Header -->
        <div class="page-header">
          <h1>Dashboard</h1>
          <p>Welcome back! Here's an overview of your job search.</p>
        </div>

        <!-- Error Message -->
        <div v-if="listingsStore.error" class="error-message">
          <i class="pi pi-exclamation-circle"></i>
          <span>{{ listingsStore.error }}</span>
          <Button
            label="Retry"
            icon="pi pi-refresh"
            size="small"
            @click="retryLoad"
          />
        </div>

        <!-- Stats Cards -->
        <div class="stats-grid">
          <Card v-for="stat in stats" :key="stat.key" class="stat-card">
            <template #content>
              <div class="stat-content">
                <div 
                  class="stat-icon" 
                  :style="{ backgroundColor: stat.bgColor, color: stat.color }"
                >
                  <i :class="stat.icon"></i>
                </div>
                <div class="stat-info">
                  <span class="stat-value">{{ stat.getValue() }}</span>
                  <span class="stat-label">{{ stat.label }}</span>
                </div>
              </div>
            </template>
          </Card>
        </div>

        <!-- Quick Search -->
        <Card class="quick-search-card">
          <template #title>
            <div class="section-header">
              <i class="pi pi-search"></i>
              <span>Quick Search</span>
            </div>
          </template>
          <template #content>
            <div class="quick-search-form">
              <span class="p-input-icon-left search-input-wrapper">
                <i class="pi pi-search" />
                <InputText
                  v-model="searchQuery"
                  placeholder="Search job listings..."
                  class="search-input"
                  @keyup.enter="handleQuickSearch"
                />
              </span>
              <Button
                label="Search"
                icon="pi pi-arrow-right"
                iconPos="right"
                @click="handleQuickSearch"
              />
            </div>
          </template>
        </Card>

        <!-- Recent Listings -->
        <div class="recent-section">
          <div class="section-header-row">
            <div class="section-header">
              <i class="pi pi-clock"></i>
              <span>Recent Listings</span>
            </div>
            <Button
              label="View All"
              icon="pi pi-arrow-right"
              iconPos="right"
              text
              @click="navigateToListings"
            />
          </div>

          <div v-if="listingsStore.loading" class="loading-state">
            <i class="pi pi-spin pi-spinner"></i>
            <span>Loading listings...</span>
          </div>

          <div 
            v-else-if="listingsStore.listings?.length" 
            class="listings-grid"
          >
            <ListingCard
              v-for="listing in listingsStore.listings.slice(0, 6)"
              :key="listing.id"
              :listing="listing"
              @click="handleListingClick"
            />
          </div>

          <div v-else class="empty-state">
            <i class="pi pi-inbox"></i>
            <p>No recent listings found</p>
            <Button
              label="Run a Search"
              icon="pi pi-search"
              @click="router.push('/searches')"
            />
          </div>
        </div>

        <!-- Saved Searches Summary -->
        <Card class="searches-summary-card">
          <template #title>
            <div class="section-header-row">
              <div class="section-header">
                <i class="pi pi-bookmark"></i>
                <span>Saved Searches</span>
                <span v-if="searchesStore.searches.length" class="search-count-badge">
                  {{ searchesStore.searches.length }}
                </span>
              </div>
              <router-link to="/searches">
                <Button
                  label="Manage Searches"
                  icon="pi pi-arrow-right"
                  iconPos="right"
                  text
                  size="small"
                />
              </router-link>
            </div>
          </template>
          <template #content>
            <div v-if="searchesStore.activeSearches.length" class="searches-list">
              <div
                v-for="search in searchesStore.activeSearches.slice(0, 5)"
                :key="search.id"
                class="search-item"
                @click="router.push('/searches')"
              >
                <div class="search-info">
                  <span class="search-name">{{ search.name }}</span>
                  <span class="search-query">{{ search.searchParams?.keywords ?? 'No keywords' }}</span>
                </div>
                <span class="search-source">{{ search.sources?.join(', ') ?? 'No source' }}</span>
              </div>
              <div v-if="searchesStore.activeSearches.length > 5" class="more-searches">
                <router-link to="/searches">
                  +{{ searchesStore.activeSearches.length - 5 }} more searches
                </router-link>
              </div>
            </div>
            <div v-else class="empty-searches">
              <p>No active searches</p>
              <router-link to="/searches">
                <Button
                  label="Create Search"
                  icon="pi pi-plus"
                  size="small"
                />
              </router-link>
            </div>
          </template>
        </Card>
      </div>
    </main>
  </div>
</template>

<style scoped>
.dashboard-layout {
  min-height: 100vh;
  background: var(--app-bg, #f8fafc);
}

.dashboard-content {
  padding: 1.5rem;
}

.dashboard-container {
  max-width: 1200px;
  margin: 0 auto;
}

.page-header {
  margin-bottom: 1.5rem;
}

.page-header h1 {
  font-size: 1.75rem;
  font-weight: 700;
  color: #1e293b;
  margin: 0 0 0.5rem 0;
}

.page-header p {
  color: #64748b;
  margin: 0;
}

/* Stats Grid */
.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.stat-card {
  border: 1px solid #e2e8f0;
}

.stat-content {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.stat-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.25rem;
}

.stat-info {
  display: flex;
  flex-direction: column;
}

.stat-value {
  font-size: 1.5rem;
  font-weight: 700;
  color: #1e293b;
}

.stat-label {
  font-size: 0.875rem;
  color: #64748b;
}

/* Quick Search */
.quick-search-card {
  margin-bottom: 1.5rem;
  border: 1px solid #e2e8f0;
}

.section-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  color: #1e293b;
}

.section-header i {
  color: var(--p-primary-color, #3b82f6);
}

.quick-search-form {
  display: flex;
  gap: 1rem;
}

.search-input-wrapper {
  flex: 1;
}

.search-input {
  width: 100%;
}

/* Recent Section */
.recent-section {
  margin-bottom: 1.5rem;
}

.section-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}

.listings-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 1rem;
}

.loading-state,
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3rem;
  background: white;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  color: #64748b;
  gap: 1rem;
}

.loading-state i,
.empty-state i {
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

/* Searches Summary */
.searches-summary-card {
  border: 1px solid #e2e8f0;
}

.searches-summary-card .section-header-row {
  margin-bottom: 0;
}

.search-count-badge {
  background: var(--p-primary-color, #3b82f6);
  color: white;
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0.125rem 0.5rem;
  border-radius: 9999px;
  margin-left: 0.25rem;
}

.searches-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.search-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem;
  background: #f8fafc;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.search-item:hover {
  background: #e2e8f0;
}

.search-info {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.search-name {
  font-weight: 500;
  color: #1e293b;
}

.search-query {
  font-size: 0.8125rem;
  color: #64748b;
}

.search-source {
  font-size: 0.75rem;
  color: #94a3b8;
  text-transform: capitalize;
  background: white;
  padding: 0.25rem 0.5rem;
  border-radius: 4px;
  border: 1px solid #e2e8f0;
}

.empty-searches {
  text-align: center;
  padding: 1.5rem;
  color: #64748b;
}

.empty-searches p {
  margin: 0 0 1rem 0;
}

.more-searches {
  text-align: center;
  padding-top: 0.5rem;
}

.more-searches a {
  color: var(--p-primary-color, #3b82f6);
  font-size: 0.875rem;
  text-decoration: none;
}

.more-searches a:hover {
  text-decoration: underline;
}

@media (max-width: 768px) {
  .quick-search-form {
    flex-direction: column;
  }

  .stats-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
