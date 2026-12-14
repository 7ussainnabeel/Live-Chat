import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/widget.ts',
      name: 'OmniChatWidget',
      fileName: () => 'widget.js',
      formats: ['iife'],
    },
  },
});
