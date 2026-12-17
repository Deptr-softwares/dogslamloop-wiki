// A phone with its browser's bar showing. There 100vh is the screen without the bar, so
// taller than what is seen, while dvh and % are the seen screen. A test's phone has no
// bar, so every vh in the stylesheets is made a fifth taller, as a small iPhone does.
// Call it before the page opens.
const fs = require('fs');
const path = require('path');

async function phoneWithItsBar(page, { width = 390, height = 664 } = {}) {
    await page.setViewportSize({ width, height });
    await page.route('**/style/**/*.css*', async (route) => {
        const file = path.join(__dirname, '..', '..', new URL(route.request().url()).pathname);
        const css = fs.readFileSync(file, 'utf8').replace(/(\d+(?:\.\d+)?)vh\b/g, 'calc($1vh * 1.2)');
        await route.fulfill({ contentType: 'text/css', body: css });
    });
}

// How far the whole page has been pushed up under the bar. The staff pages and the editor
// do not scroll as a page, so nobody can bring it back down.
const pushedUp = (page) => page.evaluate(() => Math.round(Math.max(window.scrollY, document.body.scrollTop, document.documentElement.scrollTop)));

module.exports = { phoneWithItsBar, pushedUp };
