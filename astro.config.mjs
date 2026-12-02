import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';

const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = process.env.PIZZA_DOODLE_SITE_URL
  || (vercelDomain ? `https://${vercelDomain}` : undefined)
  || (process.env.NETLIFY ? process.env.URL : undefined)
  || process.env.CF_PAGES_URL;

export default defineConfig({
  site,
  integrations: [vue()],
  devToolbar: { enabled: false },
});
