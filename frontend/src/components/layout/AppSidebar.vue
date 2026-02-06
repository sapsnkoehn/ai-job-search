<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';

const router = useRouter();
const route = useRoute();

interface NavItem {
  label: string;
  icon: string;
  route: string;
}

const navItems: NavItem[] = [
  { label: 'Dashboard', icon: 'pi pi-home', route: '/dashboard' },
  { label: 'Listings', icon: 'pi pi-list', route: '/listings' },
  { label: 'Searches', icon: 'pi pi-search', route: '/searches' },
  { label: 'Settings', icon: 'pi pi-cog', route: '/settings' },
];

function isActive(itemRoute: string): boolean {
  if (itemRoute === '/listings') {
    return route.path.startsWith('/listings');
  }
  return route.path === itemRoute;
}

function navigateTo(path: string) {
  router.push(path);
}
</script>

<template>
  <aside class="app-sidebar">
    <nav class="sidebar-nav">
      <button
        v-for="item in navItems"
        :key="item.route"
        :class="['sidebar-link', { active: isActive(item.route) }]"
        @click="navigateTo(item.route)"
      >
        <i :class="item.icon"></i>
        <span>{{ item.label }}</span>
      </button>
    </nav>
  </aside>
</template>

<style scoped>
.app-sidebar {
  width: 240px;
  min-height: calc(100vh - var(--header-height, 64px));
  background: white;
  border-right: 1px solid #e2e8f0;
  padding: 1rem 0;
}

.sidebar-nav {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0 0.75rem;
}

.sidebar-link {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 0.9375rem;
  font-weight: 500;
  cursor: pointer;
  border-radius: 8px;
  transition: all 0.2s ease;
  text-align: left;
  width: 100%;
}

.sidebar-link:hover {
  background: #f1f5f9;
  color: #334155;
}

.sidebar-link.active {
  background: var(--p-primary-50, #eff6ff);
  color: var(--p-primary-color, #3b82f6);
}

.sidebar-link i {
  font-size: 1.125rem;
  width: 1.5rem;
  text-align: center;
}

@media (max-width: 1024px) {
  .app-sidebar {
    display: none;
  }
}
</style>
