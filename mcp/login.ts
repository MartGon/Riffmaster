import fs from 'node:fs'
import readline from 'node:readline'
import { makeClient, SESSION_FILE } from './connect.ts'

/**
 * Signs the MCP server in, once. It asks for the email and password of the
 * account the app syncs with; only the session is kept, never the password.
 * For scripts, RIFF_EMAIL_FILE and RIFF_PASSWORD_FILE can name files that hold them.
 */

function ask(question: string, hidden: boolean): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    if (hidden) {
      // Echo nothing while the password is typed.
      const write = (rl as unknown as { _writeToOutput: (text: string) => void })
      write._writeToOutput = (text: string) => {
        if (text.includes(question)) process.stdout.write(text)
      }
    }
    rl.question(question, (answer) => {
      rl.close()
      if (hidden) process.stdout.write('\n')
      resolve(answer.trim())
    })
  })
}

const fromFile = (name: string) => {
  const file = process.env[name]
  return file ? fs.readFileSync(file, 'utf8').trim() : null
}

const email = fromFile('RIFF_EMAIL_FILE') ?? (await ask('Email: ', false))
const password = fromFile('RIFF_PASSWORD_FILE') ?? (await ask('Password: ', true))

const client = makeClient()
const { data, error } = await client.auth.signInWithPassword({ email, password })
if (error || !data.session) {
  console.error(`Could not sign in: ${error?.message ?? 'no session'}`)
  process.exit(1)
}
const [{ count: songs }, { count: takes }] = await Promise.all([
  client.from('songs').select('id', { count: 'exact', head: true }),
  client.from('takes').select('id', { count: 'exact', head: true }).not('record', 'is', null),
])
console.log(`Signed in. The session is kept in ${SESSION_FILE}.`)
console.log(`Synced so far: ${songs ?? 0} song records and ${takes ?? 0} practice takes.`)
// The renewal timer would keep the process alive.
await client.auth.stopAutoRefresh()
process.exit(0)
