// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
	site: 'https://dvkravchuk.github.io',
	base: '/stackfork',
	// Starlight 0.43 stopped forcing :where() scoping; the theme's selectors were written against it.
	scopedStyleStrategy: 'where',
	integrations: [
		starlight({
			title: 'stackfork',
			description: 'An AI-native development environment: your whole multi-repo stack, run locally on Aspire, forked per task and in the hands of your coding agent.',
			logo: { light: './public/logo.svg', dark: './public/logo-dark.svg' },
			social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/dvkravchuk/stackfork' }],
			editLink: { baseUrl: 'https://github.com/dvkravchuk/stackfork/edit/main/docs/' },
			customCss: ['./src/styles/theme.css'],
			head: [
				{ tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' } },
				{ tag: 'link', attrs: { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' } },
				{
					tag: 'link',
					attrs: {
						rel: 'stylesheet',
						href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap',
					},
				},
			],
			sidebar: [
				{
					label: 'Start here',
					items: [
						{ label: 'Install', slug: 'docs/install' },
						{ label: 'Configure a stack', slug: 'docs/configure' },
						{ label: 'Run it', slug: 'docs/run' },
						{ label: 'Languages', slug: 'docs/languages' },
						{ label: 'Agents', slug: 'docs/agents' },
					],
				},
			],
		}),
	],
});
