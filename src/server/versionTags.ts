// How a page tells which Screenwall it talks to: the server names its version in the page it hands out and in every
// answer. Shared by the server and the page, so it imports nothing.

/** The header every answer carries, naming the version of the Screenwall that gave it. */
export const VERSION_HEADER = 'X-Screenwall-Version'

/** The meta tag that names, inside the page, the version of the Screenwall that handed the page out. */
export const VERSION_META_NAME = 'screenwall-version'
