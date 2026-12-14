import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'https://orienfitness.in:8000',
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: 'https://orienfitness.in:8000',
        changeOrigin: true,
        secure: false,
      },
    }
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const modulePath = id.replace(/\\/g, '/');
          if (modulePath.includes('/node_modules/chart.js/') || modulePath.includes('/node_modules/react-chartjs-2/')) {
            return 'charts';
          }
        },
      },
    },
  }
});
