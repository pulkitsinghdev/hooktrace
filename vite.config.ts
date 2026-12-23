import {defineConfig} from 'vitest/config'
import tailwindcss from '@tailwindcss/vite'
// Never discover executable test modules in private run evidence.
export default defineConfig({test:{dir:'tests',env:{HOOKTRACE_HOSTED_MODEL:'hosted-test-model'},globalSetup:'tests/support/cluster.ts',testTimeout:30000,hookTimeout:60000},plugins:[tailwindcss()],server:{host:'127.0.0.1',proxy:{'/api':{target:'http://127.0.0.1:4173',changeOrigin:false}}}})
