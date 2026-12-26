/*
 * The structured data build-docs.mjs puts in the <head> of every page it
 * writes: where a page sits on the site, and on the documentation's front page
 * what the software is.
 *
 * `<script type="application/ld+json">` is a data block. The browser never runs
 * it, so the Content-Security-Policy needs no 'unsafe-inline' for it.
 *
 * Its own module for the same reason as protect-at.mjs: build-docs.mjs runs its
 * whole build on import, and a test cannot call into it.
 */

/* HTML entities are not decoded inside a <script>, so escapeHtml would put a
   literal `&amp;` in the data. JSON has its own escape, and with `<` written
   that way no text can close the element or open a comment in it. */
export function jsonLdScript(data) {
  const json = JSON.stringify({ "@context": "https://schema.org", ...data }).replace(
    /[<>&]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return `<script type="application/ld+json">${json}</script>`;
}

/** `trail` is `[name, absolute address]` from the front page down to the page itself. */
export function breadcrumbList(trail) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, item], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item,
    })),
  };
}

/** Everything here is read out of package.json, so there is no second copy to go stale. */
export function softwareSourceCode(pkg, { url, repository }) {
  const [, name, authorUrl] = /^([^<(]+?)\s*(?:<[^>]*>)?\s*\(([^)]+)\)$/.exec(pkg.author) ?? [];
  if (!name) throw new Error(`package.json's author is not "Name <mail> (url)": ${pkg.author}`);
  return {
    "@type": "SoftwareSourceCode",
    name: pkg.name,
    description: pkg.description,
    url,
    codeRepository: repository,
    programmingLanguage: "TypeScript",
    version: pkg.version,
    license: `${repository}/blob/main/LICENSE`,
    author: { "@type": "Person", name, url: authorUrl },
  };
}
