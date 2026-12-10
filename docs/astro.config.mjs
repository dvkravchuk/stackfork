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
			description: 'Fork your .NET Aspire stack for every task: its own git worktrees, its own ports.',
			logo: { src: './src/assets/logo.svg' },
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
						href: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap',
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
					],
				},
			],
		}),
	],
});
