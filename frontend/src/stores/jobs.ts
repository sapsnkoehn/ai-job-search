import * as jobsApi from '@/api/jobs';
import type { JobResponse, JobSummary, ListJobsQuery } from '@/types';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

/**
 * Polling interval in milliseconds when jobs are active
 */
const ACTIVE_POLL_INTERVAL = 5000; // 5 seconds

/**
 * Polling interval when no jobs are active
 */
const IDLE_POLL_INTERVAL = 30000; // 30 seconds

export const useJobsStore = defineStore('jobs', () => {
  // ============================================================================
  // State
  // ============================================================================

  const jobs = ref<JobResponse[]>([]);
  const summary = ref<JobSummary>({
    pending: 0,
    running: 0,
    completed: 0,
    failed: 0,
  });
  const loading = ref(false);
  const error = ref<string | null>(null);
  const lastFetchedAt = ref<Date | null>(null);

  // Polling state
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  const isPolling = ref(false);

  // ============================================================================
  // Getters
  // ============================================================================

  /** Total count of active jobs (pending + running) */
  const activeJobCount = computed(() => summary.value.pending + summary.value.running);

  /** Whether there are any active jobs */
  const hasActiveJobs = computed(() => activeJobCount.value > 0);

  /** Get jobs by status */
  const jobsByStatus = computed(() => ({
    pending: jobs.value.filter((j) => j.status === 'pending'),
    running: jobs.value.filter((j) => j.status === 'running'),
    completed: jobs.value.filter((j) => j.status === 'completed'),
    failed: jobs.value.filter((j) => j.status === 'failed'),
  }));

  /** Get recent jobs (last 10) */
  const recentJobs = computed(() => jobs.value.slice(0, 10));

  /** Get failed jobs */
  const failedJobs = computed(() => jobs.value.filter((j) => j.status === 'failed'));

  // ============================================================================
  // Actions
  // ============================================================================

  /**
   * Fetch jobs from the API
   */
  async function fetchJobs(query?: ListJobsQuery): Promise<void> {
    loading.value = true;
    error.value = null;

    try {
      const response = await jobsApi.fetchJobs(query);
      jobs.value = response.jobs;
      summary.value = response.summary;
      lastFetchedAt.value = new Date();
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to fetch jobs';
      console.error('[JobsStore] Failed to fetch jobs:', err);
    } finally {
      loading.value = false;
    }
  }

  /**
   * Fetch a single job by ID
   */
  async function fetchJob(id: string): Promise<JobResponse | null> {
    try {
      const response = await jobsApi.fetchJob(id);
      
      // Update in the jobs array if it exists
      const index = jobs.value.findIndex((j) => j.id === id);
      if (index !== -1) {
        jobs.value[index] = response.job;
      }
      
      return response.job;
    } catch (err) {
      console.error('[JobsStore] Failed to fetch job:', err);
      return null;
    }
  }

  /**
   * Start polling for job updates
   */
  function startPolling(): void {
    if (isPolling.value) {
      return;
    }

    isPolling.value = true;
    console.log('[JobsStore] Starting job polling');
    schedulePoll();
  }

  /**
   * Stop polling for job updates
   */
  function stopPolling(): void {
    if (!isPolling.value) {
      return;
    }

    isPolling.value = false;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    console.log('[JobsStore] Stopped job polling');
  }

  /**
   * Schedule the next poll
   */
  function schedulePoll(): void {
    if (!isPolling.value) {
      return;
    }

    // Use shorter interval when jobs are active
    const interval = hasActiveJobs.value ? ACTIVE_POLL_INTERVAL : IDLE_POLL_INTERVAL;

    pollTimer = setTimeout(async () => {
      await fetchJobs();
      schedulePoll();
    }, interval);
  }

  /**
   * Refresh jobs immediately (useful after starting a search)
   */
  async function refresh(): Promise<void> {
    await fetchJobs();
  }

  /**
   * Clear error state
   */
  function clearError(): void {
    error.value = null;
  }

  /**
   * Reset store state
   */
  function $reset(): void {
    stopPolling();
    jobs.value = [];
    summary.value = {
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
    };
    loading.value = false;
    error.value = null;
    lastFetchedAt.value = null;
  }

  return {
    // State
    jobs,
    summary,
    loading,
    error,
    lastFetchedAt,
    isPolling,

    // Getters
    activeJobCount,
    hasActiveJobs,
    jobsByStatus,
    recentJobs,
    failedJobs,

    // Actions
    fetchJobs,
    fetchJob,
    startPolling,
    stopPolling,
    refresh,
    clearError,
    $reset,
  };
});
