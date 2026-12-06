import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// La app se publica en https://ofajardoe.github.io/balcones-accesos/
export default defineConfig({
  base: '/balcones-accesos/',
  plugins: [react()],
})
