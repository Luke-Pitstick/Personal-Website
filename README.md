# Luke Pitstick's Personal Website

This is the source code for my personal website. It is built using Astro and deployed using Vercel.

The live website can be found at https://lukepitstick.com

## Layout

- `src/pages/index.astro` is the home page: a short intro over an animated city.
- `src/components/city/` draws a pixel-art downtown Austin on a canvas (Capitol, UT Tower, Frost Bank Tower, The Independent, the Austonian, Block 185 and others). `skyline.ts` paints the buildings and street, `engine.ts` runs the sky, weather, people, robots, cars and drones and handles clicks (a click on the street adds a walker, a click in the sky adds a drone), `sprites.ts` holds the character art, `env.ts` works out the light and weather, and `palette.ts` relights one set of midday colours for it.
- `src/data/site.js` holds the copy: socials, the hover cards on the home page, projects and experience.
- The scene follows Austin's real sky. `src/lib/sun.js` computes the sun's position there, which sets the time of day (and whether the page is light or dark), and the weather comes from Open-Meteo every ten minutes (no key needed; it falls back to clear skies). The nav toggle flips between the day and night versions for the current visit. Preview any scene with `?time=dawn|sunrise|day|sunset|dusk|night` and `?weather=clear|partly|cloudy|fog|drizzle|rain|storm|snow`.

## Deployment

Vercel should use `npm run build` as the build command and `dist` as the output directory. Redirects are managed in `vercel.json`.

To deploy from the CLI:

```sh
npm run deploy
```
