# SysEngine hospital workspace

The visual direction follows the supplied hospital dashboard references and the use of blue, white space and thin borders in the [awesome-design-md Bitbucket analysis](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/bitbucket/DESIGN.md).

## Layout

- Use the full browser window. White navigation and a 70px header frame a light gray workspace. Keep the current page title, search, notifications, assistant and account in the header.
- At desktop widths use five summary tiles above two chart panels, a schedule, a report and a pale blue calendar on the right. Use the width remaining after the assistant opens to decide how many columns fit.
- On phones use drawer navigation, a second header row for search and a single column for dashboard panels. Keep table overflow inside its panel.

## Visual language

- Use Inter Variable. Use near-black for titles, slate for descriptions and royal blue for primary actions and selected navigation. Keep the colors in the root variables in app/styles/style.css.
- Use 13px panel corners, 8px control corners and fine borders. Reserve round badges for concise statuses. Always include the status text.
- Combine a blue circular icon with a large count and a short label. Keep data series in the same order as the legend.
- Use the local demo portrait sheet only for the original fictional doctor accounts. Other records use initials.

## Interaction

- Filters and searches belong to the open directory. The dashboard search finds people across visible records. Role restrictions apply to every summary and action.
- Use list actions for booking and editing. Keep typed approvals for sensitive operations. Cleo opens on request and should leave the current page usable.
- Keep cursor targets aligned with their rendered controls. Support Escape, keyboard focus indicators and reduced motion.
