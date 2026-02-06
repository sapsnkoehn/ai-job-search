<script setup lang="ts">
import { apiClient } from '@/api/client';
import { getSettings, updateProfile, updateSettings } from '@/api/settings';
import AppHeader from '@/components/layout/AppHeader.vue';
import { useAuthStore } from '@/stores/auth';
import type { NotificationFrequency, RemotePreference, Theme, UserSettings } from '@/types';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Divider from 'primevue/divider';
import Dropdown from 'primevue/dropdown';
import InputSwitch from 'primevue/inputswitch';
import InputText from 'primevue/inputtext';
import Password from 'primevue/password';
import { useToast } from 'primevue/usetoast';
import { onMounted, ref } from 'vue';

const toast = useToast();
const authStore = useAuthStore();

const profileForm = ref({
  name: '',
  email: '',
});

const passwordForm = ref({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});

const settings = ref<UserSettings>({
  emailNotifications: true,
  notificationFrequency: 'daily',
  theme: 'system',
  remotePreference: 'any',
  defaultKeywords: [],
  defaultLocations: [],
  defaultListingsPerPage: 20,
});

const frequencyOptions: { label: string; value: NotificationFrequency }[] = [
  { label: 'Immediate', value: 'immediate' },
  { label: 'Daily', value: 'daily' },
  { label: 'Weekly', value: 'weekly' },
];

const remoteOptions: { label: string; value: RemotePreference }[] = [
  { label: 'Any', value: 'any' },
  { label: 'Remote Only', value: 'remote' },
  { label: 'Hybrid', value: 'hybrid' },
  { label: 'On-site', value: 'onsite' },
];

const themeOptions: { label: string; value: Theme }[] = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
];

const savingProfile = ref(false);
const savingPassword = ref(false);
const savingSettings = ref(false);
const loadingSettings = ref(false);

onMounted(() => {
  if (authStore.user) {
    profileForm.value.name = authStore.user.displayName || '';
    profileForm.value.email = authStore.user.email;
  }
  loadSettings();
});

async function loadSettings() {
  loadingSettings.value = true;
  try {
    const response = await getSettings();
    if (response.settings) {
      settings.value = {
        ...settings.value,
        ...response.settings,
      };
    }
  } catch (err) {
    console.error('Failed to load settings:', err);
    // Use defaults if settings not found - no toast needed
  } finally {
    loadingSettings.value = false;
  }
}

async function handleProfileUpdate() {
  if (!profileForm.value.name || !profileForm.value.email) {
    toast.add({
      severity: 'warn',
      summary: 'Validation Error',
      detail: 'Name and email are required',
      life: 3000,
    });
    return;
  }

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(profileForm.value.email)) {
    toast.add({
      severity: 'error',
      summary: 'Validation Error',
      detail: 'Please enter a valid email address',
      life: 3000,
    });
    return;
  }

  savingProfile.value = true;

  try {
    const response = await updateProfile({
      displayName: profileForm.value.name,
      email: profileForm.value.email,
    });

    // Update local auth store with new user data
    if (response.user) {
      authStore.user = response.user;
    }

    toast.add({
      severity: 'success',
      summary: 'Updated',
      detail: 'Profile updated successfully',
      life: 3000,
    });
  } catch (err) {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: err instanceof Error ? err.message : 'Failed to update profile',
      life: 3000,
    });
  } finally {
    savingProfile.value = false;
  }
}

async function handlePasswordChange() {
  if (
    !passwordForm.value.currentPassword ||
    !passwordForm.value.newPassword ||
    !passwordForm.value.confirmPassword
  ) {
    toast.add({
      severity: 'warn',
      summary: 'Validation Error',
      detail: 'All password fields are required',
      life: 3000,
    });
    return;
  }

  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    toast.add({
      severity: 'warn',
      summary: 'Validation Error',
      detail: 'New passwords do not match',
      life: 3000,
    });
    return;
  }

  if (passwordForm.value.newPassword.length < 8) {
    toast.add({
      severity: 'warn',
      summary: 'Validation Error',
      detail: 'Password must be at least 8 characters',
      life: 3000,
    });
    return;
  }

  savingPassword.value = true;

  try {
    await apiClient.post<{ message: string; token: string }>('/auth/change-password', {
      currentPassword: passwordForm.value.currentPassword,
      newPassword: passwordForm.value.newPassword,
    });

    passwordForm.value = {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    };
    toast.add({
      severity: 'success',
      summary: 'Updated',
      detail: 'Password changed successfully',
      life: 3000,
    });
  } catch (err) {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: err instanceof Error ? err.message : 'Failed to change password',
      life: 3000,
    });
  } finally {
    savingPassword.value = false;
  }
}

async function handleSettingsSave() {
  savingSettings.value = true;

  try {
    const response = await updateSettings({
      settings: {
        emailNotifications: settings.value.emailNotifications,
        notificationFrequency: settings.value.notificationFrequency,
        theme: settings.value.theme,
        remotePreference: settings.value.remotePreference,
        defaultKeywords: settings.value.defaultKeywords,
        defaultLocations: settings.value.defaultLocations,
        defaultListingsPerPage: settings.value.defaultListingsPerPage,
        preferredSalaryMin: settings.value.preferredSalaryMin,
        preferredSalaryMax: settings.value.preferredSalaryMax,
        salaryCurrency: settings.value.salaryCurrency,
      },
    });

    // Update local settings with response
    if (response.settings) {
      settings.value = {
        ...settings.value,
        ...response.settings,
      };
    }

    toast.add({
      severity: 'success',
      summary: 'Saved',
      detail: 'Settings saved successfully',
      life: 3000,
    });
  } catch (err) {
    toast.add({
      severity: 'error',
      summary: 'Error',
      detail: err instanceof Error ? err.message : 'Failed to save settings',
      life: 3000,
    });
  } finally {
    savingSettings.value = false;
  }
}
</script>

<template>
  <div class="settings-layout">
    <AppHeader />
    
    <main class="settings-content">
      <div class="settings-container">
        <!-- Page Header -->
        <div class="page-header">
          <h1>Settings</h1>
          <p>Manage your account and preferences</p>
        </div>

        <div class="settings-grid">
          <!-- Profile Section -->
          <Card class="settings-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-user"></i>
                <span>Profile</span>
              </div>
            </template>
            <template #content>
              <div class="form-section">
                <div class="form-field">
                  <label for="name">Name</label>
                  <InputText
                    id="name"
                    v-model="profileForm.name"
                    class="w-full"
                  />
                </div>

                <div class="form-field">
                  <label for="email">Email</label>
                  <InputText
                    id="email"
                    v-model="profileForm.email"
                    type="email"
                    class="w-full"
                  />
                </div>

                <Button
                  label="Update Profile"
                  icon="pi pi-check"
                  :loading="savingProfile"
                  @click="handleProfileUpdate"
                />
              </div>
            </template>
          </Card>

          <!-- Password Section -->
          <Card class="settings-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-lock"></i>
                <span>Change Password</span>
              </div>
            </template>
            <template #content>
              <div class="form-section">
                <div class="form-field">
                  <label for="currentPassword">Current Password</label>
                  <Password
                    id="currentPassword"
                    v-model="passwordForm.currentPassword"
                    :feedback="false"
                    toggleMask
                    class="w-full"
                    inputClass="w-full"
                  />
                </div>

                <div class="form-field">
                  <label for="newPassword">New Password</label>
                  <Password
                    id="newPassword"
                    v-model="passwordForm.newPassword"
                    toggleMask
                    class="w-full"
                    inputClass="w-full"
                  />
                </div>

                <div class="form-field">
                  <label for="confirmPassword">Confirm New Password</label>
                  <Password
                    id="confirmPassword"
                    v-model="passwordForm.confirmPassword"
                    :feedback="false"
                    toggleMask
                    class="w-full"
                    inputClass="w-full"
                  />
                </div>

                <Button
                  label="Change Password"
                  icon="pi pi-check"
                  :loading="savingPassword"
                  @click="handlePasswordChange"
                />
              </div>
            </template>
          </Card>

          <!-- Preferences Section -->
          <Card class="settings-card preferences-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-cog"></i>
                <span>Preferences</span>
              </div>
            </template>
            <template #content>
              <div v-if="loadingSettings" class="loading-state">
                <i class="pi pi-spin pi-spinner"></i>
                <span>Loading settings...</span>
              </div>
              <div v-else class="form-section">
                <div class="form-field switch-field">
                  <div class="field-info">
                    <label for="emailNotifications">Email Notifications</label>
                    <span class="field-description">Receive email alerts for new job matches</span>
                  </div>
                  <InputSwitch id="emailNotifications" v-model="settings.emailNotifications" />
                </div>

                <Divider />

                <div class="form-field">
                  <label for="notificationFrequency">Notification Frequency</label>
                  <span class="field-description">How often to receive job match notifications</span>
                  <Dropdown
                    id="notificationFrequency"
                    v-model="settings.notificationFrequency"
                    :options="frequencyOptions"
                    optionLabel="label"
                    optionValue="value"
                    class="w-full"
                  />
                </div>

                <div class="form-field">
                  <label for="remotePreference">Remote Work Preference</label>
                  <span class="field-description">Your preferred work arrangement</span>
                  <Dropdown
                    id="remotePreference"
                    v-model="settings.remotePreference"
                    :options="remoteOptions"
                    optionLabel="label"
                    optionValue="value"
                    class="w-full"
                  />
                </div>

                <div class="form-field">
                  <label for="theme">Theme</label>
                  <span class="field-description">Choose your preferred appearance</span>
                  <Dropdown
                    id="theme"
                    v-model="settings.theme"
                    :options="themeOptions"
                    optionLabel="label"
                    optionValue="value"
                    class="w-full"
                  />
                </div>

                <Button
                  label="Save Preferences"
                  icon="pi pi-check"
                  :loading="savingSettings"
                  @click="handleSettingsSave"
                />
              </div>
            </template>
          </Card>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.settings-layout {
  min-height: 100vh;
  background: var(--app-bg, #f8fafc);
}

.settings-content {
  padding: 1.5rem;
}

.settings-container {
  max-width: 900px;
  margin: 0 auto;
}

.page-header {
  margin-bottom: 1.5rem;
}

.page-header h1 {
  font-size: 1.75rem;
  font-weight: 700;
  color: #1e293b;
  margin: 0 0 0.25rem 0;
}

.page-header p {
  color: #64748b;
  margin: 0;
  font-size: 0.875rem;
}

/* Cards Grid */
.settings-grid {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.settings-card {
  border: 1px solid #e2e8f0;
}

.card-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  color: #1e293b;
}

.card-title i {
  color: var(--p-primary-color, #3b82f6);
}

/* Form Styles */
.form-section {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.form-field label {
  font-weight: 500;
  color: #374151;
  font-size: 0.875rem;
}

.field-description {
  font-size: 0.8125rem;
  color: #64748b;
}

.switch-field {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.switch-field .field-info {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.w-full {
  width: 100%;
}

.loading-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 2rem;
  color: #64748b;
}

/* Responsive */
@media (min-width: 768px) {
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 1.5rem;
  }

  .preferences-card {
    grid-column: span 2;
  }
}
</style>
