# Customize the inspector

Start npm run dashboard after the first build. In a second PowerShell window run npm run dev and open the local Vite URL. The development server proxies /api to the loopback reader. Save a file to see the change.

| Change | File and control |
|---|---|
| Brand, sidebar, icons, order | web/main.tsx, routes array and brand element. Import replacement Lucide icons at the top. |
| Colors, font, spacing and radius | web/style.css, :root variables. Try --rail:250px or --radius:10px. |
| Cards and metric sizing | Panel and Metrics in web/views.tsx, .metric and .metrics in web/style.css |
| Run selection and polling | web/data.ts, useEvidence and the refresh timer |
| Source map | Repository in web/views.tsx |
| Counts and timelines | Comparison and Scenarios in web/views.tsx. Change ol and li:before for timeline markers. |
| Agent and recovery rows | Activity and Audit in web/views.tsx |
| Diff, checks and report | Repair and Report in web/views.tsx |
| Mobile and transitions | The two width queries and --motion in web/style.css. Preserve reduced motion and focus outlines. |

## Customize a screen

In web/main.tsx, each routes entry contains the visible label, Lucide icon and component. Move the entire entry to reorder the navigation. The first entry opens by default. The label also becomes the page title. Keep the accessible navigation label, aria-current and the run selector. The logo uses Webhook at 25 pixels and the navigation icons use 17 pixels.

In web/views.tsx, Overview assembles the summary and metric cards. Repository shows source locations. Scenarios pairs the Comparison table with two event timelines. Activity shows role handoffs. Repair renders the source diff and gate. Audit filters the log. Report shows the handoff to a human. Change Panel for shared headings, Metrics for number cards, and Badge for status labels and icons. Keep the three counts in Comparison visible together.

## Edit the theme

Start at :root in web/style.css. These are the current defaults.

| Purpose | Variables | Defaults |
|---|---|---|
| Canvas, navigation, cards and borders | --bg, --side, --panel, --edge | #090c11, #0e1118, #121720, #273040 |
| Text and supporting copy | --text, --muted | #f0f4fd, #a1afc3 |
| Focus, code and eyebrow text | --accent, --violet | #8db9ff, #c2aeff |
| Passed, pending and failed | --pass, --warn, --bad | #61e8b4, #edc483, #ff9296 |
| Card radius, padding and gaps | --radius, --pad, --gap | 14px, 22px, 16px |
| Sidebar and transition speed | --rail, --motion | 232px, 140ms |

The --font stack tries Inter, then Segoe UI. The --mono stack tries Cascadia Code, then Consolas. The bundle includes no font files. Adjust body for the 15px base size and 1.55 line height, h1 for the 26–36px page title, h2 for the 18px section headings and strong for 24px metric values. The hero gradient and its border still have local colours in .hero. The button and select radius is a separate 9px rule.

## Check the layout

The main column caps at 1150px. At 1000px and below, navigation scrolls horizontally and metrics use two columns. At 640px and below, .pair stacks, .line switches to a column, and padding and gaps shrink to 15px and 12px. Edit the mobile overrides as well as :root. Preserve :focus-visible and the reduced-motion rule.

Use web/data.ts for fetching and run selection. Live mode refreshes 3500 milliseconds after each request cycle. VITE_SNAPSHOT=1 selects a single static snapshot. Keep the data source label visible. Never substitute invented run data to fill a missing state.

Before recording, check all seven views at 390px, 768px and 1440px. Tab through the navigation, change runs and scenarios, toggle the recovery filter and check long diffs. Confirm loading, empty, unavailable, rejected and pending states. These are manual acceptance checks pending a working frontend.
