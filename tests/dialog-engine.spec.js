// window.runDialog (js/utility/site_utils.js) runs every confirm, message and prompt
// box on the site, each a <dialog> opened by window.openDialog: it opens the box,
// resolves with the value of the button pressed, and takes its listeners off
// again. Escape always closes a box and answers `cancel`; a click outside does
// only when the box has nothing typed in it (`backdrop`).
//
// Thirteen functions each did this themselves before 2026-11-20, and two
// families of them disagreed about a box that was already open: the onclick
// ones left the first question hanging, the addEventListener ones answered
// both questions with one click.
const { test, expect } = require('@playwright/test');

async function openBox(page) {
    await page.goto('/privacy-policy.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.runDialog === 'function');
    await page.evaluate(() => {
        const box = document.createElement('dialog');
        box.id = 'test-box';
        box.className = 'site-dialog';
        box.innerHTML = '<input id="test-input"><button id="test-ok">OK</button><button id="test-no">NO</button>';
        document.body.appendChild(box);
        window.__answers = [];
        window.__closes = 0;
        window.__ask = (opts = {}) => window.runDialog(box, {
            buttons: [[box.querySelector('#test-ok'), true], [box.querySelector('#test-no'), false]],
            cancel: false,
            onClose: () => { window.__closes++; },
            ...opts,
        }).then(answer => window.__answers.push(answer));
    });
    return page.locator('#test-box');
}

test('it opens the box as a modal, answers with the button pressed, and closes it', async ({ page }) => {
    const box = await openBox(page);
    await page.evaluate(() => { window.__ask(); });
    await expect(box).toBeVisible();
    expect(await box.evaluate(d => d.matches(':modal'))).toBe(true);
    await page.click('#test-ok');
    await expect(box).toBeHidden();
    expect(await page.evaluate(() => window.__answers)).toEqual([true]);
});

test('a second question on a box already showing is refused, so one click answers one question', async ({ page }) => {
    const box = await openBox(page);
    await page.evaluate(() => { window.__ask(); window.__ask(); });
    await expect.poll(() => page.evaluate(() => window.__answers)).toEqual([false]);
    await expect(box).toBeVisible();
    await page.click('#test-ok');
    await expect.poll(() => page.evaluate(() => window.__answers)).toEqual([false, true]);
    // Its listeners are off: asking again and pressing NO answers only that.
    await page.evaluate(() => { window.__ask(); });
    await page.click('#test-no');
    await expect.poll(() => page.evaluate(() => window.__answers)).toEqual([false, true, false]);
    // And a press on a box nobody is asking anything of closes nothing.
    const closes = await page.evaluate(() => window.__closes);
    await page.evaluate(() => document.getElementById('test-ok').click());
    expect(await page.evaluate(() => window.__closes)).toBe(closes);
});

test('Escape always closes it with cancel; a click outside only when the box asks for it', async ({ page }) => {
    const box = await openBox(page);
    // A real click on the backdrop, well clear of the box.
    const clickOutside = () => page.mouse.click(8, 8);
    await page.evaluate(() => { window.__ask(); });
    await clickOutside();
    await expect(box, 'no backdrop asked for: still open').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    // Escape and a click outside answer on the box's close event, which comes a task
    // after the box hides: waited for, not read at once.
    await expect.poll(() => page.evaluate(() => window.__answers)).toEqual([false]);

    // Listening for Enter does not take Escape away.
    await page.evaluate(() => { window.__ask({ enter: true }); });
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();

    await page.evaluate(() => { window.__ask({ backdrop: true }); });
    await clickOutside();
    await expect(box).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__answers)).toEqual([false, false, false]);

    // A click inside the box, on no button, is not outside.
    await page.evaluate(() => { window.__ask({ backdrop: true }); });
    const r = await box.boundingBox();
    await page.mouse.click(r.x + 4, r.y + 4);
    await expect(box).toBeVisible();
    await page.click('#test-ok');
    expect(await page.evaluate(() => window.__answers)).toEqual([false, false, false, true]);
});

test('Enter answers from where the box listens, and a value can be read at the press', async ({ page }) => {
    const box = await openBox(page);
    await page.evaluate(() => {
        const input = document.getElementById('test-input');
        window.__ask({
            buttons: [[document.getElementById('test-ok'), () => input.value.trim()]],
            cancel: null, keyTarget: input, focus: input,
            enter: () => input.value.trim(),
        });
    });
    await expect(page.locator('#test-input')).toBeFocused();
    await page.keyboard.type('  a link  ');
    await page.keyboard.press('Enter');
    await expect(box).toBeHidden();
    expect(await page.evaluate(() => window.__answers)).toEqual(['a link']);
});

// The browser sends a box's close event a moment after it shuts, so a box asked
// again at once is open when the event for the time before arrives.
test('a question asked the moment the one before is answered waits for its own answer', async ({ page }) => {
    const box = await openBox(page);
    await page.evaluate(() => { window.__ask().then(() => window.__ask({ backdrop: true })); });
    await page.click('#test-ok');
    await expect.poll(() => page.evaluate(() => window.__answers.length)).toBe(1);
    // Long enough for the late event to have come.
    await page.evaluate(() => new Promise(done => setTimeout(done, 50)));
    expect(await page.evaluate(() => window.__answers), 'the second has not answered itself').toEqual([true]);
    await expect(box).toBeVisible();
    await page.click('#test-ok');
    await expect(box).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__answers)).toEqual([true, true]);
});

test('a box opened again at once closes on a click outside as this opening asks, not as the last one did', async ({ page }) => {
    const box = await openBox(page);
    // Shut from outside the question and asked again before the close event comes: the
    // question before is answered, and the new one is its own.
    const again = (first, second) => page.evaluate(async ([first, second]) => {
        window.__answers = [];
        window.__ask(first);
        document.getElementById('test-box').close();
        window.__ask(second);
        await new Promise(done => setTimeout(done, 50));
    }, [first, second]);

    await again({}, { backdrop: true });
    expect(await page.evaluate(() => window.__answers)).toEqual([false]);
    await page.mouse.click(8, 8);
    await expect(box).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__answers)).toEqual([false, false]);

    await again({ backdrop: true }, {});
    await page.mouse.click(8, 8);
    await page.evaluate(() => new Promise(done => setTimeout(done, 50)));
    await expect(box, 'this one did not ask for it').toBeVisible();
});

test('onClose runs when it closes, and when it is refused', async ({ page }) => {
    await openBox(page);
    const closes = await page.evaluate(async () => {
        let closed = 0;
        const box = document.getElementById('test-box');
        const ok = box.querySelector('#test-ok');
        const first = window.runDialog(box, { buttons: [[ok, 1]], onClose: () => { closed++; } });
        await window.runDialog(box, { buttons: [[ok, 2]], cancel: 'refused', onClose: () => { closed++; } });
        const afterRefusal = closed;
        ok.click();
        await first;
        return { afterRefusal, total: closed };
    });
    expect(closes).toEqual({ afterRefusal: 1, total: 2 });
});
