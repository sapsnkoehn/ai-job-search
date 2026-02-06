<script setup lang="ts">
import JobStatusPanel from '@/components/jobs/JobStatusPanel.vue';
import { useAuthStore } from '@/stores/auth';
import { useJobsStore } from '@/stores/jobs';
import { useListingsStore } from '@/stores/listings';
import { useSearchesStore } from '@/stores/searches';
import Button from 'primevue/button';
import Menu from 'primevue/menu';
import { computed } from 'vue';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const listingsStore = useListingsStore();
const searchesStore = useSearchesStore();
const jobsStore = useJobsStore();
const userMenu = ref();

const navItems = computed(() => [
  {
    label: 'Dashboard',
    icon: 'pi pi-home',
    route: '/dashboard',
    class: route.path === '/dashboard' ? 'active-link' : '',
  },
  {
    label: 'Listings',
    icon: 'pi pi-list',
    route: '/listings',
    class: route.path.startsWith('/listings') ? 'active-link' : '',
  },
  {
    label: 'Searches',
    icon: 'pi pi-search',
    route: '/searches',
    class: route.path === '/searches' ? 'active-link' : '',
  },
  {
    label: 'Settings',
    icon: 'pi pi-cog',
    route: '/settings',
    class: route.path === '/settings' ? 'active-link' : '',
  },
]);

const userMenuItems = ref([
  {
    label: 'Profile',
    icon: 'pi pi-user',
    command: () => router.push('/settings'),
  },
  {
    separator: true,
  },
  {
    label: 'Logout',
    icon: 'pi pi-sign-out',
    command: async () => {
      await authStore.logout();
      // Clear all store data on logout
      listingsStore.$reset();
      searchesStore.$reset();
      jobsStore.$reset();
      router.push('/login');
    },
  },
]);

function toggleUserMenu(event: Event) {
  userMenu.value.toggle(event);
}

function navigateTo(path: string) {
  router.push(path);
}
</script>

<template>
  <header class="app-header">
    <div class="header-content">
      <!-- Logo -->
      <div class="logo" role="banner" @click="navigateTo('/dashboard')" tabindex="0" @keydown.enter="navigateTo('/dashboard')">
        <i class="pi pi-briefcase" aria-hidden="true"></i>
        <span class="logo-text">AI Job Search</span>
      </div>

      <!-- Navigation -->
      <nav class="nav-links" aria-label="Main navigation">
        <button
          v-for="item in navItems"
          :key="item.route"
          :class="['nav-link', item.class]"
          :aria-current="item.class === 'active-link' ? 'page' : undefined"
          @click="navigateTo(item.route)"
        >
          <i :class="item.icon"></i>
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <!-- Right side actions -->
      <div class="header-actions">
        <!-- Job Status Panel -->
        <JobStatusPanel />

        <!-- User Menu -->
        <div class="user-section">
          <Button
            type="button"
            :label="authStore.user?.displayName || authStore.user?.email || 'User'"
            icon="pi pi-user"
            class="user-button"
            severity="secondary"
            text
            @click="toggleUserMenu"
          />
          <Menu ref="userMenu" :model="userMenuItems" :popup="true" />
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  background: white;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.08);
  position: sticky;
  top: 0;
  z-index: 1000;
  height: var(--header-height, 64px);
}

.header-content {
  max-width: 1400px;
  margin: 0 auto;
  padding: 0 1.5rem;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2rem;
}

.logo {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  color: var(--p-primary-color, #3b82f6);
  font-weight: 700;
  font-size: 1.25rem;
}

.logo i {
  font-size: 1.5rem;
}

.logo:hover {
  opacity: 0.9;
}

.nav-links {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.nav-link {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1rem;
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 0.9375rem;
  font-weight: 500;
  cursor: pointer;
  border-radius: 6px;
  transition: all 0.2s ease;
}

.nav-link:hover {
  background: #f1f5f9;
  color: #334155;
}

.nav-link.active-link {
  background: var(--p-primary-50, #eff6ff);
  color: var(--p-primary-color, #3b82f6);
}

.nav-link i {
  font-size: 1rem;
}

.user-section {
  display: flex;
  align-items: center;
}

.user-button {
  font-weight: 500;
}

/* Header actions (job status + user menu) */
.header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

/* Responsive */
@media (max-width: 768px) {
  .nav-links {
    display: none;
  }
  
  .logo-text {
    display: none;
  }
}
</style>
