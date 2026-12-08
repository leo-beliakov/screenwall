// How Screenwall words a count: "1 picture", "3 pictures", "2 replies". Plain TypeScript, so the `screenwall` command
// can use it too.

/** The count and what's counted, in the plural unless there's one: the plural given, or the word with an "s". */
export function countOf(count: number, thing: string, things = `${thing}s`): string {
  return `${count} ${count === 1 ? thing : things}`
}
