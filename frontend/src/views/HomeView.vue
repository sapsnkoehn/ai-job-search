<script setup lang="ts">
import { useAuthStore } from '@/stores/auth';
import Button from 'primevue/button';
import { useRouter } from 'vue-router';

const router = useRouter();
const authStore = useAuthStore();
</script>

<template>
  <div class="home-view">
    <div class="hero">
      <h1>AI Job Search</h1>
      <p class="subtitle">
        Find your dream job with intelligent search and recommendations
      </p>
      
      <div class="cta-buttons" v-if="!authStore.isAuthenticated">
        <Button 
          label="Get Started" 
          icon="pi pi-arrow-right" 
          @click="router.push('/register')"
          size="large"
        />
        <Button 
          label="Sign In" 
          icon="pi pi-sign-in" 
          @click="router.push('/login')"
          severity="secondary"
          size="large"
        />
      </div>
      
      <div class="cta-buttons" v-else>
        <Button 
          label="Go to Dashboard" 
          icon="pi pi-home" 
          @click="router.push('/dashboard')"
          size="large"
        />
      </div>
    </div>
    
    <div class="features">
      <div class="feature-card">
        <i class="pi pi-search feature-icon"></i>
        <h3>Smart Search</h3>
        <p>Search across multiple job boards with a single query</p>
      </div>
      <div class="feature-card">
        <i class="pi pi-chart-line feature-icon"></i>
        <h3>AI Matching</h3>
        <p>Get intelligent job recommendations based on your profile</p>
      </div>
      <div class="feature-card">
        <i class="pi pi-bookmark feature-icon"></i>
        <h3>Track Applications</h3>
        <p>Manage your job search pipeline in one place</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.home-view {
  min-height: 100vh;
  padding: 2rem;
}

.hero {
  text-align: center;
  padding: 4rem 2rem;
  max-width: 800px;
  margin: 0 auto;
}

.hero h1 {
  font-size: 3rem;
  font-weight: 700;
  color: var(--p-primary-color);
  margin-bottom: 1rem;
}

.subtitle {
  font-size: 1.25rem;
  color: var(--p-text-muted-color);
  margin-bottom: 2rem;
}

.cta-buttons {
  display: flex;
  gap: 1rem;
  justify-content: center;
  flex-wrap: wrap;
}

.features {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 2rem;
  max-width: 1200px;
  margin: 4rem auto;
  padding: 0 2rem;
}

.feature-card {
  background: var(--p-surface-card);
  border-radius: var(--p-border-radius);
  padding: 2rem;
  text-align: center;
  box-shadow: var(--p-shadow-1);
  transition: transform 0.2s, box-shadow 0.2s;
}

.feature-card:hover {
  transform: translateY(-4px);
  box-shadow: var(--p-shadow-3);
}

.feature-icon {
  font-size: 2.5rem;
  color: var(--p-primary-color);
  margin-bottom: 1rem;
}

.feature-card h3 {
  font-size: 1.25rem;
  color: var(--p-text-color);
  margin-bottom: 0.5rem;
}

.feature-card p {
  color: var(--p-text-muted-color);
  line-height: 1.5;
}
</style>
