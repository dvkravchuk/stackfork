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
				{ tag: 'meta', attrs: { name: 'color-scheme', content: 'light dark' } },
				// ?v= changes the icon URLs so browsers that cached the site before it had PNG icons (Safari) fetch them again.
				{ tag: 'link', attrs: { rel: 'icon', href: '/stackfork/favicon.ico?v=2', sizes: '16x16 32x32 48x48' } },
				{ tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/stackfork/favicon-32.png?v=2' } },
				{ tag: 'link', attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: '/stackfork/apple-touch-icon.png?v=2' } },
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
						{ label: 'Introduction', slug: 'docs/introduction' },
						{ label: 'Install', slug: 'docs/install' },
						{ label: 'Your first stack in 10 minutes', slug: 'docs/first-stack' },
						{ label: 'Run it', slug: 'docs/run' },
					],
				},
				{
					label: 'Concepts',
					items: [
						{ label: 'Workspaces', slug: 'docs/concepts/workspaces' },
						{ label: 'Targets and environments', slug: 'docs/concepts/targets' },
						{ label: 'Secrets', slug: 'docs/concepts/secrets' },
						{ label: 'Ports and resources', slug: 'docs/concepts/ports' },
						{ label: 'Containers', slug: 'docs/concepts/containers' },
						{ label: 'Logs, traces and health', slug: 'docs/concepts/observability' },
						{ label: 'Doctor', slug: 'docs/concepts/doctor' },
						{ label: 'Modules', slug: 'docs/concepts/modules' },
					],
				},
				{
					label: 'Clients',
					items: [
						{ label: 'Agents', slug: 'docs/agents' },
						{ label: 'Web UI', slug: 'docs/web-ui' },
						{ label: 'stackfork band', slug: 'docs/band' },
					],
				},
				{
					label: 'Guides',
					items: [
						{ label: 'Languages', slug: 'docs/languages' },
						{ label: 'Configure a stack', slug: 'docs/configure' },
						{ label: 'Hooks and setup commands', slug: 'docs/guides/hooks' },
						{ label: 'Use your own AppHost', slug: 'docs/guides/apphost' },
						{ label: 'Scripting and CI with --json', slug: 'docs/guides/scripting' },
						{ label: 'Workspace rules for agents', slug: 'docs/guides/workspace-rules' },
					],
				},
				{
					label: 'Reference',
					items: [
						{ label: 'CLI commands', slug: 'docs/reference/cli' },
						{ label: 'Configuration files', slug: 'docs/reference/configuration' },
						{ label: 'Environment variables', slug: 'docs/reference/environment' },
						{ label: 'JSON output contract', slug: 'docs/reference/json' },
					],
				},
				{
					label: 'Help',
					items: [
						{ label: 'Troubleshooting', slug: 'docs/help/troubleshooting' },
						{ label: 'FAQ', slug: 'docs/help/faq' },
						{ label: 'Comparison', slug: 'docs/help/comparison' },
						{ label: 'Changelog', slug: 'docs/changelog' },
					],
				},
			],
		}),
	],
});
