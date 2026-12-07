# Luke Pitstick's Personal Website

This is the source code for my personal website. It is built using Astro and deployed using Vercel.

The live website can be found at https://lukepitstick.com

## Layout

- `src/pages/index.astro` is the home page: a short intro over an animated city.
- `src/components/city/` draws the city on a canvas as a grid of tiles with characters etched on them. `engine.ts` builds the skyline, runs the people, robots, cars and drones, and handles clicks (a click on the street adds a walker, a click in the sky adds a drone). `sprites.ts` holds the character art and `palette.ts` the light and dark colours.
- `src/data/site.js` holds the copy: socials, the hover cards on the home page, projects and experience.
- Dark mode is the default; the toggle in the nav saves the choice in `localStorage`.

## Deployment

Vercel should use `npm run build` as the build command and `dist` as the output directory. Redirects are managed in `vercel.json`.

To deploy from the CLI:

```sh
npm run deploy
```
