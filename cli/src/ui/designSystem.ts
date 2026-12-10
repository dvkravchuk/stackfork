// Generated from the stackfork design system by scripts/sync-design-system.mjs. Do not edit by hand.
export const designSystemCss = `:root, [data-theme="light"] {
  --bg: #f3f3f1;
  --surface: #ffffff;
  --surface-2: #fafaf8;
  --column: #ebebe8;
  --card: #ffffff;
  --line: #e2e2de;
  --line-2: #ededea;
  --seg: #ffffff;
  --select: #eef3ff;
  --select-line: #6085e7;
  --chip-bg: #f1f1ef;
  --pill-bg: #f6f6f4;
  --dash: #cfcfca;
  --ink: #1c1c1e;
  --ink-2: #4a4a4a;
  --muted: #636363;
  --muted-2: #555555;
  --hint: #5e5e5e;
  --link: #1d4ed8;
  --link-hover: #1e3a8a;
  --btn: #ffffff;
  --btn-line: #d4d4cf;
  --primary: #1c1c1e;
  --on-primary: #ffffff;
  --focus: #1d4ed8;
  --you-bg: #ffedd5;
  --you: #9a3412;
  --you-text: #7c2d12;
  --claude-bg: #e0e9ff;
  --claude: #1d4ed8;
  --claude-text: #1e3a8a;
  --team-bg: #ececea;
  --team: #404040;
  --team-text: #4a4a4a;
  --fail-bg: #fee4e2;
  --fail: #b42318;
  --on-fail: #ffffff;
  --fail-text: #912018;
  --done-bg: #dcfce7;
  --done: #166534;
  --done-text: #3f3f3f;
  --ok: #15803d;
  --warn: #c2410c;
  --banner-bg: #fff7ed;
  --banner-line: #fed7aa;
  --banner: #7c2d12;
  --banner-button: #fdba74;
  --shadow-pop: 0 12px 32px rgba(0, 0, 0, 0.14);
  --shadow-seg: 0 1px 2px rgba(0, 0, 0, 0.14);
  color-scheme: light;
}
[data-theme="dark"] {
  --bg: #121213;
  --surface: #1c1c1e;
  --surface-2: #18181a;
  --column: #1a1a1c;
  --card: #242427;
  --line: #2e2e32;
  --line-2: #323236;
  --seg: #3a3a40;
  --select: #1c2a4a;
  --select-line: #5576c3;
  --chip-bg: #2e2e33;
  --pill-bg: #2a2a2e;
  --dash: #4a4a4e;
  --ink: #ececec;
  --ink-2: #c2c2c2;
  --muted: #a3a3a3;
  --muted-2: #b0b0b0;
  --hint: #9a9a9a;
  --link: #8ab4f8;
  --link-hover: #b6cffb;
  --btn: #2a2a2e;
  --btn-line: #43434a;
  --primary: #ececec;
  --on-primary: #141415;
  --focus: #8ab4f8;
  --you-bg: #3a2416;
  --you: #fdba74;
  --you-text: #fed7aa;
  --claude-bg: #1c2a4a;
  --claude: #93b4ff;
  --claude-text: #bfd0ff;
  --team-bg: #2e2e31;
  --team: #d0d0d0;
  --team-text: #b5b5b5;
  --fail-bg: #3a1a18;
  --fail: #f97066;
  --on-fail: #1a0f0e;
  --fail-text: #fda29b;
  --done-bg: #14321f;
  --done: #86efac;
  --done-text: #c2c2c2;
  --ok: #4ade80;
  --warn: #fdba74;
  --banner-bg: #2a1d12;
  --banner-line: #5a3a1e;
  --banner: #fed7aa;
  --banner-button: #7a4a22;
  --shadow-pop: 0 12px 32px rgba(0, 0, 0, 0.5);
  --shadow-seg: 0 1px 2px rgba(0, 0, 0, 0.5);
  color-scheme: dark;
}
:root {
  --space-2: 2px;
  --space-4: 4px;
  --space-6: 6px;
  --space-8: 8px;
  --space-10: 10px;
  --space-12: 12px;
  --space-14: 14px;
  --space-16: 16px;
  --space-24: 24px;
  --radius-4: 4px;
  --radius-6: 6px;
  --radius-8: 8px;
  --radius-10: 10px;
  --radius-12: 12px;
  --radius-pill: 999px;
  --font-sans: Inter, system-ui, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
}

/* stackfork: shared component classes. Colors, shadows, spacing and radii come only from tokens.css. */

body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 1.4;
}
:where(a) { color: var(--link); }
:where(a):hover { color: var(--link-hover); }
:where(code), .sfa-mono { font-family: var(--font-mono); }
:where(code) { font-size: 11.5px; }

/* Focus: one ring for every interactive part */
:where(
  .sfa-btn, .sfa-seg__item, .sfa-switch,
  .sfa-field input, .sfa-field select, .sfa-field textarea,
  .sfa-header__logo, .sfa-header__stack, .sfa-header__tab, .sfa-header__needs, .sfa-header__gear,
  .sfa-card a, .sfa-card__title, .sfa-pr__link, .sfa-banner__button,
  .sfa-effects__optional input, .sfa-dialog a, .sfa-focus,
  .sfa-check > input, .sfa-option > input, .sfa-option--row,
  .sfa-disclosure, .sfa-menu__item, a.sfa-tag
):focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}

/* Visually hidden: text that only screen readers get */
.sfa-vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* Button */
.sfa-btn {
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-6);
  min-height: 32px;
  padding: 0 var(--space-12);
  border: 1px solid var(--btn-line);
  border-radius: var(--radius-6);
  background: var(--btn);
  color: var(--ink);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
a.sfa-btn:hover { color: var(--ink); }
.sfa-btn--primary { border-color: var(--primary); background: var(--primary); color: var(--on-primary); font-weight: 600; }
a.sfa-btn--primary:hover { color: var(--on-primary); }
.sfa-btn--danger { border-color: var(--fail); color: var(--fail); }
.sfa-btn--small { min-height: 28px; padding: 0 var(--space-8); font-size: 11.5px; }
.sfa-btn--pill { min-height: 24px; padding: 0 var(--space-8); font-size: 11px; border-color: var(--line); border-radius: var(--radius-pill); background: var(--pill-bg); }
.sfa-btn:disabled, .sfa-btn[aria-disabled="true"] { opacity: 0.45; cursor: not-allowed; }
/* Button, strong: the secondary that matters when the primary is taken (Open Claude while Claude waits) */
.sfa-btn--strong { border-color: var(--ink); font-weight: 600; }
/* Button, icon: square icon-only button, 32px, or 28px with --small; needs aria-label */
.sfa-btn--icon { flex: none; width: 32px; padding: 0; }
.sfa-btn--icon.sfa-btn--small { width: 28px; }
/* Button, ghost: borderless inline row action, muted until hover gives it the btn ground */
.sfa-btn--ghost { border-color: transparent; background: transparent; color: var(--muted); }
.sfa-btn--ghost:not(:disabled, [aria-disabled="true"]):hover { border-color: var(--btn-line); background: var(--btn); color: var(--ink); }
/* Button, small pill: --small keeps its 28px size and 11.5px label on a pill */
.sfa-btn--pill.sfa-btn--small { min-height: 28px; font-size: 11.5px; }
/* Button, danger pill: a failure filter (Unhealthy) in fail on fail-bg; pressed fills solid fail */
.sfa-btn--danger.sfa-btn--pill { border-color: var(--fail); background: var(--fail-bg); color: var(--fail); }
.sfa-btn--danger.sfa-btn--pill[aria-pressed="true"] { background: var(--fail); color: var(--on-fail); font-weight: 600; }
.sfa-btn--danger.sfa-btn--pill[aria-pressed="true"] .sfa-dot { background: currentColor; }

/* Segmented control */
.sfa-seg {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: 3px;
  background: var(--chip-bg);
  border-radius: var(--radius-8);
}
.sfa-seg__item {
  font: inherit;
  font-size: 12px;
  min-height: 28px;
  padding: 0 var(--space-10);
  border: none;
  border-radius: var(--radius-6);
  background: transparent;
  color: var(--ink);
  cursor: pointer;
}
.sfa-seg__item[aria-pressed="true"] { background: var(--seg); box-shadow: var(--shadow-seg); font-weight: 600; }
.sfa-seg__count { color: var(--muted); font-weight: 400; }

/* Switch: <button class="sfa-switch" role="switch" aria-checked="true|false"> */
.sfa-switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: var(--radius-pill);
  background: var(--dash);
  vertical-align: middle;
  cursor: pointer;
}
.sfa-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  box-shadow: var(--shadow-seg);
  transition: left 0.15s;
}
.sfa-switch[aria-checked="true"] { background: var(--ok); }
.sfa-switch[aria-checked="true"]::after { left: 18px; }
.sfa-switch:disabled { opacity: 0.55; cursor: not-allowed; }
@media (prefers-reduced-motion: reduce) { .sfa-switch::after { transition: none; } }

/* Field: <label class="sfa-field"><span class="sfa-field__label">…</span><input>|<select></label> */
.sfa-field { display: flex; flex-direction: column; gap: var(--space-4); min-width: 0; }
.sfa-field__label { font-size: 11.5px; color: var(--muted); }
.sfa-field input,
.sfa-field select,
.sfa-field textarea {
  font: inherit;
  font-size: 12.5px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 32px;
  padding: 0 var(--space-10);
  border: 1px solid var(--btn-line);
  border-radius: var(--radius-6);
  background: var(--card);
  color: var(--ink);
}
.sfa-field textarea { padding: var(--space-6) var(--space-10); }
.sfa-field--mono input,
.sfa-field--mono select,
.sfa-field--mono textarea { font-family: var(--font-mono); font-size: 12px; }
.sfa-field ::placeholder { color: var(--muted); opacity: 1; }
.sfa-field [aria-invalid="true"] { border-color: var(--fail); box-shadow: 0 0 0 1px var(--fail); }
.sfa-field :disabled { opacity: 0.45; cursor: not-allowed; }
.sfa-field__hint { font-size: 11.5px; color: var(--muted); }
.sfa-field__error { font-size: 11.5px; color: var(--fail); }
/* Field, inline: label and control on one row, for a toolbar filter or search */
.sfa-field--inline { flex-direction: row; align-items: center; gap: var(--space-8); }
.sfa-field--inline > .sfa-field__label { flex: none; white-space: nowrap; }
/* Field, check line: ok next to error, led by a dot, with a character count */
.sfa-field__ok { font-size: 11.5px; color: var(--ok); }
:is(.sfa-field__ok, .sfa-field__error):has(> .sfa-dot, > .sfa-field__count) { display: flex; align-items: center; gap: var(--space-6); }
.sfa-field__count { margin-left: auto; font-family: var(--font-mono); font-size: 11.5px; color: var(--muted); white-space: nowrap; }
.sfa-field__count--over { color: var(--fail); font-weight: 600; }

/* Choice: a checkbox or radio row, label.sfa-check around a native input */
.sfa-check {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  gap: var(--space-10);
  align-items: start;
  padding: 5px 0;
  color: var(--ink);
  cursor: pointer;
}
.sfa-check > input { width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--ink); cursor: inherit; }
.sfa-check__label { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.sfa-check__hint { font-size: 11.5px; color: var(--muted); }
.sfa-check:has(> input:disabled) { color: var(--muted); cursor: not-allowed; }

/* Choice: a selectable option, a radio card or (--row) a list row that picks the detail beside it */
.sfa-option {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  gap: var(--space-10);
  align-items: center;
  box-sizing: border-box;
  min-height: 44px;
  padding: var(--space-6) var(--space-10);
  border: 1px solid var(--line);
  border-radius: var(--radius-8);
  background: var(--card);
  color: var(--ink);
  cursor: pointer;
}
.sfa-option:hover { background: var(--surface-2); }
.sfa-option > input { width: 16px; height: 16px; margin: 0; accent-color: var(--ink); cursor: inherit; }
.sfa-option:has(> input:checked) { background: var(--select); border-color: var(--select-line); }
.sfa-option:has(> input:disabled) { background: var(--card); color: var(--muted); cursor: not-allowed; }
.sfa-option:has(> input:checked:disabled) { background: var(--select); }
.sfa-option:has(> input:disabled) .sfa-option__title code { color: inherit; }
.sfa-option__body { display: flex; flex-direction: column; min-width: 0; }
.sfa-option__title { font-size: 13px; font-weight: 600; }
.sfa-option__title code { font-size: 12px; font-weight: 500; color: var(--ink-2); }
.sfa-option__hint { font-size: 11.5px; color: var(--muted); }
.sfa-option__aside { font-size: 11px; color: var(--muted); }
.sfa-option--row {
  font: inherit;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--space-12);
  padding: var(--space-6) var(--space-16);
  border: none;
  border-bottom: 1px solid var(--line-2);
  border-radius: 0;
  background: transparent;
  text-align: left;
}
.sfa-option--row[aria-current]:not([aria-current="false"]),
.sfa-option--row[aria-selected="true"] { background: var(--select); box-shadow: inset 0 0 0 1px var(--select-line); }
/* Choice focus: the ring sits on the native input; a list row rings inside its edge so a clipped list keeps it */
.sfa-option--row:focus-visible { outline-offset: -2px; }

/* Disclosure: <button class="sfa-disclosure" aria-expanded="true|false" aria-controls="…"> that shows or hides the section after it */
.sfa-disclosure {
  font: inherit;
  font-size: 12.5px;
  display: inline-flex;
  align-items: center;
  gap: var(--space-6);
  min-width: 0;
  min-height: 28px;
  padding: 0 var(--space-8) 0 var(--space-4);
  border: none;
  border-radius: var(--radius-6);
  background: transparent;
  color: var(--ink);
  text-align: left;
  cursor: pointer;
}
.sfa-disclosure:hover { background: var(--chip-bg); }
.sfa-disclosure:disabled { opacity: 0.45; background: transparent; cursor: not-allowed; }
.sfa-disclosure__caret { flex: none; width: 12px; height: 12px; transition: transform 0.15s; }
.sfa-disclosure[aria-expanded="true"] .sfa-disclosure__caret { transform: rotate(90deg); }
.sfa-disclosure__title { flex: none; font-weight: 600; }
.sfa-disclosure__summary { min-width: 0; color: var(--muted); }
@media (prefers-reduced-motion: reduce) { .sfa-disclosure__caret { transition: none; } }

/* Menu anchor: wraps a trigger button and its menu so the menu opens under the button */
.sfa-menu-anchor { position: relative; display: inline-flex; }
.sfa-menu-anchor > .sfa-menu { position: absolute; top: calc(100% + var(--space-6)); left: 0; z-index: 20; }
.sfa-menu-anchor > .sfa-menu--end { left: auto; right: 0; }
.sfa-menu-anchor > [aria-expanded="false"] ~ .sfa-menu { display: none; }

/* Menu: a popover menu, listbox or picker; open while its trigger is aria-expanded="true" */
.sfa-menu {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 280px;
  max-width: calc(100vw - 2 * var(--space-24));
  padding: var(--space-6);
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius-8);
  box-shadow: var(--shadow-pop);
  color: var(--ink);
  text-align: left;
}
.sfa-menu[hidden] { display: none; }
.sfa-menu--picker { width: 380px; padding: var(--space-12); gap: var(--space-10); }
.sfa-menu__caret { flex: none; width: 12px; height: 12px; color: var(--muted); }

/* Menu item: <button> or <a> with role option, menuitem or menuitemradio */
.sfa-menu__item {
  font: inherit;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: var(--space-8);
  width: 100%;
  min-height: 36px;
  padding: var(--space-4) var(--space-8);
  border: none;
  border-radius: var(--radius-6);
  background: transparent;
  color: var(--ink);
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.sfa-menu__item:not(:disabled, [aria-disabled="true"]):hover { background: var(--surface-2); color: var(--ink); }
.sfa-menu__item:is([aria-selected="true"], [aria-checked="true"]) { background: var(--select); box-shadow: inset 0 0 0 1px var(--select-line); }
.sfa-menu__item:is(:disabled, [aria-disabled="true"]) { opacity: 0.45; cursor: not-allowed; }
.sfa-menu__check { flex: none; width: 16px; font-size: 12px; text-align: center; }
.sfa-menu__item:not([aria-selected="true"], [aria-checked="true"]) > .sfa-menu__check { visibility: hidden; }
.sfa-menu__text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.sfa-menu__label { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.sfa-menu__label--mono { font-family: var(--font-mono); font-size: 12.5px; font-weight: 500; }
.sfa-menu__desc { font-size: 11.5px; font-weight: 400; color: var(--muted); overflow-wrap: anywhere; }
.sfa-menu__desc--mono { font-family: var(--font-mono); font-size: 11px; }
.sfa-menu__meta { flex: none; font-size: 11.5px; color: var(--ink-2); white-space: nowrap; }
/* Menu parts: group label, separator, footnote, and the wrapped buttons of a picker */
.sfa-menu__group {
  margin: 0;
  padding: var(--space-6) var(--space-8) var(--space-2);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted);
}
.sfa-menu__sep { flex: none; height: 0; margin: var(--space-4) 0; border: none; border-top: 1px solid var(--line-2); }
.sfa-menu__note { margin: 0; padding: var(--space-2) var(--space-8); font-size: 11px; color: var(--muted); }
.sfa-menu--picker > .sfa-menu__group,
.sfa-menu--picker > .sfa-menu__note { padding: 0; }
.sfa-menu__picks { display: flex; flex-wrap: wrap; gap: var(--space-4); }

/* Turn pill: whose move a card is */
.sfa-turn {
  display: inline-flex;
  align-items: center;
  flex: none;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
  padding: var(--space-2) var(--space-8);
  border-radius: var(--radius-pill);
  white-space: nowrap;
}
.sfa-turn--you { color: var(--you); background: var(--you-bg); }
.sfa-turn--claude { color: var(--claude); background: var(--claude-bg); }
.sfa-turn--team { color: var(--team); background: var(--team-bg); }
.sfa-turn--fail { color: var(--on-fail); background: var(--fail); }
.sfa-turn--done { color: var(--done); background: var(--done-bg); }

/* State pill: a workspace or module state, optionally led by a .sfa-dot */
.sfa-state {
  display: inline-flex;
  align-items: center;
  gap: var(--space-6);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
  padding: var(--space-2) var(--space-8);
  border-radius: var(--radius-pill);
  white-space: nowrap;
}
.sfa-state:has(> .sfa-dot) { padding: 2px 9px 2px 7px; }
.sfa-state--running, .sfa-state--ready { color: var(--done); background: var(--done-bg); }
.sfa-state--stopped, .sfa-state--off { color: var(--team); background: var(--team-bg); }
.sfa-state--setup { color: var(--you); background: var(--you-bg); }
.sfa-state--checking { color: var(--claude); background: var(--claude-bg); }

/* Dot: 8px status mark, always beside a word */
.sfa-dot {
  display: inline-block;
  flex: none;
  box-sizing: border-box;
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
}
.sfa-dot--ok { background: var(--ok); }
.sfa-dot--warn { background: var(--warn); }
.sfa-dot--down { background: var(--fail); }
.sfa-dot--idle { border: 1.5px solid var(--muted); }
.sfa-dot--na { background: var(--dash); }

/* Chip: module tags, the other-sprint tag */
.sfa-chip {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  line-height: 1.4;
  padding: 1px var(--space-6);
  border-radius: var(--radius-4);
  white-space: nowrap;
}
.sfa-chip--module {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted);
  background: var(--chip-bg);
  border: 1px solid var(--btn-line);
  padding: 1px 5px;
}
.sfa-chip--sprint { color: var(--ink-2); border: 1px solid var(--dash); padding: 0 5px; }

/* Tag: a small label (target, word, kind or source); sans words are round pills, --mono tags are radius-4 */
.sfa-tag {
  display: inline-flex;
  align-items: center;
  gap: var(--space-4);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
  padding: 1px var(--space-8);
  border-radius: var(--radius-pill);
  white-space: nowrap;
  color: var(--team);
  background: var(--team-bg);
}
/* Tag tones; the target names map local → done, dev → claude, stage → you, other → neutral */
.sfa-tag--claude, .sfa-tag--dev { color: var(--claude); background: var(--claude-bg); }
.sfa-tag--done, .sfa-tag--local { color: var(--done); background: var(--done-bg); }
.sfa-tag--you, .sfa-tag--stage { color: var(--you); background: var(--you-bg); }
.sfa-tag--fail { color: var(--fail); background: var(--fail-bg); }
.sfa-tag--other { color: var(--team); background: var(--team-bg); }
/* Tag mono: event kinds, session sources, card links */
.sfa-tag--mono { font-family: var(--font-mono); font-weight: 500; padding: 1px var(--space-6); border-radius: var(--radius-4); }
/* Tag outline: no ground, a dash border; keeps the tone's text color */
.sfa-tag--outline { background: transparent; border: 1px solid var(--dash); padding: 0 7px; }
.sfa-tag--mono.sfa-tag--outline { padding: 0 5px; }
/* Tag note: the plain-weight part ("Ports:", "4 ready · 1 needs setup") */
.sfa-tag__note { font-weight: 400; }
/* Tag link: a.sfa-tag, 24px tall, a tone-colored ring on hover; its focus ring is in the Focus list */
a.sfa-tag { box-sizing: border-box; min-height: 24px; padding-top: 0; padding-bottom: 0; text-decoration: none; }
a.sfa-tag:hover { box-shadow: inset 0 0 0 1px currentColor; }
a.sfa-tag--outline:hover { border-color: currentColor; box-shadow: none; }

/* Stat tiles: health counts (ok, off, fail) in a row; a tile with no tone is a zero */
.sfa-tiles {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: var(--space-8);
  margin: 0;
  padding: 0;
  list-style: none;
}
.sfa-tile {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-10) var(--space-12);
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: var(--radius-8);
}
.sfa-tile__count { font-family: var(--font-mono); font-size: 22px; font-weight: 500; line-height: 1.4; color: var(--muted); }
.sfa-tile__label { font-size: 12px; color: var(--ink-2); overflow-wrap: anywhere; }
.sfa-tile--ok .sfa-tile__count { color: var(--ok); }
.sfa-tile--off .sfa-tile__count { color: var(--ink-2); }
.sfa-tile--fail { background: var(--fail-bg); }
.sfa-tile--fail .sfa-tile__count, .sfa-tile--fail .sfa-tile__label { color: var(--fail); }

/* Pull request line */
.sfa-pr { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-6); font-size: 12px; }
.sfa-pr__link { font-family: var(--font-mono); font-size: 11.5px; font-weight: 500; color: var(--link); }
.sfa-pr__note { color: var(--ink-2); }

/* Command: the exact sfk command an action runs */
.sfa-cmd { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-8); }
.sfa-cmd__text {
  flex: 1 1 200px;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 11.5px;
  padding: 5px var(--space-8);
  border: 1px solid var(--line);
  border-radius: var(--radius-6);
  background: var(--card);
  color: var(--ink);
  overflow-wrap: anywhere;
}
.sfa-cmd__note { font-size: 11.5px; color: var(--muted); }
.sfa-cli { font-family: var(--font-mono); font-size: 11px; color: var(--muted); overflow-wrap: anywhere; }
/* Code chip: a path, template or command shown as a value in a row or table cell */
.sfa-code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.4;
  padding: 1px var(--space-6);
  border-radius: var(--radius-4);
  background: var(--chip-bg);
  color: var(--ink-2);
  overflow-wrap: anywhere;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
}

/* Shell header */
.sfa-header { background: var(--surface); border-bottom: 1px solid var(--line); color: var(--ink); }
.sfa-header__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-10) var(--space-14);
  padding: var(--space-10) var(--space-24);
}
.sfa-header__sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-10) var(--space-16);
  padding: var(--space-8) var(--space-24);
  border-top: 1px solid var(--line-2);
}
.sfa-header__logo {
  display: inline-flex;
  align-items: center;
  gap: var(--space-8);
  font-family: var(--font-mono);
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
  text-decoration: none;
}
.sfa-header__logo:hover { color: var(--ink); }
.sfa-header__logo svg { width: 22px; height: 22px; flex: none; }
.sfa-header__stack {
  font: inherit;
  display: inline-flex;
  align-items: center;
  gap: var(--space-6);
  min-height: 30px;
  padding: 0 var(--space-10);
  border: 1px solid var(--btn-line);
  border-radius: var(--radius-6);
  background: var(--btn);
  color: var(--ink);
  cursor: pointer;
}
.sfa-header__stack-label { font-size: 11px; color: var(--muted); }
.sfa-header__stack-value { font-family: var(--font-mono); font-size: 12.5px; font-weight: 600; }
.sfa-header__nav { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-10); }
.sfa-header__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  padding: 3px;
  background: var(--chip-bg);
  border-radius: var(--radius-8);
}
.sfa-header__group-label {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted);
  padding: 0 var(--space-6) 0 5px;
}
.sfa-header__tab {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink);
  text-decoration: none;
  padding: 5px var(--space-10);
  border-radius: var(--radius-6);
}
.sfa-header__tab:hover { color: var(--ink); }
.sfa-header__tab[aria-current="page"] { font-weight: 600; background: var(--seg); box-shadow: var(--shadow-seg); }
.sfa-header__spacer { flex-grow: 1; }
.sfa-header__needs {
  font-size: 12px;
  font-weight: 600;
  color: var(--you);
  background: var(--you-bg);
  border-radius: var(--radius-pill);
  padding: var(--space-4) var(--space-10);
  text-decoration: none;
}
.sfa-header__needs:hover { color: var(--you); }
.sfa-header__gear {
  position: relative;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--btn-line);
  border-radius: var(--radius-6);
  background: var(--btn);
  color: var(--ink);
}
.sfa-header__gear:hover { color: var(--ink); }
.sfa-header__gear[aria-current="page"] { border-color: var(--select-line); background: var(--select); }
.sfa-header__gear svg { width: 16px; height: 16px; }
.sfa-header__gear-dot {
  position: absolute;
  top: -3px;
  right: -3px;
  width: 9px;
  height: 9px;
  border-radius: var(--radius-pill);
  background: var(--you);
  box-shadow: 0 0 0 2px var(--surface);
}

/* Tabs: underline sub-tabs of a page (workspace Overview, Services, Logs, Sessions); links with aria-current="page" */
.sfa-tabs {
  display: flex;
  gap: var(--space-12);
  padding: 0 calc(var(--space-24) - var(--space-4));
  border-bottom: 1px solid var(--line);
  overflow-x: auto;
  scrollbar-width: none;
}
.sfa-tabs__tab {
  flex: none;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-2);
  text-decoration: none;
  white-space: nowrap;
  padding: var(--space-8) var(--space-4) var(--space-6);
  border-bottom: 2px solid transparent;
}
.sfa-tabs__tab:hover { color: var(--ink); border-bottom-color: var(--dash); }
.sfa-tabs__tab[aria-current="page"] { font-weight: 600; color: var(--ink); border-bottom-color: var(--ink); }
.sfa-tabs__count { font-weight: 400; color: var(--muted); }
/* Tabs focus: the DS ring, drawn inside because the scrolling row clips anything outside a tab */
.sfa-tabs__tab:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }

/* Board */
.sfa-board {
  display: grid;
  grid-template-columns: repeat(5, minmax(256px, 1fr));
  gap: var(--space-12);
  align-items: start;
}
.sfa-column {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  min-width: 0;
  padding: var(--space-10);
  background: var(--column);
  border-radius: var(--radius-10);
}
.sfa-column__head { display: flex; align-items: baseline; gap: var(--space-8); padding: 2px 2px 0; }
.sfa-column__title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.sfa-column__count { font-size: 12px; color: var(--muted-2); }
.sfa-column__empty {
  margin: 0;
  padding: var(--space-16) var(--space-8);
  border: 1px dashed var(--dash);
  border-radius: var(--radius-8);
  font-size: 12px;
  color: var(--hint);
  text-align: center;
}

.sfa-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  padding: var(--space-12);
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius-8);
  color: var(--ink);
}
.sfa-card__turn { display: flex; align-items: flex-start; gap: var(--space-8); }
.sfa-card__say { font-size: 12px; }
.sfa-card__say--you { color: var(--you-text); font-weight: 500; }
.sfa-card__say--claude { color: var(--claude-text); }
.sfa-card__say--team { color: var(--team-text); }
.sfa-card__say--fail { color: var(--fail-text); font-weight: 500; }
.sfa-card__say--done { color: var(--done-text); }
.sfa-card__title { font-size: 13.5px; font-weight: 600; line-height: 1.3; color: var(--ink); text-decoration: none; }
.sfa-card__title:hover { color: var(--ink); }
.sfa-card__id { font-family: var(--font-mono); font-size: 12.5px; font-weight: 500; color: var(--muted-2); }
.sfa-card__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4) var(--space-6);
  font-size: 11.5px;
  color: var(--muted);
}
.sfa-card__prs { display: flex; flex-direction: column; gap: var(--space-2); }
.sfa-card__stack {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4) var(--space-8);
  padding-top: var(--space-8);
  border-top: 1px solid var(--line-2);
  font-size: 11.5px;
}
.sfa-card__ws { font-family: var(--font-mono); font-size: 11px; color: var(--ink-2); }
.sfa-card__running { color: var(--ok); font-weight: 500; }
.sfa-card__stopped { color: var(--muted); }
.sfa-card__actions { display: flex; flex-wrap: wrap; gap: var(--space-6); }

/* Banner: the other-sprint strip under the header; --warn is the in-panel warning callout */
.sfa-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-8) var(--space-12);
  padding: var(--space-8) var(--space-24);
  background: var(--banner-bg);
  border-bottom: 1px solid var(--banner-line);
  font-size: 12.5px;
  color: var(--banner);
}
.sfa-banner strong { font-weight: 600; }
.sfa-banner__button {
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  min-height: 28px;
  padding: 0 var(--space-10);
  border: 1px solid var(--banner-button);
  border-radius: var(--radius-6);
  background: var(--card);
  color: var(--banner);
  cursor: pointer;
}
.sfa-banner--warn {
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-6);
  padding: var(--space-10) var(--space-12);
  background: var(--you-bg);
  border: none;
  border-radius: var(--radius-8);
  font-size: 12px;
  color: var(--you);
}
.sfa-banner--warn p { margin: 0; }
/* Banner --note, --ok, --fail: neutral, success and failure callouts in the shape of --warn */
.sfa-banner--note, .sfa-banner--ok, .sfa-banner--fail {
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-6);
  padding: var(--space-10) var(--space-12);
  border: none;
  border-radius: var(--radius-8);
  font-size: 12px;
}
.sfa-banner--note { background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-2); }
.sfa-banner--note strong { color: var(--ink); }
.sfa-banner--ok { background: var(--done-bg); color: var(--done); }
.sfa-banner--fail { background: var(--fail-bg); color: var(--fail); }
.sfa-banner--note p, .sfa-banner--ok p, .sfa-banner--fail p { margin: 0; }
/* Banner actions: a row of small buttons for the next step */
.sfa-banner__actions { display: flex; flex-wrap: wrap; gap: var(--space-6); }
/* Banner --compact: one line, an optional leading dot or icon, one sentence, an optional trailing button */
.sfa-banner--compact { flex-direction: row; align-items: center; gap: var(--space-6) var(--space-10); padding: var(--space-8) var(--space-12); }
.sfa-banner--compact > p { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
.sfa-banner--compact > svg { flex: none; }

/* Effects: what a command will do, from its --dry-run */
.sfa-effects { display: flex; flex-direction: column; gap: var(--space-6); }
.sfa-effects__head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2) var(--space-8); }
.sfa-effects__title { margin: 0; font-size: 12px; font-weight: 600; }
.sfa-effects__hint { font-size: 11.5px; color: var(--muted); }
.sfa-effects__list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; }
.sfa-effects__row {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: var(--space-10);
  align-items: baseline;
  padding: 7px 0;
  border-top: 1px solid var(--line-2);
}
.sfa-effects__kind {
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  text-align: center;
  padding: 1px 5px;
  border-radius: var(--radius-4);
  color: var(--team);
  background: var(--team-bg);
}
.sfa-effects__kind--sfk { color: var(--claude); background: var(--claude-bg); }
.sfa-effects__kind--warn { color: var(--you); background: var(--you-bg); }
.sfa-effects__kind--blocked, .sfa-effects__kind--missing { color: var(--fail); background: var(--fail-bg); }
.sfa-effects__kind--ok { color: var(--done); background: var(--done-bg); }
.sfa-effects__kind--optional { color: var(--ink-2); background: var(--chip-bg); }
.sfa-effects__body { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
.sfa-effects__text { font-size: 12.5px; overflow-wrap: anywhere; }
.sfa-effects__cmd { font-family: var(--font-mono); font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; }
.sfa-effects__row--gone .sfa-effects__text,
.sfa-effects__row--gone .sfa-effects__cmd { text-decoration: line-through; color: var(--muted); }
.sfa-effects__change { font-size: 10.5px; font-weight: 600; padding: 0 7px; border-radius: var(--radius-pill); }
.sfa-effects__change--changed { color: var(--you); background: var(--you-bg); }
.sfa-effects__change--gone { color: var(--fail); background: var(--fail-bg); }
.sfa-effects__change--new { color: var(--done); background: var(--done-bg); }
.sfa-effects__nothing {
  margin: 0;
  padding: var(--space-8) var(--space-10);
  border: 1px dashed var(--dash);
  border-radius: var(--radius-8);
  font-size: 12.5px;
  color: var(--ink-2);
}
.sfa-effects__optional {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  gap: var(--space-10);
  align-items: start;
  padding: 5px 0;
  cursor: pointer;
}
.sfa-effects__optional input { width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--ink); }
.sfa-effects__optional:has(input:disabled) { color: var(--muted); cursor: default; }
.sfa-effects__optional-label { display: flex; flex-direction: column; gap: 1px; }
.sfa-effects__optional-label > :first-child { font-weight: 500; }
.sfa-effects__foot { margin: 0; font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; }
.sfa-effects__foot code { color: var(--ink-2); }
.sfa-effects__plan { font-family: var(--font-mono); font-weight: 600; color: var(--ink); }

/* Requirements checklist */
.sfa-req { display: flex; flex-direction: column; gap: var(--space-6); padding-top: var(--space-12); border-top: 1px solid var(--line-2); }
.sfa-req__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-6) var(--space-10); font-size: 12.5px; }
.sfa-req__title { font-weight: 600; }
.sfa-req__summary { color: var(--muted); }
.sfa-req__table { overflow-x: auto; }
.sfa-req__table > * { min-width: 660px; }
.sfa-req__list { margin: 0; padding: 0; list-style: none; }
.sfa-req__grid {
  display: grid;
  grid-template-columns: minmax(250px, 1.7fr) minmax(190px, 1.1fr) 84px 92px;
  gap: var(--space-4) var(--space-12);
  align-items: center;
}
.sfa-req__cols {
  padding: var(--space-4) 0;
  border-bottom: 1px solid var(--line);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--muted);
}
.sfa-req__row { padding: 7px 0; border-bottom: 1px solid var(--line-2); font-size: 12.5px; }
.sfa-req__name { display: flex; align-items: flex-start; gap: var(--space-8); min-width: 0; }
.sfa-req__name > .sfa-dot { margin-top: 5px; }
.sfa-req__label { font-weight: 500; color: var(--ink); }
.sfa-req__why { font-size: 11.5px; color: var(--muted); }
.sfa-req__found { font-family: var(--font-mono); font-size: 12px; color: var(--ink); }
.sfa-req__where { font-family: var(--font-mono); font-size: 11px; color: var(--muted); overflow-wrap: anywhere; }
.sfa-req__min { font-family: var(--font-mono); font-size: 12px; color: var(--ink-2); }
.sfa-req__stack { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.sfa-req__result {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  font-weight: 600;
  padding: 1px var(--space-8);
  border-radius: var(--radius-pill);
  white-space: nowrap;
}
.sfa-req__result--ok { color: var(--done); background: var(--done-bg); }
.sfa-req__result--missing { color: var(--fail); background: var(--fail-bg); }
.sfa-req__result--warn { color: var(--you); background: var(--you-bg); }
.sfa-req__result--checking { color: var(--claude); background: var(--claude-bg); }
.sfa-req__result--off { color: var(--team); background: var(--team-bg); }
.sfa-req__fix {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  margin: var(--space-8) 0 2px var(--space-16);
  padding: var(--space-10) var(--space-12);
  border: 1px solid var(--line-2);
  border-radius: var(--radius-8);
  background: var(--surface-2);
  font-size: 12.5px;
  color: var(--ink-2);
}
.sfa-req__fix-what { font-weight: 600; color: var(--ink); }

/* Dialog */
.sfa-dialog {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--radius-12);
  box-shadow: var(--shadow-pop);
  color: var(--ink);
}
.sfa-dialog__head { display: flex; flex-direction: column; gap: var(--space-2); padding: 18px 20px 4px; }
.sfa-dialog__title { margin: 0; font-size: 15px; font-weight: 700; }
.sfa-dialog__sub { margin: 0; font-size: 12.5px; color: var(--ink-2); }
.sfa-dialog__body { display: flex; flex-direction: column; gap: var(--space-10); padding: var(--space-10) 20px var(--space-16); }
.sfa-dialog__foot {
  display: flex;
  flex-direction: column;
  gap: var(--space-10);
  padding: var(--space-12) 20px var(--space-16);
  border-top: 1px solid var(--line-2);
  background: var(--surface-2);
}
.sfa-dialog__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--space-8); }
`;
