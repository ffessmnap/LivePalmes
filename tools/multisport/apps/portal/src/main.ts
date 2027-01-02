import { createApp } from 'vue';
import App from './App.vue';
import { loadDemoSnapshot } from './demo';

void loadDemoSnapshot().then(snapshot => {
  createApp(App, { snapshot }).mount('#app');
}).catch(error => {
  console.error(error);
  const container = document.getElementById('app');
  if (container) container.textContent = 'TEST — données fictives. Impossible de charger la démonstration.';
});
