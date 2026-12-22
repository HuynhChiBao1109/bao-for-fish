import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The API allows this origin by default (FRONTEND_URL) and the Docker image
  // serves on the same port, so dev and production share one address.
  server: { port: 4000, strictPort: true },
  preview: { port: 4000, strictPort: true },
  // The 3D tank (three.js and the scene) is one large chunk by design: it is
  // fetched only when a tank is shown, never with the first page.
  build: { chunkSizeWarningLimit: 900 },
})
