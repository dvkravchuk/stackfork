# stackfork docs

The documentation site for [stackfork](https://github.com/dvkravchuk/stackfork), built with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build).

It deploys to GitHub Pages at https://dvkravchuk.github.io/stackfork/.

## Run it locally

Run these from the `docs` folder:

```sh
npm install      # install dependencies
npm run dev      # start a dev server at http://localhost:4321/stackfork/
npm run build    # build the site into ./dist/
```

## Where things live

- Pages are `.md` or `.mdx` files in `src/content/docs`. Each file becomes a route named after its path. The landing page is `src/content/docs/index.mdx`, and the guides are in `src/content/docs/docs/`.
- The sidebar is set in `astro.config.mjs`, under `sidebar`. Add a new page there by its slug (for example `docs/run`) to show it in the "Start here" group.
- The Stackfork Design System tokens and their mapping onto Starlight are in `src/styles/theme.css`. The logo is `public/logo.svg` (`public/logo-dark.svg` for dark, `public/favicon.svg` for the tab). The landing is `src/components/Landing.astro`, its diagram `src/components/Diagram.astro`.
- The site uses `base: '/stackfork'`, so absolute internal links must start with `/stackfork/`.

## Deploy

Every push to `main` that changes `docs/**` runs `.github/workflows/docs.yml`. It builds the site and publishes it to GitHub Pages. You can also run it by hand from the Actions tab.

In the repo settings, set Pages > Source to "GitHub Actions".
