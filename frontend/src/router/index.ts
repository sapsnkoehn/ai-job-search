import { useAuthStore } from '@/stores/auth';
import { type RouteRecordRaw, createRouter, createWebHistory } from 'vue-router';

// Augment route meta type
declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean;
    guest?: boolean;
    title?: string;
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/views/HomeView.vue'),
    meta: { requiresAuth: false, title: 'AI Job Search' },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { guest: true, title: 'Sign In' },
  },
  {
    path: '/register',
    name: 'register',
    component: () => import('@/views/RegisterView.vue'),
    meta: { guest: true, title: 'Create Account' },
  },
  {
    path: '/dashboard',
    name: 'dashboard',
    component: () => import('@/views/DashboardView.vue'),
    meta: { requiresAuth: true, title: 'Dashboard' },
  },
  {
    path: '/listings',
    name: 'listings',
    component: () => import('@/views/ListingsView.vue'),
    meta: { requiresAuth: true, title: 'Job Listings' },
  },
  {
    path: '/listings/:id',
    name: 'listing-detail',
    component: () => import('@/views/ListingDetailView.vue'),
    meta: { requiresAuth: true, title: 'Listing Details' },
  },
  {
    path: '/searches',
    name: 'searches',
    component: () => import('@/views/SearchesView.vue'),
    meta: { requiresAuth: true, title: 'Saved Searches' },
  },
  {
    path: '/settings',
    name: 'settings',
    component: () => import('@/views/SettingsView.vue'),
    meta: { requiresAuth: true, title: 'Settings' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/views/NotFoundView.vue'),
    meta: { title: 'Page Not Found' },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

// Navigation guards
router.beforeEach(async (to, _from, next) => {
  const authStore = useAuthStore();

  // Initialize auth state if not done yet
  if (!authStore.initialized) {
    await authStore.checkAuth();
  }

  const requiresAuth = to.meta.requiresAuth === true;
  const isGuestOnly = to.meta.guest === true;

  // Update document title
  const title = to.meta.title as string | undefined;
  document.title = title ? `${title} | AI Job Search` : 'AI Job Search';

  if (requiresAuth && !authStore.isAuthenticated) {
    // Redirect to login if auth required but not authenticated
    next({ name: 'login', query: { redirect: to.fullPath } });
  } else if (isGuestOnly && authStore.isAuthenticated) {
    // Redirect to dashboard if already authenticated and accessing guest-only page
    next({ name: 'dashboard' });
  } else {
    next();
  }
});

export default router;
