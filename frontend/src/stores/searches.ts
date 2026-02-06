import * as searchesApi from '@/api/searches';
import type {
  CreateSearchRequest,
  RunSearchResponse,
  SavedSearch,
  UpdateSearchRequest,
} from '@/types';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

export const useSearchesStore = defineStore('searches', () => {
  // State
  const searches = ref<SavedSearch[]>([]);
  const currentSearch = ref<SavedSearch | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);

  // Getters
  const searchCount = computed(() => searches.value.length);

  const activeSearches = computed(() => searches.value.filter((s: SavedSearch) => s.isActive));

  // Actions
  async function fetchSearches(): Promise<void> {
    loading.value = true;
    error.value = null;

    try {
      const response = await searchesApi.getSearches();
      // Backend returns { searches } directly
      searches.value = response.searches;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to fetch searches';
    } finally {
      loading.value = false;
    }
  }

  async function createSearch(data: CreateSearchRequest): Promise<SavedSearch | null> {
    loading.value = true;
    error.value = null;

    try {
      const response = await searchesApi.createSearch(data);
      // Backend returns { search } directly
      searches.value.push(response.search);
      return response.search;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to create search';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function fetchSearch(id: string): Promise<SavedSearch | null> {
    loading.value = true;
    error.value = null;

    try {
      const response = await searchesApi.getSearch(id);
      // Backend returns { search } directly
      currentSearch.value = response.search;
      return response.search;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to fetch search';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function updateSearch(id: string, data: UpdateSearchRequest): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      const response = await searchesApi.updateSearch(id, data);
      // Backend returns { search } directly
      const updatedSearch = response.search;

      // Update in searches array
      const index = searches.value.findIndex((s: SavedSearch) => s.id === id);
      if (index !== -1) {
        searches.value[index] = updatedSearch;
      }
      // Update current search if same
      if (currentSearch.value?.id === id) {
        currentSearch.value = updatedSearch;
      }
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to update search';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function deleteSearch(id: string): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      await searchesApi.deleteSearch(id);
      // Backend returns { message } directly
      // Remove from searches array
      searches.value = searches.value.filter((s: SavedSearch) => s.id !== id);
      // Clear current search if same
      if (currentSearch.value?.id === id) {
        currentSearch.value = null;
      }
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to delete search';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function runSearch(id: string): Promise<RunSearchResponse | null> {
    loading.value = true;
    error.value = null;

    try {
      const response = await searchesApi.runSearch(id);
      // Backend returns { message, jobId, search } directly
      return response;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to run search';
      return null;
    } finally {
      loading.value = false;
    }
  }

  function clearError(): void {
    error.value = null;
  }

  function $reset(): void {
    searches.value = [];
    currentSearch.value = null;
    loading.value = false;
    error.value = null;
  }

  return {
    // State
    searches,
    currentSearch,
    loading,
    error,
    // Getters
    searchCount,
    activeSearches,
    // Actions
    fetchSearches,
    createSearch,
    fetchSearch,
    updateSearch,
    deleteSearch,
    runSearch,
    clearError,
    $reset,
  };
});
