<script setup lang="ts">
import { useAuthStore } from '@/stores/auth';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Password from 'primevue/password';
import { useToast } from 'primevue/usetoast';
import { ref } from 'vue';
import { useRouter } from 'vue-router';

const router = useRouter();
const authStore = useAuthStore();
const toast = useToast();

const displayName = ref('');
const email = ref('');
const password = ref('');
const confirmPassword = ref('');
const isSubmitting = ref(false);

async function handleSubmit() {
  if (!displayName.value || !email.value || !password.value || !confirmPassword.value) {
    toast.add({
      severity: 'warn',
      summary: 'Validation',
      detail: 'Please fill in all fields',
      life: 3000,
    });
    return;
  }

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.value)) {
    toast.add({
      severity: 'error',
      summary: 'Validation',
      detail: 'Please enter a valid email address',
      life: 3000,
    });
    return;
  }

  if (password.value !== confirmPassword.value) {
    toast.add({
      severity: 'error',
      summary: 'Validation',
      detail: 'Passwords do not match',
      life: 3000,
    });
    return;
  }

  if (password.value.length < 8) {
    toast.add({
      severity: 'error',
      summary: 'Validation',
      detail: 'Password must be at least 8 characters',
      life: 3000,
    });
    return;
  }

  isSubmitting.value = true;
  authStore.clearError();

  const success = await authStore.register({
    displayName: displayName.value,
    email: email.value,
    password: password.value,
  });

  isSubmitting.value = false;

  if (success) {
    toast.add({
      severity: 'success',
      summary: 'Welcome!',
      detail: 'Your account has been created successfully',
      life: 3000,
    });
    router.push('/dashboard');
  } else {
    toast.add({
      severity: 'error',
      summary: 'Registration Failed',
      detail: authStore.error || 'Could not create account',
      life: 5000,
    });
  }
}
</script>

<template>
  <div class="register-view">
    <Card class="register-card">
      <template #title>
        <div class="card-header">
          <i class="pi pi-user-plus"></i>
          <span>Create Account</span>
        </div>
      </template>
      <template #content>
        <form @submit.prevent="handleSubmit" class="register-form">
          <Message v-if="authStore.error" severity="error" :closable="false">
            {{ authStore.error }}
          </Message>
          
          <div class="field">
            <label for="displayName">Name</label>
            <InputText 
              id="displayName" 
              v-model="displayName" 
              placeholder="Enter your name"
              class="w-full"
              :disabled="isSubmitting"
            />
          </div>
          
          <div class="field">
            <label for="email">Email</label>
            <InputText 
              id="email" 
              v-model="email" 
              type="email" 
              placeholder="Enter your email"
              class="w-full"
              :disabled="isSubmitting"
            />
          </div>
          
          <div class="field">
            <label for="password">Password</label>
            <Password 
              id="password" 
              v-model="password" 
              placeholder="Create a password"
              toggleMask
              class="w-full"
              inputClass="w-full"
              :disabled="isSubmitting"
            />
          </div>
          
          <div class="field">
            <label for="confirmPassword">Confirm Password</label>
            <Password 
              id="confirmPassword" 
              v-model="confirmPassword" 
              placeholder="Confirm your password"
              :feedback="false"
              toggleMask
              class="w-full"
              inputClass="w-full"
              :disabled="isSubmitting"
            />
          </div>
          
          <Button 
            type="submit" 
            label="Create Account" 
            icon="pi pi-user-plus"
            class="w-full"
            :loading="isSubmitting"
          />
          
          <div class="login-link">
            <span>Already have an account?</span>
            <router-link to="/login">Sign in</router-link>
          </div>
        </form>
      </template>
    </Card>
  </div>
</template>

<style scoped>
.register-view {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

.register-card {
  width: 100%;
  max-width: 420px;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-size: 1.5rem;
}

.card-header i {
  color: var(--p-primary-color);
}

.register-form {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.field label {
  font-weight: 500;
  color: var(--p-text-color);
}

.w-full {
  width: 100%;
}

.login-link {
  text-align: center;
  margin-top: 0.5rem;
  color: var(--p-text-muted-color);
}

.login-link a {
  color: var(--p-primary-color);
  text-decoration: none;
  margin-left: 0.25rem;
}

.login-link a:hover {
  text-decoration: underline;
}
</style>
