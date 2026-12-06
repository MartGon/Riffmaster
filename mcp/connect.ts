import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * The server signs in as you, with the app's public key, so Supabase's
 * access rules give it your rows and files and nothing else. Your password
 * is never kept: `npm run mcp:login` signs in once and keeps the session,
 * which Supabase renews as it is used.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function envFile(): Record<string, string> {
  try {
    const entries: Record<string, string> = {}
    for (const line of fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').split('\n')) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
      if (match) entries[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2')
    }
    return entries
  } catch {
    return {}
  }
}

export function projectSettings(): { url: string; key: string } {
  const file = envFile()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? file.NEXT_PUBLIC_SUPABASE_URL ?? ''
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? file.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''
  if (!url || !key) {
    throw new Error(`No Supabase project: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in ${path.join(ROOT, '.env.local')}.`)
  }
  return { url, key }
}

function configDir(): string {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')
  return path.join(base, 'riffmaster')
}

export const SESSION_FILE = path.join(configDir(), 'mcp-session.json')

/** Keeps the session in a file only you can read. */
const fileStorage = {
  getItem(key: string): string | null {
    try {
      const stored = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')) as Record<string, string>
      return stored[key] ?? null
    } catch {
      return null
    }
  },
  setItem(key: string, value: string): void {
    let stored: Record<string, string> = {}
    try {
      stored = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'))
    } catch {
      // A first sign-in.
    }
    stored[key] = value
    fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true, mode: 0o700 })
    const temporary = `${SESSION_FILE}.${process.pid}`
    fs.writeFileSync(temporary, JSON.stringify(stored), { mode: 0o600 })
    fs.renameSync(temporary, SESSION_FILE)
  },
  removeItem(key: string): void {
    try {
      const stored = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')) as Record<string, string>
      delete stored[key]
      fs.writeFileSync(SESSION_FILE, JSON.stringify(stored), { mode: 0o600 })
    } catch {
      // Nothing kept.
    }
  },
}

export function makeClient(): SupabaseClient {
  const { url, key } = projectSettings()
  return createClient(url, key, {
    auth: { storage: fileStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  })
}

export class NotSignedIn extends Error {
  constructor() {
    super(`Not signed in to Riffmaster. Run \`npm run mcp:login\` in ${ROOT} once, then try again.`)
  }
}

/** The signed-in user's id, renewing the kept session if it has run out. */
export async function signedInUser(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.auth.getSession()
  if (error || !data.session) throw new NotSignedIn()
  return data.session.user.id
}
