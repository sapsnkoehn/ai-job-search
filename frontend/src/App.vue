<script setup lang="ts">
import ConfirmDialog from 'primevue/confirmdialog';
import Toast from 'primevue/toast';
</script>

<template>
  <div class="app-container">
    <Toast position="top-right" />
    <ConfirmDialog />
    <router-view />
  </div>
</template>

<style>
:root {
  --app-bg: #f8fafc;
  --header-height: 64px;
}

* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen,
    Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
  background-color: var(--app-bg);
  min-height: 100vh;
}

.app-container {
  min-height: 100vh;
}

/* Dark mode support */
.dark-mode {
  --app-bg: #1a1a2e;
}

.dark-mode body {
  background-color: var(--app-bg);
}
</style>
