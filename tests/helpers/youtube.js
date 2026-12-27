// YouTube answered, never asked: every address the page asks of youtube.com,
// youtube-nocookie.com or ytimg.com gets a stand-in. `titles` is what oembed says per id
// ({ id: { title, author, wait } }); an id not in it answers 404, as a private video does.
// Returns every address asked, in order (profile-guide.spec.js, profile-players.spec.js).
const DOT = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

async function answerYouTube(page, titles = {}) {
    const asked = [];
    await page.route(/youtube|ytimg/, async (route) => {
        const url = route.request().url();
        if (!/^https:\/\/([\w.-]+\.)?(youtube(-nocookie)?\.com|ytimg\.com)\//.test(url)) return route.fallback();
        asked.push(url);
        if (url.includes('/oembed')) {
            const id = (url.match(/v%3D([\w-]{11})/) || [])[1];
            const said = titles[id];
            if (!said) return route.fulfill({ status: 404, body: 'Not Found' });
            await (said.wait || null);
            return route.fulfill({ json: { title: said.title, author_name: said.author }, headers: { 'access-control-allow-origin': '*' } });
        }
        return url.includes('ytimg') ? route.fulfill({ contentType: 'image/gif', body: DOT }) : route.fulfill({ contentType: 'text/html', body: '<p>player</p>' });
    });
    return asked;
}

module.exports = { answerYouTube };
