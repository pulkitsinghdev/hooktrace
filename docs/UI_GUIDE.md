# Interface guide

HookTrace uses one interface for the public site, the hosted workspace and the local dashboard. The idea is a signal box on a telegraph line: events arrive on a wire, someone keeps watch, and in the morning there is a record.

## Pages

The address after `#` selects the page, so every page can be linked and the back button works.

| Part | Files in `web/` |
| --- | --- |
| Header, menu, footer and theme control | `site.tsx`, `theme.tsx` |
| Home, guide, team and information pages | `home.tsx`, `guide.tsx`, `pages.tsx`, `preview.tsx` |
| Sign in, register and account links | `entry.tsx` |
| Workspace pages and shared parts | `workspaces.tsx`, `agents.tsx`, `composer.tsx`, `parts.tsx`, `confirm.ts` |
| The Morning After and its comic | `night.tsx`, `comic.tsx` |
| Pixel scene and agent figure | `scene.tsx`, `figure.tsx`, `vendor/` |
| Local dashboard | `main.tsx`, `views.tsx`, `controls.tsx`, `report.tsx`, `edition.tsx` |

## Themes

Colours, spacing and type are variables at the top of `web/style.css`. Each colour uses `light-dark()`, with the light value first. System is the default and follows the device while the page is open. A choice is stored in the browser under `hooktrace-theme`. `public/theme.js` applies it before the first paint, because the security policy does not allow inline scripts.

Status colours always come with a word and an icon. Redaction is used for headings, Schibsted Grotesk for text, and IBM Plex Mono for IDs, times and code. The font files are part of the build, so no font service is contacted.

## Rules that keep the interface honest

- Label simulated data where it is shown.
- The agent figure shows only a request that is running now or a stored task state. It must not suggest progress that HookTrace cannot see.
- The voice control starts only after a press and an explanation. It fills the text box. It never submits, opens or runs anything.
- Drawings pause when they are out of view, stop for people who ask for reduced motion, and have a pause button. Without WebGL a still drawing appears.
- Every page has the footer from `site.tsx`.

## Check a change

Run `npm run check`, then look at the page in both themes at 360, 768 and 1440 px. Use it with the keyboard only. Check for sideways scrolling and run axe on it. `tests/drawings.test.tsx` and `tests/composer.test.tsx` cover drawings, themes and voice with stand-in browser features.
