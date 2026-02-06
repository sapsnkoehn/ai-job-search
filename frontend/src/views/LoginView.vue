<script setup lang="ts">
import { useAuthStore } from '@/stores/auth';
import Button from 'primevue/button';
import Card from 'primevue/card';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Password from 'primevue/password';
import { useToast } from 'primevue/usetoast';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const toast = useToast();

const email = ref('');
const password = ref('');
const isSubmitting = ref(false);

async function handleSubmit() {
  if (!email.value || !password.value) {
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

  isSubmitting.value = true;
  authStore.clearError();

  const success = await authStore.login({
    email: email.value,
    password: password.value,
  });

  isSubmitting.value = false;

  if (success) {
    toast.add({
      severity: 'success',
      summary: 'Welcome back!',
      detail: 'You have been logged in successfully',
      life: 3000,
    });

    const redirect = route.query.redirect as string;
    router.push(redirect || '/dashboard');
  } else {
    toast.add({
      severity: 'error',
      summary: 'Login Failed',
      detail: authStore.error || 'Invalid credentials',
      life: 5000,
    });
  }
}
</script>

<template>
  <div class="login-view">
    <Card class="login-card">
      <template #title>
        <div class="card-header">
          <i class="pi pi-sign-in"></i>
          <span>Sign In</span>
        </div>
      </template>
      <template #content>
        <form @submit.prevent="handleSubmit" class="login-form">
          <Message v-if="authStore.error" severity="error" :closable="false">
            {{ authStore.error }}
          </Message>
          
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
              placeholder="Enter your password"
              :feedback="false"
              toggleMask
              class="w-full"
              inputClass="w-full"
              :disabled="isSubmitting"
            />
          </div>
          
          <Button 
            type="submit" 
            label="Sign In" 
            icon="pi pi-sign-in"
            class="w-full"
            :loading="isSubmitting"
          />
          
          <div class="register-link">
            <span>Don't have an account?</span>
            <router-link to="/register">Create one</router-link>
          </div>
        </form>
      </template>
    </Card>
  </div>
</template>

<style scoped>
.login-view {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

.login-card {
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

.login-form {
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

.register-link {
  text-align: center;
  margin-top: 0.5rem;
  color: var(--p-text-muted-color);
}

.register-link a {
  color: var(--p-primary-color);
  text-decoration: none;
  margin-left: 0.25rem;
}

.register-link a:hover {
  text-decoration: underline;
}
</style>
