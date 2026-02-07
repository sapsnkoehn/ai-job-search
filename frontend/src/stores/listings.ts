import * as listingsApi from '@/api/listings';
import type { ReclassifyResponse } from '@/api/listings';
import type {
  DashboardStats,
  Listing,
  ListingFilters,
  ListingStatus,
  ListListingsQuery,
  PaginationMeta,
  UpdateListingRequest,
} from '@/types';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

// Parameters that can be passed to fetchListings beyond the stored filters
type FetchListingsParams = Partial<Pick<ListListingsQuery, 'sortBy' | 'sortOrder'>>;

export const useListingsStore = defineStore('listings', () => {
  // State
  const listings = ref<Listing[]>([]);
  const currentListing = ref<Listing | null>(null);
  const loading = ref(false);
  const filters = ref<ListingFilters>({});
  const pagination = ref<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  });
  const stats = ref<DashboardStats | null>(null);
  const error = ref<string | null>(null);

  // Getters
  const listingCount = computed(() => listings.value.length);

  const newListings = computed(() => listings.value.filter((l: Listing) => l.status === 'new'));

  const savedListings = computed(() => listings.value.filter((l: Listing) => l.status === 'saved'));

  const appliedListings = computed(() =>
    listings.value.filter((l: Listing) => l.status === 'applied')
  );

  // Actions
  async function fetchListings(params: FetchListingsParams = {}): Promise<void> {
    loading.value = true;
    error.value = null;

    try {
      const response = await listingsApi.getListings({
        page: pagination.value.page,
        limit: pagination.value.limit,
        status: filters.value.status,
        source: filters.value.source,
        search: filters.value.search,
        minScore: filters.value.minScore,
        sortBy: params.sortBy,
        sortOrder: params.sortOrder,
      });

      // Backend returns { listings, pagination, stats } directly
      listings.value = response.listings;
      pagination.value = response.pagination;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to fetch listings';
    } finally {
      loading.value = false;
    }
  }

  async function fetchListing(id: string): Promise<Listing | null> {
    loading.value = true;
    error.value = null;

    try {
      const response = await listingsApi.getListing(id);
      // Backend returns { listing } directly
      currentListing.value = response.listing;
      return response.listing;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to fetch listing';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function updateListing(id: string, data: UpdateListingRequest): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      const response = await listingsApi.updateListing(id, data);
      // Backend returns { listing } directly
      const updatedListing = response.listing;

      // Update in listings array
      const index = listings.value.findIndex((l: Listing) => l.id === id);
      if (index !== -1) {
        listings.value[index] = updatedListing;
      }
      // Update current listing if same
      if (currentListing.value?.id === id) {
        currentListing.value = updatedListing;
      }
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to update listing';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function deleteListing(id: string): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      await listingsApi.deleteListing(id);
      // Backend returns { message } directly
      // Remove from listings array
      listings.value = listings.value.filter((l: Listing) => l.id !== id);
      // Clear current listing if same
      if (currentListing.value?.id === id) {
        currentListing.value = null;
      }
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to delete listing';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function bulkUpdate(ids: string[], status: ListingStatus): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      await listingsApi.bulkUpdate({ ids, updates: { status } });
      // Backend returns { updated: number } directly
      // Update listings in array
      listings.value = listings.value.map((l: Listing) =>
        ids.includes(l.id) ? { ...l, status } : l
      );
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to bulk update';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function bulkDelete(ids: string[]): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      await listingsApi.bulkDelete(ids);
      // Backend returns { deleted: number } directly
      // Remove from listings array
      listings.value = listings.value.filter((l: Listing) => !ids.includes(l.id));
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to bulk delete';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function fetchStats(): Promise<DashboardStats | null> {
    loading.value = true;
    error.value = null;

    try {
      const response = await listingsApi.getStats();
      // Backend returns stats directly
      stats.value = response;
      return response;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to fetch stats';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function reclassifyListing(id: string): Promise<ReclassifyResponse | null> {
    // Note: We don't set loading.value here to allow separate loading state for reclassify
    error.value = null;

    try {
      const response = await listingsApi.reclassifyListing(id);
      const updatedListing = response.listing;

      // Update in listings array
      const index = listings.value.findIndex((l: Listing) => l.id === id);
      if (index !== -1) {
        listings.value[index] = updatedListing;
      }
      // Update current listing if same
      if (currentListing.value?.id === id) {
        currentListing.value = updatedListing;
      }
      return response;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to reclassify listing';
      return null;
    }
  }

  function setFilters(newFilters: ListingFilters): void {
    filters.value = { ...filters.value, ...newFilters };
  }

  function clearFilters(): void {
    filters.value = {};
  }

  function setPage(page: number): void {
    pagination.value.page = page;
  }

  function setPageSize(limit: number): void {
    pagination.value.limit = limit;
    pagination.value.page = 1;
  }

  function clearError(): void {
    error.value = null;
  }

  function $reset(): void {
    listings.value = [];
    currentListing.value = null;
    loading.value = false;
    filters.value = {};
    pagination.value = {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
      hasNext: false,
      hasPrev: false,
    };
    stats.value = null;
    error.value = null;
  }

  return {
    // State
    listings,
    currentListing,
    loading,
    filters,
    pagination,
    stats,
    error,
    // Getters
    listingCount,
    newListings,
    savedListings,
    appliedListings,
    // Actions
    fetchListings,
    fetchListing,
    updateListing,
    deleteListing,
    bulkUpdate,
    bulkDelete,
    fetchStats,
    reclassifyListing,
    setFilters,
    clearFilters,
    setPage,
    setPageSize,
    clearError,
    $reset,
  };
});
