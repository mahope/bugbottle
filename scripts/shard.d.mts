/** The items `--shard <part>/<parts>` in `argv` selects; all of them without it. */
export function shard<T>(items: T[], argv: string[]): T[];
