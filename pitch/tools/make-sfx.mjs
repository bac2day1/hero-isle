// Generates a sound effect from a text prompt with ElevenLabs and saves it to assets/sfx.
// Usage: node --use-system-ca tools/make-sfx.mjs "name" "describe the sound" [seconds]
// Needs ELEVENLABS_API_KEY in pitch/.env (never in browser code).
import 'dotenv/config';
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [name, prompt, secs] = process.argv.slice(2);
if (!name || !prompt) { console.error('Usage: node --use-system-ca tools/make-sfx.mjs "name" "describe the sound" [seconds]'); process.exit(1); }

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sfx');
mkdirSync(out, { recursive: true });

const client = new ElevenLabsClient();
const audio = await client.textToSoundEffects.convert({ text: prompt, durationSeconds: secs ? Number(secs) : undefined });
const bytes = Buffer.from(await new Response(audio).arrayBuffer());
const file = join(out, name.replace(/[^\w-]/g, '_') + '.mp3');
writeFileSync(file, bytes);
console.log('saved', file, bytes.length, 'bytes');
