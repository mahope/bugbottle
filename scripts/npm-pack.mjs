/**
 * The tarball `npm pack --json` says it wrote.
 *
 * Up to npm 11 the output is an array with one entry per packed package. npm 12
 * prints an object keyed by package name instead, with the same entries as its
 * values. Both packed-consumer smokes and the Vue and Svelte form example read it
 * through here.
 */
export function packedFilename(json) {
  // `Object.values` gives the entries of an array and of an object alike.
  const [packed] = Object.values(JSON.parse(json));
  if (typeof packed?.filename !== "string") throw new Error("npm pack named no tarball");
  return packed.filename;
}
