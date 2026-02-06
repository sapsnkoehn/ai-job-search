import Aura from '@primevue/themes/aura';
import { createPinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ConfirmationService from 'primevue/confirmationservice';
import ToastService from 'primevue/toastservice';
import Tooltip from 'primevue/tooltip';
import { createApp } from 'vue';

import App from './App.vue';
import router from './router';

import 'primeicons/primeicons.css';

const app = createApp(App);

// Pinia store
app.use(createPinia());

// Vue Router
app.use(router);

// PrimeVue with Aura theme
app.use(PrimeVue, {
  theme: {
    preset: Aura,
    options: {
      prefix: 'p',
      darkModeSelector: '.dark-mode',
      cssLayer: false,
    },
  },
});

// PrimeVue services
app.use(ToastService);
app.use(ConfirmationService);

// PrimeVue directives
app.directive('tooltip', Tooltip);

app.mount('#app');
