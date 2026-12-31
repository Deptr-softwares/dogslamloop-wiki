// The media-copy-delete Edge Function. When the Overseer's media queue deletes a file
// from wiki-media, it calls this, and the file's copy on R2 (media.dogslamloop.com)
// goes too, with Cloudflare's cache of it.
//
// All of the work and its checks are deleteCopy in ../_shared/media-copies.mjs, which
// the test suite runs in Node. This file reads the request, the secrets, and asks
// can_delete_media() as the caller: the rule Storage's own delete policy uses, so the
// anon key in every page's source can do nothing here.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { AwsClient } from 'npm:aws4fetch@1.0.20';
import { deleteCopy } from '../_shared/media-copies.mjs';

// The Overseer calls it from the browser.
const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Only what deleteCopy reads, never the rest of the function's environment.
const NAMES = ['SUPABASE_URL', 'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_ENDPOINT', 'CLOUDFLARE_ZONE_ID', 'CLOUDFLARE_PURGE_TOKEN'];

Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return new Response('Not found', { status: 404, headers: CORS });

    const env = Object.fromEntries(NAMES.map((name) => [name, Deno.env.get(name) || '']));
    const db = createClient(env.SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY') || '', {
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const canDeleteMedia = async () => {
        const { data, error } = await db.rpc('can_delete_media');
        return !error && data === true;
    };

    let path: unknown = null;
    try {
        path = (await req.json()).path;
    } catch (_) {
        // No body: deleteCopy refuses it as no file.
    }
    const { status, body } = await deleteCopy({ path, env, canDeleteMedia, AwsClient });
    return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
});
