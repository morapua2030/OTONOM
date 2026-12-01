/**
 * R9 (A4, owner 2026-12-01): «أعمالنا» / "Our work" has no projects yet, so no public page links to /projects.
 * The route itself keeps working (noindex is handled by the projects page). To bring every link back (header,
 * mobile menu, footer, company page), set this one flag to `true`.
 */
export const SHOW_PROJECTS_LINKS = false;
