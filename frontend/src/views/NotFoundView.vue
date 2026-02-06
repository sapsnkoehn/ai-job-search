<script setup lang="ts">
import Button from 'primevue/button';
import { useRouter } from 'vue-router';

const router = useRouter();
</script>

<template>
  <div class="not-found-view">
    <div class="content">
      <i class="pi pi-exclamation-triangle icon"></i>
      <h1>404</h1>
      <p class="message">Page not found</p>
      <p class="description">
        The page you're looking for doesn't exist or has been moved.
      </p>
      <Button 
        label="Go Home" 
        icon="pi pi-home" 
        @click="router.push('/')"
      />
    </div>
  </div>
</template>

<style scoped>
.not-found-view {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

.content {
  text-align: center;
}

.icon {
  font-size: 4rem;
  color: var(--p-orange-500);
  margin-bottom: 1rem;
}

h1 {
  font-size: 5rem;
  font-weight: 700;
  color: var(--p-primary-color);
  margin: 0;
  line-height: 1;
}

.message {
  font-size: 1.5rem;
  color: var(--p-text-color);
  margin: 0.5rem 0;
}

.description {
  color: var(--p-text-muted-color);
  margin-bottom: 2rem;
}
</style>
