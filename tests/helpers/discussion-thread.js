// The thread's one read, get_discussion_thread, answered from a fixture's rows the way
// the database answers it (supabase/migrations/20261229000000_discussion_thread_read.sql):
// a page of top-level posts in the thread's order, every reply under them oldest
// first, the top-level count, the profiles of the authors on that page and the page's
// experts. What it cannot be is the reader's RLS: a fixture holds what that reader
// would see.
//
// A spec's own client mock calls it from its rpc():
//   await fakeThreadRead(page);
//   ...
//   if (name === 'get_discussion_thread') return { data: window.__discussionThread(rows, params, { profiles, experts }), error: null };
// Every call is kept in window.__threadReads.

function installThreadFake() {
    window.__threadReads = [];
    window.__discussionThread = (rows, params, extras = {}) => {
        window.__threadReads.push(params);
        // The offset and the limit are Postgres integers: a number past that range is
        // refused, and the page shows the failed read.
        const INT_MAX = 2147483647;
        if (![params.p_offset, params.p_limit].every(v => Number.isInteger(v) && Math.abs(v) <= INT_MAX)) {
            throw Object.assign(new Error('value out of range for type integer'), { code: '22003' });
        }
        const newestFirst = !params.p_oldest_first;
        const byTime = (a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0)
            || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        // A fixture row with no page_id is taken to be this page's.
        const here = rows.filter(r => r.page_id === undefined || r.page_id === params.p_page_id);
        const top = here.filter(r => r.parent_id === null || r.parent_id === undefined)
            .slice().sort((a, b) => (newestFirst ? byTime(b, a) : byTime(a, b)));
        const shown = top.slice(Math.max(params.p_offset, 0), Math.max(params.p_offset, 0) + Math.max(params.p_limit, 0));
        const ids = new Set(shown.map(r => r.id));
        const replies = here.filter(r => ids.has(r.parent_id)).slice().sort(byTime);
        const authors = new Set([...shown, ...replies].map(r => r.author_id).filter(Boolean));
        return {
            count: typeof extras.count === 'number' ? extras.count : top.length,
            posts: shown,
            replies,
            profiles: (extras.profiles || []).filter(p => authors.has(p.user_id)),
            experts: (extras.experts || []).map(e => (typeof e === 'string' ? e : e.user_id)),
        };
    };
}

async function fakeThreadRead(page) {
    await page.addInitScript(installThreadFake);
}

module.exports = { fakeThreadRead };
