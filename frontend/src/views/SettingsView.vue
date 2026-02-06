<script setup lang="ts">
import { apiClient } from '@/api/client';
import { getSettings, updateProfile, updateSettings } from '@/api/settings';
import AppHeader from '@/components/layout/AppHeader.vue';
import { useAuthStore } from '@/stores/auth';
import type {
  CompanySize,
  EducationLevel,
  EmploymentTypePreference,
  NotificationFrequency,
  RemotePreference,
  Theme,
  UserSettings,
} from '@/types';
// Type constants imported for reference (used in options arrays)
import Button from 'primevue/button';
import Card from 'primevue/card';
import Checkbox from 'primevue/checkbox';
import Chips from 'primevue/chips';
import Divider from 'primevue/divider';
import Dropdown from 'primevue/dropdown';
import InputNumber from 'primevue/inputnumber';
import InputSwitch from 'primevue/inputswitch';
import InputText from 'primevue/inputtext';
import MultiSelect from 'primevue/multiselect';
import Password from 'primevue/password';
import Slider from 'primevue/slider';
import Textarea from 'primevue/textarea';
import { useToast } from 'primevue/usetoast';
import { computed, onMounted, ref } from 'vue';

const toast = useToast();
const authStore = useAuthStore();

// Profile form
const profileForm = ref({
  name: '',
  email: '',
});

// Password form
const passwordForm = ref({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});

// Full settings
const settings = ref<UserSettings>({
  // Role
  desiredRole: '',
  desiredTitles: [],
  // Skills
  skills: [],
  yearsExperience: undefined,
  educationLevel: undefined,
  // Location
  preferredLocation: '',
  maxCommuteKm: undefined,
  remotePreference: 'any',
  willingToRelocate: false,
  // Salary
  preferredSalaryMin: undefined,
  preferredSalaryMax: undefined,
  salaryCurrency: 'EUR',
  // Company
  preferredCompanySizes: [],
  preferredIndustries: [],
  excludedCompanies: [],
  // Employment
  employmentTypes: [],
  // AI Context
  careerGoals: '',
  dealBreakers: [],
  niceToHaves: [],
  // Classifier
  nanoModel: 'gpt-4.1-nano',
  fullModel: 'gpt-4.1',
  autoClassify: true,
  nanoThreshold: 0.5,
  // Search defaults
  defaultKeywords: [],
  defaultLocations: [],
  // Notifications
  emailNotifications: true,
  notificationFrequency: 'daily',
  // UI
  theme: 'system',
  defaultListingsPerPage: 20,
});

// Dropdown options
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

const educationOptions: { label: string; value: EducationLevel }[] = [
  { label: 'None', value: 'none' },
  { label: 'High School', value: 'high_school' },
  { label: "Bachelor's Degree", value: 'bachelors' },
  { label: "Master's Degree", value: 'masters' },
  { label: 'PhD', value: 'phd' },
];

const companySizeOptions: { label: string; value: CompanySize }[] = [
  { label: 'Startup (1-50)', value: 'startup' },
  { label: 'Mid-size (51-500)', value: 'mid' },
  { label: 'Enterprise (500+)', value: 'enterprise' },
];

const employmentTypeOptions: { label: string; value: EmploymentTypePreference }[] = [
  { label: 'Full-time', value: 'full-time' },
  { label: 'Part-time', value: 'part-time' },
  { label: 'Contract', value: 'contract' },
  { label: 'Freelance', value: 'freelance' },
  { label: 'Internship', value: 'internship' },
];

const currencyOptions = [
  { label: 'EUR', value: 'EUR' },
  { label: 'USD', value: 'USD' },
  { label: 'GBP', value: 'GBP' },
  { label: 'CHF', value: 'CHF' },
];

// Loading states
const savingProfile = ref(false);
const savingPassword = ref(false);
const savingSettings = ref(false);
const loadingSettings = ref(false);

// Active tab for mobile (reserved for future use)

// Computed for nano threshold display
const nanoThresholdPercent = computed({
  get: () => Math.round((settings.value.nanoThreshold || 0.5) * 100),
  set: (val: number) => {
    settings.value.nanoThreshold = val / 100;
  },
});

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
        // Role
        desiredRole: settings.value.desiredRole || undefined,
        desiredTitles: settings.value.desiredTitles,
        // Skills
        skills: settings.value.skills,
        yearsExperience: settings.value.yearsExperience,
        educationLevel: settings.value.educationLevel,
        // Location
        preferredLocation: settings.value.preferredLocation || undefined,
        maxCommuteKm: settings.value.maxCommuteKm,
        remotePreference: settings.value.remotePreference,
        willingToRelocate: settings.value.willingToRelocate,
        // Salary
        preferredSalaryMin: settings.value.preferredSalaryMin,
        preferredSalaryMax: settings.value.preferredSalaryMax,
        salaryCurrency: settings.value.salaryCurrency,
        // Company
        preferredCompanySizes: settings.value.preferredCompanySizes,
        preferredIndustries: settings.value.preferredIndustries,
        excludedCompanies: settings.value.excludedCompanies,
        // Employment
        employmentTypes: settings.value.employmentTypes,
        // AI Context
        careerGoals: settings.value.careerGoals || undefined,
        dealBreakers: settings.value.dealBreakers,
        niceToHaves: settings.value.niceToHaves,
        // Classifier
        nanoModel: settings.value.nanoModel,
        fullModel: settings.value.fullModel,
        autoClassify: settings.value.autoClassify,
        nanoThreshold: settings.value.nanoThreshold,
        // Search defaults
        defaultKeywords: settings.value.defaultKeywords,
        defaultLocations: settings.value.defaultLocations,
        // Notifications
        emailNotifications: settings.value.emailNotifications,
        notificationFrequency: settings.value.notificationFrequency,
        // UI
        theme: settings.value.theme,
        defaultListingsPerPage: settings.value.defaultListingsPerPage,
      },
    });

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
          <p>Manage your account, job profile, and preferences</p>
        </div>

        <div v-if="loadingSettings" class="loading-state">
          <i class="pi pi-spin pi-spinner"></i>
          <span>Loading settings...</span>
        </div>

        <div v-else class="settings-sections">
          <!-- Account Section -->
          <Card class="settings-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-user"></i>
                <span>Account</span>
              </div>
            </template>
            <template #content>
              <div class="two-column-grid">
                <!-- Profile -->
                <div class="form-section">
                  <h4>Profile</h4>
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
                    size="small"
                  />
                </div>

                <!-- Password -->
                <div class="form-section">
                  <h4>Change Password</h4>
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
                    <label for="confirmPassword">Confirm Password</label>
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
                    icon="pi pi-lock"
                    :loading="savingPassword"
                    @click="handlePasswordChange"
                    size="small"
                    severity="secondary"
                  />
                </div>
              </div>
            </template>
          </Card>

          <!-- Job Profile Section -->
          <Card class="settings-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-briefcase"></i>
                <span>Job Profile</span>
              </div>
            </template>
            <template #subtitle>
              <span class="card-subtitle">Define your ideal job for AI-powered matching</span>
            </template>
            <template #content>
              <!-- Desired Role -->
              <div class="section-group">
                <h4><i class="pi pi-star"></i> Desired Role</h4>
                <div class="form-grid">
                  <div class="form-field">
                    <label for="desiredRole">Primary Role</label>
                    <InputText
                      id="desiredRole"
                      v-model="settings.desiredRole"
                      placeholder="e.g., Senior Software Engineer"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field full-width">
                    <label for="desiredTitles">Acceptable Job Titles</label>
                    <Chips
                      id="desiredTitles"
                      v-model="settings.desiredTitles"
                      placeholder="Add title and press Enter"
                      class="w-full"
                    />
                    <small class="field-hint">Add multiple titles you'd consider</small>
                  </div>
                </div>
              </div>

              <Divider />

              <!-- Skills & Experience -->
              <div class="section-group">
                <h4><i class="pi pi-code"></i> Skills & Experience</h4>
                <div class="form-grid">
                  <div class="form-field full-width">
                    <label for="skills">Your Skills</label>
                    <Chips
                      id="skills"
                      v-model="settings.skills"
                      placeholder="Add skill and press Enter"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field">
                    <label for="yearsExperience">Years of Experience</label>
                    <InputNumber
                      id="yearsExperience"
                      v-model="settings.yearsExperience"
                      :min="0"
                      :max="50"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field">
                    <label for="educationLevel">Education Level</label>
                    <Dropdown
                      id="educationLevel"
                      v-model="settings.educationLevel"
                      :options="educationOptions"
                      optionLabel="label"
                      optionValue="value"
                      placeholder="Select level"
                      class="w-full"
                    />
                  </div>
                </div>
              </div>

              <Divider />

              <!-- Location -->
              <div class="section-group">
                <h4><i class="pi pi-map-marker"></i> Location Preferences</h4>
                <div class="form-grid">
                  <div class="form-field">
                    <label for="preferredLocation">Preferred Location</label>
                    <InputText
                      id="preferredLocation"
                      v-model="settings.preferredLocation"
                      placeholder="e.g., Berlin, Germany"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field">
                    <label for="remotePreference">Remote Preference</label>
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
                    <label for="maxCommuteKm">Max Commute (km)</label>
                    <InputNumber
                      id="maxCommuteKm"
                      v-model="settings.maxCommuteKm"
                      :min="0"
                      :max="500"
                      suffix=" km"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field checkbox-field">
                    <Checkbox
                      id="willingToRelocate"
                      v-model="settings.willingToRelocate"
                      :binary="true"
                    />
                    <label for="willingToRelocate">Willing to relocate</label>
                  </div>
                </div>
              </div>

              <Divider />

              <!-- Salary -->
              <div class="section-group">
                <h4><i class="pi pi-wallet"></i> Salary Expectations</h4>
                <div class="form-grid">
                  <div class="form-field">
                    <label for="preferredSalaryMin">Minimum Salary</label>
                    <InputNumber
                      id="preferredSalaryMin"
                      v-model="settings.preferredSalaryMin"
                      :min="0"
                      mode="currency"
                      :currency="settings.salaryCurrency || 'EUR'"
                      locale="en-US"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field">
                    <label for="preferredSalaryMax">Maximum Salary</label>
                    <InputNumber
                      id="preferredSalaryMax"
                      v-model="settings.preferredSalaryMax"
                      :min="0"
                      mode="currency"
                      :currency="settings.salaryCurrency || 'EUR'"
                      locale="en-US"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field">
                    <label for="salaryCurrency">Currency</label>
                    <Dropdown
                      id="salaryCurrency"
                      v-model="settings.salaryCurrency"
                      :options="currencyOptions"
                      optionLabel="label"
                      optionValue="value"
                      class="w-full"
                    />
                  </div>
                </div>
              </div>

              <Divider />

              <!-- Company Preferences -->
              <div class="section-group">
                <h4><i class="pi pi-building"></i> Company Preferences</h4>
                <div class="form-grid">
                  <div class="form-field">
                    <label for="preferredCompanySizes">Company Sizes</label>
                    <MultiSelect
                      id="preferredCompanySizes"
                      v-model="settings.preferredCompanySizes"
                      :options="companySizeOptions"
                      optionLabel="label"
                      optionValue="value"
                      placeholder="Select sizes"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field">
                    <label for="preferredIndustries">Preferred Industries</label>
                    <Chips
                      id="preferredIndustries"
                      v-model="settings.preferredIndustries"
                      placeholder="Add industry"
                      class="w-full"
                    />
                  </div>

                  <div class="form-field full-width">
                    <label for="excludedCompanies">Companies to Avoid</label>
                    <Chips
                      id="excludedCompanies"
                      v-model="settings.excludedCompanies"
                      placeholder="Add company name"
                      class="w-full"
                    />
                    <small class="field-hint">These companies will be filtered from results</small>
                  </div>
                </div>
              </div>

              <Divider />

              <!-- Employment Type -->
              <div class="section-group">
                <h4><i class="pi pi-clock"></i> Employment Type</h4>
                <div class="checkbox-group">
                  <div
                    v-for="option in employmentTypeOptions"
                    :key="option.value"
                    class="checkbox-item"
                  >
                    <Checkbox
                      :id="`emp-${option.value}`"
                      v-model="settings.employmentTypes"
                      :value="option.value"
                    />
                    <label :for="`emp-${option.value}`">{{ option.label }}</label>
                  </div>
                </div>
              </div>
            </template>
          </Card>

          <!-- AI Matching Section -->
          <Card class="settings-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-sparkles"></i>
                <span>AI Matching</span>
              </div>
            </template>
            <template #subtitle>
              <span class="card-subtitle">Help the AI understand what you're looking for</span>
            </template>
            <template #content>
              <div class="section-group">
                <div class="form-field">
                  <label for="careerGoals">Career Goals</label>
                  <Textarea
                    id="careerGoals"
                    v-model="settings.careerGoals"
                    rows="3"
                    placeholder="Describe your career aspirations and what you're looking for in your next role..."
                    class="w-full"
                  />
                </div>

                <div class="form-field">
                  <label for="dealBreakers">Deal Breakers</label>
                  <Chips
                    id="dealBreakers"
                    v-model="settings.dealBreakers"
                    placeholder="Add requirement"
                    class="w-full"
                  />
                  <small class="field-hint">Absolute requirements - jobs missing these will be filtered</small>
                </div>

                <div class="form-field">
                  <label for="niceToHaves">Nice to Haves</label>
                  <Chips
                    id="niceToHaves"
                    v-model="settings.niceToHaves"
                    placeholder="Add preference"
                    class="w-full"
                  />
                  <small class="field-hint">Preferred but not required features</small>
                </div>
              </div>
            </template>
          </Card>

          <!-- Advanced AI Settings -->
          <Card class="settings-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-cog"></i>
                <span>Advanced AI Settings</span>
              </div>
            </template>
            <template #content>
              <div class="form-grid">
                <div class="form-field">
                  <label for="nanoModel">Fast Classification Model</label>
                  <InputText
                    id="nanoModel"
                    v-model="settings.nanoModel"
                    placeholder="gpt-4.1-nano"
                    class="w-full"
                  />
                  <small class="field-hint">Used for quick initial screening</small>
                </div>

                <div class="form-field">
                  <label for="fullModel">Full Analysis Model</label>
                  <InputText
                    id="fullModel"
                    v-model="settings.fullModel"
                    placeholder="gpt-4.1"
                    class="w-full"
                  />
                  <small class="field-hint">Used for detailed job analysis</small>
                </div>

                <div class="form-field">
                  <label for="nanoThreshold">Classification Threshold</label>
                  <div class="slider-with-value">
                    <Slider
                      id="nanoThreshold"
                      v-model="nanoThresholdPercent"
                      :min="0"
                      :max="100"
                      class="w-full"
                    />
                    <span class="slider-value">{{ nanoThresholdPercent }}%</span>
                  </div>
                  <small class="field-hint">Jobs scoring above this are auto-approved for full analysis</small>
                </div>

                <div class="form-field switch-field">
                  <div class="field-info">
                    <label for="autoClassify">Auto-classify New Jobs</label>
                    <small class="field-hint">Automatically analyze new jobs as they arrive</small>
                  </div>
                  <InputSwitch id="autoClassify" v-model="settings.autoClassify" />
                </div>
              </div>
            </template>
          </Card>

          <!-- Preferences Section -->
          <Card class="settings-card">
            <template #title>
              <div class="card-title">
                <i class="pi pi-sliders-h"></i>
                <span>Preferences</span>
              </div>
            </template>
            <template #content>
              <div class="form-grid">
                <div class="form-field switch-field">
                  <div class="field-info">
                    <label for="emailNotifications">Email Notifications</label>
                    <small class="field-hint">Receive email alerts for new job matches</small>
                  </div>
                  <InputSwitch id="emailNotifications" v-model="settings.emailNotifications" />
                </div>

                <div class="form-field">
                  <label for="notificationFrequency">Notification Frequency</label>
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
                  <label for="theme">Theme</label>
                  <Dropdown
                    id="theme"
                    v-model="settings.theme"
                    :options="themeOptions"
                    optionLabel="label"
                    optionValue="value"
                    class="w-full"
                  />
                </div>

                <div class="form-field">
                  <label for="defaultListingsPerPage">Listings Per Page</label>
                  <InputNumber
                    id="defaultListingsPerPage"
                    v-model="settings.defaultListingsPerPage"
                    :min="5"
                    :max="100"
                    class="w-full"
                  />
                </div>
              </div>
            </template>
          </Card>

          <!-- Save Button -->
          <div class="save-section">
            <Button
              label="Save All Settings"
              icon="pi pi-save"
              :loading="savingSettings"
              @click="handleSettingsSave"
              size="large"
            />
          </div>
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
  max-width: 1000px;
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

/* Settings sections */
.settings-sections {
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

.card-subtitle {
  color: #64748b;
  font-size: 0.875rem;
}

/* Section groups */
.section-group {
  margin-bottom: 1rem;
}

.section-group h4 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9375rem;
  font-weight: 600;
  color: #374151;
  margin: 0 0 1rem 0;
}

.section-group h4 i {
  font-size: 0.875rem;
  color: #64748b;
}

/* Form layouts */
.two-column-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 2rem;
}

@media (min-width: 768px) {
  .two-column-grid {
    grid-template-columns: 1fr 1fr;
  }
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 1rem;
}

@media (min-width: 640px) {
  .form-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

.form-grid .full-width {
  grid-column: 1 / -1;
}

/* Form fields */
.form-section {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-section h4 {
  font-size: 1rem;
  font-weight: 600;
  color: #374151;
  margin: 0;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid #e5e7eb;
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

.field-hint {
  font-size: 0.75rem;
  color: #64748b;
}

/* Switch field */
.switch-field {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding: 0.75rem;
  background: #f8fafc;
  border-radius: 0.5rem;
}

.switch-field .field-info {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

/* Checkbox field */
.checkbox-field {
  flex-direction: row;
  align-items: center;
  gap: 0.5rem;
}

.checkbox-field label {
  margin: 0;
}

/* Checkbox group */
.checkbox-group {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
}

.checkbox-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.checkbox-item label {
  font-size: 0.875rem;
  color: #374151;
  cursor: pointer;
}

/* Slider */
.slider-with-value {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.slider-with-value .p-slider {
  flex: 1;
}

.slider-value {
  font-weight: 600;
  color: var(--p-primary-color, #3b82f6);
  min-width: 3rem;
  text-align: right;
}

/* Utility */
.w-full {
  width: 100%;
}

.loading-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 4rem;
  color: #64748b;
}

/* Save section */
.save-section {
  display: flex;
  justify-content: center;
  padding: 1rem 0;
}

/* PrimeVue overrides */
:deep(.p-chips) {
  width: 100%;
}

:deep(.p-chips-input-token) {
  padding: 0.25rem 0;
}

:deep(.p-inputnumber) {
  width: 100%;
}

:deep(.p-dropdown) {
  width: 100%;
}

:deep(.p-multiselect) {
  width: 100%;
}

:deep(.p-textarea) {
  width: 100%;
}

:deep(.p-slider) {
  width: 100%;
}
</style>
