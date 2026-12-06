// Messages on stdout are the protocol itself; anything else written there would break it.
console.log = console.error
console.info = console.error
console.debug = console.error

const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js')
const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js')
const { z } = await import('zod')
const { makeClient, NotSignedIn } = await import('./connect.ts')
const { LibrarySource } = await import('./library.ts')
const tools = await import('./tools.ts')
const routines = await import('./routines.ts')

/**
 * Riffmaster's MCP server: questions about the synced library and practice
 * history, and practice routines for the app to follow. It works on what
 * sync left in Supabase, so it sees what every device has synced, and
 * nothing that is still waiting on a device; routines it writes reach the
 * devices with their next sync.
 */

const source = new LibrarySource(makeClient())
const server = new McpServer(
  { name: 'riffmaster', version: '0.1.0' },
  {
    instructions:
      'Riffmaster is a guitar tab player that scores practice takes from a microphone. These tools read the synced library and practice history, and make practice routines: lists of steps (a passage of a song at a tempo, or a built-in exercise, for some minutes) that the app follows in place of its daily plan. Routines are the only thing they can change. Bars and tracks are numbered from 1, as the app shows them. Speeds are percentages of the written tempo. Start with get_overview or list_songs; name songs by title or by id. Before making a routine, look at get_song (sections and tracks) and get_song_progress (weak bars, suggested speeds) for the songs in it.',
  },
)

type Result = { content: { type: 'text'; text: string }[]; isError?: boolean }

async function answer(work: () => Promise<unknown>): Promise<Result> {
  try {
    const value = await work()
    return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] }
  } catch (error) {
    const message = error instanceof NotSignedIn ? error.message : `${(error as Error).message ?? error}`
    return { content: [{ type: 'text', text: message }], isError: true }
  }
}

const readOnly = { readOnlyHint: true, openWorldHint: false }
const songArg = z.string().describe('The song: its title, part of "artist title", or its id')
const trackArg = z.number().int().min(1).optional().describe('Track number from 1, as get_song lists them; by default the track most practised')

server.registerTool(
  'get_overview',
  {
    title: 'Practice overview',
    description: 'Streak, minutes this week, practice per day over the last 28 days, the songs practised lately with their mastery, and timing habits across all takes.',
    annotations: readOnly,
  },
  () => answer(() => tools.getOverview(source)),
)

server.registerTool(
  'list_songs',
  {
    title: 'List songs',
    description: 'Songs in the library with their lists, number of takes and progress, most recently practised first (or in list order). Also the names of all song lists.',
    inputSchema: {
      query: z.string().optional().describe('Only songs whose title, artist or file name contains this'),
      list: z.string().optional().describe('Only the songs on this list, such as "Gig set", in its order'),
      include_exercises: z.boolean().optional().describe('Also the built-in exercises added to the library'),
    },
    annotations: readOnly,
  },
  (args) => answer(() => tools.listSongs(source, args)),
)

server.registerTool(
  'get_song',
  {
    title: 'Song details',
    description: 'What is in a song: bars, tempo, time signatures, tracks (tuning, bars with notes, takes on each), named sections with their bars, and the playback settings kept in the app.',
    inputSchema: { song: songArg },
    annotations: readOnly,
  },
  (args) => answer(() => tools.getSong(source, args)),
)

server.registerTool(
  'get_song_progress',
  {
    title: 'Song progress',
    description:
      'How each bar and section of one track of a song stands, bars not played yet, bars the spaced-repetition schedule says are due with a suggested speed, the bars that went wrong most in recent takes, timing habits, and accuracy and speed per day.',
    inputSchema: { song: songArg, track: trackArg },
    annotations: readOnly,
  },
  (args) => answer(() => tools.getSongProgress(source, args)),
)

server.registerTool(
  'get_practice_history',
  {
    title: 'Practice history',
    description: 'Practice takes over recent days, newest first, with bars, speed, accuracy and early/late/missed notes, and totals per day. Optionally for one song.',
    inputSchema: {
      song: songArg.optional(),
      days: z.number().int().min(1).optional().describe('How many practice days back, today included; 14 by default'),
      limit: z.number().int().min(1).max(500).optional().describe('Most takes to list; 50 by default'),
    },
    annotations: readOnly,
  },
  (args) => answer(() => tools.getPracticeHistory(source, args)),
)

server.registerTool(
  'get_take',
  {
    title: 'One take',
    description: 'One practice take in full: how each bar went and how the notes sat in time (string changes, position shifts, fast notes, against the beat).',
    inputSchema: { id: z.string().describe('The take id, from get_practice_history') },
    annotations: readOnly,
  },
  (args) => answer(() => tools.getTake(source, args)),
)

server.registerTool(
  'get_today_plan',
  {
    title: "Today's plan",
    description: "The daily practice plan the app builds from the history (warm-up, passages to work on, a new song, review), and which steps today's takes have done.",
    inputSchema: { minutes: z.number().int().min(1).optional().describe('Session length; the app offers 10, 20, 30, 45 or 60 and the nearest is used. 20 by default') },
    annotations: readOnly,
  },
  (args) => answer(() => tools.getTodayPlan(source, args)),
)

server.registerTool(
  'get_bars',
  {
    title: 'Read the tab',
    description: 'The notes of a range of bars of one track as text tab (string, fret, pitch, duration, techniques), with the last result of each bar. At most 16 bars at a time. Use it to see what makes a passage hard.',
    inputSchema: {
      song: songArg,
      track: z.number().int().min(1).optional().describe('Track number from 1; by default the one the app opens'),
      from: z.number().int().min(1).describe('First bar, from 1'),
      to: z.number().int().min(1).optional().describe('Last bar; 8 bars by default'),
    },
    annotations: readOnly,
  },
  (args) => answer(() => tools.getBars(source, args)),
)

const stepSchema = z.object({
  song: z.string().optional().describe('The song, by title or id; leave out for an exercise'),
  exercise: z.string().optional().describe('A built-in exercise id from list_exercises, instead of a song'),
  track: z.number().int().min(1).optional().describe('Track number from 1; by default the track the song opens on'),
  from_bar: z.number().int().min(1).optional().describe('First bar to loop, from 1; leave out both bars for the whole song'),
  to_bar: z.number().int().min(1).optional().describe('Last bar to loop; the same as from_bar if left out'),
  speed_percent: z.number().min(25).max(200).optional().describe('Tempo as a percentage of the written tempo, in steps of 5; leave out to keep the song\'s own'),
  minutes: z.number().int().min(1).max(60).describe('How long the step is meant to take'),
  kind: z.enum(['warmup', 'focus', 'new', 'review']).optional().describe('Label shown in the app: warmup, focus (default for songs), new (learning it), review (keeping it up)'),
  note: z.string().max(600).optional().describe('What to work on in this step, shown under it in the app; one or two short sentences'),
})

server.registerTool(
  'list_routines',
  {
    title: 'List routines',
    description: 'The practice routines kept in the app, with how many steps of each were done today.',
    annotations: readOnly,
  },
  () => answer(() => routines.listRoutines(source)),
)

server.registerTool(
  'get_routine',
  {
    title: 'Routine details',
    description: 'One routine step by step: what each step plays, whether it was done today, and how its bars stand from recent takes.',
    inputSchema: { routine: z.string().describe('The routine, by name or id') },
    annotations: readOnly,
  },
  (args) => answer(() => routines.getRoutine(source, args)),
)

server.registerTool(
  'list_exercises',
  {
    title: 'List exercises',
    description: 'The built-in exercises a routine step can use (scales, spider, string skipping, legato, shifts, arpeggios, chord changes).',
    annotations: readOnly,
  },
  () => answer(async () => routines.listExercises()),
)

server.registerTool(
  'create_routine',
  {
    title: 'Create a routine',
    description:
      "Makes a practice routine the app can follow in place of today's plan. Each step is a passage of a song (track, bars, tempo) or a built-in exercise, for some minutes, with a note on what to work on. Steps are checked against the tab. A step is ticked off in the app by a take that covers its bars on its track.",
    inputSchema: {
      name: z.string().max(80).describe('Short name, shown in a menu, such as "Gig set, last week"'),
      description: z.string().max(600).optional().describe('What the routine is for and how to use it, in a sentence or two'),
      steps: z.array(stepSchema).min(1).max(40).describe('The steps, in the order to play them'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  (args) => answer(() => routines.createRoutine(source, args)),
)

server.registerTool(
  'update_routine',
  {
    title: 'Change a routine',
    description: 'Renames a routine, changes its description, or replaces all its steps. Steps that stay the same passage keep what was done today.',
    inputSchema: {
      routine: z.string().describe('The routine, by name or id'),
      name: z.string().max(80).optional(),
      description: z.string().max(600).optional(),
      steps: z.array(stepSchema).min(1).max(40).optional().describe('The new steps, all of them, in order'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  (args) => answer(() => routines.updateRoutine(source, args)),
)

server.registerTool(
  'delete_routine',
  {
    title: 'Delete a routine',
    description: 'Deletes a routine from every device. Practice history is not touched.',
    inputSchema: { routine: z.string().describe('The routine, by name or id') },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  (args) => answer(() => routines.deleteRoutine(source, args)),
)

await server.connect(new StdioServerTransport())
