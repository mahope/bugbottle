/**
 * `--shard 2/3` on the command line: the second of three parts of a list.
 *
 * Every third item rather than a consecutive third, so neighbours that are slow
 * for the same reason are spread over the parts. Without the flag the whole
 * list comes back, and anything the flag cannot mean throws: a part that
 * audited nothing would otherwise be a green run.
 */
export function shard(items, argv) {
  const at = argv.indexOf("--shard");
  if (at === -1) return items;
  const match = /^(\d+)\/(\d+)$/.exec(argv[at + 1] ?? "");
  const [index, count] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  if (index < 1 || index > count || count > items.length) {
    throw new Error(`--shard wants <part>/<parts>, such as 1/3, and got ${argv[at + 1]}`);
  }
  return items.filter((_, i) => i % count === index - 1);
}
