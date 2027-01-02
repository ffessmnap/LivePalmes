import { createApp } from 'vue';
const host = location.hostname.toLowerCase();
const container = document.getElementById('app');
if (!/^livepalmes-test(?:--[a-z0-9-]+)?\.web\.app$/.test(host) || location.protocol !== 'https:' || !location.pathname.startsWith('/multisport-test/')) {
  if (container) container.textContent = 'Cette interface est réservée à LivePalmes TEST.';
} else {
  void import('./ConnectedApp.vue').then(({default:ConnectedApp}) => createApp(ConnectedApp).mount('#app')).catch(() => {
    if (container) container.textContent = 'Impossible de charger la connexion LivePalmes TEST.';
  });
}