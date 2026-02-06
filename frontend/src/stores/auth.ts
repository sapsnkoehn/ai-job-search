import { ApiError, apiClient } from '@/api/client';
import type {
  AuthResponse,
  CurrentUserResponse,
  LoginCredentials,
  RegisterCredentials,
  User,
} from '@/types';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

export const useAuthStore = defineStore('auth', () => {
  // State
  const user = ref<User | null>(null);
  const token = ref<string | null>(localStorage.getItem('auth_token'));
  const loading = ref(false);
  const initialized = ref(false);
  const error = ref<string | null>(null);

  // Getters
  const isAuthenticated = computed(() => !!user.value && !!token.value);
  const isAdmin = computed(() => user.value?.role === 'admin');

  // Actions
  async function login(credentials: LoginCredentials): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      // Backend returns { user, token } directly
      const response = await apiClient.post<AuthResponse>('/auth/login', credentials);

      if (response.user && response.token) {
        user.value = response.user;
        token.value = response.token;
        localStorage.setItem('auth_token', response.token);
        return true;
      }

      error.value = 'Login failed - invalid response';
      return false;
    } catch (err) {
      if (err instanceof ApiError) {
        error.value = err.message;
      } else {
        error.value = err instanceof Error ? err.message : 'Login failed';
      }
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function register(credentials: RegisterCredentials): Promise<boolean> {
    loading.value = true;
    error.value = null;

    try {
      // Backend returns { user, token } directly
      const response = await apiClient.post<AuthResponse>('/auth/register', credentials);

      if (response.user && response.token) {
        user.value = response.user;
        token.value = response.token;
        localStorage.setItem('auth_token', response.token);
        return true;
      }

      error.value = 'Registration failed - invalid response';
      return false;
    } catch (err) {
      if (err instanceof ApiError) {
        error.value = err.message;
      } else {
        error.value = err instanceof Error ? err.message : 'Registration failed';
      }
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function logout(): Promise<void> {
    loading.value = true;

    try {
      await apiClient.post('/auth/logout', {});
    } catch {
      // Continue with logout even if API call fails
    } finally {
      user.value = null;
      token.value = null;
      localStorage.removeItem('auth_token');
      loading.value = false;
    }
  }

  async function checkAuth(): Promise<void> {
    if (!token.value) {
      initialized.value = true;
      return;
    }

    loading.value = true;

    try {
      // Backend returns { user } directly
      const response = await apiClient.get<CurrentUserResponse>('/auth/me');

      if (response.user) {
        user.value = response.user;
      } else {
        // Token is invalid, clear it
        user.value = null;
        token.value = null;
        localStorage.removeItem('auth_token');
      }
    } catch {
      // Token is invalid, clear it
      user.value = null;
      token.value = null;
      localStorage.removeItem('auth_token');
    } finally {
      loading.value = false;
      initialized.value = true;
    }
  }

  async function getMe(): Promise<User | null> {
    if (!token.value) {
      return null;
    }

    try {
      // Backend returns { user } directly
      const response = await apiClient.get<CurrentUserResponse>('/auth/me');

      if (response.user) {
        user.value = response.user;
        return response.user;
      }
      return null;
    } catch {
      return null;
    }
  }

  function clearError(): void {
    error.value = null;
  }

  function $reset(): void {
    user.value = null;
    token.value = null;
    loading.value = false;
    initialized.value = false;
    error.value = null;
    localStorage.removeItem('auth_token');
  }

  return {
    // State
    user,
    token,
    loading,
    initialized,
    error,
    // Getters
    isAuthenticated,
    isAdmin,
    // Actions
    login,
    register,
    logout,
    checkAuth,
    getMe,
    clearError,
    $reset,
  };
});
